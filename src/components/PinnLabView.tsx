import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square, RotateCcw } from 'lucide-react';
import { DAY6_TRAINING_LOGS, DAY7_ABLATIONS, REPO_META } from '../data/repoData';
import { ActivationKind, MiniHeatPinn, PinnLossPoint, PinnSnapshot } from '../math/miniPinn';

interface PinnLabViewProps {
  onAskAi?: (prompt: string, context: string) => void;
}

export const PinnLabView: React.FC<PinnLabViewProps> = ({ onAskAi }) => {
  const [subTab, setSubTab] = useState<'trainer' | 'ablations' | 'original'>('trainer');
  const [selectedAblationId, setSelectedAblationId] = useState<number>(1);

  // Live browser-side PINN config
  const [activation, setActivation] = useState<ActivationKind>('tanh');
  const [wPde, setWPde] = useState<number>(1.0);
  const [nCol, setNCol] = useState<number>(250);
  const [targetEpochs, setTargetEpochs] = useState<number>(600);

  const [isTraining, setIsTraining] = useState(false);
  const [lossHistory, setLossHistory] = useState<PinnLossPoint[]>([]);
  const [snapshot, setSnapshot] = useState<PinnSnapshot | null>(null);

  const rafRef = useRef<number | null>(null);
  const pinnRef = useRef<MiniHeatPinn | null>(null);
  const epochRef = useRef<number>(0);

  const stopTraining = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setIsTraining(false);
  };

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const startTraining = (override?: { activation?: ActivationKind; wPde?: number; nCol?: number; epochs?: number }) => {
    stopTraining();
    const cfg = {
      activation: override?.activation ?? activation,
      wPde: override?.wPde ?? wPde,
      nCol: override?.nCol ?? nCol,
      epochs: override?.epochs ?? targetEpochs,
      hiddenUnits: 20,
      alpha: 0.05,
      tMax: 2.0,
      lr: 0.025,
      seed: 42,
    };
    if (override?.activation) setActivation(override.activation);
    if (override?.wPde !== undefined) setWPde(override.wPde);
    if (override?.nCol !== undefined) setNCol(override.nCol);
    if (override?.epochs !== undefined) setTargetEpochs(override.epochs);

    const model = new MiniHeatPinn(cfg);
    pinnRef.current = model;
    epochRef.current = 0;
    const localHistory: PinnLossPoint[] = [];
    setLossHistory([]);
    setSnapshot(null);
    setIsTraining(true);

    const batchSize = 15;
    const tick = () => {
      const m = pinnRef.current;
      if (!m) return;
      let last: PinnLossPoint | null = null;
      for (let i = 0; i < batchSize && epochRef.current < cfg.epochs; i++) {
        last = m.stepEpoch();
        epochRef.current += 1;
        if (epochRef.current === 1 || epochRef.current % 10 === 0 || epochRef.current === cfg.epochs) {
          localHistory.push(last);
        }
      }
      if (last) {
        setLossHistory([...localHistory]);
        setSnapshot(m.evaluate(last));
      }
      if (epochRef.current < cfg.epochs) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
        setIsTraining(false);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  };

  // Day 6 exact training convergence log chart
  const day6Chart = useMemo(() => {
    const w = 620;
    const h = 230;
    const padL = 58;
    const padR = 18;
    const padT = 16;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const minLog = -6;
    const maxLog = 1;

    const xPx = (ep: number) => padL + (ep / 3000) * plotW;
    const yPx = (val: number) => {
      const lg = Math.max(minLog, Math.min(maxLog, Math.log10(Math.max(val, 1e-7))));
      return padT + ((maxLog - lg) / (maxLog - minLog)) * plotH;
    };

    const mk = (key: 'total' | 'pde' | 'ic' | 'bc') =>
      DAY6_TRAINING_LOGS.map((pt, i) => `${i === 0 ? 'M' : 'L'}${xPx(pt.epoch).toFixed(2)},${yPx(pt[key]).toFixed(2)}`).join(' ');

    return {
      w,
      h,
      padL,
      padR,
      padT,
      padB,
      plotW,
      xPx,
      yPx,
      total: mk('total'),
      pde: mk('pde'),
      ic: mk('ic'),
      bc: mk('bc'),
      yTicks: [1, 0.01, 1e-4, 1e-6],
    };
  }, []);

  // Live loss curve SVG
  const liveLossChart = useMemo(() => {
    const w = 480;
    const h = 210;
    const padL = 54;
    const padR = 16;
    const padT = 14;
    const padB = 30;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxEp = Math.max(targetEpochs, lossHistory[lossHistory.length - 1]?.epoch ?? 100);
    const minLog = -5;
    const maxLog = 1.5;

    const xPx = (ep: number) => padL + (ep / maxEp) * plotW;
    const yPx = (val: number) => {
      const lg = Math.max(minLog, Math.min(maxLog, Math.log10(Math.max(val, 1e-6))));
      return padT + ((maxLog - lg) / (maxLog - minLog)) * plotH;
    };

    const mk = (key: 'total' | 'pde' | 'ic' | 'bc') =>
      lossHistory
        .map((pt, i) => `${i === 0 ? 'M' : 'L'}${xPx(pt.epoch).toFixed(2)},${yPx(Math.max(pt[key], 1e-6)).toFixed(2)}`)
        .join(' ');

    return {
      w,
      h,
      padL,
      padR,
      padT,
      padB,
      xPx,
      yPx,
      total: mk('total'),
      pde: mk('pde'),
      ic: mk('ic'),
      bc: mk('bc'),
      yTicks: [10, 0.1, 1e-3, 1e-5],
    };
  }, [lossHistory, targetEpochs]);

  // Live t=1.0s curve SVG
  const livePredChart = useMemo(() => {
    const w = 480;
    const h = 210;
    const padL = 46;
    const padR = 16;
    const padT = 14;
    const padB = 30;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const yMin = -0.1;
    const yMax = 1.05;
    const xPx = (x: number) => padL + x * plotW;
    const yPx = (y: number) => padT + ((yMax - Math.max(yMin, Math.min(yMax, y))) / (yMax - yMin)) * plotH;

    let exactPath = '';
    let predPath = '';
    if (snapshot) {
      exactPath = snapshot.xGrid
        .map((x, i) => `${i === 0 ? 'M' : 'L'}${xPx(x).toFixed(2)},${yPx(snapshot.exactAtT1[i]).toFixed(2)}`)
        .join(' ');
      predPath = snapshot.xGrid
        .map((x, i) => `${i === 0 ? 'M' : 'L'}${xPx(x).toFixed(2)},${yPx(snapshot.predAtT1[i]).toFixed(2)}`)
        .join(' ');
    }

    return { w, h, padL, padR, padT, padB, xPx, yPx, exactPath, predPath };
  }, [snapshot]);

  const selectedAblation = DAY7_ABLATIONS.find((a) => a.id === selectedAblationId) ?? DAY7_ABLATIONS[0];
  const maxBarErr = 0.65;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-mono text-slate-500">Days 6 &amp; 7 · pinn_1d.ipynb &amp; day7_experiments.py</p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 mt-1">
            1D Heat PINN Lab &amp; Controlled Ablations
          </h1>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          <button
            onClick={() => setSubTab('trainer')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'trainer' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Live Browser PINN
          </button>
          <button
            onClick={() => setSubTab('ablations')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'ablations' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Day 6 &amp; 7 Logs
          </button>
          <button
            onClick={() => setSubTab('original')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'original' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Original Repo Figure
          </button>
        </div>
      </div>

      {subTab === 'original' && (
        <div className="bg-white border border-slate-200 rounded-lg panel-surface p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">
              PyTorch CUDA / Matplotlib Output (day7_ablations.png)
            </h2>
            <span className="text-xs font-mono text-slate-500">2,500 Adam epochs · RTX 2050</span>
          </div>
          <img
            src="/figures/day7_ablations.png"
            alt="Original Day 7 ablation comparison bar chart and t = 1.0s curve predictions"
            className="w-full h-auto rounded-md border border-slate-200"
            referrerPolicy="no-referrer"
          />
          <p className="text-xs text-slate-600 mt-4 leading-relaxed">
            Directly generated from day7_experiments.py in 0007-ISSC/AeroTwin. Only the Tanh PINN variants with
            sufficient collocation density (1,000, 2,000, and 5,000 points) clear the 0.01 Gate A dashed line.
          </p>
        </div>
      )}

      {subTab === 'trainer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Controls */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-lg panel-surface p-5 space-y-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Browser-Side PINN Trainer</h2>
              <p className="text-xs text-slate-500 mt-1">
                Trains a 2 → 20 → 1 MLP with exact closed-form 2nd derivatives and Adam. Zero interior temperature labels.
              </p>
            </div>

            <div className="space-y-4 pt-3 border-t border-slate-100">
              <div>
                <span className="text-xs font-medium text-slate-700 block mb-2">Activation Function</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setActivation('tanh')}
                    disabled={isTraining}
                    className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer disabled:opacity-60 ${
                      activation === 'tanh'
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Tanh (smooth)
                  </button>
                  <button
                    onClick={() => setActivation('relu')}
                    disabled={isTraining}
                    className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer disabled:opacity-60 ${
                      activation === 'relu'
                        ? 'border-amber-600 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    ReLU (uₓₓ = 0)
                  </button>
                </div>
              </div>

              <div>
                <span className="text-xs font-medium text-slate-700 block mb-2">PDE Residual Weight (w_pde)</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setWPde(1.0)}
                    disabled={isTraining}
                    className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer disabled:opacity-60 ${
                      wPde > 0
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    w_pde = 1.0
                  </button>
                  <button
                    onClick={() => setWPde(0.0)}
                    disabled={isTraining}
                    className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer disabled:opacity-60 ${
                      wPde === 0
                        ? 'border-amber-600 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    w_pde = 0.0
                  </button>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <label htmlFor="pinn-ncol" className="font-medium text-slate-700">
                    Collocation Points
                  </label>
                  <span className="font-mono-tabular text-slate-900">{nCol}</span>
                </div>
                <input
                  id="pinn-ncol"
                  type="range"
                  min={50}
                  max={500}
                  step={50}
                  value={nCol}
                  disabled={isTraining}
                  onChange={(e) => setNCol(parseInt(e.target.value, 10))}
                  className="lab-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <label htmlFor="pinn-epochs" className="font-medium text-slate-700">
                    Adam Epochs
                  </label>
                  <span className="font-mono-tabular text-slate-900">{targetEpochs}</span>
                </div>
                <input
                  id="pinn-epochs"
                  type="range"
                  min={200}
                  max={1200}
                  step={100}
                  value={targetEpochs}
                  disabled={isTraining}
                  onChange={(e) => setTargetEpochs(parseInt(e.target.value, 10))}
                  className="lab-slider"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-4 border-t border-slate-100">
              {!isTraining ? (
                <button
                  onClick={() => startTraining()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Train PINN
                </button>
              ) : (
                <button
                  onClick={stopTraining}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-xs font-medium text-white bg-slate-800 hover:bg-slate-900 transition-colors cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop
                </button>
              )}
              <button
                onClick={() => {
                  stopTraining();
                  setLossHistory([]);
                  setSnapshot(null);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
                aria-label="Clear training run"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <span className="text-[11px] font-medium text-slate-500 block mb-2">Quick Ablation Runs</span>
              <div className="flex flex-col gap-1.5">
                <button
                  onClick={() => startTraining({ activation: 'tanh', wPde: 1.0, nCol: 250, epochs: 600 })}
                  className="text-left px-2.5 py-1.5 rounded-md text-xs text-slate-700 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
                >
                  Run Baseline (tanh, w_pde = 1.0)
                </button>
                <button
                  onClick={() => startTraining({ activation: 'tanh', wPde: 0.0, nCol: 250, epochs: 600 })}
                  className="text-left px-2.5 py-1.5 rounded-md text-xs text-slate-700 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
                >
                  Run No-PDE Failure (w_pde = 0.0)
                </button>
                <button
                  onClick={() => startTraining({ activation: 'relu', wPde: 1.0, nCol: 250, epochs: 600 })}
                  className="text-left px-2.5 py-1.5 rounded-md text-xs text-slate-700 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
                >
                  Run ReLU Failure (d²T/dx² = 0)
                </button>
              </div>
              {onAskAi && (
                <button
                  onClick={() => {
                    const ctx = snapshot
                      ? `Live PINN Lab · activation=${activation}, w_pde=${wPde}, n_col=${nCol}, epoch=${snapshot.epoch}/${targetEpochs}, relL2=${snapshot.relL2.toFixed(5)}, totalLoss=${snapshot.loss.total.toExponential(2)}, pdeLoss=${snapshot.loss.pde.toExponential(2)}, icLoss=${snapshot.loss.ic.toExponential(2)}, bcLoss=${snapshot.loss.bc.toExponential(2)}, meanAbsResidual=${snapshot.meanAbsResidual.toFixed(4)}`
                      : `PINN Lab · configured activation=${activation}, w_pde=${wPde}, n_col=${nCol}, epochs=${targetEpochs} (not yet trained)`;
                    const prompt = snapshot
                      ? 'Analyze my live browser PINN training run, explain what the current losses and relative L₂ error tell us, and suggest what to test next.'
                      : 'Explain what will happen if I train the 1D heat PINN with my current settings (activation, PDE weight, and collocation count).';
                    onAskAi(prompt, ctx);
                  }}
                  className="mt-3 w-full px-3 py-2 rounded-md text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition-colors cursor-pointer"
                >
                  Explain Run with AI
                </button>
              )}
            </div>
          </aside>

          {/* Live Results */}
          <section className="lg:col-span-8 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white border border-slate-200 rounded-lg panel-surface p-4">
                <div className="text-[11px] font-medium text-slate-500">Epoch</div>
                <div className="font-mono-tabular text-xl font-semibold text-slate-900 mt-1">
                  {snapshot ? snapshot.epoch : 0}
                  <span className="text-xs font-normal text-slate-400"> / {targetEpochs}</span>
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg panel-surface p-4">
                <div className="text-[11px] font-medium text-slate-500">Full-Domain Rel L₂</div>
                <div
                  className={`font-mono-tabular text-xl font-semibold mt-1 ${
                    snapshot
                      ? snapshot.relL2 <= 0.03
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                      : 'text-slate-400'
                  }`}
                >
                  {snapshot ? snapshot.relL2.toFixed(4) : '—'}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg panel-surface p-4">
                <div className="text-[11px] font-medium text-slate-500">Total Loss</div>
                <div className="font-mono-tabular text-xl font-semibold text-slate-900 mt-1">
                  {snapshot ? snapshot.loss.total.toExponential(2) : '—'}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg panel-surface p-4">
                <div className="text-[11px] font-medium text-slate-500">Mean |PDE Residual|</div>
                <div className="font-mono-tabular text-xl font-semibold text-slate-900 mt-1">
                  {snapshot ? snapshot.meanAbsResidual.toFixed(4) : '—'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-lg panel-surface p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-semibold text-slate-900">Loss Convergence (log₁₀ scale)</h3>
                  <div className="flex items-center gap-2 text-[10px] font-mono text-slate-500">
                    <span className="text-slate-900">Total</span>
                    <span className="text-blue-600">PDE</span>
                    <span className="text-cyan-600">IC</span>
                    <span className="text-amber-600">BC</span>
                  </div>
                </div>
                {lossHistory.length === 0 ? (
                  <div className="h-[210px] flex items-center justify-center border border-dashed border-slate-200 text-xs text-slate-500">
                    Click Train PINN to start live optimization
                  </div>
                ) : (
                  <svg viewBox={`0 0 ${liveLossChart.w} ${liveLossChart.h}`} className="w-full h-auto" role="img" aria-label="Live PINN loss convergence chart">
                    {liveLossChart.yTicks.map((t) => (
                      <g key={t}>
                        <line
                          x1={liveLossChart.padL}
                          x2={liveLossChart.w - liveLossChart.padR}
                          y1={liveLossChart.yPx(t)}
                          y2={liveLossChart.yPx(t)}
                          stroke="#e2e8f0"
                          strokeWidth={1}
                        />
                        <text x={liveLossChart.padL - 6} y={liveLossChart.yPx(t) + 3} textAnchor="end" fontSize="10" className="font-mono fill-slate-500">
                          {t.toExponential(0)}
                        </text>
                      </g>
                    ))}
                    <path d={liveLossChart.pde} fill="none" stroke="#2563eb" strokeWidth={1.5} />
                    <path d={liveLossChart.ic} fill="none" stroke="#0891b2" strokeWidth={1.4} />
                    <path d={liveLossChart.bc} fill="none" stroke="#d97706" strokeWidth={1.4} />
                    <path d={liveLossChart.total} fill="none" stroke="#0f172a" strokeWidth={2} />
                  </svg>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-lg panel-surface p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-semibold text-slate-900">Prediction at t = 1.0 s</h3>
                  <div className="flex items-center gap-3 text-[10px] font-mono text-slate-500">
                    <span className="text-slate-900">— Exact</span>
                    <span className="text-blue-600">- - PINN</span>
                  </div>
                </div>
                {!snapshot ? (
                  <div className="h-[210px] flex items-center justify-center border border-dashed border-slate-200 text-xs text-slate-500">
                    Awaiting first epoch evaluation
                  </div>
                ) : (
                  <svg viewBox={`0 0 ${livePredChart.w} ${livePredChart.h}`} className="w-full h-auto" role="img" aria-label="PINN prediction versus exact solution at t equals 1.0 seconds">
                    {[0, 0.25, 0.5, 0.75, 1.0].map((t) => (
                      <g key={t}>
                        <line
                          x1={livePredChart.padL}
                          x2={livePredChart.w - livePredChart.padR}
                          y1={livePredChart.yPx(t)}
                          y2={livePredChart.yPx(t)}
                          stroke="#e2e8f0"
                          strokeWidth={1}
                        />
                        <text x={livePredChart.padL - 6} y={livePredChart.yPx(t) + 3} textAnchor="end" fontSize="10" className="font-mono fill-slate-500">
                          {t.toFixed(2)}
                        </text>
                      </g>
                    ))}
                    <path d={livePredChart.exactPath} fill="none" stroke="#0f172a" strokeWidth={2.2} />
                    <path
                      d={livePredChart.predPath}
                      fill="none"
                      stroke={activation === 'tanh' && wPde > 0 ? '#2563eb' : '#d97706'}
                      strokeWidth={2}
                      strokeDasharray="6 3"
                    />
                  </svg>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {subTab === 'ablations' && (
        <div className="space-y-6">
          {/* Day 7 Horizontal Bar Chart */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg panel-surface p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 mb-4 border-b border-slate-100">
                <h2 className="text-base font-semibold text-slate-900">Day 7 Ablation Error Comparison (RTX 2050)</h2>
                <span className="text-xs font-mono text-slate-500">Gate A Target: {REPO_META.gateTarget}</span>
              </div>

              <div className="space-y-2.5">
                {DAY7_ABLATIONS.map((exp) => {
                  const pct = Math.max(1.2, (exp.relL2 / maxBarErr) * 100);
                  const active = exp.id === selectedAblationId;
                  return (
                    <button
                      key={exp.id}
                      onClick={() => setSelectedAblationId(exp.id)}
                      className={`w-full text-left p-2.5 rounded-md border transition-colors cursor-pointer ${
                        active ? 'border-blue-600 bg-blue-50/40' : 'border-slate-100 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2 text-xs mb-1.5">
                        <span className="font-medium text-slate-900 truncate">{exp.name}</span>
                        <span
                          className={`font-mono-tabular font-semibold whitespace-nowrap shrink-0 ${
                            exp.passedGateA ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {exp.relL2.toFixed(6)}
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-sm bg-slate-100 relative overflow-hidden">
                        <div
                          className={`h-full rounded-sm ${exp.passedGateA ? 'bg-emerald-600' : 'bg-amber-600'}`}
                          style={{ width: `${pct}%` }}
                        />
                        <div
                          className="absolute top-0 bottom-0 w-px bg-slate-900"
                          style={{ left: `${(0.01 / maxBarErr) * 100}%` }}
                          title="Gate A threshold = 0.01"
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg panel-surface p-6">
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
                <h3 className="text-sm font-semibold text-slate-900">Selected Experiment Analysis</h3>
                <span
                  className={`text-xs font-mono font-medium ${
                    selectedAblation.passedGateA ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {selectedAblation.passedGateA ? 'Pass' : 'Fail'}
                </span>
              </div>
              <p className="text-base font-semibold text-slate-900 mb-3">{selectedAblation.name}</p>
              <dl className="space-y-2.5 text-xs mb-4">
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-600">Relative L₂ Error</dt>
                  <dd className="font-mono-tabular font-semibold text-slate-900">{selectedAblation.relL2.toFixed(6)}</dd>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-600">Activation</dt>
                  <dd className="font-mono text-slate-900">{selectedAblation.activation}</dd>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-600">PDE Weight (w_pde)</dt>
                  <dd className="font-mono-tabular text-slate-900">{selectedAblation.wPde.toFixed(1)}</dd>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-600">Collocation / Data</dt>
                  <dd className="font-mono-tabular text-slate-900">
                    {selectedAblation.nCol} col · {selectedAblation.nData} data
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">IC + BC Enforced</dt>
                  <dd className="font-mono text-slate-900">{selectedAblation.useIcBc ? 'Yes' : 'No'}</dd>
                </div>
              </dl>
              <p className="text-sm text-slate-600 leading-relaxed pt-3 border-t border-slate-100">
                {selectedAblation.insight}
              </p>
            </div>
          </section>

          {/* Day 6 Exact Logged Convergence */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg panel-surface p-6">
              <div className="flex items-baseline justify-between pb-3 mb-4 border-b border-slate-100">
                <h2 className="text-base font-semibold text-slate-900">Day 6 Training History (pinn_1d.ipynb)</h2>
                <span className="text-xs font-mono text-slate-500">CUDA · 3,000 Adam Epochs</span>
              </div>
              <svg viewBox={`0 0 ${day6Chart.w} ${day6Chart.h}`} className="w-full h-auto" role="img" aria-label="Day 6 PyTorch training loss convergence chart">
                {day6Chart.yTicks.map((t) => (
                  <g key={t}>
                    <line
                      x1={day6Chart.padL}
                      x2={day6Chart.w - day6Chart.padR}
                      y1={day6Chart.yPx(t)}
                      y2={day6Chart.yPx(t)}
                      stroke="#e2e8f0"
                      strokeWidth={1}
                    />
                    <text x={day6Chart.padL - 8} y={day6Chart.yPx(t) + 3} textAnchor="end" fontSize="10" className="font-mono fill-slate-500">
                      {t.toExponential(0)}
                    </text>
                  </g>
                ))}
                {DAY6_TRAINING_LOGS.map((pt) => (
                  <text key={pt.epoch} x={day6Chart.xPx(pt.epoch)} y={day6Chart.h - 10} textAnchor="middle" fontSize="10" className="font-mono fill-slate-500">
                    {pt.epoch}
                  </text>
                ))}
                <path d={day6Chart.pde} fill="none" stroke="#2563eb" strokeWidth={1.8} />
                <path d={day6Chart.ic} fill="none" stroke="#0891b2" strokeWidth={1.8} />
                <path d={day6Chart.bc} fill="none" stroke="#d97706" strokeWidth={1.8} />
                <path d={day6Chart.total} fill="none" stroke="#0f172a" strokeWidth={2.2} />
              </svg>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg panel-surface p-6 overflow-x-auto">
              <h3 className="text-sm font-semibold text-slate-900 pb-3 mb-3 border-b border-slate-100">
                Exact Recorded Epoch Losses
              </h3>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 text-left font-medium">Epoch</th>
                    <th className="py-1.5 text-right font-medium">Total</th>
                    <th className="py-1.5 text-right font-medium">PDE</th>
                    <th className="py-1.5 text-right font-medium">IC</th>
                    <th className="py-1.5 text-right font-medium">BC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono-tabular">
                  {DAY6_TRAINING_LOGS.map((pt) => (
                    <tr key={pt.epoch}>
                      <td className="py-1.5 text-slate-700">{pt.epoch}</td>
                      <td className="py-1.5 text-right font-medium text-slate-900">{pt.total.toExponential(2)}</td>
                      <td className="py-1.5 text-right text-blue-700">{pt.pde.toExponential(2)}</td>
                      <td className="py-1.5 text-right text-cyan-700">{pt.ic.toExponential(2)}</td>
                      <td className="py-1.5 text-right text-amber-700">{pt.bc.toExponential(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
