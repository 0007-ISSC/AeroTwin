import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square, Upload } from 'lucide-react';

type AudioMode = 'voice' | 'translate' | 'transcribe';

const VOICES = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede', 'Leda'];
const LANGUAGES = [
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'ja', label: 'Japanese' },
  { code: 'hi', label: 'Hindi' },
  { code: 'ar', label: 'Arabic' },
  { code: 'zh', label: 'Mandarin Chinese' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'ko', label: 'Korean' },
];

function float32ToBase64Pcm16(samples: Float32Array): string {
  const buf = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64Pcm24ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(len / 2);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export const LiveAudioPanel: React.FC = () => {
  const [mode, setMode] = useState<AudioMode>('voice');
  const [voice, setVoice] = useState('Zephyr');
  const [targetLang, setTargetLang] = useState('es');
  const [mirrorVoice, setMirrorVoice] = useState(false);

  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<Array<{ role: string; text: string }>>([]);
  const [interim, setInterim] = useState('');

  // File transcription state
  const [fileBusy, setFileBusy] = useState(false);
  const [fileResult, setFileResult] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inCtxRef = useRef<AudioContext | null>(null);
  const outCtxRef = useRef<AudioContext | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);

  const stopSession = () => {
    try {
      procRef.current?.disconnect();
    } catch {
      // ignore
    }
    procRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void inCtxRef.current?.close();
    inCtxRef.current = null;
    activeSourcesRef.current.forEach((s) => {
      try {
        s.stop();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current = [];
    void outCtxRef.current?.close();
    outCtxRef.current = null;
    nextStartTimeRef.current = 0;

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setConnected(false);
    setConnecting(false);
    setInterim('');
  };

  useEffect(() => {
    return () => stopSession();
  }, []);

  const playPcm24 = (base64: string) => {
    const outCtx = outCtxRef.current;
    if (!outCtx) return;
    const samples = base64Pcm24ToFloat32(base64);
    const buffer = outCtx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);
    const src = outCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(outCtx.destination);
    const now = outCtx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    src.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
    activeSourcesRef.current.push(src);
    src.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== src);
    };
  };

  const startSession = async () => {
    stopSession();
    setError(null);
    setConnecting(true);
    setLines([]);

    let mediaStream: MediaStream;
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError('Microphone permission is required for live audio.');
      setConnecting(false);
      return;
    }

    streamRef.current = mediaStream;
    const inCtx = new AudioContext({ sampleRate: 16000 });
    const outCtx = new AudioContext({ sampleRate: 24000 });
    inCtxRef.current = inCtx;
    outCtxRef.current = outCtx;
    nextStartTimeRef.current = outCtx.currentTime;

    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const path =
      mode === 'voice'
        ? `/ws/live-voice?voice=${encodeURIComponent(voice)}`
        : mode === 'translate'
          ? `/ws/live-translate?target=${encodeURIComponent(targetLang)}&voice=${encodeURIComponent(voice)}&mirrorVoice=${mirrorVoice}`
          : '/ws/live-transcribe';

    const ws = new WebSocket(`${proto}://${location.host}${path}`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data) as {
        type?: string;
        audio?: string;
        text?: string;
        error?: string;
      };
      if (msg.type === 'ready') {
        setConnecting(false);
        setConnected(true);
      } else if (msg.type === 'audio' && msg.audio) {
        playPcm24(msg.audio);
      } else if (msg.type === 'interrupted') {
        activeSourcesRef.current.forEach((s) => {
          try {
            s.stop();
          } catch {
            // ignore
          }
        });
        activeSourcesRef.current = [];
        nextStartTimeRef.current = outCtx.currentTime;
      } else if (msg.type === 'inputTranscript' && msg.text) {
        setLines((prev) => [...prev, { role: mode === 'translate' ? 'Source' : 'You', text: msg.text! }]);
      } else if (msg.type === 'outputTranscript' && msg.text) {
        setLines((prev) => [
          ...prev,
          { role: mode === 'translate' ? `Translated (${targetLang})` : 'Tutor', text: msg.text! },
        ]);
      } else if (msg.type === 'interimTranscript') {
        setInterim(msg.text || '');
      } else if (msg.type === 'transcript' && msg.text) {
        setInterim('');
        setLines((prev) => [...prev, { role: 'Transcript', text: msg.text! }]);
      } else if (msg.type === 'error') {
        setError(msg.error || 'Live audio session error.');
        stopSession();
      } else if (msg.type === 'closed') {
        stopSession();
      }
    };

    ws.onerror = () => {
      setError('WebSocket connection to live audio bridge failed.');
      stopSession();
    };

    ws.onopen = () => {
      const source = inCtx.createMediaStreamSource(mediaStream);
      const processor = inCtx.createScriptProcessor(4096, 1, 1);
      procRef.current = processor;
      source.connect(processor);
      processor.connect(inCtx.destination);
      processor.onaudioprocess = (ev) => {
        if (ws.readyState === WebSocket.OPEN) {
          const base64 = float32ToBase64Pcm16(ev.inputBuffer.getChannelData(0));
          ws.send(JSON.stringify({ audio: base64 }));
        }
      };
    };
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileBusy(true);
    setFileError(null);
    setFileResult(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/ai/transcribe', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Transcription failed.');
      setFileResult(data.transcript || '');
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Unable to transcribe audio file.');
    } finally {
      setFileBusy(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg panel-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 rounded-md border border-slate-200 bg-slate-50 p-1">
            {(
              [
                ['voice', 'Live Voice'],
                ['translate', 'Live Translate'],
                ['transcribe', 'Live Transcribe'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => {
                  stopSession();
                  setMode(key);
                }}
                className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer transition-colors ${
                  mode === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="text-[11px] font-mono text-slate-500">
            {mode === 'voice'
              ? 'gemini-4-live'
              : mode === 'translate'
                ? 'gemini-4-live-translate'
                : 'gemini-3.5-transcribe-live'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {mode !== 'transcribe' && (
            <label className="text-xs text-slate-600 flex items-center gap-2">
              Voice
              <select
                value={voice}
                onChange={(e) => setVoice(e.target.value)}
                disabled={connected || mirrorVoice}
                className="border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900"
              >
                {VOICES.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          )}

          {mode === 'translate' && (
            <>
              <label className="text-xs text-slate-600 flex items-center gap-2">
                Target
                <select
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  disabled={connected}
                  className="border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-600 inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mirrorVoice}
                  onChange={(e) => setMirrorVoice(e.target.checked)}
                  disabled={connected}
                />
                Mirror speaker voice
              </label>
            </>
          )}

          <div className="ml-auto">
            {!connected && !connecting ? (
              <button
                onClick={() => void startSession()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                Start Microphone
              </button>
            ) : (
              <button
                onClick={stopSession}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-medium text-white bg-red-600 hover:bg-red-700 cursor-pointer"
              >
                {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Square className="w-3.5 h-3.5" />}
                {connecting ? 'Connecting…' : 'Stop Session'}
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="text-xs rounded-md text-red-700 bg-red-50 border border-red-200 px-3 py-2">{error}</div>
        )}

        <div className="rounded-lg border border-slate-200 bg-slate-50 min-h-[180px] max-h-[300px] overflow-y-auto p-3 space-y-2">
          {lines.length === 0 && !interim && (
            <p className="text-xs text-slate-500">
              Start the microphone to stream 16 kHz PCM audio directly through the Gemini Live API bridge.
            </p>
          )}
          {lines.map((line, i) => (
            <div key={i} className="text-xs leading-relaxed">
              <span className="font-mono font-semibold text-slate-700 mr-2">{line.role}:</span>
              <span className="text-slate-900">{line.text}</span>
            </div>
          ))}
          {interim && (
            <div className="text-xs text-slate-500 italic">
              <span className="font-mono mr-2">Interim:</span>
              {interim}
            </div>
          )}
        </div>
      </div>

      {/* Audio File Transcription */}
      <div className="bg-white border border-slate-200 rounded-lg panel-surface p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Transcribe Audio File</h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Upload `.mp3`, `.wav`, `.webm`, `.m4a`, or `.ogg` (max 20 MB) for <span className="font-mono">gemini-3.5-transcribe</span>.
            </p>
          </div>
          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium text-slate-800 border border-slate-200 bg-slate-50 hover:bg-white cursor-pointer shrink-0">
            {fileBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            {fileBusy ? 'Transcribing…' : 'Upload audio'}
            <input
              type="file"
              accept="audio/*"
              onChange={(e) => void handleAudioUpload(e)}
              className="hidden"
            />
          </label>
        </div>
        {fileError && (
          <div className="text-xs rounded-md text-red-700 bg-red-50 border border-red-200 px-3 py-2">{fileError}</div>
        )}
        {fileResult && (
          <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
            {fileResult}
          </div>
        )}
      </div>
    </div>
  );
};
