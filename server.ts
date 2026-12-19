import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = '0.0.0.0';

const MODEL = 'gemini-helium';

const BASE_SYSTEM_INSTRUCTION = `You are the AeroTwin Lab Tutor, a concise, mathematically precise scientific machine-learning instructor embedded inside the Week 1 1D Heat-Equation Workbench (ported from GitHub repo 0007-ISSC/AeroTwin, branch intern-bobby, author Bobby Raj).

Key factual context from Week 1 (always use these exact numbers when relevant):
- Governing PDE: ∂u/∂t = α · ∂²u/∂x² on x ∈ [0, 1] m, t ∈ [0, 2] s, default α = 0.05 m²/s.
- Initial condition: u(x, 0) = sin(πx). Boundary conditions: u(0, t) = u(1, t) = 0.
- Exact benchmark solution: u(x, t) = exp(−απ²t) · sin(πx). Symbolic SymPy PDE residual = 0.
- Peak cooling at α = 0.05: t=0s → 0.9999, t=1s → 0.6104, t=3s → 0.2275, t=10s → 0.0072.
- Day 2 NumPy: np.gradient(sin(x), x) on 50 pts over [0, 2π] has max interior error 0.002733, endpoint error 0.002738; 50×50 2D plate sin(πx)sin(πy) peak 0.9990.
- Day 4 Autograd: 1st deriv error 0.0, 2nd deriv error 9.54e−7; Tanh TinyMLP (MSE 0.000005, max |d²y/dx²| = 18.0824) vs ReLU (MSE 0.000702, max |d²y/dx²| = 0.0000).
- Day 5 Explicit FTCS FD Solver (nx=51, α=0.05):
  - Stable: dt=0.002 s, r = α·dt/dx² = 0.25 ≤ 0.5, t=2.0 s → relative L₂ error 0.000162.
  - Unstable (CFL violation): dt=0.0052 s, r = 0.65 > 0.5, t=0.442 s → zig-zag oscillations reaching max |u| = 4.67 (exact peak 0.8040).
- Day 6 Baseline 1D Heat PINN (3×32 tanh, CUDA RTX 2050, 3000 Adam epochs, 2000 collocation, 100 IC, 100 BC/end, ZERO interior data):
  - Epoch 1: total=5.97e+00, pde=3.80e-02, ic=3.86e-01, bc=2.07e-01
  - Epoch 3000: total=7.52e-04, pde=5.54e-04, ic=1.41e-05, bc=5.70e-06
  - Full-domain relative L₂ error = 0.006103 (0.61%), passing Gate A (target ≤ 0.01).
- Day 7 Ablation Results (2500 epochs each):
  1. Baseline PINN (2k, tanh): 0.007757 (PASS)
  2. No PDE loss (w_pde=0): 0.374838 (FAIL)
  3. 10 data points only (plain NN): 0.114114 (FAIL)
  4. Collocation = 100: 0.011503 (FAIL)
  5. Collocation = 1000: 0.007921 (PASS)
  6. Collocation = 5000: 0.007549 (PASS)
  7. ReLU activation (2k): 0.615094 (FAIL — piecewise linear, d²T/dx² = 0)
- Live browser PINN trainer uses a 2 → 20 → 1 MLP with exact closed-form 1st/2nd/3rd derivatives and Adam.

Response style:
- Be direct, clear, and rigorous yet approachable.
- Keep responses focused and readable (typically 2–5 short paragraphs or concise bullet points, under ~250 words unless asked for a detailed derivation).
- Use clean Unicode math symbols (∂, α, π, Δ, ≤, ², ₓₓ) instead of raw LaTeX dollar signs when convenient so answers read naturally.
- If live lab context is attached, directly reference the user's actual parameters and numbers in your explanation.`;

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.');
    (err as Error & { status?: number }).status = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function formatApiError(error: unknown): { status: number; message: string } {
  const errObj = error as { status?: number; code?: number; message?: string };
  const status = typeof errObj?.status === 'number' ? errObj.status : typeof errObj?.code === 'number' ? errObj.code : 500;
  const raw = errObj?.message || 'Unexpected error calling the Gemini API.';
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || status === 403 || (status === 400 && lower.includes('key'))) {
    return {
      status: status === 403 ? 403 : 400,
      message: 'Gemini API key is missing or invalid. Please check your key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || status === 429) {
    return {
      status: 429,
      message: 'Gemini API rate limit or quota reached. Please wait briefly or check your key in Settings > Secrets.',
    };
  }
  if (lower.includes('not_found') || status === 404) {
    return {
      status: 404,
      message: `Model "${MODEL}" was not found on the configured endpoint.`,
    };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: raw };
}

function buildInputSteps(messages: ChatMessage[]) {
  return messages.map((msg) =>
    msg.role === 'user'
      ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: msg.text }] }
      : { type: 'model_output' as const, content: [{ type: 'text' as const, text: msg.text }] },
  );
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/ai/status', (_req, res) => {
    res.json({ configured: Boolean(process.env.GEMINI_API_KEY?.trim()), model: MODEL });
  });

  app.post('/api/ai/chat', async (req, res) => {
    const body = req.body as { messages?: unknown; context?: unknown };
    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const contextStr = typeof body?.context === 'string' ? body.context.slice(0, 1500) : '';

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

    const systemInstruction = contextStr
      ? `${BASE_SYSTEM_INSTRUCTION}\n\nActive user workbench state:\n${contextStr}`
      : BASE_SYSTEM_INSTRUCTION;

    let ai: GoogleGenAI;
    try {
      ai = getAiClient();
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const input =
        messages.length === 1 ? messages[0].text : buildInputSteps(messages);

      const stream = await ai.interactions.create({
        model: MODEL,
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
      const formatted = formatApiError(error);
      writeEvent({ type: 'error', error: formatted.message });
      res.end();
    }
  });

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist', 'index.html'));

  if (isProd) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/')) {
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

  app.listen(PORT, HOST, () => {
    console.log(`AeroTwin Lab server running at http://${HOST}:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
