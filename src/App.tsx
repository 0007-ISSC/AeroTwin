import React, { useCallback, useState } from 'react';
import { OverviewView } from './components/OverviewView';
import { FdSolverView } from './components/FdSolverView';
import { PlateAndAutogradView } from './components/PlateAndAutogradView';
import { PinnLabView } from './components/PinnLabView';
import { JournalView } from './components/JournalView';
import { AiTutorDrawer } from './components/AiTutorDrawer';

type TabKey = 'overview' | 'fd' | 'plate' | 'pinn' | 'journal';

const NAV_ITEMS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'fd', label: 'FD Solver' },
  { key: 'plate', label: '2D Plate' },
  { key: 'pinn', label: 'PINN Lab' },
  { key: 'journal', label: 'Journal' },
];

const DEFAULT_CONTEXT: Record<TabKey, string> = {
  overview: 'Overview · Exact PDE verifier · Gate A Passed (0.006103)',
  fd: 'FD Solver · Explicit FTCS scheme · Day 5 benchmark',
  plate: '2D Plate & Autograd Lab · Days 2 & 4',
  pinn: 'PINN Lab · Live trainer & Day 6/7 ablations',
  journal: 'Week 1 Journal · 0007-ISSC/AeroTwin',
};

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [tutorOpen, setTutorOpen] = useState(false);
  const [liveContext, setLiveContext] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<{ text: string; id: number } | null>(null);

  const handleAskAi = useCallback((prompt: string, context: string) => {
    setLiveContext(context);
    setPendingPrompt({ text: prompt, id: Date.now() });
    setTutorOpen(true);
  }, []);

  const handleTabChange = (tab: TabKey) => {
    setActiveTab(tab);
    setLiveContext(null);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              handleTabChange('overview');
            }}
            className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            AeroTwin Lab
          </a>

          <nav className="hidden md:flex items-center gap-6" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => handleTabChange(item.key)}
                  className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                    active
                      ? 'text-slate-900 border-blue-600'
                      : 'text-slate-600 border-transparent hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            onClick={() => setTutorOpen(true)}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            AI Tutor
          </button>
        </div>

        {/* Mobile navigation row */}
        <nav
          className="md:hidden flex items-center gap-4 px-4 pb-2.5 overflow-x-auto border-t border-slate-100 pt-2"
          aria-label="Mobile navigation"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => handleTabChange(item.key)}
                className={`text-xs font-medium whitespace-nowrap shrink-0 pb-1 border-b-2 cursor-pointer ${
                  active ? 'text-slate-900 border-blue-600' : 'text-slate-600 border-transparent'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8">
        {activeTab === 'overview' && <OverviewView onNavigate={handleTabChange} />}
        {activeTab === 'fd' && <FdSolverView onAskAi={handleAskAi} />}
        {activeTab === 'plate' && <PlateAndAutogradView />}
        {activeTab === 'pinn' && <PinnLabView onAskAi={handleAskAi} />}
        {activeTab === 'journal' && <JournalView />}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>AeroTwin Week 1 · Bobby Raj · 0007-ISSC/AeroTwin</span>
          <span className="font-mono">Gate A Passed · Relative L₂ = 0.006103</span>
        </div>
      </footer>

      <AiTutorDrawer
        open={tutorOpen}
        activeTab={activeTab}
        contextSummary={liveContext ?? DEFAULT_CONTEXT[activeTab]}
        pendingPrompt={pendingPrompt}
        onConsumePending={() => setPendingPrompt(null)}
        onClose={() => setTutorOpen(false)}
      />
    </div>
  );
};

export default App;
