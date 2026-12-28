import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Download,
  Check,
  ShieldCheck,
  AlertTriangle,
  OctagonAlert,
  SlidersHorizontal,
  Info,
  X,
  Flame,
  FileText,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Repeat,
} from 'lucide-react';
import { solveHeatFd1D, generateHeatFdTimeSeriesCsv, MATERIAL_PRESETS } from '../math/heatSolvers';
import { generateFdLabReportPdf } from '../utils/fdLabReportPdf';
import { MaterialPresetSelector } from './MaterialPresetSelector';

type ColorMapId = 'blue-red' | 'coolwarm' | 'thermal' | 'viridis';

const COLOR_MAPS: {
  id: ColorMapId;
  label: string;
  leftColor: string;
  midColor: string;
  rightColor: string;
  stops: [number, number, number][];
}[] = [
  {
    id: 'blue-red',
    label: 'Blue–Red',
    leftColor: '#2563eb',
    midColor: '#f1f5f9',
    rightColor: '#dc2626',
    stops: [
      [37, 99, 235],
      [241, 245, 249],
      [220, 38, 38],
    ],
  },
  {
    id: 'coolwarm',
    label: 'Coolwarm',
    leftColor: '#3b4cc0',
    midColor: '#dddcdc',
    rightColor: '#b40426',
    stops: [
      [59, 76, 192],
      [221, 220, 220],
      [180, 4, 38],
    ],
  },
  {
    id: 'thermal',
    label: 'Thermal',
    leftColor: '#312e81',
    midColor: '#f59e0b',
    rightColor: '#b91c1c',
    stops: [
      [49, 46, 129],
      [245, 158, 11],
      [185, 28, 28],
    ],
  },
  {
    id: 'viridis',
    label: 'Viridis',
    leftColor: '#440154',
    midColor: '#21918c',
    rightColor: '#fde725',
    stops: [
      [68, 1, 84],
      [33, 145, 140],
      [253, 231, 37],
    ],
  },
];

const CrossFadeFluxRibbon: React.FC<{
  cssGradient: string;
  colorMapKey: string;
  className: string;
  ariaLabel?: string;
  children: React.ReactNode;
}> = ({ cssGradient, colorMapKey, className, ariaLabel, children }) => {
  const [prevGradient, setPrevGradient] = useState(cssGradient);
  const [activeKey, setActiveKey] = useState(colorMapKey);
  const lastGradientRef = useRef(cssGradient);

  useEffect(() => {
    if (colorMapKey !== activeKey) {
      setPrevGradient(lastGradientRef.current);
      setActiveKey(colorMapKey);
    }
    lastGradientRef.current = cssGradient;
  }, [colorMapKey, activeKey, cssGradient]);

  return (
    <div className={className} aria-label={ariaLabel}>
      {/* Previous color map layer held underneath during cross-fade */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ background: prevGradient }}
        aria-hidden="true"
      />
      {/* Active color map layer cross-fades smoothly on palette change */}
      <div
        key={activeKey}
        className="absolute inset-0 pointer-events-none flux-colormap-fade"
        style={{ background: cssGradient }}
        aria-hidden="true"
      />
      {children}
    </div>
  );
};

interface FdSolverViewProps {
  onAskAi?: (prompt: string, context: string) => void;
}

