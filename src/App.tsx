import React, { useState } from 'react';
import { OverviewView } from './components/OverviewView';
import { FdSolverView } from './components/FdSolverView';
import { PlateAndAutogradView } from './components/PlateAndAutogradView';
import { PinnLabView } from './components/PinnLabView';
import { JournalView } from './components/JournalView';

type TabKey = 'overview' | 'fd' | 'plate' | 'pinn' | 'journal';

const NAV_ITEMS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'fd', label: 'FD Solver' },
  { key: 'plate', label: '2D Plate' },
  { key: 'pinn', label: 'PINN Lab' },
  { key: 'journal', label: 'Journal' },
];

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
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
                  onClick={() => setActiveTab(item.key)}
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
            onClick={() => setActiveTab(activeTab === 'pinn' ? 'fd' : 'pinn')}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {activeTab === 'pinn' ? 'FD Solver' : 'Open PINN Lab'}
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
                onClick={() => setActiveTab(item.key)}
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
        {activeTab === 'overview' && <OverviewView onNavigate={setActiveTab} />}
        {activeTab === 'fd' && <FdSolverView />}
        {activeTab === 'plate' && <PlateAndAutogradView />}
        {activeTab === 'pinn' && <PinnLabView />}
        {activeTab === 'journal' && <JournalView />}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>AeroTwin Week 1 · Bobby Raj · 0007-ISSC/AeroTwin</span>
          <span className="font-mono">Gate A Passed · Relative L₂ = 0.006103</span>
        </div>
      </footer>
    </div>
  );
};

export default App;
