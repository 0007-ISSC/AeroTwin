import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, ArrowRight } from 'lucide-react';
import { REPO_META, VIVA_QA, DAY7_ABLATIONS } from '../data/repoData';
import { exactDerivatives1D, exactSolution1D } from '../math/heatSolvers';
import heroThermalImg from '../assets/images/aerotwin_hero_thermal_1797710105805.jpg';

interface OverviewViewProps {
  onNavigate: (tab: 'overview' | 'fd' | 'plate' | 'pinn' | 'blade' | 'journal') => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({ onNavigate }) => {
  const [alpha, setAlpha] = useState<number>(REPO_META.alphaDefault);
  const [time, setTime] = useState<number>(1.0);
  const [probeX, setProbeX] = useState<number>(0.5);
  const [openViva, setOpenViva] = useState<number | null>(1);

  const probe = useMemo(() => exactDerivatives1D(probeX, time, alpha), [probeX, time, alpha]);

  const timeSnapshots = [0.0, 1.0, 3.0, 10.0];
  const snapshotColors = ['#2563eb', '#0891b2', '#d97706', '#64748b'];

  const chartData = useMemo(() => {
    const nx = 81;
    const width = 680;
    const height = 270;
    const padL = 52;
    const padR = 20;
    const padT = 18;
    const padB = 38;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const xPx = (x: number) => padL + x * plotW;
    const yPx = (y: number) => padT + (1 - y) * plotH;

    const buildPath = (tVal: number) => {
      const pts: string[] = [];
      for (let i = 0; i < nx; i++) {
        const x = i / (nx - 1);
        const y = exactSolution1D(x, tVal, alpha);
        pts.push(`${i === 0 ? 'M' : 'L'}${xPx(x).toFixed(2)},${yPx(y).toFixed(2)}`);
      }
      return pts.join(' ');
    };

    return { width, height, padL, padR, padT, padB, plotW, plotH, xPx, yPx, buildPath };
  }, [alpha]);

  const handleSvgMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * chartData.width;
    const normX = (relX - chartData.padL) / chartData.plotW;
    if (normX >= 0 && normX <= 1) {
      setProbeX(Math.round(normX * 100) / 100);
    }
  };

