import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Cpu,
  Grid,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Moon,
  Sun,
  Thermometer,
  X,
} from 'lucide-react';
import { OverviewView } from './components/OverviewView';
import { FdSolverView } from './components/FdSolverView';
import { PlateAndAutogradView } from './components/PlateAndAutogradView';
import { PinnLabView } from './components/PinnLabView';
import { BladeDigitalTwinView } from './components/BladeDigitalTwinView';
import { JournalView } from './components/JournalView';
import { AiTutorDrawer } from './components/AiTutorDrawer';

export type TabKey = 'overview' | 'fd' | 'plate' | 'pinn' | 'blade' | 'journal';
type TutorTabKey = 'overview' | 'fd' | 'plate' | 'pinn' | 'journal';

interface NavEntry {
  key: TabKey;
  label: string;
  group: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
}

const NAV_GROUPS: { title: string; items: NavEntry[] }[] = [
  {
    title: 'Workspace',
    items: [
      { key: 'overview', label: 'Overview', group: 'Workspace', icon: LayoutDashboard },
      { key: 'journal', label: 'Journal', group: 'Workspace', icon: BookOpen },
    ],
  },
  {
    title: 'Physics & Digital Twin',
    items: [
      { key: 'blade', label: 'Blade Heatmap', group: 'Physics & Digital Twin', icon: Thermometer },
      { key: 'pinn', label: 'PINN Lab', group: 'Physics & Digital Twin', icon: Cpu },
      { key: 'fd', label: 'FD Solver', group: 'Physics & Digital Twin', icon: Activity },
      { key: 'plate', label: '2D Plate', group: 'Physics & Digital Twin', icon: Grid },
    ],
  },
];

const ALL_NAV_ITEMS: NavEntry[] = NAV_GROUPS.flatMap((g) => g.items);

const DEFAULT_CONTEXT: Record<TabKey, string> = {
  overview: 'Overview · Weeks 1–2 AeroTwin Thermal Digital Twin · Gate A Passed',
  blade: 'Blade Heatmap · Real 3D Cambered Turbine Blade PINN · Alloy Safe Limits & Physics Audit',
  fd: 'FD Solver · Explicit FTCS scheme · Day 5 benchmark',
  plate: '2D Plate & Autograd Lab · Days 2, 4, 9 & 10',
  pinn: 'PINN Lab · Live trainer, DeepXDE comparison & Day 6/7 ablations',
  journal: 'Weeks 1–2 Engineering Journal · 0007-ISSC/AeroTwin',
};

function toTutorTab(tab: TabKey): TutorTabKey {
  if (tab === 'fd' || tab === 'plate' || tab === 'pinn' || tab === 'journal') return tab;
  return 'overview';
}

const AeroTwinMark: React.FC = () => (
  <svg
    width="28"
    height="28"
    viewBox="0 0 28 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className="shrink-0"
  >
    <rect width="28" height="28" rx="6" className="fill-slate-900 dark:fill-blue-600" />
    <path
      d="M5.5 18.5C8.5 18.5 9.5 9.5 14 9.5C18.5 9.5 19.5 18.5 22.5 18.5"
      stroke="#60a5fa"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
    <path
      d="M6.5 18.5H21.5"
      stroke="#ffffff"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeOpacity="0.9"
    />
    <circle cx="14" cy="9.5" r="2" fill="#f59e0b" />
  </svg>
);

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tutorOpen, setTutorOpen] = useState(false);
  const [liveContext, setLiveContext] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<{ text: string; id: number } | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('aerotwin-theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('aerotwin-theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [darkMode]);

  const handleAskAi = useCallback((prompt: string, context: string) => {
    setLiveContext(context);
    setPendingPrompt({ text: prompt, id: Date.now() });
    setTutorOpen(true);
  }, []);

  const handleTabChange = (tab: TabKey) => {
    setActiveTab(tab);
    setLiveContext(null);
    setMobileMenuOpen(false);
  };

  const activeNav = ALL_NAV_ITEMS.find((i) => i.key === activeTab) ?? ALL_NAV_ITEMS[0];

  const renderSidebarContent = (showClose: boolean) => (
    <div className="flex flex-col h-full">
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 shrink-0">
        <a
          href="#overview"
          onClick={(e) => {
            e.preventDefault();
            handleTabChange('overview');
          }}
          className="flex items-center gap-2.5 min-w-0"
        >
          <AeroTwinMark />
          <div className="min-w-0 leading-tight">
            <div className="text-sm font-semibold tracking-tight text-slate-900 truncate">
              AeroTwin Lab
            </div>
            <div className="text-[11px] text-slate-500 truncate">Thermal Digital Twin</div>
          </div>
        </a>
        {showClose && (
          <button
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Primary navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
              {group.title}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => handleTabChange(item.key)}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-[13px] font-medium rounded-md transition-colors duration-150 cursor-pointer text-left ${
                      active
                        ? 'bg-blue-50 text-blue-700'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`}
                      strokeWidth={active ? 2 : 1.75}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="px-4 py-3.5 border-t border-slate-200 text-[11px] text-slate-500 shrink-0">
        <div className="font-mono text-slate-600 truncate">0007-ISSC/AeroTwin</div>
        <div className="mt-0.5 truncate">Weeks 1–2 · Bobby Raj</div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <aside className="hidden lg:block w-60 shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        {renderSidebarContent(false)}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Navigation">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full bg-white border-r border-slate-200">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-14 bg-white/90 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 truncate">{activeNav.group}</span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-md text-slate-600 border border-slate-200 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer shrink-0"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={() => setTutorOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">AI Tutor</span>
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1260px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
          {activeTab === 'overview' && <OverviewView onNavigate={handleTabChange} />}
          {activeTab === 'blade' && <BladeDigitalTwinView />}
          {activeTab === 'fd' && <FdSolverView onAskAi={handleAskAi} />}
          {activeTab === 'plate' && <PlateAndAutogradView />}
          {activeTab === 'pinn' && <PinnLabView onAskAi={handleAskAi} />}
          {activeTab === 'journal' && <JournalView />}
        </main>

        <footer className="border-t border-slate-200 px-4 sm:px-6 lg:px-8 py-4 mt-8">
          <div className="max-w-[1260px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>AeroTwin Lab · Weeks 1–2 Turbine Blade Heat-Conduction PINN Workbench</span>
            <span className="font-mono-tabular">1D L₂ = 0.006103 · 2D vs FD = 0.008768</span>
          </div>
        </footer>
      </div>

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
