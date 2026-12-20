import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Database,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  Save,
  Search,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { JOURNAL_ENTRIES, DAY7_ABLATIONS } from '../data/repoData';
import { SafeMarkdown } from './SafeMarkdown';
import { LiveAudioPanel } from './LiveAudioPanel';

type StudioTab = 'chat' | 'decide' | 'docs' | 'search' | 'live' | 'cloud';
type ChatMode = 'standard' | 'search' | 'maps';

interface SourceLink {
  url: string;
  title?: string;
  kind: 'web' | 'place';
  snippets?: string[];
}

interface StudioMessage {
  id?: number;
  role: 'user' | 'assistant';
  text: string;
  mode: ChatMode;
  model: string;
  sources?: SourceLink[];
}

interface SavedRunRow {
  id: number;
  kind: string;
  title: string;
  summary: string;
  createdAt: string;
}

interface DecisionAnswers {
  gate_ready?: { type: 'noul'; noul: number; confidence: number };
  primary_category?: { type: 'choice'; choice: string; confidence: number; probabilities: Record<string, number> };
  rigor_score?: { type: 'score'; score: number; confidence: number; legend: Record<string, string>; probabilities: Record<string, number> };
}

const DEFAULT_CORPUS = [
  ...JOURNAL_ENTRIES.map((j) => ({
    id: `day-${j.day}`,
    title: `Day ${j.day}: ${j.title}`,
    body: `${j.summary} Key metric: ${j.keyMetric}.`,
    category: 'Journal',
  })),
  ...DAY7_ABLATIONS.map((a) => ({
    id: `abl-${a.id}`,
    title: `Ablation: ${a.name}`,
    body: `${a.activation}, nCol=${a.nCol}, wPde=${a.wPde} — Relative L2 error ${a.relL2.toFixed(6)} (${a.passedGateA ? 'PASS' : 'FAIL'}). ${a.insight}`,
    category: 'Ablation',
  })),
];

