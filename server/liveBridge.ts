import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { Modality, type LiveServerMessage } from '@google/genai';
import { BASE_SYSTEM_INSTRUCTION, formatApiError, getLiveClient } from './geminiClients.ts';

type LiveMode = 'voice' | 'translate' | 'transcribe';

function parseLivePath(rawUrl: string | undefined): { mode: LiveMode; params: URLSearchParams } | null {
  if (!rawUrl) return null;
  const parsed = new URL(rawUrl, 'http://localhost:3000');
  if (parsed.pathname === '/ws/live-voice') return { mode: 'voice', params: parsed.searchParams };
  if (parsed.pathname === '/ws/live-translate') return { mode: 'translate', params: parsed.searchParams };
  if (parsed.pathname === '/ws/live-transcribe') return { mode: 'transcribe', params: parsed.searchParams };
  return null;
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachLiveWebSockets(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const match = parseLivePath(request.url);
    if (!match) {
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      void handleLiveConnection(ws, match.mode, match.params);
    });
  });
}

async function handleLiveConnection(clientWs: WebSocket, mode: LiveMode, params: URLSearchParams) {
  let liveAi;
  try {
    liveAi = getLiveClient();
  } catch (err) {
    safeSend(clientWs, { type: 'error', error: formatApiError(err).message });
    clientWs.close();
    return;
  }

  let sessionPromise: ReturnType<typeof liveAi.live.connect> | null = null;
  let closed = false;

  const model =
    mode === 'voice'
      ? 'gemini-4-live'
      : mode === 'translate'
        ? 'gemini-4-live-translate'
        : 'gemini-3.5-transcribe-live';

  const voiceName = params.get('voice')?.trim() || 'Zephyr';
  const targetLang = params.get('target')?.trim() || 'es';
  const allowedVoices = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr', 'Aoede', 'Leda']);
  const safeVoice = allowedVoices.has(voiceName) ? voiceName : 'Zephyr';

  try {
    if (mode === 'voice') {
      sessionPromise = liveAi.live.connect({
        model,
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: safeVoice } },
          },
          systemInstruction: `${BASE_SYSTEM_INSTRUCTION}\n\nYou are speaking live with the user via voice. Keep spoken answers concise, crisp, and natural (1–3 sentences per turn).`,
        },
        callbacks: {
          onopen: () => safeSend(clientWs, { type: 'ready', mode, model }),
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              safeSend(clientWs, { type: 'inputTranscript', text: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              safeSend(clientWs, { type: 'outputTranscript', text: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend(clientWs, { type: 'audio', audio: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              safeSend(clientWs, { type: 'interrupted' });
            }
          },
          onerror: (err) => {
            console.error('Live voice error:', err);
            safeSend(clientWs, { type: 'error', error: formatApiError(err, model).message });
          },
          onclose: () => {
            if (!closed) {
              safeSend(clientWs, { type: 'closed' });
              clientWs.close();
            }
          },
        },
      });
    } else if (mode === 'translate') {
      sessionPromise = liveAi.live.connect({
        model,
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode: targetLang,
            echoTargetLanguage: false,
          },
          ...(params.get('mirrorVoice') === 'true'
            ? {}
            : { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: safeVoice } } } }),
        },
        callbacks: {
          onopen: () => safeSend(clientWs, { type: 'ready', mode, model, targetLang }),
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              safeSend(clientWs, { type: 'inputTranscript', text: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              safeSend(clientWs, { type: 'outputTranscript', text: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend(clientWs, { type: 'audio', audio: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              safeSend(clientWs, { type: 'interrupted' });
            }
          },
          onerror: (err) => {
            console.error('Live translate error:', err);
            safeSend(clientWs, { type: 'error', error: formatApiError(err, model).message });
          },
          onclose: () => {
            if (!closed) {
              safeSend(clientWs, { type: 'closed' });
              clientWs.close();
            }
          },
        },
      });
    } else {
      sessionPromise = liveAi.live.connect({
        model,
        config: {
          responseModalities: [Modality.TEXT],
          inputAudioTranscription: {
            languageCodes: [],
          },
        },
        callbacks: {
          onopen: () => safeSend(clientWs, { type: 'ready', mode, model }),
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.interimInputTranscription?.text) {
              safeSend(clientWs, { type: 'interimTranscript', text: content.interimInputTranscription.text });
            }
            if (content?.inputTranscription?.text) {
              safeSend(clientWs, { type: 'transcript', text: content.inputTranscription.text });
            }
          },
          onerror: (err) => {
            console.error('Live transcribe error:', err);
            safeSend(clientWs, { type: 'error', error: formatApiError(err, model).message });
          },
          onclose: () => {
            if (!closed) {
              safeSend(clientWs, { type: 'closed' });
              clientWs.close();
            }
          },
        },
      });
    }

    const session = await sessionPromise;

    clientWs.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { audio?: string; text?: string };
        if (typeof msg.audio === 'string' && msg.audio.length > 0) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (mode === 'voice' && typeof msg.text === 'string' && msg.text.trim().length > 0) {
          session.sendRealtimeInput({ text: msg.text.trim() });
        }
      } catch (err) {
        console.error('Invalid WS client payload:', err);
      }
    });

    clientWs.on('close', () => {
      closed = true;
      try {
        session.close();
      } catch {
        // already closed
      }
    });

    clientWs.on('error', () => {
      closed = true;
      try {
        session.close();
      } catch {
        // already closed
      }
    });
  } catch (err) {
    closed = true;
    safeSend(clientWs, { type: 'error', error: formatApiError(err, model).message });
    clientWs.close();
  }
}
