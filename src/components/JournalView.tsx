import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { JOURNAL_ENTRIES, REPO_META, WEEK1_WRITEUP, WEEK2_WRITEUP } from '../data/repoData';

export const JournalView: React.FC = () => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return JOURNAL_ENTRIES;
    return JOURNAL_ENTRIES.filter(
      (e) =>
        e.title.toLowerCase().includes(q) ||
        e.summary.toLowerCase().includes(q) ||
        e.files.some((f) => f.toLowerCase().includes(q)) ||
        e.keyMetric.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-mono text-slate-500">
            {REPO_META.repo} · Branch {REPO_META.branch} · learning-journal.md
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 mt-1">
            Weeks 1–2 Engineering Journal &amp; Environment Record
          </h1>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter days, files, metrics..."
            aria-label="Filter journal entries"
            className="w-full pl-8 pr-3 py-2 text-xs rounded-md bg-white border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {/* Timeline */}
      <section className="space-y-3.5">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg panel-surface p-8 text-center text-sm text-slate-500">
            No journal entries match “{query}”.
          </div>
        ) : (
          filtered.map((entry) => (
            <article key={entry.day} className="bg-white border border-slate-200 rounded-lg panel-surface p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
                <div>
                  <span className="text-xs font-mono text-slate-500">
                    Day {entry.day} · {entry.date}
                  </span>
                  <h2 className="text-base font-semibold text-slate-900 mt-0.5">{entry.title}</h2>
                </div>
                <span className="text-xs font-mono font-medium text-blue-700">{entry.keyMetric}</span>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed max-w-4xl">{entry.summary}</p>
              <p className="text-xs font-mono text-slate-500 mt-3">
                Source artifacts: {entry.files.join(' · ')}
              </p>
            </article>
          ))
        )}
      </section>

      {/* Write-up & Migration Summary */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg panel-surface p-6">
          <h2 className="text-base font-semibold text-slate-900 pb-3 mb-3 border-b border-slate-100">
            Weeks 1–2 Summary (week1_summary.md + Week 2)
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">{WEEK1_WRITEUP}</p>
          <p className="text-sm text-slate-600 leading-relaxed mt-3">{WEEK2_WRITEUP}</p>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg panel-surface p-6">
          <h2 className="text-base font-semibold text-slate-900 pb-3 mb-3 border-b border-slate-100">
            Environment &amp; Browser Migration Scope
          </h2>
          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Original Stack</dt>
              <dd className="font-mono text-slate-900">Python 3.11 + Jupyter + CUDA</dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">GPU Reported</dt>
              <dd className="font-mono text-slate-900">RTX 2050 (4.00 GB)</dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Web Runtime</dt>
              <dd className="font-mono text-slate-900">React 19 + Vite + TypeScript</dd>
            </div>
            <div className="pt-1 text-slate-600 leading-relaxed">
              Ported to browser: exact 1D PDE verifier, explicit FTCS FD solver, 2D plate heatmap, numerical gradient
              benchmark, live analytical 1D PINN trainer, logged Day 6/7 data, viva Q&amp;A, journal, and original
              Matplotlib PNG figures. Excluded from web runtime: CUDA PyTorch/DeepXDE GPU training and Jupyter kernel
              execution.
            </div>
          </dl>
        </div>
      </section>
    </div>
  );
};