  return (
    <div className="space-y-6 lg:space-y-8">
      {/* Executive Hero Row */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl panel-surface p-6 lg:p-8 flex flex-col justify-between">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.08em] text-blue-600 font-medium mb-3">
              {REPO_META.repo} · {REPO_META.branch}
            </p>
            <h1
              className="text-3xl lg:text-[2.15rem] leading-[1.15] font-semibold tracking-tight text-slate-900 mb-3.5"
              style={{ textWrap: 'balance' }}
            >
              AeroTwin Turbine Blade Thermal Digital Twin
            </h1>
            <p className="text-sm lg:text-[15px] text-slate-600 leading-relaxed max-w-2xl">
              Physics-Informed Neural Network workbench covering Weeks 1–2: 1D/2D exact &amp; finite-difference
              validation, DeepXDE comparison, Sobol collocation sampling, and a real 3D cambered turbine-blade
              heatmap with alloy safe-limit monitoring and Physics Audit.
            </p>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-100 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
              <div className="font-mono text-sm font-medium text-slate-900 tracking-tight">
                ∂u / ∂t = α · ∂²u / ∂x²
              </div>
              <div className="font-mono text-[11px] text-slate-500">
                u(x, t) = exp(−απ²t) · sin(πx)
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={() => onNavigate('blade')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open 3D Blade Heatmap
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onNavigate('pinn')}
                className="px-4 py-2.5 rounded-md text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open PINN Lab
              </button>
              <button
                onClick={() => onNavigate('fd')}
                className="px-4 py-2.5 rounded-md text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Launch FD Solver
              </button>
            </div>
          </div>
        </div>

        <div className="xl:col-span-5 bg-[#0b1120] border border-slate-200 dark:border-slate-800 rounded-xl panel-surface overflow-hidden flex flex-col justify-between">
          <div className="relative flex-1 min-h-[260px] bg-[#0b1120] flex items-center justify-center p-2">
            <img
              src={heroThermalImg}
              alt="Isometric turbine airfoil showing simulated thermal finite-element contour distribution"
              className="w-full h-full max-h-[320px] object-contain object-center"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="px-5 py-3.5 bg-[#0f172a] border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div>
              <span className="text-slate-400">Reference Runtime</span>
              <span className="ml-2 font-mono text-slate-200">{REPO_META.pytorchVersion}</span>
            </div>
            <span className="font-mono font-medium text-emerald-400">Gate A Passed</span>
          </div>
        </div>
      </section>

      {/* Full-width 4-Column Quantitative Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg panel-surface p-5">
          <p className="text-xs font-medium text-slate-500 mb-2">Day 5 Reference FD Error</p>
          <p className="text-2xl font-mono-tabular font-semibold text-slate-900 tracking-tight">
            0.000162
            <span className="text-[11px] font-normal text-slate-500 ml-1.5">rel L₂</span>
          </p>
          <p className="text-xs font-mono text-emerald-700 mt-2">Stable (r = 0.25 ≤ 0.50)</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg panel-surface p-5">
          <p className="text-xs font-medium text-slate-500 mb-2">Day 6 Baseline PINN</p>
          <p className="text-2xl font-mono-tabular font-semibold text-slate-900 tracking-tight">
            0.006103
            <span className="text-[11px] font-normal text-slate-500 ml-1.5">rel L₂</span>
          </p>
          <p className="text-xs font-mono text-emerald-700 mt-2">0.61% · 3,000 epochs</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg panel-surface p-5">
          <p className="text-xs font-medium text-slate-500 mb-2">Day 7 Baseline Ablation</p>
          <p className="text-2xl font-mono-tabular font-semibold text-slate-900 tracking-tight">
            0.007757
            <span className="text-[11px] font-normal text-slate-500 ml-1.5">rel L₂</span>
          </p>
          <p className="text-xs font-mono text-slate-500 mt-2">2,000 collocation · tanh</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg panel-surface p-5">
          <p className="text-xs font-medium text-slate-500 mb-2">Day 7 ReLU Failure</p>
          <p className="text-2xl font-mono-tabular font-semibold text-slate-900 tracking-tight">
            0.615094
            <span className="text-[11px] font-normal text-slate-500 ml-1.5">rel L₂</span>
          </p>
          <p className="text-xs font-mono text-amber-700 mt-2">Zero curvature (uₓₓ = 0)</p>
        </div>
      </section>

      {/* Interactive Exact Solution Verifier (Day 3) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg panel-surface p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 mb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Exact Heat Decay &amp; Curvature Verifier</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ported from verify_heat_eq.ipynb and heat_equation_notes.md · Hover or click the chart to probe x
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-mono text-slate-600">
              {timeSnapshots.map((tSnap, idx) => (
                <span key={tSnap} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="inline-block w-3 h-0.5"
                    style={{ backgroundColor: snapshotColors[idx] }}
                    aria-hidden="true"
                  />
                  t={tSnap}s
                </span>
              ))}
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartData.width} ${chartData.height}`}
              className="w-full h-auto cursor-crosshair select-none"
              onMouseMove={handleSvgMove}
              onClick={handleSvgMove}
              role="img"
              aria-label="Exact 1D heat equation temperature decay curves"
            >
              {/* Grid lines */}
              {[0, 0.25, 0.5, 0.75, 1.0].map((tick) => (
                <g key={`y-${tick}`}>
                  <line
                    x1={chartData.padL}
                    x2={chartData.width - chartData.padR}
                    y1={chartData.yPx(tick)}
                    y2={chartData.yPx(tick)}
                    stroke="#e2e8f0"
                    strokeWidth={1}
                  />
                  <text
                    x={chartData.padL - 8}
                    y={chartData.yPx(tick) + 4}
                    textAnchor="end"
                    fontSize="11"
                    className="font-mono fill-slate-500"
                  >
                    {tick.toFixed(2)}
                  </text>
                </g>
              ))}
              {[0, 0.25, 0.5, 0.75, 1.0].map((tick) => (
                <g key={`x-${tick}`}>
                  <line
                    x1={chartData.xPx(tick)}
                    x2={chartData.xPx(tick)}
                    y1={chartData.padT}
                    y2={chartData.height - chartData.padB}
                    stroke="#f1f5f9"
                    strokeWidth={1}
                  />
                  <text
                    x={chartData.xPx(tick)}
                    y={chartData.height - chartData.padB + 18}
                    textAnchor="middle"
                    fontSize="11"
                    className="font-mono fill-slate-500"
                  >
                    {tick.toFixed(2)}
                  </text>
                </g>
              ))}

              {/* Reference snapshots */}
              {timeSnapshots.map((tSnap, idx) => (
                <path
                  key={tSnap}
                  d={chartData.buildPath(tSnap)}
                  fill="none"
                  stroke={snapshotColors[idx]}
                  strokeWidth={1.6}
                  opacity={0.75}
                />
              ))}

              {/* Active user time curve */}
              <path
                d={chartData.buildPath(time)}
                fill="none"
                stroke="#0f172a"
                strokeWidth={2.5}
                strokeDasharray="6 3"
              />

              {/* Probe crosshair */}
              <line
                x1={chartData.xPx(probeX)}
                x2={chartData.xPx(probeX)}
                y1={chartData.padT}
                y2={chartData.height - chartData.padB}
                stroke="#2563eb"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <circle
                cx={chartData.xPx(probeX)}
                cy={chartData.yPx(probe.u)}
                r={4.5}
                fill="#2563eb"
                stroke="#ffffff"
                strokeWidth={1.5}
              />

              <text
                x={chartData.padL + chartData.plotW / 2}
                y={chartData.height - 4}
                textAnchor="middle"
                fontSize="11"
                className="font-mono fill-slate-600"
              >
                Position x (m)
              </text>
            </svg>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mt-5 pt-4 border-t border-slate-100">
            <div>
              <div className="flex items-center justify-between text-xs mb-2">
                <label htmlFor="overview-time" className="font-medium text-slate-700">
                  Active Time Snapshot (dashed)
                </label>
                <span className="font-mono-tabular text-slate-900">{time.toFixed(2)} s</span>
              </div>
              <input
                id="overview-time"
                type="range"
                min={0}
                max={10}
                step={0.1}
                value={time}
                onChange={(e) => setTime(parseFloat(e.target.value))}
                className="lab-slider"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-2">
                <label htmlFor="overview-alpha" className="font-medium text-slate-700">
                  Thermal Diffusivity (α)
                </label>
                <span className="font-mono-tabular text-slate-900">{alpha.toFixed(3)} m²/s</span>
              </div>
              <input
                id="overview-alpha"
                type="range"
                min={0.01}
                max={0.15}
                step={0.005}
                value={alpha}
                onChange={(e) => setAlpha(parseFloat(e.target.value))}
                className="lab-slider"
              />
            </div>
          </div>
        </div>

        {/* Derivative Readout Panel */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg panel-surface p-6">
          <h3 className="text-sm font-semibold text-slate-900 pb-3 mb-4 border-b border-slate-100">
            Live Pointwise PDE Probe
          </h3>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
              <div className="text-xs text-slate-500">x (m)</div>
              <div className="font-mono-tabular text-base font-semibold text-slate-900 mt-0.5">{probeX.toFixed(2)}</div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
              <div className="text-xs text-slate-500">t (s)</div>
              <div className="font-mono-tabular text-base font-semibold text-slate-900 mt-0.5">{time.toFixed(2)}</div>
            </div>
          </div>

          <dl className="space-y-3 text-xs">
            <div className="flex items-baseline justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Temperature u(x, t)</dt>
              <dd className="font-mono-tabular text-slate-900 font-medium">{probe.u.toFixed(6)}</dd>
            </div>
            <div className="flex items-baseline justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Time Rate ∂u/∂t</dt>
              <dd className="font-mono-tabular text-slate-900 font-medium">{probe.duDt.toFixed(6)}</dd>
            </div>
            <div className="flex items-baseline justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Slope ∂u/∂x</dt>
              <dd className="font-mono-tabular text-slate-900 font-medium">{probe.duDx.toFixed(6)}</dd>
            </div>
            <div className="flex items-baseline justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Curvature ∂²u/∂x²</dt>
              <dd className="font-mono-tabular text-slate-900 font-medium">{probe.d2uDx2.toFixed(6)}</dd>
            </div>
            <div className="flex items-baseline justify-between pt-1">
              <dt className="font-medium text-slate-900">Residual r = uₜ − αuₓₓ</dt>
              <dd className="font-mono-tabular text-emerald-700 font-semibold">{Math.abs(probe.residual).toExponential(2)}</dd>
            </div>
          </dl>

          <p className="text-xs text-slate-600 leading-relaxed mt-5 pt-4 border-t border-slate-100">
            {probe.d2uDx2 < -0.05
              ? 'Negative curvature (hot peak): heat diffuses away, so ∂u/∂t < 0 and this region cools down.'
              : probe.d2uDx2 > 0.05
                ? 'Positive curvature (cold dip): neighbors supply heat, so ∂u/∂t > 0 and this region warms up.'
                : 'Near-zero curvature: temperature is nearly flat or anchored at the zero-temperature boundary.'}
          </p>
        </div>
      </section>

      {/* Summary Ablation Preview + Viva Q&A */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg panel-surface p-6">
          <div className="flex items-baseline justify-between pb-3 mb-4 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">Week 1 Viva Q&amp;A</h2>
            <span className="text-xs font-mono text-slate-500">week1_summary.md</span>
          </div>
          <div className="divide-y divide-slate-200">
            {VIVA_QA.map((item) => {
              const isOpen = openViva === item.id;
              return (
                <div key={item.id} className="py-3">
                  <button
                    onClick={() => setOpenViva(isOpen ? null : item.id)}
                    className="w-full flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <span className="text-sm font-medium text-slate-900">
                      {item.id}. {item.question}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                  </button>
                  {isOpen && <p className="text-sm text-slate-600 leading-relaxed mt-2 pr-6">{item.answer}</p>}
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg panel-surface p-6">
          <div className="flex items-baseline justify-between pb-3 mb-4 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">Gate A Summary</h2>
            <button
              onClick={() => onNavigate('pinn')}
              className="text-xs font-medium text-blue-600 hover:underline whitespace-nowrap cursor-pointer"
            >
              Inspect ablations
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 text-left font-medium">Variant</th>
                  <th className="py-2 text-right font-medium">Rel L₂</th>
                  <th className="py-2 text-right font-medium">Gate A</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {DAY7_ABLATIONS.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 text-slate-800 pr-2">{exp.shortName}</td>
                    <td className="py-2.5 text-right font-mono-tabular text-slate-900">{exp.relL2.toFixed(6)}</td>
                    <td
                      className={`py-2.5 text-right font-mono font-medium whitespace-nowrap ${
                        exp.passedGateA ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {exp.passedGateA ? 'Pass' : 'Fail'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};
