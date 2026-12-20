import React, { useEffect, useMemo, useRef, useState } from 'react';
import { computeGradientBenchmark, exactPlate2D } from '../math/heatSolvers';
import { MaterialPresetSelector } from './MaterialPresetSelector';

type Palette = 'thermal' | 'cobalt' | 'coolwarm';

function sampleColor(val: number, palette: Palette): [number, number, number] {
  const v = Math.max(0, Math.min(1, val));
  if (palette === 'cobalt') {
    // Crisp white -> sky -> cobalt -> deep navy
    const r = Math.round(248 - 220 * Math.pow(v, 0.85));
    const g = Math.round(250 - 150 * Math.pow(v, 1.0));
    const b = Math.round(252 - 55 * Math.pow(v, 1.3));
    return [r, g, b];
  }
  if (palette === 'coolwarm') {
    const r = Math.round(59 + 185 * v);
    const g = Math.round(130 + 60 * (1 - Math.abs(2 * v - 1)) - 50 * v);
    const b = Math.round(246 - 190 * v);
    return [r, g, b];
  }
  // Thermal (dark slate -> blue -> amber -> warm white)
  if (v < 0.35) {
    const t = v / 0.35;
    return [Math.round(15 + 25 * t), Math.round(23 + 75 * t), Math.round(42 + 165 * t)];
  }
  if (v < 0.72) {
    const t = (v - 0.35) / 0.37;
    return [Math.round(40 + 195 * t), Math.round(98 + 80 * t), Math.round(207 - 150 * t)];
  }
  const t = (v - 0.72) / 0.28;
  return [Math.round(235 + 19 * t), Math.round(178 + 65 * t), Math.round(57 + 120 * t)];
}

