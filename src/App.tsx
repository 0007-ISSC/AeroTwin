import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from './lib/firebase';
import { OverviewView } from './components/OverviewView';
import { FdSolverView } from './components/FdSolverView';
import { PlateAndAutogradView } from './components/PlateAndAutogradView';
import { PinnLabView } from './components/PinnLabView';
import { JournalView } from './components/JournalView';
import { AiStudioView } from './components/AiStudioView';
import { Turbine3DView } from './components/Turbine3DView';
import { MapsView } from './components/MapsView';
import { ThermalGameView } from './components/ThermalGameView';
import { AuthButton } from './components/AuthButton';
import { AiTutorDrawer } from './components/AiTutorDrawer';

type TabKey = 'overview' | 'fd' | 'plate' | 'pinn' | 'journal' | 'studio' | 'rig3d' | 'maps' | 'game';
type TutorTabKey = 'overview' | 'fd' | 'plate' | 'pinn' | 'journal';

const NAV_ITEMS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'fd', label: 'FD Solver' },
  { key: 'plate', label: '2D Plate' },
  { key: 'pinn', label: 'PINN Lab' },
  { key: 'journal', label: 'Journal' },
  { key: 'studio', label: 'AI Studio' },
  { key: 'rig3d', label: '3D Rig' },
  { key: 'maps', label: 'Maps' },
  { key: 'game', label: 'Game' },
];

const DEFAULT_CONTEXT: Record<TabKey, string> = {
  overview: 'Overview · Exact PDE verifier · Gate A Passed (0.006103)',
  fd: 'FD Solver · Explicit FTCS scheme · Day 5 benchmark',
  plate: '2D Plate & Autograd Lab · Days 2 & 4',
  pinn: 'PINN Lab · Live trainer & Day 6/7 ablations',
  journal: 'Week 1 Journal · 0007-ISSC/AeroTwin',
  studio: 'AI Studio · Grounded chat, Decisions API, Doc Analyzer, Embeddings, Live Audio',
  rig3d: '3D Turbine Rig · Procedural Three.js thermal rotor assembly',
  maps: 'Global Research Labs · Google Maps Platform & Maps Grounding',
  game: 'Thermal Equilibrium · Interactive 1D heat-equation arcade game',
};

function toTutorTab(tab: TabKey): TutorTabKey {
  if (tab === 'fd' || tab === 'plate' || tab === 'pinn' || tab === 'journal') return tab;
  return 'overview';
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [tutorOpen, setTutorOpen] = useState(false);
  const [liveContext, setLiveContext] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<{ text: string; id: number } | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const handler = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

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
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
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

          <nav className="hidden lg:flex items-center gap-4" aria-label="Primary navigation">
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

          <div className="flex items-center gap-2 shrink-0">
            <AuthButton user={user} />
            <button
              onClick={() => setTutorOpen(true)}
              className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              AI Tutor
            </button>
          </div>
        </div>

        {/* Tablet/Mobile navigation row */}
        <nav
          className="lg:hidden flex items-center gap-4 px-4 pb-2.5 overflow-x-auto border-t border-slate-100 pt-2"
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
        {activeTab === 'studio' && <AiStudioView user={user} />}
        {activeTab === 'rig3d' && <Turbine3DView />}
        {activeTab === 'maps' && <MapsView />}
        {activeTab === 'game' && <ThermalGameView user={user} />}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>AeroTwin Week 1 · Bobby Raj · 0007-ISSC/AeroTwin</span>
          <span className="font-mono">Gate A Passed · Relative L₂ = 0.006103</span>
        </div>
      </footer>

      <AiTutorDrawer
        open={tutorOpen}
        activeTab={toTutorTab(activeTab)}
        contextSummary={liveContext ?? DEFAULT_CONTEXT[activeTab]}
        pendingPrompt={pendingPrompt}
        onConsumePending={() => setPendingPrompt(null)}
        onClose={() => setTutorOpen(false)}
      />
    </div>
  );
};

export default App;