export const AiStudioView: React.FC<{ user: User | null }> = ({ user }) => {
  const [tab, setTab] = useState<StudioTab>('chat');

  // Chatbot + Grounding state
  const [chatModel, setChatModel] = useState<'gemini-helium' | 'gemini-3.5-flash-lite'>('gemini-helium');
  const [chatMode, setChatMode] = useState<ChatMode>('standard');
  const [rolePrompt, setRolePrompt] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState<StudioMessage[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Decisions API state
  const [decisionText, setDecisionText] = useState(
    'Explicit FTCS 1D heat solver with nx=51, alpha=0.05, dt=0.002 s, Courant number r=0.25 <= 0.5, final t=2.0 s achieved relative L2 error = 0.000162 against exact exp(-alpha*pi^2*t)*sin(pi*x).',
  );
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [decisionResult, setDecisionResult] = useState<DecisionAnswers | null>(null);

  // Doc Analyzer state
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docPrompt, setDocPrompt] = useState('Extract key equations, numeric results, tables, and a concise executive summary.');
  const [docBusy, setDocBusy] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docResult, setDocResult] = useState<{ fileName: string; analysis: string } | null>(null);

  // Semantic Search state
  const [searchQuery, setSearchQuery] = useState('Why does ReLU fail in physics-informed neural networks?');
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<Array<{ id: string; title: string; body: string; category: string; score: number }>>([]);
  const [customNotes, setCustomNotes] = useState<Array<{ id: string; title: string; body: string; category: string }>>([]);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');

  // Cloud SQL Saved Runs
  const [savedRuns, setSavedRuns] = useState<SavedRunRow[]>([]);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);

  const loadCloudData = useCallback(async () => {
    if (!user) return;
    try {
      const [runsRes, chatRes, notesRes] = await Promise.all([
        authFetch('/api/db/runs'),
        authFetch('/api/db/chat'),
        authFetch('/api/db/search-items'),
      ]);
      if (runsRes.ok) {
        const d = await runsRes.json();
        setSavedRuns(Array.isArray(d.runs) ? d.runs : []);
      }
      if (chatRes.ok) {
        const d = await chatRes.json();
        const rows = Array.isArray(d.messages) ? d.messages : [];
        if (rows.length > 0) {
          setMessages(
            rows.map((r: { id: number; role: 'user' | 'assistant'; text: string; mode: ChatMode; model: string; sourcesJson?: string | null }) => ({
              id: r.id,
              role: r.role,
              text: r.text,
              mode: (r.mode === 'search' || r.mode === 'maps' ? r.mode : 'standard') as ChatMode,
              model: r.model,
              sources: r.sourcesJson ? JSON.parse(r.sourcesJson) : undefined,
            })),
          );
        }
      }
      if (notesRes.ok) {
        const d = await notesRes.json();
        const items = Array.isArray(d.items) ? d.items : [];
        setCustomNotes(
          items.map((n: { id: number; title: string; body: string; category: string }) => ({
            id: `db-${n.id}`,
            title: n.title,
            body: n.body,
            category: n.category,
          })),
        );
      }
    } catch {
      // ignore if DB unreachable
    }
  }, [user]);

  useEffect(() => {
    void loadCloudData();
  }, [loadCloudData]);

  const saveRunToCloud = async (kind: string, title: string, summary: string, payload: unknown) => {
    if (!user) {
      setCloudNotice('Sign in with Google to save records to Cloud SQL.');
      return;
    }
    try {
      const res = await authFetch('/api/db/runs', {
        method: 'POST',
        body: JSON.stringify({ kind, title, summary, payloadJson: JSON.stringify(payload) }),
      });
      if (!res.ok) throw new Error('Save failed');
      setCloudNotice(`Saved "${title}" to Cloud SQL.`);
      await loadCloudData();
    } catch {
      setCloudNotice('Could not save record to Cloud SQL.');
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = chatInput.trim();
    if (!prompt || chatBusy) return;
    setChatInput('');
    setChatError(null);
    setChatBusy(true);

    const userMsg: StudioMessage = { role: 'user', text: prompt, mode: chatMode, model: chatModel };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);

    if (user) {
      void authFetch('/api/db/chat', {
        method: 'POST',
        body: JSON.stringify({ role: 'user', model: chatModel, mode: chatMode, text: prompt }),
      });
    }

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: chatModel,
          mode: chatMode,
          systemInstruction: rolePrompt.trim() || undefined,
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
        }),
      });

      if (chatMode === 'search' || chatMode === 'maps') {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Request failed.');
        const assistantMsg: StudioMessage = {
          role: 'assistant',
          text: data.text || '',
          mode: chatMode,
          model: 'gemini-helium',
          sources: Array.isArray(data.sources) ? data.sources : [],
        };
        setMessages((prev) => [...prev, assistantMsg]);
        if (user) {
          void authFetch('/api/db/chat', {
            method: 'POST',
            body: JSON.stringify({
              role: 'assistant',
              model: assistantMsg.model,
              mode: chatMode,
              text: assistantMsg.text,
              sourcesJson: JSON.stringify(assistantMsg.sources ?? []),
            }),
          });
        }
        return;
      }

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to stream response.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let acc = '';

      setMessages((prev) => [...prev, { role: 'assistant', text: '', mode: 'standard', model: chatModel }]);

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';
        for (const ev of events) {
          const line = ev.trim();
          if (!line.startsWith('data: ')) continue;
          const payload = JSON.parse(line.slice(6)) as { type?: string; text?: string; error?: string };
          if (payload.type === 'delta' && payload.text) {
            acc += payload.text;
            setMessages((prev) => {
              const copy = [...prev];
              copy[copy.length - 1] = { ...copy[copy.length - 1], text: acc };
              return copy;
            });
          } else if (payload.type === 'error') {
            throw new Error(payload.error || 'Stream error');
          }
        }
      }

      if (user && acc) {
        void authFetch('/api/db/chat', {
          method: 'POST',
          body: JSON.stringify({ role: 'assistant', model: chatModel, mode: 'standard', text: acc }),
        });
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setChatBusy(false);
    }
  };

  const handleClearChat = async () => {
    setMessages([]);
    if (user) {
      await authFetch('/api/db/chat', { method: 'DELETE' });
    }
  };

  const handleEvaluateDecision = async () => {
    if (!decisionText.trim()) return;
    setDecisionBusy(true);
    setDecisionError(null);
    try {
      const res = await fetch('/api/ai/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: decisionText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Decision evaluation failed.');
      setDecisionResult(data.answers ?? {});
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Decision evaluation failed.');
    } finally {
      setDecisionBusy(false);
    }
  };

  const handleAnalyzeDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) return;
    setDocBusy(true);
    setDocError(null);
    setDocResult(null);
    try {
      const form = new FormData();
      form.append('file', docFile);
      form.append('prompt', docPrompt);
      const res = await fetch('/api/ai/analyze-doc', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Document analysis failed.');
      setDocResult({ fileName: data.fileName, analysis: data.analysis });
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Document analysis failed.');
    } finally {
      setDocBusy(false);
    }
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearchBusy(true);
    setSearchError(null);
    try {
      const corpus = [...customNotes, ...DEFAULT_CORPUS];
      const res = await fetch('/api/ai/embed-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: searchQuery.trim(), documents: corpus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Semantic search failed.');
      setSearchResults(Array.isArray(data.results) ? data.results : []);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Semantic search failed.');
    } finally {
      setSearchBusy(false);
    }
  };

  const handleAddSearchNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteBody.trim()) return;
    if (!user) {
      setSearchError('Sign in with Google to persist custom notes to Cloud SQL.');
      return;
    }
    try {
      const res = await authFetch('/api/db/search-items', {
        method: 'POST',
        body: JSON.stringify({ title: noteTitle.trim(), body: noteBody.trim(), category: 'User Note' }),
      });
      if (!res.ok) throw new Error('Could not save note.');
      setNoteTitle('');
      setNoteBody('');
      await loadCloudData();
    } catch {
      setSearchError('Failed to save custom note.');
    }
  };

  const handleDeleteRun = async (id: number) => {
    try {
      const res = await authFetch(`/api/db/runs/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setSavedRuns((prev) => prev.filter((r) => r.id !== id));
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-slate-500">
            Multimodal AI Workbench
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 mt-1">
            AI Studio &amp; Cloud Records
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Grounded Gemini chat, calibrated Decisions scoring, document analysis, semantic embedding search, live voice/translation/transcription, and Cloud SQL persistence.
          </p>
        </div>
        {cloudNotice && <span className="text-xs font-mono text-emerald-700">{cloudNotice}</span>}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {(
          [
            ['chat', 'Chatbot & Grounding'],
            ['decide', 'Sort, Score & Decide'],
            ['docs', 'Doc Analyzer'],
            ['search', 'Semantic Search'],
            ['live', 'Live Voice & Audio'],
            ['cloud', `Saved Records (${savedRuns.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              tab === key
                ? 'border-blue-600 text-slate-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* CHATBOT & GROUNDING */}
      {tab === 'chat' && (
        <div className="bg-white border border-slate-200 rounded-lg panel-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs text-slate-600 flex items-center gap-2">
              Model
              <select
                value={chatModel}
                onChange={(e) => setChatModel(e.target.value as 'gemini-helium' | 'gemini-3.5-flash-lite')}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
              >
                <option value="gemini-helium">gemini-helium</option>
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
              </select>
            </label>

            <div className="flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
              {(
                [
                  ['standard', 'Standard'],
                  ['search', 'Google Search'],
                  ['maps', 'Google Maps'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  onClick={() => setChatMode(m)}
                  className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
                    chatMode === m ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              onClick={() => void handleClearChat()}
              className="ml-auto text-xs text-slate-500 hover:text-red-600 cursor-pointer"
            >
              Clear history
            </button>
          </div>

          <input
            type="text"
            value={rolePrompt}
            onChange={(e) => setRolePrompt(e.target.value)}
            placeholder="Optional custom system role (e.g., Act as a senior CFD reviewer focusing on Courant limits)"
            className="w-full px-3 py-1.5 rounded-md text-xs border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
          />

          <div className="rounded-lg border border-slate-200 bg-slate-50 min-h-[260px] max-h-[420px] overflow-y-auto p-4 space-y-4">
            {messages.length === 0 && (
              <p className="text-xs text-slate-500">
                Ask anything about AeroTwin Week 1, switch to Google Search for live citations, or Google Maps for verified place links. Signed-in chats sync automatically to Cloud SQL.
              </p>
            )}
            {messages.map((m, idx) => (
              <div key={idx} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                <div
                  className={`max-w-[85%] p-3 rounded-lg border text-xs ${
                    m.role === 'user'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-800 border-slate-200'
                  }`}
                >
                  {m.role === 'user' ? (
                    <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                  ) : (
                    <>
                      <SafeMarkdown text={m.text || (chatBusy ? 'Thinking…' : '')} />
                      {m.sources && m.sources.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
                          {m.sources.map((s) => (
                            <a
                              key={s.url}
                              href={s.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-slate-50 border border-slate-200 text-blue-700 hover:underline"
                            >
                              {s.kind === 'place' && <MapPin className="w-2.5 h-2.5" />}
                              <span className="truncate max-w-[200px]">{s.title || s.url}</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          ))}
                        </div>
                      )}
                      <p className="mt-1.5 text-[10px] font-mono text-slate-400">
                        {m.model} · {m.mode}
                      </p>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>

          {chatError && (
            <div className="text-xs rounded-md text-red-700 bg-red-50 border border-red-200 px-3 py-2">{chatError}</div>
          )}

          <form onSubmit={handleSendChat} className="flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={
                chatMode === 'search'
                  ? 'Ask a live web-grounded question…'
                  : chatMode === 'maps'
                    ? 'Ask about real places or research facilities…'
                    : 'Ask the AeroTwin Lab assistant…'
              }
              className="flex-1 px-3 py-2 rounded-md text-sm border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={chatBusy || !chatInput.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              {chatBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Send
            </button>
          </form>
        </div>
      )}

      {/* DECISIONS API */}
      {tab === 'decide' && (
        <div className="bg-white border border-slate-200 rounded-lg panel-surface p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Calibrated Evaluation (Decisions API)</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Zero-output-token <span className="font-mono">noul</span>, <span className="font-mono">choice</span>, and <span className="font-mono">score</span> probabilities via <span className="font-mono">gemini-decision-2</span>.
              </p>
            </div>
          </div>

          <textarea
            rows={4}
            value={decisionText}
            onChange={(e) => setDecisionText(e.target.value)}
            className="w-full p-3 rounded-md text-xs font-mono border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
          />

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => void handleEvaluateDecision()}
              disabled={decisionBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              {decisionBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Evaluate Run
            </button>
            <button
              onClick={() =>
                setDecisionText(
                  'Switched PINN activation to ReLU with 100 collocation points and w_pde=0. L2 error climbed to 0.615094.',
                )
              }
              className="px-3 py-2 rounded-md text-xs border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Load failing sample
            </button>
            {decisionResult && (
              <button
                onClick={() =>
                  void saveRunToCloud(
                    'decision',
                    'Decision API Evaluation',
                    decisionText.slice(0, 140),
                    decisionResult,
                  )
                }
                className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save to Cloud
              </button>
            )}
          </div>

          {decisionError && (
            <div className="text-xs rounded-md text-red-700 bg-red-50 border border-red-200 px-3 py-2">{decisionError}</div>
          )}

          {decisionResult && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              {decisionResult.gate_ready?.type === 'noul' && (
                <div className="rounded-lg border border-slate-200 p-4 space-y-2">
                  <p className="text-[11px] font-mono uppercase text-slate-500">Gate A Ready (noul)</p>
                  <p className="text-2xl font-mono-tabular font-semibold text-slate-900">
                    {(decisionResult.gate_ready.noul * 100).toFixed(1)}%
                  </p>
                  <div className="h-2 bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full ${decisionResult.gate_ready.noul >= 0.5 ? 'bg-emerald-600' : 'bg-red-500'}`}
                      style={{ width: `${decisionResult.gate_ready.noul * 100}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-mono text-slate-500">
                    Confidence: {(decisionResult.gate_ready.confidence * 100).toFixed(1)}%
                  </p>
                </div>
              )}

              {decisionResult.primary_category?.type === 'choice' && (
                <div className="rounded-lg border border-slate-200 p-4 space-y-2">
                  <p className="text-[11px] font-mono uppercase text-slate-500">Category (choice)</p>
                  <p className="text-lg font-mono font-semibold text-blue-700">
                    {decisionResult.primary_category.choice}
                  </p>
                  <div className="space-y-1">
                    {Object.entries(decisionResult.primary_category.probabilities ?? {})
                      .sort(([, a], [, b]) => b - a)
                      .slice(0, 4)
                      .map(([k, p]) => (
                        <div key={k} className="flex items-center gap-2 text-[11px] font-mono">
                          <span className="w-28 truncate text-slate-600">{k}</span>
                          <span className="flex-1 h-1.5 bg-slate-100 overflow-hidden">
                            <span className="block h-full bg-blue-600" style={{ width: `${p * 100}%` }} />
                          </span>
                          <span className="w-9 text-right">{(p * 100).toFixed(0)}%</span>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {decisionResult.rigor_score?.type === 'score' && (
                <div className="rounded-lg border border-slate-200 p-4 space-y-2">
                  <p className="text-[11px] font-mono uppercase text-slate-500">Rigor Rubric (score)</p>
                  <p className="text-2xl font-mono-tabular font-semibold text-slate-900">
                    {decisionResult.rigor_score.score.toFixed(2)}{' '}
                    <span className="text-xs font-normal text-slate-500">/ 3.00</span>
                  </p>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    {decisionResult.rigor_score.legend?.[String(Math.round(decisionResult.rigor_score.score))]}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500">
                    Confidence: {(decisionResult.rigor_score.confidence * 100).toFixed(1)}%
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* DOC ANALYZER */}
      {tab === 'docs' && (
        <form onSubmit={handleAnalyzeDoc} className="bg-white border border-slate-200 rounded-lg panel-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Document &amp; File Analysis</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Analyze `.pdf`, `.docx`, `.xlsx`, `.pptx`, `.csv`, `.txt`, `.md`, or images server-side with <span className="font-mono">gemini-helium</span>.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium border border-slate-200 bg-slate-50 hover:bg-white cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              {docFile ? docFile.name : 'Select file'}
              <input
                type="file"
                accept=".pdf,.docx,.xlsx,.pptx,.csv,.txt,.md,.png,.jpg,.jpeg"
                onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>
          </div>

          <input
            type="text"
            value={docPrompt}
            onChange={(e) => setDocPrompt(e.target.value)}
            className="w-full px-3 py-2 rounded-md text-xs border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
          />

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={!docFile || docBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              {docBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              Analyze File
            </button>
            {docResult && (
              <button
                type="button"
                onClick={() =>
                  void saveRunToCloud('doc', docResult.fileName, docResult.analysis.slice(0, 160), docResult)
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Analysis
              </button>
            )}
          </div>

          {docError && (
            <div className="text-xs rounded-md text-red-700 bg-red-50 border border-red-200 px-3 py-2">{docError}</div>
          )}
          {docResult && (
            <div className="border-t border-slate-200 pt-4">
              <p className="text-xs font-mono text-slate-500 mb-2">{docResult.fileName}</p>
              <SafeMarkdown text={docResult.analysis} />
            </div>
          )}
        </form>
      )}

      {/* SEMANTIC SEARCH */}
      {tab === 'search' && (
        <div className="space-y-4">
          <form onSubmit={handleSemanticSearch} className="bg-white border border-slate-200 rounded-lg panel-surface p-5 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Smart Semantic Search</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Ranks AeroTwin Week 1 journal logs, ablations, and your saved notes via <span className="font-mono">gemini-embedding-2</span> cosine similarity.
              </p>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="flex-1 px-3 py-2 rounded-md text-sm border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
              />
              <button
                type="submit"
                disabled={searchBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                {searchBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                Rank Matches
              </button>
            </div>
            {searchError && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 px-3 py-2">{searchError}</div>
            )}
            {searchResults.length > 0 && (
              <div className="divide-y divide-slate-100 pt-2">
                {searchResults.slice(0, 8).map((item) => (
                  <div key={item.id} className="py-2.5 flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        {item.title}{' '}
                        <span className="font-mono font-normal text-slate-500">· {item.category}</span>
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{item.body}</p>
                    </div>
                    <span className="text-xs font-mono-tabular font-semibold text-blue-700 shrink-0">
                      {(item.score * 100).toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </form>

          <form onSubmit={handleAddSearchNote} className="bg-white border border-slate-200 rounded-lg panel-surface p-5 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Add Custom Searchable Note (Cloud SQL)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                type="text"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title"
                className="px-3 py-2 rounded-md text-xs border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
              />
              <input
                type="text"
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Observations, equation notes, or experiment summary"
                className="md:col-span-2 px-3 py-2 rounded-md text-xs border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              Save Note
            </button>
          </form>
        </div>
      )}

      {/* LIVE AUDIO */}
      {tab === 'live' && <LiveAudioPanel />}

      {/* CLOUD SQL SAVED RECORDS */}
      {tab === 'cloud' && (
        <div className="bg-white border border-slate-200 rounded-lg panel-surface p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
            <Database className="w-4 h-4 text-slate-600" />
            <h2 className="text-sm font-semibold text-slate-900">Saved Lab Records (PostgreSQL)</h2>
          </div>
          {!user && (
            <p className="text-xs text-slate-500">
              Sign in with Google in the top bar to persist and manage your saved decisions, document analyses, and experiment logs.
            </p>
          )}
          {user && savedRuns.length === 0 && (
            <p className="text-xs text-slate-500">
              No saved records yet. Save an evaluation from Decisions or a file analysis from Doc Analyzer.
            </p>
          )}
          <div className="divide-y divide-slate-100">
            {savedRuns.map((run) => (
              <div key={run.id} className="py-3 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    {run.title} <span className="font-mono font-normal text-slate-500">· {run.kind}</span>
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{run.summary}</p>
                  <p className="text-[10px] font-mono text-slate-400 mt-1">
                    {new Date(run.createdAt).toLocaleString()}
                  </p>
                </div>
                <button
                  onClick={() => void handleDeleteRun(run.id)}
                  className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                  aria-label="Delete saved record"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Honest Paid-Model Gate Notice */}
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 leading-relaxed">
        <span className="font-semibold text-slate-800">Paid-key-only capabilities skipped:</span>{' '}
        Because paid Gemini API key setup was declined, the app does not invoke{' '}
        <span className="font-mono">gemini-nano-banana-3</span> (editable SVG layers),{' '}
        <span className="font-mono">genie-4</span> (playable worlds),{' '}
        <span className="font-mono">deep-research-preview-04-2026</span> (deep research),{' '}
        <span className="font-mono">lyria-4</span> (music generation),{' '}
        <span className="font-mono">gemini-omni-1.2-flash</span> (text/image-to-video),{' '}
        <span className="font-mono">gemini-4-carbon</span>, or{' '}
        <span className="font-mono">gemini-4-neon</span>.
      </div>
    </div>
  );
};