export const PlateAndAutogradView: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [plateTime, setPlateTime] = useState(0);
  const [plateAlpha, setPlateAlpha] = useState(0.05);
  const [palette, setPalette] = useState<Palette>('thermal');
  const [plateProbe, setPlateProbe] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.5 });

  // Day 2 Part B: numerical gradient points
  const [gradN, setGradN] = useState(50);
  const gradStats = useMemo(() => computeGradientBenchmark(gradN), [gradN]);

  // Day 4: Tanh vs ReLU curvature comparison
  const [actGain, setActGain] = useState(3.0);

  const gridSize = 50;
  const maxTemp = useMemo(() => exactPlate2D(0.5, 0.5, plateTime, plateAlpha), [plateTime, plateAlpha]);
  const probeTemp = useMemo(
    () => exactPlate2D(plateProbe.x, plateProbe.y, plateTime, plateAlpha),
    [plateProbe, plateTime, plateAlpha],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(gridSize, gridSize);
    for (let j = 0; j < gridSize; j++) {
      // origin="lower": row 0 corresponds to y = 1
      const y = 1 - j / (gridSize - 1);
      for (let i = 0; i < gridSize; i++) {
        const x = i / (gridSize - 1);
        const val = exactPlate2D(x, y, plateTime, plateAlpha);
        const [r, g, b] = sampleColor(val, palette);
        const idx = (j * gridSize + i) * 4;
        img.data[idx] = r;
        img.data[idx + 1] = g;
        img.data[idx + 2] = b;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [plateTime, plateAlpha, palette]);

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    setPlateProbe({ x, y });
  };

  // Curvature SVG paths for Day 4 tanh vs ReLU
  const curvatureSvg = useMemo(() => {
    const w = 520;
    const h = 210;
    const padL = 44;
    const padR = 16;
    const padT = 16;
    const padB = 30;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const xMin = -2;
    const xMax = 2;
    const yMax = Math.max(4, actGain * actGain * 0.85);
    const yMin = -yMax;

    const xPx = (x: number) => padL + ((x - xMin) / (xMax - xMin)) * plotW;
    const yPx = (y: number) => padT + ((yMax - y) / (yMax - yMin)) * plotH;

    const tanhD2: string[] = [];
    const reluD2: string[] = [];
    const n = 120;
    for (let i = 0; i < n; i++) {
      const x = xMin + ((xMax - xMin) * i) / (n - 1);
      const t = Math.tanh(actGain * x);
      const d2 = -2 * actGain * actGain * t * (1 - t * t);
      tanhD2.push(`${i === 0 ? 'M' : 'L'}${xPx(x).toFixed(2)},${yPx(d2).toFixed(2)}`);
      reluD2.push(`${i === 0 ? 'M' : 'L'}${xPx(x).toFixed(2)},${yPx(0).toFixed(2)}`);
    }

    return {
      w,
      h,
      padL,
      padR,
      padT,
      padB,
      xPx,
      yPx,
      yMin,
      yMax,
      tanhPath: tanhD2.join(' '),
      reluPath: reluD2.join(' '),
    };
  }, [actGain]);

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-4">
        <p className="text-xs font-mono text-slate-500">Days 2 &amp; 4 · numpy_practice.ipynb &amp; autograd_basics.ipynb</p>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 mt-1">
          2D Plate Heatmap, Numerical Gradients &amp; Activation Curvature
        </h1>
      </div>

      {/* 2D Plate Heatmap Section */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg panel-surface p-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900">50 × 50 Plate Field T(x, y, t)</h2>
            <span className="text-xs font-mono text-slate-500">origin = lower</span>
          </div>

          <div className="relative border border-slate-200 rounded-md aspect-square w-full max-w-[400px] mx-auto overflow-hidden">
            <canvas
              ref={canvasRef}
              width={gridSize}
              height={gridSize}
              onMouseMove={handleCanvasMove}
              className="w-full h-full cursor-crosshair block"
              style={{ imageRendering: 'pixelated' }}
              aria-label="2D plate temperature heatmap"
            />
          </div>

          {/* Colorbar */}
          <div className="mt-4 max-w-[400px] mx-auto">
            <div
              className="h-2.5 w-full rounded-sm border border-slate-200"
              style={{
                background:
                  palette === 'cobalt'
                    ? 'linear-gradient(90deg, #f8fafc, #7aa7e0, #1c64c5)'
                    : palette === 'coolwarm'
                      ? 'linear-gradient(90deg, #3b82f6, #b8beac, #f45038)'
                      : 'linear-gradient(90deg, #0f172a, #2862cf, #ebb239, #fef3c7)',
              }}
            />
            <div className="flex justify-between text-[11px] font-mono text-slate-500 mt-1">
              <span>0.0000</span>
              <span>0.5000</span>
              <span>1.0000</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg panel-surface p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">Plate Controls &amp; Pointwise Probe</h2>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['thermal', 'cobalt', 'coolwarm'] as Palette[]).map((p) => (
                <button
                  key={p}
                  onClick={() => setPalette(p)}
                  className={`px-2.5 py-1 text-xs font-medium capitalize rounded transition-colors cursor-pointer ${
                    palette === p ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <MaterialPresetSelector alpha={plateAlpha} onSelect={(a) => setPlateAlpha(a)} />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="plate-time" className="font-medium text-slate-700">
                  Time t (s)
                </label>
                <span className="font-mono-tabular text-slate-900">{plateTime.toFixed(2)} s</span>
              </div>
              <input
                id="plate-time"
                type="range"
                min={0}
                max={4}
                step={0.05}
                value={plateTime}
                onChange={(e) => setPlateTime(parseFloat(e.target.value))}
                className="lab-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="plate-alpha" className="font-medium text-slate-700">
                  Diffusivity α
                </label>
                <span className="font-mono-tabular text-slate-900">{plateAlpha.toFixed(3)} m²/s</span>
              </div>
              <input
                id="plate-alpha"
                type="range"
                min={0.01}
                max={0.12}
                step={0.001}
                value={plateAlpha}
                onChange={(e) => setPlateAlpha(parseFloat(e.target.value))}
                className="lab-slider"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
              <div className="text-[11px] text-slate-500">Probe x</div>
              <div className="font-mono-tabular text-base font-semibold text-slate-900 mt-0.5">
                {plateProbe.x.toFixed(3)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
              <div className="text-[11px] text-slate-500">Probe y</div>
              <div className="font-mono-tabular text-base font-semibold text-slate-900 mt-0.5">
                {plateProbe.y.toFixed(3)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
              <div className="text-[11px] text-slate-500">T(x, y, t)</div>
              <div className="font-mono-tabular text-base font-semibold text-blue-700 mt-0.5">
                {probeTemp.toFixed(4)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
              <div className="text-[11px] text-slate-500">Center Peak</div>
              <div className="font-mono-tabular text-base font-semibold text-slate-900 mt-0.5">
                {maxTemp.toFixed(4)}
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            In Day 2 (numpy_practice.ipynb), Bobby evaluated T(x, y) = sin(πx)sin(πy) on a 50×50 meshgrid at t = 0,
            observing a center peak of 0.9990 and 0.0000 edges. Moving forward in time applies exp(−2απ²t), cooling
            both axes simultaneously—the exact Week 2 foundation before turbine-blade 3D geometries.
          </p>
        </div>
      </section>

      {/* Bottom 2-Col: Day 2 Numerical Gradient vs Day 4 Activation Curvature */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        <div className="bg-white border border-slate-200 rounded-lg panel-surface p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-baseline justify-between pb-3 mb-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">Numerical Gradient Error (np.gradient)</h2>
              <span className="text-xs font-mono text-slate-500">d/dx sin(x) vs cos(x)</span>
            </div>
            <div className="mb-4">
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="grad-n" className="font-medium text-slate-700">
                  Grid Points N on [0, 2π]
                </label>
                <span className="font-mono-tabular text-slate-900">{gradN} points</span>
              </div>
              <input
                id="grad-n"
                type="range"
                min={15}
                max={150}
                step={5}
                value={gradN}
                onChange={(e) => setGradN(parseInt(e.target.value, 10))}
                className="lab-slider"
              />
            </div>

            <div className="grid grid-cols-3 gap-3 mb-4">
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                <div className="text-[11px] text-slate-500">Max Interior Err</div>
                <div className="font-mono-tabular text-base font-semibold text-slate-900 mt-0.5">
                  {gradStats.maxInteriorErr.toFixed(6)}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                <div className="text-[11px] text-slate-500">Start Err</div>
                <div className="font-mono-tabular text-base font-semibold text-slate-900 mt-0.5">
                  {gradStats.startErr.toFixed(6)}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                <div className="text-[11px] text-slate-500">End Err</div>
                <div className="font-mono-tabular text-base font-semibold text-slate-900 mt-0.5">
                  {gradStats.endErr.toFixed(6)}
                </div>
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            At N = 50, central differences match the notebook result (max interior error = 0.002733; endpoint errors =
            0.002738). Contrast that with PyTorch autograd on Day 4, which achieved 0.0 first-derivative error and
            9.54×10⁻⁷ second-derivative error.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg panel-surface p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-baseline justify-between pb-3 mb-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">Why ReLU Breaks PINNs (∂²σ/∂x²)</h2>
              <div className="flex items-center gap-3 text-xs font-mono">
                <span className="text-blue-700">— Tanh″</span>
                <span className="text-amber-700">- - ReLU″ = 0</span>
              </div>
            </div>

            <svg viewBox={`0 0 ${curvatureSvg.w} ${curvatureSvg.h}`} className="w-full h-auto" role="img" aria-label="Second derivative comparison of Tanh versus ReLU">
              <line
                x1={curvatureSvg.padL}
                x2={curvatureSvg.w - curvatureSvg.padR}
                y1={curvatureSvg.yPx(0)}
                y2={curvatureSvg.yPx(0)}
                stroke="#cbd5e1"
                strokeWidth={1}
              />
              <line
                x1={curvatureSvg.xPx(0)}
                x2={curvatureSvg.xPx(0)}
                y1={curvatureSvg.padT}
                y2={curvatureSvg.h - curvatureSvg.padB}
                stroke="#e2e8f0"
                strokeWidth={1}
              />
              <text x={curvatureSvg.padL - 6} y={curvatureSvg.yPx(curvatureSvg.yMax) + 4} textAnchor="end" fontSize="10" className="font-mono fill-slate-500">
                +{curvatureSvg.yMax.toFixed(1)}
              </text>
              <text x={curvatureSvg.padL - 6} y={curvatureSvg.yPx(0) + 4} textAnchor="end" fontSize="10" className="font-mono fill-slate-500">
                0
              </text>
              <text x={curvatureSvg.padL - 6} y={curvatureSvg.yPx(curvatureSvg.yMin) + 4} textAnchor="end" fontSize="10" className="font-mono fill-slate-500">
                {curvatureSvg.yMin.toFixed(1)}
              </text>

              <path d={curvatureSvg.tanhPath} fill="none" stroke="#2563eb" strokeWidth={2.2} />
              <path d={curvatureSvg.reluPath} fill="none" stroke="#d97706" strokeWidth={2} strokeDasharray="6 4" />
            </svg>

            <div className="mt-3">
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="act-gain" className="font-medium text-slate-700">
                  Weight Scale k in σ(k·x)
                </label>
                <span className="font-mono-tabular text-slate-900">k = {actGain.toFixed(1)}</span>
              </div>
              <input
                id="act-gain"
                type="range"
                min={1}
                max={6}
                step={0.5}
                value={actGain}
                onChange={(e) => setActGain(parseFloat(e.target.value))}
                className="lab-slider"
              />
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed mt-3">
            Day 4 logged max |d²y/dx²| = 18.0824 for Tanh (MSE 0.000005) versus 0.0000 for ReLU (MSE 0.000702). Because
            ReLU is piecewise linear, its curvature vanishes almost everywhere, blinding the PDE diffusion term.
          </p>
        </div>
      </section>
    </div>
  );
};
