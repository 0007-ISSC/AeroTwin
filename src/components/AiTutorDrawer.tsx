import React, { useEffect, useRef, useState } from 'react';
import { X, Send, RotateCcw, Square } from 'lucide-react';

export interface TutorMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  error?: boolean;
}

interface AiTutorDrawerProps {
  open: boolean;
  activeTab: 'overview' | 'fd' | 'plate' | 'pinn' | 'journal';
  contextSummary: string;
  pendingPrompt: { text: string; id: number } | null;
  onConsumePending: () => void;
  onClose: () => void;
}

const STARTERS_BY_TAB: Record<AiTutorDrawerProps['activeTab'], string[]> = {
  overview: [
    'Quiz me on one Week 1 Viva question',
    'Walk through the exact PDE residual r = uₜ − αuₓₓ',
    'Compare Day 5 FD accuracy to Day 6 PINN accuracy',
  ],
  fd: [
    'Explain why my current diffusion number r behaves this way',
    'What is the largest Δt allowed for stability at nx = 51?',
    'Why does violating CFL create zig-zag oscillations?',
  ],
  plate: [
    'Explain why ReLU gives zero second derivative',
    'How does 2D plate decay differ from the 1D rod?',
    'Why is autograd more accurate than np.gradient?',
  ],
  pinn: [
    'Why did ReLU score 0.615094 error in Day 7 ablations?',
    'Explain the role of collocation vs IC and BC losses',
    'Why did dropping w_pde = 0 raise error to 0.374838?',
  ],
  journal: [
    'Summarize Bobby Raj’s Week 1 progression in 3 bullets',
    'What should happen next on Day 8 after passing Gate A?',
    'Explain the hardware and PyTorch setup used for Week 1',
  ],
};

function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={`${keyPrefix}-${i}`} className="font-semibold text-slate-900">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={`${keyPrefix}-${i}`}
          className="font-mono text-[12px] bg-slate-100 border border-slate-200 px-1 py-0.5 text-slate-800"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={`${keyPrefix}-${i}`}>{tok}</React.Fragment>;
  });
}

function renderFormattedText(text: string): React.ReactNode {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-2.5 text-[13px] leading-relaxed text-slate-700">
      {blocks.map((block, bIdx) => {
        const lines = block.split('\n').filter((l) => l.trim().length > 0);
        const isList = lines.length > 0 && lines.every((l) => /^\s*([-*]|\d+\.)\s+/.test(l));
        if (isList) {
          return (
            <ul key={bIdx} className="list-disc pl-4 space-y-1">
              {lines.map((l, lIdx) => (
                <li key={lIdx}>{renderInline(l.replace(/^\s*([-*]|\d+\.)\s+/, ''), `${bIdx}-${lIdx}`)}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={bIdx} className="whitespace-pre-wrap">
            {lines.map((l, lIdx) => (
              <React.Fragment key={lIdx}>
                {lIdx > 0 && <br />}
                {renderInline(l, `${bIdx}-${lIdx}`)}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

export const AiTutorDrawer: React.FC<AiTutorDrawerProps> = ({
  open,
  activeTab,
  contextSummary,
  pendingPrompt,
  onConsumePending,
  onClose,
}) => {
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<TutorMessage[]>([]);

  useEffect(() => {
    messagesRef.current = messages;
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const stopStream = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  };

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isStreaming) return;

    const userMsg: TutorMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const assistantId = `a-${Date.now() + 1}`;
    const placeholder: TutorMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
    };

    const historyForApi = [...messagesRef.current.filter((m) => !m.error), userMsg].map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg, placeholder]);
    setInput('');
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: historyForApi,
          context: contextSummary,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let errText = `Request failed (${response.status}).`;
        try {
          const data = (await response.json()) as { error?: string };
          if (data?.error) errText = data.error;
        } catch {
          // keep fallback status text
        }
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, text: errText, error: true } : m)),
        );
        return;
      }

      if (!response.body) {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, text: 'Empty response stream received.', error: true } : m)),
        );
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';

        for (const chunk of parts) {
          const line = chunk.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const evt = JSON.parse(jsonStr) as { type: string; text?: string; error?: string };
            if (evt.type === 'delta' && evt.text) {
              accumulated += evt.text;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, text: accumulated } : m)),
              );
            } else if (evt.type === 'error') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, text: evt.error || 'Error generating response.', error: true }
                    : m,
                ),
              );
            }
          } catch {
            // ignore malformed SSE chunk
          }
        }
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, text: (err as Error)?.message || 'Network error reaching the AI Tutor server.', error: true }
            : m,
        ),
      );
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  useEffect(() => {
    if (open && pendingPrompt) {
      const promptText = pendingPrompt.text;
      onConsumePending();
      void sendMessage(promptText);
    }
  }, [open, pendingPrompt]);

  if (!open) return null;

  const starters = STARTERS_BY_TAB[activeTab];

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label="AI Tutor">
      <div className="fixed inset-0 bg-slate-900/25" onClick={onClose} aria-hidden="true" />

      <aside className="relative z-50 w-full max-w-[440px] h-full bg-white border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">AI Tutor</h2>
            <p className="text-[11px] font-mono text-slate-500 mt-0.5 truncate max-w-[300px]">
              {contextSummary}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                onClick={() => {
                  stopStream();
                  setMessages([]);
                }}
                className="p-2 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Clear conversation"
                title="Clear conversation"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Close AI Tutor"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Ask questions about the 1D heat equation, CFL stability, finite-difference accuracy, PyTorch autograd,
                or the Day 6 and Day 7 PINN ablation logs. Answers use the exact numbers from this workbench.
              </p>
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <p className="text-[11px] font-medium text-slate-500">Suggested Prompts</p>
                {starters.map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => void sendMessage(prompt)}
                    className="w-full text-left px-3 py-2.5 rounded-md text-xs text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={
                  msg.role === 'user'
                    ? 'bg-slate-100 border border-slate-200 rounded-md px-3.5 py-2.5 ml-6'
                    : msg.error
                      ? 'bg-amber-50 border border-amber-200 rounded-md px-3.5 py-2.5 text-xs text-amber-900'
                      : 'border-b border-slate-100 pb-3.5'
                }
              >
                <div className="text-[10px] font-mono text-slate-500 mb-1">
                  {msg.role === 'user' ? 'You' : msg.error ? 'Error' : 'AI Tutor'}
                </div>
                {msg.role === 'user' ? (
                  <p className="text-[13px] text-slate-900 leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                ) : msg.error ? (
                  <p className="text-xs text-amber-900 leading-relaxed">{msg.text}</p>
                ) : msg.text ? (
                  renderFormattedText(msg.text)
                ) : (
                  <p className="text-xs font-mono text-slate-400">Thinking...</p>
                )}
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="p-4 border-t border-slate-200 bg-slate-50"
        >
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(input);
                }
              }}
              placeholder="Ask about heat diffusion, CFL, or PINNs..."
              aria-label="Message AI Tutor"
              className="flex-1 resize-none px-3 py-2 rounded-md text-xs bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={stopStream}
                className="px-3 py-2.5 rounded-md text-xs font-medium text-white bg-slate-800 hover:bg-slate-900 transition-colors cursor-pointer shrink-0"
                aria-label="Stop generating"
              >
                <Square className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="px-3 py-2.5 rounded-md text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>
      </aside>
    </div>
  );
};