export const FdSolverView: React.FC<FdSolverViewProps> = ({ onAskAi }) => {
  const defaultPreset = MATERIAL_PRESETS.find((m) => m.id === 'benchmark') ?? MATERIAL_PRESETS[0];
  const [nx, setNx] = useState(51);
  const [alpha, setAlpha] = useState(defaultPreset.alpha);
  const [rho, setRho] = useState(defaultPreset.rho);
  const [rhoInput, setRhoInput] = useState(String(defaultPreset.rho));
  const [baseK, setBaseK] = useState(defaultPreset.k);
  const [baseCp, setBaseCp] = useState(defaultPreset.cp);
  const [dt, setDt] = useState(0.002);
  const [tEnd, setTEnd] = useState(2.0);
  const [playing, setPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [viewMode, setViewMode] = useState<'interactive' | 'original'>('interactive');
  const [compareMode, setCompareMode] = useState<'overlay' | 'side-by-side'>('overlay');
  const [showGradientMap, setShowGradientMap] = useState(false);
  const [colorMap, setColorMap] = useState<ColorMapId>('blue-red');
  const [probeIdx, setProbeIdx] = useState<number>(25);
  const [csvExported, setCsvExported] = useState(false);
  const [pdfExported, setPdfExported] = useState(false);
  const [propsTooltipPinned, setPropsTooltipPinned] = useState(false);
  const [propsTooltipHovered, setPropsTooltipHovered] = useState(false);
  const propsTooltipRef = useRef<HTMLDivElement | null>(null);
  const showPropsTooltip = propsTooltipPinned || propsTooltipHovered;

  useEffect(() => {
    if (!propsTooltipPinned) return;
    const handleOutside = (e: MouseEvent) => {
      if (propsTooltipRef.current && !propsTooltipRef.current.contains(e.target as Node)) {
        setPropsTooltipPinned(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPropsTooltipPinned(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [propsTooltipPinned]);

  const result = useMemo(() => solveHeatFd1D(nx, alpha, dt, tEnd), [nx, alpha, dt, tEnd]);

  const handleSelectMaterial = (selectedAlpha: number) => {
    const preset = MATERIAL_PRESETS.find((m) => Math.abs(m.alpha - selectedAlpha) < 0.0006);
    if (preset) {
      setBaseK(preset.k);
      setBaseCp(preset.cp);
      setRho(preset.rho);
      setRhoInput(String(preset.rho));
      setAlpha(preset.alpha);
    } else {
      setAlpha(selectedAlpha);
    }
  };

  const applyCustomDensity = (newRho: number) => {
    const clampedRho = Math.max(500, Math.min(20000, Math.round(newRho)));
    setRho(clampedRho);
    setRhoInput(String(clampedRho));
    const computedAlpha = (baseK / (clampedRho * baseCp)) * 1000;
    const clampedAlpha = Math.max(0.005, Math.min(0.2, Math.round(computedAlpha * 1000) / 1000));
    setAlpha(clampedAlpha);
  };

  const matchingPreset = useMemo(
    () =>
      MATERIAL_PRESETS.find(
        (m) => Math.abs(m.alpha - alpha) < 0.0006 && Math.abs(m.rho - rho) < 1,
      ) ?? null,
    [alpha, rho],
  );

  const handleExportCsv = () => {
    const csv = generateHeatFdTimeSeriesCsv(nx, alpha, dt, tEnd);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `aerotwin_fd1d_nx${nx}_alpha${alpha.toFixed(3)}_dt${dt.toFixed(4)}_t${tEnd.toFixed(2)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setCsvExported(true);
    window.setTimeout(() => setCsvExported(false), 1800);
  };

  const maxSimTime = result.isStable ? 3.0 : 0.7;
  const maxSimSteps = Math.max(1, Math.round(maxSimTime / dt));
  const clampedCurrentStep = Math.min(maxSimSteps, result.nSteps);
  const progressPct = Math.max(0, Math.min(100, (clampedCurrentStep / maxSimSteps) * 100));

  const jumpToStep = (step: number) => {
    setPlaying(false);
    const s = Math.max(0, Math.min(maxSimSteps, Math.round(step)));
    setTEnd(Number((s * dt).toFixed(6)));
  };

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    // Base sim-seconds per real-second at 1x speed (slower on unstable runs to show oscillations clearly)
    const baseRate = result.isStable ? 0.55 : 0.14;

    const tick = (now: number) => {
      const elapsedSec = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setTEnd((prev) => {
        const next = prev + elapsedSec * baseRate * playbackSpeed;
        if (next >= maxSimTime) {
          if (loopEnabled) {
            return 0;
          }
          setPlaying(false);
          return maxSimTime;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, result.isStable, playbackSpeed, loopEnabled, maxSimTime]);

  const applyPreset = (preset: 'stable' | 'marginal' | 'unstable') => {
    setPlaying(false);
    setViewMode('interactive');
    setNx(51);
    setBaseK(defaultPreset.k);
    setBaseCp(defaultPreset.cp);
    setRho(defaultPreset.rho);
    setRhoInput(String(defaultPreset.rho));
    setAlpha(defaultPreset.alpha);
    if (preset === 'stable') {
      setDt(0.002);
      setTEnd(2.0);
    } else if (preset === 'marginal') {
      setDt(0.0038);
      setTEnd(1.0);
    } else {
      setDt(0.0052);
      setTEnd(0.442);
    }
  };

  const cfl = useMemo(() => {
    const rCrit = 0.5;
    const dx = result.dx;
    const r = result.r;
    const dtMax = (dx * dx) / (2 * alpha);
    const dtSafe = Math.max(0.0005, Math.floor(0.5 * dtMax * 10000) / 10000);
    const utilizationPct = (r / rCrit) * 100;
    const marginPct = ((rCrit - r) / rCrit) * 100;
    const gNyquist = 1 - 4 * r;
    const gMaxAbs = Math.max(1, Math.abs(gNyquist));
    const growthPerStepPct = (gMaxAbs - 1) * 100;
    // Map r in [0, 0.75] cleanly to gauge percent [0, 100]
    const gaugeMaxR = 0.75;
    const markerPct = Math.max(0, Math.min(100, (r / gaugeMaxR) * 100));
    const sliderCannotStabilize = 0.5 * dtMax < 0.0005;

    type Regime = 'optimal' | 'damped' | 'caution' | 'unstable';
    let regime: Regime;
    let label: string;
    let shortStatus: string;
    let guidance: string;
    let badgeText: string;

    if (r <= 0.25) {
      regime = 'optimal';
      label = 'Optimal · Non-Oscillatory';
      shortStatus = 'Optimal (≤ 0.25)';
      badgeText = `Margin +${marginPct.toFixed(1)}%`;
      guidance =
        'All Fourier modes decay monotonically without sign reversal (G_min ≥ 0). Recommended baseline for coursework verification and convergence studies.';
    } else if (r <= 0.4) {
      regime = 'damped';
      label = 'Stable · Damped Oscillatory';
      shortStatus = 'Nominal (≤ 0.50)';
      badgeText = `Margin +${marginPct.toFixed(1)}%`;
      guidance = `Numerically stable (|G| ≤ 1), though high-frequency modes flip sign while decaying (G_Nyquist = ${gNyquist.toFixed(3)}).`;
    } else if (r <= 0.5) {
      regime = 'caution';
      label = 'Caution · Near CFL Limit';
      shortStatus = 'Near Limit (≤ 0.50)';
      badgeText = `Margin +${Math.max(0, marginPct).toFixed(1)}%`;
      guidance =
        'Operating with minimal headroom below r_crit = 0.50. Refining nx or increasing α will cross into instability; consider stepping down Δt.';
    } else {
      regime = 'unstable';
      label = 'CFL Violation · Diverging';
      shortStatus = 'CFL Violation';
      badgeText = `Overshoot +${Math.abs(marginPct).toFixed(1)}%`;
      guidance = `Exceeds von Neumann limit (|G_Nyquist| = ${gMaxAbs.toFixed(3)} > 1). Grid-scale errors grow ${growthPerStepPct.toFixed(1)}% per step—reduce Δt below ${dtMax.toFixed(4)} s or coarsen nx.`;
    }

    const isWarning = regime === 'caution';
    const isDanger = regime === 'unstable';
    const curveColor = isDanger ? '#dc2626' : isWarning ? '#d97706' : '#2563eb';
    const swatchClass = isDanger ? 'bg-red-600' : isWarning ? 'bg-amber-600' : 'bg-blue-600';
    const valueTextClass = isDanger ? 'text-red-600' : isWarning ? 'text-amber-700' : 'text-blue-600';
    const statusTextClass = isDanger ? 'text-red-600' : isWarning ? 'text-amber-700' : 'text-emerald-700';

    return {
      rCrit,
      dtMax,
      dtSafe,
      utilizationPct,
      marginPct,
      gNyquist,
      gMaxAbs,
      growthPerStepPct,
      markerPct,
      sliderCannotStabilize,
      regime,
      label,
      shortStatus,
      guidance,
      badgeText,
      isWarning,
      isDanger,
      curveColor,
      swatchClass,
      valueTextClass,
      statusTextClass,
    };
  }, [result.dx, result.r, alpha]);

  const snapToSafeDt = () => {
    setPlaying(false);
    if (cfl.sliderCannotStabilize) {
      // Lower nx cleanly if dt alone cannot reach r <= 0.25 within slider bounds
      const maxSafeNx = Math.max(15, Math.floor(1 + 1 / Math.sqrt((alpha * 0.0005) / 0.25)));
      const oddNx = maxSafeNx % 2 === 0 ? Math.max(15, maxSafeNx - 1) : maxSafeNx;
      setNx(Math.min(81, oddNx));
      setDt(0.0005);
    } else {
      setDt(Math.min(0.007, cfl.dtSafe));
    }
  };

  const { yMin, yMax, yTicks } = useMemo(() => {
    let maxVal = 1.05;
    let minVal = -0.05;
    if (result.hasBlowUp) {
      const bound = Math.min(Math.max(result.maxAbsU * 1.12, 1.5), 25);
      maxVal = bound;
      minVal = -bound;
    }
    const ticks: number[] = [];
    const tickCount = 5;
    for (let i = 0; i <= tickCount; i++) {
      ticks.push(minVal + ((maxVal - minVal) * i) / tickCount);
    }
    return { yMin: minVal, yMax: maxVal, yTicks: ticks };
  }, [result.hasBlowUp, result.maxAbsU]);

  const buildChart = (width: number, height: number, padL: number, padR: number, padT: number, padB: number) => {
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const xPx = (x: number) => padL + x * plotW;
    const yPx = (y: number) => {
      const clamped = Math.max(yMin, Math.min(yMax, y));
      return padT + ((yMax - clamped) / (yMax - yMin)) * plotH;
    };

    const exactPath = result.x
      .map((xi, i) => `${i === 0 ? 'M' : 'L'}${xPx(xi).toFixed(2)},${yPx(result.uExact[i]).toFixed(2)}`)
      .join(' ');

    const fdPath = result.x
      .map((xi, i) => `${i === 0 ? 'M' : 'L'}${xPx(xi).toFixed(2)},${yPx(result.uFd[i]).toFixed(2)}`)
      .join(' ');

    return { width, height, padL, padR, padT, padB, plotW, plotH, xPx, yPx, exactPath, fdPath, yTicks, yMin, yMax };
  };

  const chart = useMemo(
    () => buildChart(760, 340, 56, 24, 22, 42),
    [result, yMin, yMax, yTicks],
  );

  const sideChart = useMemo(
    () => buildChart(420, 280, 48, 16, 18, 40),
    [result, yMin, yMax, yTicks],
  );

  const maxAbsErr = useMemo(() => {
    let maxE = 0;
    for (let i = 0; i < result.x.length; i++) {
      const e = Math.abs(result.uFd[i] - result.uExact[i]);
      if (e > maxE) maxE = e;
    }
    return maxE;
  }, [result]);

  const computeGradientField = (u: number[], dx: number) => {
    const n = u.length;
    const grad: number[] = new Array(n);
    if (n < 2) return { grad: [0], maxAbs: 1 };
    grad[0] = (u[1] - u[0]) / dx;
    grad[n - 1] = (u[n - 1] - u[n - 2]) / dx;
    for (let i = 1; i < n - 1; i++) {
      grad[i] = (u[i + 1] - u[i - 1]) / (2 * dx);
    }
    let maxAbs = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.abs(grad[i]);
      if (a > maxAbs) maxAbs = a;
    }
    return { grad, maxAbs: maxAbs > 1e-12 ? maxAbs : 1 };
  };

  const activeColorMap = useMemo(
    () => COLOR_MAPS.find((cm) => cm.id === colorMap) ?? COLOR_MAPS[0],
    [colorMap],
  );

  // Sample active temperature/flux colormap over signed normalized gradient t in [-1, +1]
  // +1 (leftward flux, dT/dx > 0) maps to stop[0]; 0 maps to stop[1]; -1 (rightward flux) maps to stop[2]
  const gradientColor = (norm: number): string => {
    const t = Math.max(-1, Math.min(1, norm));
    const lerp = (a: number, b: number, f: number) => Math.round(a + (b - a) * f);
    const [cLeft, cMid, cRight] = activeColorMap.stops;
    if (t >= 0) {
      return `rgb(${lerp(cMid[0], cLeft[0], t)}, ${lerp(cMid[1], cLeft[1], t)}, ${lerp(cMid[2], cLeft[2], t)})`;
    }
    const mag = -t;
    return `rgb(${lerp(cMid[0], cRight[0], mag)}, ${lerp(cMid[1], cRight[1], mag)}, ${lerp(cMid[2], cRight[2], mag)})`;
  };

  const fluxData = useMemo(() => {
    const fd = computeGradientField(result.uFd, result.dx);
    const exact = computeGradientField(result.uExact, result.dx);
    // Use shared max scale so side-by-side gradients are visually honest
    const sharedMax = Math.max(fd.maxAbs, exact.maxAbs);
    const fdStops = result.x.map((xi, i) => ({
      offset: `${(xi * 100).toFixed(2)}%`,
      color: gradientColor(fd.grad[i] / sharedMax),
      norm: fd.grad[i] / sharedMax,
    }));
    const exactStops = result.x.map((xi, i) => ({
      offset: `${(xi * 100).toFixed(2)}%`,
      color: gradientColor(exact.grad[i] / sharedMax),
      norm: exact.grad[i] / sharedMax,
    }));
    const cssGradient = (stops: { offset: string; color: string }[]) =>
      `linear-gradient(to right, ${stops.map((s) => `${s.color} ${s.offset}`).join(', ')})`;

    return {
      fdGrad: fd.grad,
      exactGrad: exact.grad,
      sharedMax,
      fdStops,
      exactStops,
      fdCss: cssGradient(fdStops),
      exactCss: cssGradient(exactStops),
    };
  }, [result, activeColorMap]);

  const safeIdx = Math.min(Math.max(0, probeIdx), result.x.length - 1);
  const probeX = result.x[safeIdx] ?? 0;
  const probeFd = result.uFd[safeIdx] ?? 0;
  const probeExact = result.uExact[safeIdx] ?? 0;
  const probeDiff = probeFd - probeExact;
  const probeFdGrad = fluxData.fdGrad[safeIdx] ?? 0;
  const probeFdFlux = -baseK * probeFdGrad;
  const probeFluxDir =
    Math.abs(probeFdGrad) < 1e-4 * fluxData.sharedMax
      ? 'Zero Flux'
      : probeFdFlux < 0
        ? '← Left'
        : 'Right →';

  const renderFluxArrows = (
    c: { xPx: (x: number) => number; padT: number; plotH: number },
    grad: number[],
    positions: number[],
    maxShaftPx: number,
    yCenter: number,
    keyPrefix: string,
  ) => {
    return positions.map((pos, k) => {
      const idx = Math.min(result.x.length - 1, Math.round(pos * (result.x.length - 1)));
      const g = grad[idx] ?? 0;
      const norm = g / fluxData.sharedMax;
      const mag = Math.abs(norm);
      const cx = c.xPx(pos);

      // Peak / near-zero flux node: render a crisp subtle adiabatic node marker
      if (mag < 0.06) {
        return (
          <g key={`${keyPrefix}-${k}`} aria-hidden="true">
            <circle cx={cx} cy={yCenter} r={3} fill="none" stroke="#64748b" strokeWidth={1.4} />
            <circle cx={cx} cy={yCenter} r={1} fill="#64748b" />
          </g>
        );
      }

      const flowsLeft = norm > 0; // dT/dx > 0 => q'' = -k * dT/dx < 0 (flows left)
      const dir = flowsLeft ? -1 : 1;
      const color = flowsLeft ? activeColorMap.leftColor : activeColorMap.rightColor;
      const shaftHalf = Math.max(5, Math.min(maxShaftPx, maxShaftPx * (0.35 + 0.65 * mag)));
      const headLen = 5.5;
      const headHalfW = 3.6;
      const xTail = cx - dir * shaftHalf;
      const xTip = cx + dir * shaftHalf;
      const xBase = xTip - dir * headLen;
      // Faster flow where gradient is steeper, gently staggered outward from center peak
      const durationSec = (2.3 - 1.25 * Math.min(1, mag)).toFixed(2);
      const delaySec = (Math.abs(pos - 0.5) * 0.9).toFixed(2);
      const qVal = -baseK * g;

      return (
        <g
          key={`${keyPrefix}-${k}`}
          className={flowsLeft ? 'flux-vector-left' : 'flux-vector-right'}
          style={{
            animationDuration: `${durationSec}s`,
            animationDelay: `${delaySec}s`,
          }}
        >
          <title>{`x = ${result.x[idx].toFixed(2)} m · q″ = ${Math.abs(qVal) < 1000 ? qVal.toFixed(1) : qVal.toExponential(2)} W/m² (${flowsLeft ? 'left' : 'right'})`}</title>
          <line
            x1={xTail}
            y1={yCenter}
            x2={xBase}
            y2={yCenter}
            className="flux-arrow-stroke-transition"
            style={{ stroke: color }}
            strokeWidth={1.8 + 0.9 * Math.min(1, mag)}
            strokeLinecap="round"
          />
          <polygon
            points={`${xTip},${yCenter} ${xBase},${yCenter - headHalfW} ${xBase},${yCenter + headHalfW}`}
            className="flux-arrow-fill-transition"
            style={{ fill: color }}
          />
        </g>
      );
    });
  };

  const formatVal = (val: number) => (Math.abs(val) < 100 ? val.toFixed(4) : val.toExponential(2));

  const handleExportPdf = () => {
    generateFdLabReportPdf({
      result,
      nx,
      alpha,
      dt,
      tEnd,
      rho,
      baseK,
      baseCp,
      materialName: matchingPreset ? matchingPreset.name : 'Custom Alloy',
      isCustomAlloy: !matchingPreset,
      compareMode,
      showGradientMap,
      probeIdx: safeIdx,
      cfl: {
        rCrit: cfl.rCrit,
        dtMax: cfl.dtMax,
        utilizationPct: cfl.utilizationPct,
        marginPct: cfl.marginPct,
        gNyquist: cfl.gNyquist,
        gMaxAbs: cfl.gMaxAbs,
        growthPerStepPct: cfl.growthPerStepPct,
        regime: cfl.regime,
        label: cfl.label,
        badgeText: cfl.badgeText,
        guidance: cfl.guidance,
        curveColor: cfl.curveColor,
      },
      fdGrad: fluxData.fdGrad,
      exactGrad: fluxData.exactGrad,
      sharedGradMax: fluxData.sharedMax,
      maxAbsErr,
    });
    setPdfExported(true);
    window.setTimeout(() => setPdfExported(false), 1800);
  };

  const handleSvgMove = (
    e: React.MouseEvent<SVGSVGElement>,
    width: number,
    padL: number,
    plotW: number,
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const normX = (relX - padL) / plotW;
    if (normX >= 0 && normX <= 1) {
      setProbeIdx(Math.round(normX * (result.x.length - 1)));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-mono text-slate-500">Day 5 · Ported from solver_fd_1d.py</p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 mt-1">
            Explicit 1D Finite-Difference Solver &amp; CFL Stability
          </h1>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          <button
            onClick={() => setViewMode('interactive')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'interactive' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Interactive Solver
          </button>
          <button
            onClick={() => setViewMode('original')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'original' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Original Repo Figure
          </button>
        </div>
      </div>

      {viewMode === 'original' ? (
        <div className="bg-white border border-slate-200 rounded-lg panel-surface p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">
              Matplotlib Output from Imported Repo (day5_fd_stability.png)
            </h2>
            <span className="text-xs font-mono text-slate-500">nx = 51 · α = 0.05 · r = 0.25 vs r = 0.65</span>
          </div>
          <img
            src="/figures/day5_fd_stability.png"
            alt="Original Day 5 Matplotlib comparison of stable FD (r = 0.25) versus unstable CFL violation (r = 0.65)"
            className="w-full h-auto rounded-md border border-slate-200"
            referrerPolicy="no-referrer"
          />
          <p className="text-xs text-slate-600 mt-4 leading-relaxed">
            Left: Explicit scheme inside the CFL stability limit (r = 0.25 ≤ 0.5) tracks the exact analytical solution
            across t = 0.0, 0.5, 1.0, and 2.0 s with 0.000162 relative L₂ error. Right: Increasing Δt to 0.0052 s (r =
            0.65) amplifies rounding error into zig-zag oscillations reaching max |u| = 4.67 by t = 0.442 s.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Control Rail */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-lg panel-surface p-5 space-y-5">
            <div>
              <span className="text-xs font-medium text-slate-500 block mb-2">Stability Regime Presets</span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  onClick={() => applyPreset('stable')}
                  className={`px-2 py-2 text-[11px] font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    result.isStable && Math.abs(result.r - 0.25) < 0.015
                      ? 'border-blue-600 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Safe (0.25)
                </button>
                <button
                  onClick={() => applyPreset('marginal')}
                  className={`px-2 py-2 text-[11px] font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    result.isStable && result.r > 0.4 && result.r <= 0.5
                      ? 'border-amber-600 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Edge (0.48)
                </button>
                <button
                  onClick={() => applyPreset('unstable')}
                  className={`px-2 py-2 text-[11px] font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    !result.isStable
                      ? 'border-red-600 bg-red-50 text-red-700'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Blow-Up
                </button>
              </div>
            </div>

            <div className="space-y-4 pt-4 border-t border-slate-100">
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <label htmlFor="fd-nx" className="font-medium text-slate-700">
                    Spatial Nodes (nx)
                  </label>
                  <span className="font-mono-tabular text-slate-900">{nx}</span>
                </div>
                <input
                  id="fd-nx"
                  type="range"
                  min={15}
                  max={81}
                  step={2}
                  value={nx}
                  onChange={(e) => setNx(parseInt(e.target.value, 10))}
                  className="lab-slider"
                />
                <p className="text-[11px] font-mono text-slate-500 mt-1">Δx = {result.dx.toFixed(4)} m</p>
              </div>

              <div className="space-y-3">
                <MaterialPresetSelector
                  id="fd-material-preset"
                  variant="dropdown"
                  alpha={alpha}
                  onSelect={handleSelectMaterial}
                />

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <label htmlFor="fd-rho" className="font-medium text-slate-700 whitespace-nowrap">
                        Density (ρ)
                      </label>
                      {!matchingPreset && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                          Custom Alloy
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <input
                        id="fd-rho-input"
                        type="number"
                        min={500}
                        max={20000}
                        step={10}
                        value={rhoInput}
                        aria-label="Custom alloy density in kg per cubic meter"
                        onChange={(e) => {
                          const raw = e.target.value;
                          setRhoInput(raw);
                          const parsed = parseFloat(raw);
                          if (Number.isFinite(parsed) && parsed >= 500 && parsed <= 20000) {
                            const computedAlpha = (baseK / (parsed * baseCp)) * 1000;
                            setRho(Math.round(parsed));
                            setAlpha(Math.max(0.005, Math.min(0.2, Math.round(computedAlpha * 1000) / 1000)));
                          }
                        }}
                        onBlur={() => {
                          const parsed = parseFloat(rhoInput);
                          if (Number.isFinite(parsed)) {
                            applyCustomDensity(parsed);
                          } else {
                            setRhoInput(String(rho));
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            const parsed = parseFloat(rhoInput);
                            if (Number.isFinite(parsed)) {
                              applyCustomDensity(parsed);
                            } else {
                              setRhoInput(String(rho));
                            }
                          }
                        }}
                        className="w-20 px-2 py-0.5 text-right text-xs font-mono-tabular rounded border border-slate-200 bg-slate-50 focus:bg-white text-slate-900 transition-colors"
                      />
                      <span className="text-[11px] font-mono text-slate-500">kg/m³</span>
                    </div>
                  </div>
                  <input
                    id="fd-rho"
                    type="range"
                    min={500}
                    max={20000}
                    step={50}
                    value={rho}
                    onChange={(e) => applyCustomDensity(parseFloat(e.target.value))}
                    className="lab-slider"
                  />
                  <div ref={propsTooltipRef} className="relative">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                      <span>α = k / (ρ·cₚ)</span>
                      <div className="flex items-center gap-1.5">
                        <span className="tabular-nums">
                          k={baseK} · cₚ={baseCp}
                        </span>
                        <button
                          type="button"
                          aria-label="Show thermal conductivity and specific heat properties"
                          aria-expanded={showPropsTooltip}
                          aria-controls="fd-material-props-card"
                          onMouseEnter={() => setPropsTooltipHovered(true)}
                          onMouseLeave={() => setPropsTooltipHovered(false)}
                          onFocus={() => setPropsTooltipHovered(true)}
                          onBlur={() => setPropsTooltipHovered(false)}
                          onClick={() => setPropsTooltipPinned((v) => !v)}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-sans font-medium transition-colors cursor-pointer ${
                            showPropsTooltip
                              ? 'border-blue-600 bg-blue-50 text-blue-700'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <Info className="w-3 h-3" aria-hidden="true" />
                          <span>Properties</span>
                        </button>
                      </div>
                    </div>

                    {showPropsTooltip && (
                      <div
                        id="fd-material-props-card"
                        role="tooltip"
                        onMouseEnter={() => setPropsTooltipHovered(true)}
                        onMouseLeave={() => setPropsTooltipHovered(false)}
                        className="absolute left-0 right-0 top-full pt-2 z-30"
                      >
                        <div className="rounded-lg border border-slate-200 bg-white shadow-lg p-3.5 space-y-3 text-left">
                        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
                          <div>
                            <div className="text-xs font-semibold text-slate-900">
                              {matchingPreset ? matchingPreset.name : 'Custom Alloy'} · Thermal Properties
                            </div>
                            <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                              {matchingPreset
                                ? matchingPreset.note
                                : `Modified density (ρ = ${rho} kg/m³) with k = ${baseK} W/(m·K), cₚ = ${baseCp} J/(kg·K)`}
                            </div>
                          </div>
                          {propsTooltipPinned && (
                            <button
                              type="button"
                              onClick={() => {
                                setPropsTooltipPinned(false);
                                setPropsTooltipHovered(false);
                              }}
                              aria-label="Close material properties card"
                              className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        {/* Active Material Thermophysical Properties */}
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div className="rounded bg-slate-50 border border-slate-200 p-2">
                            <div className="text-slate-500">Conductivity (k)</div>
                            <div className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                              {baseK} W/(m·K)
                            </div>
                          </div>
                          <div className="rounded bg-slate-50 border border-slate-200 p-2">
                            <div className="text-slate-500">Specific Heat (cₚ)</div>
                            <div className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                              {baseCp} J/(kg·K)
                            </div>
                          </div>
                          <div className="rounded bg-slate-50 border border-slate-200 p-2">
                            <div className="text-slate-500">Density (ρ)</div>
                            <div className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                              {rho.toLocaleString()} kg/m³
                            </div>
                          </div>
                          <div className="rounded bg-slate-50 border border-slate-200 p-2">
                            <div className="text-slate-500">Heat Cap. (ρ·cₚ)</div>
                            <div className="font-mono-tabular font-semibold text-slate-900 mt-0.5">
                              {((rho * baseCp) / 1e6).toFixed(2)} MJ/(m³·K)
                            </div>
                          </div>
                        </div>

                        {/* Preset Reference Comparison Table */}
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                            Reference Table (Click to Apply)
                          </div>
                          <div className="overflow-x-auto rounded border border-slate-200">
                            <table className="w-full text-[10.5px] font-mono-tabular border-collapse">
                              <thead className="bg-slate-50 text-slate-500 font-sans">
                                <tr>
                                  <th className="text-left font-medium px-2 py-1">Material</th>
                                  <th className="text-right font-medium px-1.5 py-1">k</th>
                                  <th className="text-right font-medium px-1.5 py-1">cₚ</th>
                                  <th className="text-right font-medium px-2 py-1">ρ</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {MATERIAL_PRESETS.filter((m) => m.id !== 'benchmark').map((m) => {
                                  const isSelected = matchingPreset?.id === m.id;
                                  return (
                                    <tr
                                      key={m.id}
                                      onClick={() => handleSelectMaterial(m.alpha)}
                                      className={`cursor-pointer transition-colors ${
                                        isSelected
                                          ? 'bg-blue-50 text-blue-800'
                                          : 'text-slate-700 hover:bg-slate-50'
                                      }`}
                                    >
                                      <td className="px-2 py-1 font-sans font-medium whitespace-nowrap">
                                        {m.name}
                                      </td>
                                      <td className="px-1.5 py-1 text-right">{m.k}</td>
                                      <td className="px-1.5 py-1 text-right">{m.cp}</td>
                                      <td className="px-2 py-1 text-right">{m.rho}</td>
                                    </tr>
                                  );
                                })}
                                {!matchingPreset && (
                                  <tr className="bg-blue-50 text-blue-800">
                                    <td className="px-2 py-1 font-sans font-medium whitespace-nowrap">
                                      Custom Alloy
                                    </td>
                                    <td className="px-1.5 py-1 text-right">{baseK}</td>
                                    <td className="px-1.5 py-1 text-right">{baseCp}</td>
                                    <td className="px-2 py-1 text-right">{rho}</td>
                                  </tr>
                                )}
                              </tbody>
                            </table>
                          </div>
                          <p className="text-[10px] text-slate-500">
                            Units: k in W/(m·K) · cₚ in J/(kg·K) · ρ in kg/m³ · Click Properties to pin.
                          </p>
                        </div>
                      </div>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <label htmlFor="fd-alpha" className="font-medium text-slate-700">
                      Diffusivity (α)
                    </label>
                    <span className="font-mono-tabular text-slate-900">{alpha.toFixed(3)} m²/s</span>
                  </div>
                  <input
                    id="fd-alpha"
                    type="range"
                    min={0.005}
                    max={0.2}
                    step={0.001}
                    value={alpha}
                    onChange={(e) => setAlpha(parseFloat(e.target.value))}
                    className="lab-slider"
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <label htmlFor="fd-dt" className="font-medium text-slate-700">
                    Time Step (Δt)
                  </label>
                  <span className="font-mono-tabular text-slate-900">{dt.toFixed(4)} s</span>
                </div>
                <input
                  id="fd-dt"
                  type="range"
                  min={0.0005}
                  max={0.007}
                  step={0.0001}
                  value={dt}
                  onChange={(e) => setDt(parseFloat(e.target.value))}
                  className="lab-slider"
                />
                <div className="flex items-center justify-between text-[11px] font-mono-tabular mt-1">
                  <span className="text-slate-500">Δt_max = {cfl.dtMax.toFixed(4)} s</span>
                  <span className={cfl.statusTextClass}>{cfl.utilizationPct.toFixed(0)}% of limit</span>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <label htmlFor="fd-tend" className="font-medium text-slate-700">
                    Simulation Time (t)
                  </label>
                  <span className="font-mono-tabular text-slate-900">{tEnd.toFixed(3)} s</span>
                </div>
                <input
                  id="fd-tend"
                  type="range"
                  min={0}
                  max={result.isStable ? 3.0 : 0.7}
                  step={0.002}
                  value={Math.min(tEnd, result.isStable ? 3.0 : 0.7)}
                  onChange={(e) => {
                    setPlaying(false);
                    setTEnd(parseFloat(e.target.value));
                  }}
                  className="lab-slider"
                />
                <p className="text-[11px] font-mono text-slate-500 mt-1">{result.nSteps} explicit FTCS steps</p>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-4 border-t border-slate-100">
              <button
                onClick={() => {
                  if (!playing && tEnd >= (result.isStable ? 2.5 : 0.6)) setTEnd(0);
                  setPlaying((p) => !p);
                }}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors cursor-pointer"
              >
                {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {playing ? 'Pause' : 'Play Time'}
              </button>
              <button
                onClick={() => applyPreset('stable')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
                aria-label="Reset FD solver defaults"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>
          </aside>

          {/* Main Viewport */}
          <section className="lg:col-span-8 space-y-4">
            {/* Telemetry Readout Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white border border-slate-200 rounded-lg panel-surface p-4">
                <div className="text-[11px] font-medium text-slate-500">Diffusion Number r</div>
                <div
                  className={`font-mono-tabular text-xl font-semibold mt-1 ${
                    cfl.isDanger ? 'text-red-600' : cfl.isWarning ? 'text-amber-700' : 'text-slate-900'
                  }`}
                >
                  {result.r.toFixed(3)}
                </div>
                <div className={`text-[11px] font-mono mt-1 ${cfl.statusTextClass}`}>
                  {cfl.shortStatus}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg panel-surface p-4">
                <div className="text-[11px] font-medium text-slate-500">Relative L₂ Error</div>
                <div className="font-mono-tabular text-xl font-semibold text-slate-900 mt-1">
                  {result.relL2 < 10 ? result.relL2.toFixed(6) : result.relL2.toExponential(2)}
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-1">vs exact u(x, t)</div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg panel-surface p-4">
                <div className="text-[11px] font-medium text-slate-500">Max |u_FD|</div>
                <div className="font-mono-tabular text-xl font-semibold text-slate-900 mt-1">
                  {result.maxAbsU < 100 ? result.maxAbsU.toFixed(4) : result.maxAbsU.toExponential(2)}
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-1">
                  exact {result.maxAbsExact.toFixed(4)}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg panel-surface p-4">
                <div className="text-[11px] font-medium text-slate-500">Probe x = {probeX.toFixed(2)} m</div>
                <div className="font-mono-tabular text-xl font-semibold text-slate-900 mt-1">
                  {Math.abs(probeFd) < 100 ? probeFd.toFixed(4) : probeFd.toExponential(1)}
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-1">
                  |err| {Math.abs(probeFd - probeExact).toExponential(1)}
                </div>
              </div>
            </div>

            {/* Live CFL Stability Margin & von Neumann Alert Panel */}
            <div
              role={cfl.isDanger ? 'alert' : 'status'}
              aria-live="polite"
              className={`rounded-lg border p-4 space-y-3 transition-colors ${
                cfl.isDanger
                  ? 'bg-red-50 border-red-200'
                  : cfl.isWarning
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-emerald-50 border-emerald-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {cfl.isDanger ? (
                    <OctagonAlert className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                  ) : cfl.isWarning ? (
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  )}
                  <span className={`text-xs font-semibold ${cfl.statusTextClass}`}>{cfl.label}</span>
                  <span
                    className={`font-mono-tabular text-[11px] font-semibold px-2 py-0.5 rounded bg-white/90 border whitespace-nowrap ${
                      cfl.isDanger
                        ? 'border-red-200 text-red-700'
                        : cfl.isWarning
                          ? 'border-amber-200 text-amber-800'
                          : 'border-emerald-200 text-emerald-800'
                    }`}
                  >
                    {cfl.badgeText}
                  </span>
                </div>

                {(cfl.isWarning || cfl.isDanger) && (
                  <button
                    type="button"
                    onClick={snapToSafeDt}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                      cfl.isDanger
                        ? 'bg-white border-red-200 text-red-700 hover:bg-red-50'
                        : 'bg-white border-amber-200 text-amber-800 hover:bg-amber-50'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                    {cfl.sliderCannotStabilize ? 'Auto-Stabilize Grid & Δt' : `Set Safe Δt (${cfl.dtSafe.toFixed(4)} s)`}
                  </button>
                )}
              </div>

              {/* Calibrated CFL Gauge Track: r in [0, 0.75] */}
              <div className="space-y-1">
                <div className="relative h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200/70">
                  {/* Optimal zone: 0 -> 0.25 (33.33%) */}
                  <div className="h-full bg-emerald-500/80" style={{ width: '33.33%' }} />
                  {/* Stable damped zone: 0.25 -> 0.40 (20.0%) */}
                  <div className="h-full bg-emerald-400/70" style={{ width: '20%' }} />
                  {/* Marginal caution zone: 0.40 -> 0.50 (13.33%) */}
                  <div className="h-full bg-amber-400/85" style={{ width: '13.34%' }} />
                  {/* Unstable violation zone: 0.50 -> 0.75 (33.33%) */}
                  <div className="h-full bg-red-500/80" style={{ width: '33.33%' }} />

                  {/* Critical boundary marker at r = 0.50 (66.67%) */}
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-900/75 dark:bg-slate-100/85"
                    style={{ left: '66.67%' }}
                    aria-hidden="true"
                  />

                  {/* Live r indicator marker */}
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white dark:bg-slate-950 border-2 border-slate-900 dark:border-slate-100 shadow-sm transition-all duration-150"
                    style={{ left: `${cfl.markerPct}%` }}
                    title={`Current r = ${result.r.toFixed(4)}`}
                  />
                </div>
                <div className="relative h-3.5 text-[10px] font-mono-tabular text-slate-600 select-none">
                  <span className="absolute left-0">0.00</span>
                  <span className="absolute -translate-x-1/2" style={{ left: '33.33%' }}>
                    0.25
                  </span>
                  <span className="absolute -translate-x-1/2" style={{ left: '53.33%' }}>
                    0.40
                  </span>
                  <span className="absolute -translate-x-1/2 font-semibold text-slate-900" style={{ left: '66.67%' }}>
                    r_crit = 0.50
                  </span>
                  <span className="absolute right-0">0.75+</span>
                </div>
              </div>

              <p className="text-xs text-slate-700 leading-relaxed">{cfl.guidance}</p>

              {/* Quantitative von Neumann Diagnostics Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2.5 border-t border-slate-200/80 text-[11px] font-mono-tabular">
                <div>
                  <div className="text-slate-500 font-sans">Critical Limit Δt_max</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{cfl.dtMax.toFixed(5)} s</div>
                </div>
                <div>
                  <div className="text-slate-500 font-sans">Limit Utilization</div>
                  <div className={`font-semibold mt-0.5 ${cfl.statusTextClass}`}>
                    {cfl.utilizationPct.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 font-sans">Nyquist Factor G(π)</div>
                  <div className={`font-semibold mt-0.5 ${cfl.isDanger ? 'text-red-600' : 'text-slate-900'}`}>
                    {cfl.gNyquist.toFixed(3)} {cfl.isDanger ? `(|G| > 1)` : `(|G| ≤ 1)`}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 font-sans">Discretization Order</div>
                  <div className="font-semibold text-slate-900 mt-0.5">O(Δt, Δx²) · FTCS</div>
                </div>
              </div>
            </div>

            {/* Chart */}
            <div className="bg-white border border-slate-200 rounded-lg panel-surface p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-4 border-b border-slate-100">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm font-semibold text-slate-900">
                    Temperature Profile u(x, t = {tEnd.toFixed(3)} s)
                  </span>
                  {compareMode === 'overlay' ? (
                    <div className="flex items-center gap-3 text-xs font-mono text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-slate-900 dark:bg-slate-200 inline-block" aria-hidden="true" />
                        Exact
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className={`w-3 h-0.5 inline-block ${cfl.swatchClass}`}
                          aria-hidden="true"
                        />
                        Explicit FTCS
                      </span>
                    </div>
                  ) : (
                    <span className="text-[11px] font-mono text-slate-500">
                      Shared y-scale [{yMin.toFixed(Math.abs(yMax) > 3 ? 1 : 2)}, {yMax.toFixed(Math.abs(yMax) > 3 ? 1 : 2)}]
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md border border-slate-200"
                    role="group"
                    aria-label="Chart comparison layout"
                  >
                    <button
                      type="button"
                      aria-pressed={compareMode === 'overlay'}
                      onClick={() => setCompareMode('overlay')}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        compareMode === 'overlay'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Overlay
                    </button>
                    <button
                      type="button"
                      aria-pressed={compareMode === 'side-by-side'}
                      onClick={() => setCompareMode('side-by-side')}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        compareMode === 'side-by-side'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Side-by-Side
                    </button>
                  </div>

                  <button
                    type="button"
                    aria-pressed={showGradientMap}
                    onClick={() => setShowGradientMap((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      showGradientMap
                        ? 'border-blue-600 bg-blue-50 text-blue-700'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                    title="Toggle temperature gradient color map (∂u/∂x) showing Fourier thermal flux direction"
                    aria-label="Toggle temperature gradient color map for thermal flux direction"
                  >
                    <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                    Flux Map
                  </button>

                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      csvExported
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                    title="Download explicit FTCS and exact analytical time-series data as CSV"
                    aria-label="Export FD solver and exact analytical time-series data as CSV"
                  >
                    {csvExported ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                    {csvExported ? 'Exported' : 'Export CSV'}
                  </button>

                  <button
                    type="button"
                    onClick={handleExportPdf}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      pdfExported
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
                    }`}
                    title="Generate a formatted 2-page PDF laboratory report with embedded charts, parameters, and error table"
                    aria-label="Export formatted PDF laboratory report"
                  >
                    {pdfExported ? <Check className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
                    {pdfExported ? 'PDF Saved' : 'Export PDF'}
                  </button>
                </div>
              </div>

              {compareMode === 'overlay' ? (
                <div className="space-y-3">
                  <div className="w-full overflow-x-auto">
                    <svg
                      viewBox={`0 0 ${chart.width} ${chart.height}`}
                      className="w-full h-auto cursor-crosshair select-none"
                      onMouseMove={(e) => handleSvgMove(e, chart.width, chart.padL, chart.plotW)}
                      role="img"
                      aria-label="1D finite-difference simulation versus exact solution overlay"
                    >
                      <defs>
                        <linearGradient id="fd-flux-grad-overlay" x1="0%" y1="0%" x2="100%" y2="0%">
                          {fluxData.fdStops.map((s, i) => (
                            <stop
                              key={i}
                              offset={s.offset}
                              className="flux-stop-transition"
                              style={{ stopColor: s.color }}
                            />
                          ))}
                        </linearGradient>
                      </defs>

                      <g
                        className="flux-overlay-transition pointer-events-none"
                        style={{ opacity: showGradientMap ? 1 : 0 }}
                        aria-hidden={!showGradientMap}
                      >
                        <rect
                          x={chart.padL}
                          y={chart.padT}
                          width={chart.plotW}
                          height={chart.plotH}
                          fill="url(#fd-flux-grad-overlay)"
                          opacity={0.2}
                        />
                        {showGradientMap && (
                          <>
                            {renderFluxArrows(
                              chart,
                              fluxData.fdGrad,
                              [0.08, 0.19, 0.3, 0.4, 0.5, 0.6, 0.7, 0.81, 0.92],
                              17,
                              chart.padT + chart.plotH - 22,
                              'ov-bot',
                            )}
                            {renderFluxArrows(
                              chart,
                              fluxData.fdGrad,
                              [0.14, 0.28, 0.42, 0.58, 0.72, 0.86],
                              14,
                              chart.padT + 22,
                              'ov-top',
                            )}
                          </>
                        )}
                      </g>

                      {chart.yTicks.map((tick, i) => (
                        <g key={i}>
                          <line
                            x1={chart.padL}
                            x2={chart.width - chart.padR}
                            y1={chart.yPx(tick)}
                            y2={chart.yPx(tick)}
                            stroke={Math.abs(tick) < 1e-6 ? '#94a3b8' : '#e2e8f0'}
                            strokeWidth={1}
                          />
                          <text
                            x={chart.padL - 8}
                            y={chart.yPx(tick) + 4}
                            textAnchor="end"
                            fontSize="11"
                            className="font-mono fill-slate-500"
                          >
                            {tick.toFixed(Math.abs(chart.yMax) > 3 ? 1 : 2)}
                          </text>
                        </g>
                      ))}

                      {[0, 0.25, 0.5, 0.75, 1.0].map((tick) => (
                        <text
                          key={tick}
                          x={chart.xPx(tick)}
                          y={chart.height - chart.padB + 18}
                          textAnchor="middle"
                          fontSize="11"
                          className="font-mono fill-slate-500"
                        >
                          {tick.toFixed(2)}
                        </text>
                      ))}

                      <path d={chart.exactPath} fill="none" stroke="#0f172a" strokeWidth={2.2} />
                      <path
                        d={chart.fdPath}
                        fill="none"
                        stroke={cfl.curveColor}
                        strokeWidth={1.6}
                      />

                      {result.x.map((xi, i) => {
                        if (result.isStable && i % 2 !== 0 && i !== result.x.length - 1) return null;
                        return (
                          <circle
                            key={i}
                            cx={chart.xPx(xi)}
                            cy={chart.yPx(result.uFd[i])}
                            r={result.isStable ? 2.6 : 2.3}
                            fill={cfl.curveColor}
                          />
                        );
                      })}

                      <line
                        x1={chart.xPx(probeX)}
                        x2={chart.xPx(probeX)}
                        y1={chart.padT}
                        y2={chart.height - chart.padB}
                        stroke="#64748b"
                        strokeWidth={1}
                        strokeDasharray="3 3"
                      />

                      <text
                        x={chart.padL + chart.plotW / 2}
                        y={chart.height - 6}
                        textAnchor="middle"
                        fontSize="11"
                        className="font-mono fill-slate-600"
                      >
                        Rod position x (m)
                      </text>
                    </svg>
                  </div>

                  <div className="flux-panel-collapse" data-open={showGradientMap}>
                    <div className="flux-panel-inner">
                      <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-slate-800">
                            Thermal Flux Direction Map · Fourier’s Law (q″ = −k·∂u/∂x)
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <div
                              className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-200/70 border border-slate-200"
                              role="group"
                              aria-label="Temperature color map palette"
                            >
                              {COLOR_MAPS.map((cm) => (
                                <button
                                  key={cm.id}
                                  type="button"
                                  aria-pressed={colorMap === cm.id}
                                  onClick={() => setColorMap(cm.id)}
                                  className={`px-2 py-0.5 text-[10.5px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                                    colorMap === cm.id
                                      ? 'bg-white text-slate-900 shadow-sm'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  {cm.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                        <CrossFadeFluxRibbon
                          cssGradient={fluxData.fdCss}
                          colorMapKey={colorMap}
                          className="relative h-6 w-full rounded border border-slate-200 overflow-hidden flex items-center justify-between px-2"
                          ariaLabel="Temperature gradient color bar showing heat flux direction along the rod"
                        >
                          {[0.08, 0.22, 0.36, 0.5, 0.64, 0.78, 0.92].map((pos) => {
                            const idx = Math.min(result.x.length - 1, Math.round(pos * (result.x.length - 1)));
                            const norm = fluxData.fdGrad[idx] / fluxData.sharedMax;
                            const sym = Math.abs(norm) < 0.08 ? '0' : norm > 0 ? '←' : '→';
                            return (
                              <span
                                key={pos}
                                className={`relative z-10 text-xs font-bold leading-none drop-shadow-sm ${
                                  Math.abs(norm) >= 0.08 ? (norm > 0 ? 'flux-vector-left' : 'flux-vector-right') : ''
                                }`}
                                style={{
                                  color: colorMap === 'viridis' && norm < -0.25 ? '#1e293b' : Math.abs(norm) < 0.22 ? '#475569' : '#ffffff',
                                  animationDuration: `${(2.3 - 1.2 * Math.min(1, Math.abs(norm))).toFixed(2)}s`,
                                  animationDelay: `${(Math.abs(pos - 0.5) * 0.9).toFixed(2)}s`,
                                }}
                                aria-hidden="true"
                              >
                                {sym}
                              </span>
                            );
                          })}
                          <span
                            className="absolute top-0 bottom-0 z-10 w-0.5 bg-slate-900/80 dark:bg-white/90"
                            style={{ left: `${probeX * 100}%` }}
                            aria-hidden="true"
                          />
                        </CrossFadeFluxRibbon>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-slate-500">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-sm inline-block transition-colors duration-400"
                              style={{ backgroundColor: activeColorMap.leftColor }}
                              aria-hidden="true"
                            />
                            ← Left (∂u/∂x &gt; 0, q″ &lt; 0)
                          </span>
                          <span className="font-mono-tabular text-slate-600">
                            Probe: ∂u/∂x = {probeFdGrad >= 0 ? '+' : ''}
                            {probeFdGrad.toFixed(2)} · q″ ={' '}
                            <strong className="text-slate-900">
                              {Math.abs(probeFdFlux) < 1000 ? probeFdFlux.toFixed(1) : probeFdFlux.toExponential(2)} W/m²
                            </strong>{' '}
                            ({probeFluxDir})
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-sm inline-block transition-colors duration-400"
                              style={{ backgroundColor: activeColorMap.rightColor }}
                              aria-hidden="true"
                            />
                            Right (∂u/∂x &lt; 0, q″ &gt; 0) →
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Left Panel: Explicit FTCS */}
                    <div className="border border-slate-200 rounded-md bg-slate-50 p-3">
                      <div className="flex items-center justify-between gap-2 mb-2 px-1">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                          <span
                            className={`w-2.5 h-0.5 inline-block ${cfl.swatchClass}`}
                            aria-hidden="true"
                          />
                          Explicit FTCS
                        </span>
                        <span className={`text-[11px] font-mono-tabular ${cfl.valueTextClass}`}>
                          u_FD = {formatVal(probeFd)}
                        </span>
                      </div>
                      <svg
                        viewBox={`0 0 ${sideChart.width} ${sideChart.height}`}
                        className="w-full h-auto cursor-crosshair select-none"
                        onMouseMove={(e) => handleSvgMove(e, sideChart.width, sideChart.padL, sideChart.plotW)}
                        role="img"
                        aria-label="Explicit FTCS finite-difference temperature profile"
                      >
                        {sideChart.yTicks.map((tick, i) => (
                          <g key={i}>
                            <line
                              x1={sideChart.padL}
                              x2={sideChart.width - sideChart.padR}
                              y1={sideChart.yPx(tick)}
                              y2={sideChart.yPx(tick)}
                              stroke={Math.abs(tick) < 1e-6 ? '#94a3b8' : '#e2e8f0'}
                              strokeWidth={1}
                            />
                            <text
                              x={sideChart.padL - 7}
                              y={sideChart.yPx(tick) + 4}
                              textAnchor="end"
                              fontSize="10.5"
                              className="font-mono fill-slate-500"
                            >
                              {tick.toFixed(Math.abs(sideChart.yMax) > 3 ? 1 : 2)}
                            </text>
                          </g>
                        ))}

                        {[0, 0.25, 0.5, 0.75, 1.0].map((tick) => (
                          <text
                            key={tick}
                            x={sideChart.xPx(tick)}
                            y={sideChart.height - sideChart.padB + 16}
                            textAnchor="middle"
                            fontSize="10.5"
                            className="font-mono fill-slate-500"
                          >
                            {tick.toFixed(2)}
                          </text>
                        ))}

                        <defs>
                          <linearGradient id="fd-flux-grad-side-fd" x1="0%" y1="0%" x2="100%" y2="0%">
                            {fluxData.fdStops.map((s, i) => (
                              <stop
                                key={i}
                                offset={s.offset}
                                className="flux-stop-transition"
                                style={{ stopColor: s.color }}
                              />
                            ))}
                          </linearGradient>
                        </defs>
                        <g
                          className="flux-overlay-transition pointer-events-none"
                          style={{ opacity: showGradientMap ? 1 : 0 }}
                          aria-hidden={!showGradientMap}
                        >
                          <rect
                            x={sideChart.padL}
                            y={sideChart.padT}
                            width={sideChart.plotW}
                            height={sideChart.plotH}
                            fill="url(#fd-flux-grad-side-fd)"
                            opacity={0.2}
                          />
                          {showGradientMap &&
                            renderFluxArrows(
                              sideChart,
                              fluxData.fdGrad,
                              [0.12, 0.26, 0.39, 0.5, 0.61, 0.74, 0.88],
                              13,
                              sideChart.padT + sideChart.plotH - 19,
                              'sd-fd-bot',
                            )}
                        </g>
                        <path
                          d={sideChart.fdPath}
                          fill="none"
                          stroke={cfl.curveColor}
                          strokeWidth={1.8}
                        />

                        {result.x.map((xi, i) => {
                          if (result.isStable && i % 2 !== 0 && i !== result.x.length - 1) return null;
                          return (
                            <circle
                              key={i}
                              cx={sideChart.xPx(xi)}
                              cy={sideChart.yPx(result.uFd[i])}
                              r={result.isStable ? 2.4 : 2.1}
                              fill={cfl.curveColor}
                            />
                          );
                        })}

                        <line
                          x1={sideChart.xPx(probeX)}
                          x2={sideChart.xPx(probeX)}
                          y1={sideChart.padT}
                          y2={sideChart.height - sideChart.padB}
                          stroke="#64748b"
                          strokeWidth={1}
                          strokeDasharray="3 3"
                        />
                        <circle
                          cx={sideChart.xPx(probeX)}
                          cy={sideChart.yPx(probeFd)}
                          r={4}
                          fill={cfl.curveColor}
                          className="stroke-white dark:stroke-[#0b1120]"
                          strokeWidth={1.5}
                        />

                        <text
                          x={sideChart.padL + sideChart.plotW / 2}
                          y={sideChart.height - 6}
                          textAnchor="middle"
                          fontSize="10.5"
                          className="font-mono fill-slate-600"
                        >
                          Rod position x (m)
                        </text>
                      </svg>
                      <div className="flux-panel-collapse" data-open={showGradientMap}>
                        <div className="flux-panel-inner">
                          <div className="mt-2 px-1 space-y-1">
                            <CrossFadeFluxRibbon
                              cssGradient={fluxData.fdCss}
                              colorMapKey={colorMap}
                              className="relative h-4 w-full rounded border border-slate-200 overflow-hidden flex items-center justify-between px-1.5"
                            >
                              {[0.12, 0.3, 0.5, 0.7, 0.88].map((pos) => {
                                const idx = Math.min(result.x.length - 1, Math.round(pos * (result.x.length - 1)));
                                const norm = fluxData.fdGrad[idx] / fluxData.sharedMax;
                                return (
                                  <span
                                    key={pos}
                                    className={`relative z-10 text-[10px] font-bold leading-none ${
                                      Math.abs(norm) >= 0.08 ? (norm > 0 ? 'flux-vector-left' : 'flux-vector-right') : ''
                                    }`}
                                    style={{
                                      color: colorMap === 'viridis' && norm < -0.25 ? '#1e293b' : Math.abs(norm) < 0.22 ? '#475569' : '#ffffff',
                                      animationDuration: `${(2.3 - 1.2 * Math.min(1, Math.abs(norm))).toFixed(2)}s`,
                                      animationDelay: `${(Math.abs(pos - 0.5) * 0.9).toFixed(2)}s`,
                                    }}
                                    aria-hidden="true"
                                  >
                                    {Math.abs(norm) < 0.08 ? '0' : norm > 0 ? '←' : '→'}
                                  </span>
                                );
                              })}
                              <span
                                className="absolute top-0 bottom-0 z-10 w-0.5 bg-slate-900/80 dark:bg-white/90"
                                style={{ left: `${probeX * 100}%` }}
                                aria-hidden="true"
                              />
                            </CrossFadeFluxRibbon>
                            <div className="text-[10px] font-mono text-slate-500 flex justify-between">
                              <span>FTCS flux dir.</span>
                              <span>{probeFluxDir}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Right Panel: Exact Analytical */}
                    <div className="border border-slate-200 rounded-md bg-slate-50 p-3">
                      <div className="flex items-center justify-between gap-2 mb-2 px-1">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                          <span className="w-2.5 h-0.5 bg-slate-900 dark:bg-slate-200 inline-block" aria-hidden="true" />
                          Exact Analytical
                        </span>
                        <span className="text-[11px] font-mono-tabular text-slate-700">
                          u_exact = {formatVal(probeExact)}
                        </span>
                      </div>
                      <svg
                        viewBox={`0 0 ${sideChart.width} ${sideChart.height}`}
                        className="w-full h-auto cursor-crosshair select-none"
                        onMouseMove={(e) => handleSvgMove(e, sideChart.width, sideChart.padL, sideChart.plotW)}
                        role="img"
                        aria-label="Exact analytical temperature profile"
                      >
                        {sideChart.yTicks.map((tick, i) => (
                          <g key={i}>
                            <line
                              x1={sideChart.padL}
                              x2={sideChart.width - sideChart.padR}
                              y1={sideChart.yPx(tick)}
                              y2={sideChart.yPx(tick)}
                              stroke={Math.abs(tick) < 1e-6 ? '#94a3b8' : '#e2e8f0'}
                              strokeWidth={1}
                            />
                            <text
                              x={sideChart.padL - 7}
                              y={sideChart.yPx(tick) + 4}
                              textAnchor="end"
                              fontSize="10.5"
                              className="font-mono fill-slate-500"
                            >
                              {tick.toFixed(Math.abs(sideChart.yMax) > 3 ? 1 : 2)}
                            </text>
                          </g>
                        ))}

                        {[0, 0.25, 0.5, 0.75, 1.0].map((tick) => (
                          <text
                            key={tick}
                            x={sideChart.xPx(tick)}
                            y={sideChart.height - sideChart.padB + 16}
                            textAnchor="middle"
                            fontSize="10.5"
                            className="font-mono fill-slate-500"
                          >
                            {tick.toFixed(2)}
                          </text>
                        ))}

                        <defs>
                          <linearGradient id="fd-flux-grad-side-exact" x1="0%" y1="0%" x2="100%" y2="0%">
                            {fluxData.exactStops.map((s, i) => (
                              <stop
                                key={i}
                                offset={s.offset}
                                className="flux-stop-transition"
                                style={{ stopColor: s.color }}
                              />
                            ))}
                          </linearGradient>
                        </defs>
                        <g
                          className="flux-overlay-transition pointer-events-none"
                          style={{ opacity: showGradientMap ? 1 : 0 }}
                          aria-hidden={!showGradientMap}
                        >
                          <rect
                            x={sideChart.padL}
                            y={sideChart.padT}
                            width={sideChart.plotW}
                            height={sideChart.plotH}
                            fill="url(#fd-flux-grad-side-exact)"
                            opacity={0.2}
                          />
                          {showGradientMap &&
                            renderFluxArrows(
                              sideChart,
                              fluxData.exactGrad,
                              [0.12, 0.26, 0.39, 0.5, 0.61, 0.74, 0.88],
                              13,
                              sideChart.padT + sideChart.plotH - 19,
                              'sd-ex-bot',
                            )}
                        </g>
                        <path d={sideChart.exactPath} fill="none" stroke="#0f172a" strokeWidth={2.1} />

                        <line
                          x1={sideChart.xPx(probeX)}
                          x2={sideChart.xPx(probeX)}
                          y1={sideChart.padT}
                          y2={sideChart.height - sideChart.padB}
                          stroke="#64748b"
                          strokeWidth={1}
                          strokeDasharray="3 3"
                        />
                        <circle
                          cx={sideChart.xPx(probeX)}
                          cy={sideChart.yPx(probeExact)}
                          r={4}
                          className="fill-slate-900 dark:fill-slate-200 stroke-white dark:stroke-[#0b1120]"
                          strokeWidth={1.5}
                        />

                        <text
                          x={sideChart.padL + sideChart.plotW / 2}
                          y={sideChart.height - 6}
                          textAnchor="middle"
                          fontSize="10.5"
                          className="font-mono fill-slate-600"
                        >
                          Rod position x (m)
                        </text>
                      </svg>
                      <div className="flux-panel-collapse" data-open={showGradientMap}>
                        <div className="flux-panel-inner">
                          <div className="mt-2 px-1 space-y-1">
                            <CrossFadeFluxRibbon
                              cssGradient={fluxData.exactCss}
                              colorMapKey={colorMap}
                              className="relative h-4 w-full rounded border border-slate-200 overflow-hidden flex items-center justify-between px-1.5"
                            >
                              {[0.12, 0.3, 0.5, 0.7, 0.88].map((pos) => {
                                const idx = Math.min(result.x.length - 1, Math.round(pos * (result.x.length - 1)));
                                const norm = fluxData.exactGrad[idx] / fluxData.sharedMax;
                                return (
                                  <span
                                    key={pos}
                                    className={`relative z-10 text-[10px] font-bold leading-none ${
                                      Math.abs(norm) >= 0.08 ? (norm > 0 ? 'flux-vector-left' : 'flux-vector-right') : ''
                                    }`}
                                    style={{
                                      color: colorMap === 'viridis' && norm < -0.25 ? '#1e293b' : Math.abs(norm) < 0.22 ? '#475569' : '#ffffff',
                                      animationDuration: `${(2.3 - 1.2 * Math.min(1, Math.abs(norm))).toFixed(2)}s`,
                                      animationDelay: `${(Math.abs(pos - 0.5) * 0.9).toFixed(2)}s`,
                                    }}
                                    aria-hidden="true"
                                  >
                                    {Math.abs(norm) < 0.08 ? '0' : norm > 0 ? '←' : '→'}
                                  </span>
                                );
                              })}
                              <span
                                className="absolute top-0 bottom-0 z-10 w-0.5 bg-slate-900/80 dark:bg-white/90"
                                style={{ left: `${probeX * 100}%` }}
                                aria-hidden="true"
                              />
                            </CrossFadeFluxRibbon>
                            <div className="text-[10px] font-mono text-slate-500 flex justify-between">
                              <span>Exact flux dir.</span>
                              <span>
                                ∂u/∂x = {(fluxData.exactGrad[safeIdx] ?? 0) >= 0 ? '+' : ''}
                                {(fluxData.exactGrad[safeIdx] ?? 0).toFixed(2)}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flux-panel-collapse" data-open={showGradientMap}>
                    <div className="flux-panel-inner">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-slate-50 border border-slate-200 text-[10.5px] font-mono text-slate-500">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-sm inline-block transition-colors duration-400"
                            style={{ backgroundColor: activeColorMap.leftColor }}
                            aria-hidden="true"
                          />
                          ← Left (∂u/∂x &gt; 0)
                        </span>
                        <div
                          className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-200/70 border border-slate-200 font-sans"
                          role="group"
                          aria-label="Temperature color map palette"
                        >
                          {COLOR_MAPS.map((cm) => (
                            <button
                              key={cm.id}
                              type="button"
                              aria-pressed={colorMap === cm.id}
                              onClick={() => setColorMap(cm.id)}
                              className={`px-2 py-0.5 text-[10.5px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                                colorMap === cm.id
                                  ? 'bg-white text-slate-900 shadow-sm'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {cm.label}
                            </button>
                          ))}
                        </div>
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-sm inline-block transition-colors duration-400"
                            style={{ backgroundColor: activeColorMap.rightColor }}
                            aria-hidden="true"
                          />
                          Right (∂u/∂x &lt; 0) →
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Synchronized Pointwise Comparison Readout */}
                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-3 py-2 rounded-md bg-slate-50 border border-slate-200 text-xs font-mono-tabular text-slate-600">
                    <span>
                      Probe x = <strong className="text-slate-900">{probeX.toFixed(2)} m</strong>
                    </span>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                      <span>
                        u_FD <strong className="text-slate-900">{formatVal(probeFd)}</strong>
                      </span>
                      <span>
                        u_exact <strong className="text-slate-900">{formatVal(probeExact)}</strong>
                      </span>
                      <span>
                        Δ = u_FD − u_exact{' '}
                        <strong className={cfl.isDanger ? 'text-red-600' : cfl.isWarning ? 'text-amber-700' : 'text-slate-900'}>
                          {probeDiff >= 0 ? '+' : ''}
                          {Math.abs(probeDiff) < 0.01 ? probeDiff.toExponential(2) : formatVal(probeDiff)}
                        </strong>
                      </span>
                      <span>
                        max |Δ|{' '}
                        <strong className={cfl.isDanger ? 'text-red-600' : cfl.isWarning ? 'text-amber-700' : 'text-slate-900'}>
                          {maxAbsErr < 0.01 ? maxAbsErr.toExponential(2) : formatVal(maxAbsErr)}
                        </strong>
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Smooth Explicit FTCS Time-Interval Animation Scrubber */}
              <div
                className="mt-4 pt-4 border-t border-slate-100 space-y-2.5"
                role="region"
                aria-label="Explicit FTCS time-interval animation scrubber"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => jumpToStep(0)}
                      disabled={clampedCurrentStep === 0}
                      className="p-1.5 rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      title="Jump to initial condition (t = 0)"
                      aria-label="Jump to initial time step"
                    >
                      <SkipBack className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => jumpToStep(clampedCurrentStep - 1)}
                      disabled={clampedCurrentStep === 0}
                      className="p-1.5 rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      title={`Step backward 1 FTCS interval (−${dt.toFixed(4)} s)`}
                      aria-label="Step backward one FTCS time interval"
                    >
                      <StepBack className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!playing && tEnd >= maxSimTime - dt * 0.5) setTEnd(0);
                        setPlaying((p) => !p);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors cursor-pointer"
                      aria-label={playing ? 'Pause time animation' : 'Play time animation'}
                    >
                      {playing ? (
                        <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{playing ? 'Pause' : 'Play'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => jumpToStep(clampedCurrentStep + 1)}
                      disabled={clampedCurrentStep >= maxSimSteps}
                      className="p-1.5 rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      title={`Step forward 1 FTCS interval (+${dt.toFixed(4)} s)`}
                      aria-label="Step forward one FTCS time interval"
                    >
                      <StepForward className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => jumpToStep(maxSimSteps)}
                      disabled={clampedCurrentStep >= maxSimSteps}
                      className="p-1.5 rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      title={`Jump to final time (${maxSimTime.toFixed(2)} s)`}
                      aria-label="Jump to final time step"
                    >
                      <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-pressed={loopEnabled}
                      onClick={() => setLoopEnabled((v) => !v)}
                      className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                        loopEnabled
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                      }`}
                      title="Loop animation playback"
                      aria-label="Toggle playback loop"
                    >
                      <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-[11px] font-mono-tabular text-slate-600">
                      Step <strong className="text-slate-900">{clampedCurrentStep}</strong> / {maxSimSteps} · t ={' '}
                      <strong className="text-slate-900">{tEnd.toFixed(3)} s</strong>
                    </span>

                    <div
                      className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 border border-slate-200"
                      role="group"
                      aria-label="Animation playback speed"
                    >
                      {[0.5, 1, 2, 4].map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          aria-pressed={playbackSpeed === spd}
                          onClick={() => setPlaybackSpeed(spd)}
                          className={`px-1.5 py-0.5 text-[10.5px] font-mono rounded transition-colors cursor-pointer ${
                            playbackSpeed === spd
                              ? 'bg-white text-slate-900 shadow-sm font-semibold'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {spd}×
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Progress-backed Tactile Scrubber Track */}
                <div className="space-y-1">
                  <div className="relative h-5 flex items-center">
                    <div className="absolute inset-x-0 h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-700/80 overflow-hidden pointer-events-none">
                      <div
                        className={`h-full transition-[width] duration-75 ${cfl.swatchClass}`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <input
                      id="fd-time-scrubber"
                      type="range"
                      min={0}
                      max={maxSimSteps}
                      step={1}
                      value={clampedCurrentStep}
                      onChange={(e) => jumpToStep(parseInt(e.target.value, 10))}
                      aria-label="Scrub through explicit FTCS time steps"
                      className="relative z-10 w-full appearance-none bg-transparent! cursor-pointer lab-slider"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono-tabular text-slate-500">
                    {(result.isStable
                      ? [0, 0.5, 1.0, 2.0, 3.0]
                      : [0, 0.15, 0.3, 0.442, 0.7]
                    ).map((mark) => (
                      <button
                        key={mark}
                        type="button"
                        onClick={() => {
                          setPlaying(false);
                          setTEnd(Math.min(maxSimTime, mark));
                        }}
                        className={`hover:text-blue-600 transition-colors cursor-pointer ${
                          Math.abs(tEnd - mark) < dt * 2 ? 'font-semibold text-slate-900' : ''
                        }`}
                        title={`Jump to t = ${mark.toFixed(mark === 0.442 ? 3 : 2)} s`}
                      >
                        t={mark === 0.442 ? '0.442' : mark.toFixed(2)}s
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-500">
                <span>Formula: r = α·Δt / Δx² = {result.r.toFixed(4)}</span>
                <div className="flex items-center gap-4">
                  <span>Update: uᵢⁿ⁺¹ = uᵢⁿ + r·(uᵢ₊₁ⁿ − 2uᵢⁿ + uᵢ₋₁ⁿ)</span>
                  {onAskAi && (
                    <button
                      onClick={() =>
                        onAskAi(
                          'Explain my current finite-difference simulation result, stability, and how to improve accuracy.',
                          `FD Solver (${compareMode}) · nx=${nx}, Δx=${result.dx.toFixed(4)} m, ρ=${rho} kg/m³ (k=${baseK}, cₚ=${baseCp}), α=${alpha}, Δt=${dt} s (Δt_max=${cfl.dtMax.toFixed(5)} s), t=${tEnd.toFixed(3)} s, r=${result.r.toFixed(4)} (${cfl.label}, ${cfl.badgeText}, G(π)=${cfl.gNyquist.toFixed(3)}), relL2=${result.relL2.toExponential(3)}, max|Δ|=${maxAbsErr.toExponential(3)}, max|u_FD|=${result.maxAbsU.toFixed(4)} (exact ${result.maxAbsExact.toFixed(4)})`,
                        )
                      }
                      className="font-sans font-medium text-blue-600 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Explain Run
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
