import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import {
  ALLOWED_CHAT_MODELS,
  BASE_SYSTEM_INSTRUCTION,
  formatApiError,
  getAiClient,
  getAudioClient,
  getDecisionsClient,
  type AllowedChatModel,
} from './server/geminiClients.ts';
import { attachLiveWebSockets } from './server/liveBridge.ts';
import { dbRouter } from './server/dbRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = '0.0.0.0';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

function buildInputSteps(messages: ChatMessage[]) {
  return messages.map((msg) =>
    msg.role === 'user'
      ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: msg.text }] }
      : { type: 'model_output' as const, content: [{ type: 'text' as const, text: msg.text }] },
  );
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function safeMimeForDoc(originalname: string, mimetype: string): string {
  const ext = path.extname(originalname).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (ext === '.xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (ext === '.pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (ext === '.csv') return 'text/csv';
  if (ext === '.md') return 'text/markdown';
  if (ext === '.txt') return 'text/plain';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return mimetype || 'application/octet-stream';
}

function extractGrounding(steps: unknown[] | undefined) {
  const sourcesByUrl = new Map<string, { url: string; title?: string; kind: 'web' | 'place'; snippets?: string[] }>();

  for (const rawStep of steps ?? []) {
    const step = rawStep as {
      type?: string;
      result?: Array<{ places?: Array<{ name?: string; url?: string; review_snippets?: unknown[] }> }>;
      content?: Array<{
        type?: string;
        annotations?: Array<{
          type?: string;
          url?: string;
          title?: string;
          name?: string;
          review_snippets?: unknown[];
        }>;
      }>;
    };

    if (step.type === 'google_maps_result') {
      for (const r of step.result ?? []) {
        for (const place of r.places ?? []) {
          if (place.url && !sourcesByUrl.has(place.url)) {
            const snippets = Array.isArray(place.review_snippets)
              ? place.review_snippets
                  .map((s) => (typeof s === 'string' ? s : typeof s === 'object' && s && 'text' in s ? String((s as { text: unknown }).text) : ''))
                  .filter(Boolean)
              : undefined;
            sourcesByUrl.set(place.url, { url: place.url, title: place.name, kind: 'place', snippets });
          }
        }
      }
    } else if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'place_citation' && ann.url && !sourcesByUrl.has(ann.url)) {
              const snippets = Array.isArray(ann.review_snippets)
                ? ann.review_snippets
                    .map((s) => (typeof s === 'string' ? s : typeof s === 'object' && s && 'text' in s ? String((s as { text: unknown }).text) : ''))
                    .filter(Boolean)
                : undefined;
              sourcesByUrl.set(ann.url, { url: ann.url, title: ann.name, kind: 'place', snippets });
            } else if (ann.type === 'url_citation' && ann.url && !sourcesByUrl.has(ann.url)) {
              sourcesByUrl.set(ann.url, { url: ann.url, title: ann.title, kind: 'web' });
            }
          }
        }
      }
    }
  }

  return Array.from(sourcesByUrl.values());
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/ai/status', (_req, res) => {
    res.json({
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      model: 'gemini-helium',
      chatModels: ALLOWED_CHAT_MODELS,
      paidKeyRequiredModels: [
        'gemini-4-carbon',
        'gemini-4-neon',
        'gemini-nano-banana-3',
        'deep-research-preview-04-2026',
        'lyria-4',
        'gemini-omni-1.2-flash',
        'genie-4',
      ],
    });
  });

  app.use('/api/db', dbRouter);

  // Unified Chat + Search Grounding + Maps Grounding
  app.post('/api/ai/chat', async (req, res) => {
    const body = req.body as {
      messages?: unknown;
      context?: unknown;
      model?: unknown;
      mode?: unknown;
      systemInstruction?: unknown;
      latitude?: unknown;
      longitude?: unknown;
    };

    const requestedModel = typeof body?.model === 'string' ? body.model.trim() : 'gemini-helium';
    if (!ALLOWED_CHAT_MODELS.includes(requestedModel as AllowedChatModel)) {
      res.status(400).json({
        error: `Model "${requestedModel}" requires a paid Gemini API key. Select gemini-helium or gemini-3.5-flash-lite.`,
      });
      return;
    }
    const model = requestedModel as AllowedChatModel;
    const mode = body?.mode === 'search' ? 'search' : body?.mode === 'maps' ? 'maps' : 'standard';

    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const contextStr = typeof body?.context === 'string' ? body.context.slice(0, 1500) : '';
    const customSystem = typeof body?.systemInstruction === 'string' ? body.systemInstruction.trim().slice(0, 2000) : '';

    const messages: ChatMessage[] = rawMessages
      .filter((m): m is { role: unknown; text: unknown } => typeof m === 'object' && m !== null)
      .map((m) => ({
        role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
        text: typeof m.text === 'string' ? m.text.trim().slice(0, 4000) : '',
      }))
      .filter((m) => m.text.length > 0)
      .slice(-14);

    if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
      res.status(400).json({ error: 'Please provide at least one user message.' });
      return;
    }

    const baseInstruction = customSystem || BASE_SYSTEM_INSTRUCTION;
    const systemInstruction = contextStr
      ? `${baseInstruction}\n\nActive user workbench state:\n${contextStr}`
      : baseInstruction;

    let ai;
    try {
      ai = getAiClient();
    } catch (err) {
      const formatted = formatApiError(err, model);
      res.status(formatted.status).json({ error: formatted.message });
      return;
    }

    // Grounded modes return JSON with extracted citations & place links
    if (mode === 'search' || mode === 'maps') {
      try {
        const input = messages.length === 1 ? messages[0].text : buildInputSteps(messages);
        const tools =
          mode === 'search'
            ? [{ type: 'google_search' as const }]
            : [
                {
                  type: 'google_maps' as const,
                  ...(typeof body.latitude === 'number' &&
                  typeof body.longitude === 'number' &&
                  Number.isFinite(body.latitude) &&
                  Number.isFinite(body.longitude)
                    ? { latitude: body.latitude, longitude: body.longitude }
                    : {}),
                },
              ];

        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input,
          system_instruction: systemInstruction,
          tools,
          store: false,
        });

        const sources = extractGrounding(interaction.steps as unknown[] | undefined);
        res.json({
          text: interaction.output_text || '',
          sources,
          mode,
          model: 'gemini-helium',
        });
        return;
      } catch (error) {
        const formatted = formatApiError(error, 'gemini-helium');
        res.status(formatted.status).json({ error: formatted.message });
        return;
      }
    }

    // Standard streaming SSE chat
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const input = messages.length === 1 ? messages[0].text : buildInputSteps(messages);
      const stream = await ai.interactions.create({
        model,
        input,
        system_instruction: systemInstruction,
        stream: true,
        store: false,
      });

      for await (const event of stream) {
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          writeEvent({ type: 'delta', text: event.delta.text });
        }
      }
      writeEvent({ type: 'done' });
      res.end();
    } catch (error) {
      const formatted = formatApiError(error, model);
      writeEvent({ type: 'error', error: formatted.message });
      res.end();
    }
  });

  // Decisions API (gemini-decision-2 on v1beta)
  app.post('/api/ai/decide', async (req, res) => {
    const body = req.body as { text?: unknown; preset?: unknown };
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 8000) : '';
    if (!text) {
      res.status(400).json({ error: 'Please provide text or a simulation note to evaluate.' });
      return;
    }

    let decisionsAi;
    try {
      decisionsAi = getDecisionsClient();
    } catch (err) {
      const formatted = formatApiError(err, 'gemini-decision-2');
      res.status(formatted.status).json({ error: formatted.message });
      return;
    }

    try {
      const result = await decisionsAi.decisions.create({
        model: 'gemini-decision-2',
        input: text,
        questions: {
          gate_ready: {
            type: 'noul',
            instructions: 'Does this run, note, or configuration appear physically valid and ready for Gate A validation (relative L2 error <= 0.01 or stable CFL <= 0.5)?',
            criteria: {
              true_description: 'Stable parameters, smooth activation, adequate collocation, or error <= 0.01.',
              false_description: 'CFL violation, missing physics loss, piecewise-linear activation like ReLU, insufficient points, or unverified claim.',
            },
          },
          primary_category: {
            type: 'choice',
            instructions: 'Which category best describes the primary focus of this AeroTwin text?',
            criteria: {
              stability_cfl: 'Explicit finite-difference stability, step size dt, Courant number r, or blow-up.',
              pinn_architecture: 'Physics-informed neural network layers, activations (tanh/ReLU), Adam optimizer, or loss weights.',
              pde_verification: 'Exact analytical solution, symbolic SymPy check, initial or boundary conditions.',
              ablation_study: 'Comparative experiments changing collocation count, loss terms, or data availability.',
              other: 'Anything outside those categories.',
            },
          },
          rigor_score: {
            type: 'score',
            instructions: 'How scientifically rigorous and complete is this engineering note?',
            criteria: [
              'Minimal: vague statement with no parameters, equations, or metrics.',
              'Partial: mentions a method or problem but omits quantitative results or bounds.',
              'Solid: states parameters, method, and an error metric or stability condition.',
              'Publication-grade: states exact parameters, governing law, quantitative error, and reproducible comparison.',
            ],
          },
        },
      });

      res.json({
        model: 'gemini-decision-2',
        answers: result.answers ?? {},
      });
    } catch (error) {
      const formatted = formatApiError(error, 'gemini-decision-2');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Document & File Analysis (gemini-helium inlineData)
  app.post('/api/ai/analyze-doc', upload.single('file'), async (req, res) => {
    const file = req.file;
    const prompt =
      typeof req.body?.prompt === 'string' && req.body.prompt.trim().length > 0
        ? req.body.prompt.trim().slice(0, 2000)
        : 'Summarize the key findings, equations, tables, and numerical takeaways in this file concisely.';

    if (!file) {
      res.status(400).json({ error: 'Please upload a document (.pdf, .docx, .xlsx, .pptx, .csv, .txt, or image).' });
      return;
    }

    let ai;
    try {
      ai = getAiClient();
    } catch (err) {
      const formatted = formatApiError(err, 'gemini-helium');
      res.status(formatted.status).json({ error: formatted.message });
      return;
    }

    try {
      const mimeType = safeMimeForDoc(file.originalname, file.mimetype);
      const isPlainText = mimeType.startsWith('text/');

      const input = isPlainText
        ? [
            {
              type: 'text' as const,
              text: `Uploaded file "${file.originalname}" (${mimeType}):\n\n${file.buffer.toString('utf8').slice(0, 60000)}\n\nTask: ${prompt}`,
            },
          ]
        : [
            {
              type: 'document' as const,
              data: file.buffer.toString('base64'),
              mime_type: mimeType,
            },
            {
              type: 'text' as const,
              text: `File name: ${file.originalname}. ${prompt}`,
            },
          ];

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: input as never,
        system_instruction: 'You are a careful scientific document analyst. Extract accurate numbers, tables, equations, and action items directly from the provided file without inventing missing details.',
        store: false,
      });

      res.json({
        fileName: file.originalname,
        mimeType,
        sizeBytes: file.size,
        model: 'gemini-helium',
        analysis: interaction.output_text || 'No text output was returned.',
      });
    } catch (error) {
      const formatted = formatApiError(error, 'gemini-helium');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Audio File Transcription (gemini-3.5-transcribe on v1beta)
  app.post('/api/ai/transcribe', upload.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please upload an audio file (.mp3, .wav, .webm, .m4a, .ogg).' });
      return;
    }

    let audioAi;
    try {
      audioAi = getAudioClient();
    } catch (err) {
      const formatted = formatApiError(err, 'gemini-3.5-transcribe');
      res.status(formatted.status).json({ error: formatted.message });
      return;
    }

    try {
      const ext = path.extname(file.originalname).toLowerCase();
      const mimeType =
        ext === '.mp3'
          ? 'audio/mp3'
          : ext === '.wav'
            ? 'audio/wav'
            : ext === '.ogg'
              ? 'audio/ogg'
              : ext === '.m4a'
                ? 'audio/mp4'
                : ext === '.webm'
                  ? 'audio/webm'
                  : file.mimetype || 'audio/mp3';

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: file.buffer.toString('base64'),
            mime_type: mimeType,
          },
          {
            type: 'text',
            text: 'Transcribe this audio accurately with punctuation and speaker breaks when audible.',
          },
        ],
        store: false,
      });

      res.json({
        fileName: file.originalname,
        model: 'gemini-3.5-transcribe',
        transcript: interaction.output_text || '',
      });
    } catch (error) {
      const formatted = formatApiError(error, 'gemini-3.5-transcribe');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Smart Semantic Search (gemini-embedding-2 + server-side cosine similarity)
  app.post('/api/ai/embed-search', async (req, res) => {
    const body = req.body as { query?: unknown; documents?: unknown };
    const query = typeof body?.query === 'string' ? body.query.trim().slice(0, 1000) : '';
    const rawDocs = Array.isArray(body?.documents) ? body.documents : [];
    const documents = rawDocs
      .filter((d): d is { id: string; title: string; body: string; category?: string } =>
        Boolean(d && typeof d === 'object' && typeof (d as { body?: unknown }).body === 'string'),
      )
      .slice(0, 40)
      .map((d) => ({
        id: String(d.id).slice(0, 64),
        title: String(d.title || 'Untitled').slice(0, 120),
        body: String(d.body).slice(0, 1500),
        category: String(d.category || 'Artifact').slice(0, 40),
      }));

    if (!query || documents.length === 0) {
      res.status(400).json({ error: 'Provide a search query and at least one document.' });
      return;
    }

    let ai;
    try {
      ai = getAiClient();
    } catch (err) {
      const formatted = formatApiError(err, 'gemini-embedding-2');
      res.status(formatted.status).json({ error: formatted.message });
      return;
    }

    try {
      const contents = [query, ...documents.map((d) => `${d.title}\n${d.body}`)];
      const result = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents,
      });

      const embeddings = result.embeddings ?? [];
      const queryVec = embeddings[0]?.values ?? [];
      if (queryVec.length === 0) {
        res.status(502).json({ error: 'Embedding service returned an empty vector.' });
        return;
      }

      const ranked = documents
        .map((doc, idx) => {
          const vec = embeddings[idx + 1]?.values ?? [];
          const score = vec.length > 0 ? cosineSimilarity(queryVec, vec) : 0;
          return { ...doc, score };
        })
        .sort((a, b) => b.score - a.score);

      res.json({
        model: 'gemini-embedding-2',
        query,
        results: ranked,
      });
    } catch (error) {
      const formatted = formatApiError(error, 'gemini-embedding-2');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist', 'index.html'));

  if (isProd) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = http.createServer(app);
  attachLiveWebSockets(httpServer);

  httpServer.listen(PORT, HOST, () => {
    console.log(`AeroTwin Lab server running at http://${HOST}:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
