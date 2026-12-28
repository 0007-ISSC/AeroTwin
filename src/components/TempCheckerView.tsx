import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Flame,
  Gauge,
  MessageSquare,
  OctagonAlert,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Thermometer,
  Zap,
} from 'lucide-react';
import { MATERIAL_PRESETS, type MaterialPreset } from '../math/heatSolvers';

type TempUnit = 'C' | 'F' | 'K';

interface ScenarioPreset {
  id: string;
  label: string;
  subtitle: string;
  materialId: string;
  lengthCm: number;
  peak0C: number;
  edgeC: number;
  safeC: number;
}

const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: 'turbine',
    label: 'Turbine Blade',
    subtitle: 'Jet engine cooling check',
    materialId: 'steel',
    lengthCm: 8,
    peak0C: 850,
    edgeC: 120,
    safeC: 650,
  },
  {
    id: 'battery',
    label: 'EV Battery Cell',
    subtitle: 'Pack safety margin',
    materialId: 'aluminum',
    lengthCm: 22,
    peak0C: 68,
    edgeC: 25,
    safeC: 55,
  },
  {
    id: 'cpu',
    label: 'CPU Heatsink',
    subtitle: 'Thermal throttle limit',
    materialId: 'copper',
    lengthCm: 6,
    peak0C: 92,
    edgeC: 30,
    safeC: 85,
  },
  {
    id: 'pan',
    label: 'Hot Pan Cooling',
    subtitle: 'Safe touch time',
    materialId: 'iron',
    lengthCm: 28,
    peak0C: 220,
    edgeC: 24,
    safeC: 60,
  },
  {
    id: 'pipe',
    label: 'Steam Pipe Rod',
    subtitle: 'Surface burn limit',
    materialId: 'steel',
    lengthCm: 50,
    peak0C: 150,
    edgeC: 20,
    safeC: 55,
  },
];

const REAL_MATERIALS: MaterialPreset[] = MATERIAL_PRESETS.filter((m) => m.id !== 'benchmark');

const UNIT_LABEL: Record<TempUnit, string> = {
  C: '°C',
  F: '°F',
  K: 'K',
};

function toDisplayTemp(c: number, unit: TempUnit): number {
  if (unit === 'F') return (c * 9) / 5 + 32;
  if (unit === 'K') return c + 273.15;
  return c;
}

function fromDisplayTemp(v: number, unit: TempUnit): number {
  if (unit === 'F') return ((v - 32) * 5) / 9;
  if (unit === 'K') return v - 273.15;
  return v;
}

function toDisplayDelta(deltaC: number, unit: TempUnit): number {
  return unit === 'F' ? (deltaC * 9) / 5 : deltaC;
}

function fmtTemp(c: number, unit: TempUnit, digits = 1): string {
  return `${toDisplayTemp(c, unit).toFixed(digits)} ${UNIT_LABEL[unit]}`;
}

function fmtDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds < 10) return `${seconds.toFixed(2)} s`;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  if (seconds < 3600) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.round(seconds - mins * 60);
    if (secs === 60) return `${mins + 1}m 0s`;
    return `${mins}m ${secs}s`;
  }
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.round((seconds - hrs * 3600) / 60);
  if (mins === 60) return `${hrs + 1}h 0m`;
  return `${hrs}h ${mins}m`;
}

function fmtHeatFlux(q: number): string {
  const abs = Math.abs(q);
  if (abs >= 1_000_000) return `${(abs / 1_000_000).toFixed(2)} MW/m²`;
  if (abs >= 1_000) return `${(abs / 1_000).toFixed(1)} kW/m²`;
  return `${abs.toFixed(0)} W/m²`;
}

function fmtLength(cm: number): string {
  if (cm >= 100) return `${(cm / 100).toFixed(2)} m`;
  return `${cm.toFixed(cm % 1 === 0 ? 0 : 1)} cm`;
}

/** Smooth perceptual blue -> cyan -> amber -> red color ramp for normalized t in [0, 1] */
function thermalColor(tRaw: number): string {
  const t = Math.max(0, Math.min(1, tRaw));
  const stops: [number, [number, number, number]][] = [
    [0.0, [30, 64, 175]],   // deep blue
    [0.25, [6, 182, 212]],  // cyan
    [0.5, [250, 204, 21]],  // warm yellow
    [0.78, [249, 115, 22]], // orange
    [1.0, [220, 38, 38]],   // crimson red
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (t >= t0 && t <= t1) {
      const f = (t - t0) / (t1 - t0);
      const r = Math.round(c0[0] + (c1[0] - c0[0]) * f);
      const g = Math.round(c0[1] + (c1[1] - c0[1]) * f);
      const b = Math.round(c0[2] + (c1[2] - c0[2]) * f);
      return `rgb(${r}, ${g}, ${b})`;
    }
  }
  return 'rgb(220, 38, 38)';
}

interface TempCheckerViewProps {
  onAskAi?: (prompt: string, context: string) => void;
}

export const TempCheckerView: React.FC<TempCheckerViewProps> = ({ onAskAi }) => {
  const [unit, setUnit] = useState<TempUnit>('C');
  const [activePresetId, setActivePresetId] = useState<string>('turbine');
  const [materialId, setMaterialId] = useState<string>('steel');
  const [lengthCm, setLengthCm] = useState<number>(8);
  const [peak0C, setPeak0C] = useState<number>(850);
  const [edgeC, setEdgeC] = useState<number>(120);
  const [safeC, setSafeC] = useState<number>(650);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [probeFrac, setProbeFrac] = useState<number>(0.5);
  const [copied, setCopied] = useState<boolean>(false);

  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const copyTimerRef = useRef<number | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const timelineSvgRef = useRef<SVGSVGElement | null>(null);
  const profileSvgRef = useRef<SVGSVGElement | null>(null);
  const draggingTimelineRef = useRef<boolean>(false);

  const material = useMemo(
    () => REAL_MATERIALS.find((m) => m.id === materialId) ?? REAL_MATERIALS[0],
    [materialId]
  );

  // Real SI thermal diffusivity (m²/s) = k / (rho * cp)
  const alphaSI = useMemo(() => material.k / (material.rho * material.cp), [material]);
  const lengthM = Math.max(0.01, lengthCm / 100);
  const tauSec = useMemo(
    () => (lengthM * lengthM) / (alphaSI * Math.PI * Math.PI),
    [lengthM, alphaSI]
  );

  // Exact analytical cooling/heating behavior
  const isCoolingCase = peak0C >= edgeC;

  const safeEvent = useMemo<{
    kind: 'already-safe' | 'cools-at' | 'unreachable' | 'warms-past' | 'stays-safe';
    timeSec: number | null;
  }>(() => {
    if (isCoolingCase) {
      if (peak0C <= safeC) return { kind: 'already-safe', timeSec: 0 };
      if (safeC <= edgeC) return { kind: 'unreachable', timeSec: null };
      const ratio = (safeC - edgeC) / (peak0C - edgeC);
      return { kind: 'cools-at', timeSec: -tauSec * Math.log(ratio) };
    }
    // Heating case: edges hotter than initial center
    if (safeC >= edgeC) return { kind: 'stays-safe', timeSec: null };
    if (peak0C > safeC) return { kind: 'unreachable', timeSec: null };
    const ratio = (edgeC - safeC) / (edgeC - peak0C);
    return { kind: 'warms-past', timeSec: -tauSec * Math.log(ratio) };
  }, [isCoolingCase, peak0C, edgeC, safeC, tauSec]);

  // Smart auto-scaled chart time horizon (seconds)
  const tMaxSec = useMemo(() => {
    if (safeEvent.timeSec !== null && safeEvent.timeSec > 0) {
      return Math.max(safeEvent.timeSec * 2.2, tauSec * 0.5);
    }
    return Math.max(1, tauSec * 3.0);
  }, [safeEvent.timeSec, tauSec]);

  // Clamp elapsedSec if scenario/params shrink tMaxSec
  useEffect(() => {
    setElapsedSec((prev) => (prev > tMaxSec ? tMaxSec : prev));
  }, [tMaxSec]);

  // Stop timer on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Smooth requestAnimationFrame playback (~7.5 s wall time for full horizon)
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    lastFrameRef.current = performance.now();
    const tick = (now: number) => {
      const dtWall = Math.min(0.1, (now - lastFrameRef.current) / 1000);
      lastFrameRef.current = now;
      const simDelta = dtWall * (tMaxSec / 7.5);
      setElapsedSec((prev) => {
        const next = prev + simDelta;
        if (next >= tMaxSec) {
          setIsPlaying(false);
          return tMaxSec;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isPlaying, tMaxSec]);

  const decayAt = (tSec: number) => Math.exp(-tSec / tauSec);
  const peakTempAt = (tSec: number) => edgeC + (peak0C - edgeC) * decayAt(tSec);
  const tempAt = (frac: number, tSec: number) =>
    edgeC + (peak0C - edgeC) * decayAt(tSec) * Math.sin(Math.PI * frac);

  const currentPeakC = peakTempAt(elapsedSec);
  const probeTempC = tempAt(probeFrac, elapsedSec);
  const probePosCm = probeFrac * lengthCm;

  // Fourier peak edge heat flux magnitude |q''| = k * |dT/dx| at x = 0, L
  const edgeHeatFlux = material.k * Math.abs(currentPeakC - edgeC) * (Math.PI / lengthM);

  // Determine overall safety verdict from center core temperature
  const marginBelowSafeC = safeC - currentPeakC;
  const cautionBandC = Math.max(3, 0.1 * Math.abs(safeC - edgeC));

  const status: 'safe' | 'caution' | 'overheat' =
    currentPeakC > safeC
      ? 'overheat'
      : marginBelowSafeC <= cautionBandC
        ? 'caution'
        : 'safe';

  const statusMeta = {
    safe: {
      label: 'SAFE',
      headline: 'Within safe operating limit',
      bg: 'bg-emerald-50 border-emerald-200',
      badge: 'bg-emerald-600 text-white',
      text: 'text-emerald-800',
      sub: 'text-emerald-700',
      Icon: ShieldCheck,
    },
    caution: {
      label: 'CAUTION',
      headline: 'Close to safe limit',
      bg: 'bg-amber-50 border-amber-200',
      badge: 'bg-amber-500 text-white',
      text: 'text-amber-900',
      sub: 'text-amber-800',
      Icon: AlertTriangle,
    },
    overheat: {
      label: 'OVERHEAT',
      headline: 'Exceeds safe limit right now',
      bg: 'bg-red-50 border-red-200',
      badge: 'bg-red-600 text-white',
      text: 'text-red-700',
      sub: 'text-red-600',
      Icon: OctagonAlert,
    },
  }[status];

  const remainingToSafeSec = useMemo(() => {
    if (safeEvent.kind === 'cools-at' && safeEvent.timeSec !== null) {
      return Math.max(0, safeEvent.timeSec - elapsedSec);
    }
    return null;
  }, [safeEvent, elapsedSec]);

  const timeMetricValue = useMemo(() => {
    if (safeEvent.kind === 'already-safe') return 'Already safe';
    if (safeEvent.kind === 'stays-safe') return 'Always safe';
    if (safeEvent.kind === 'unreachable') return 'Edge ≥ limit';
    if (safeEvent.kind === 'cools-at' && safeEvent.timeSec !== null) {
      if (elapsedSec >= safeEvent.timeSec) return 'Reached!';
      return fmtDuration(remainingToSafeSec ?? 0);
    }
    if (safeEvent.kind === 'warms-past' && safeEvent.timeSec !== null) {
      if (elapsedSec >= safeEvent.timeSec) return 'Limit passed';
      return fmtDuration(safeEvent.timeSec - elapsedSec);
    }
    return '—';
  }, [safeEvent, elapsedSec, remainingToSafeSec]);

  const timeMetricLabel =
    safeEvent.kind === 'warms-past' ? 'Time until overheat' : 'Time to safe limit';

  const summarySentence = useMemo(() => {
    const activeName =
      SCENARIO_PRESETS.find((p) => p.id === activePresetId)?.label ?? `${material.name} part`;
    const timeStr = elapsedSec === 0 ? 'Right now (t = 0)' : `At ${fmtDuration(elapsedSec)}`;
    const peakStr = fmtTemp(currentPeakC, unit);
    const safeStr = fmtTemp(safeC, unit);
    if (status === 'overheat') {
      const overStr = `${toDisplayDelta(currentPeakC - safeC, unit).toFixed(1)} ${UNIT_LABEL[unit]}`;
      if (safeEvent.kind === 'cools-at' && remainingToSafeSec !== null) {
        return `${timeStr}, the ${activeName} (${material.name}, ${fmtLength(lengthCm)}) center is ${peakStr} — ${overStr} above the ${safeStr} safe limit. It will cool to safe temperature in ${fmtDuration(remainingToSafeSec)}.`;
      }
      return `${timeStr}, the ${activeName} (${material.name}, ${fmtLength(lengthCm)}) center is ${peakStr} — ${overStr} above the ${safeStr} safe limit. Lower the edge temperature below ${safeStr} to allow safe cooling.`;
    }
    const belowStr = `${toDisplayDelta(Math.max(0, safeC - currentPeakC), unit).toFixed(1)} ${UNIT_LABEL[unit]}`;
    if (safeEvent.kind === 'warms-past' && safeEvent.timeSec !== null && elapsedSec < safeEvent.timeSec) {
      return `${timeStr}, the ${activeName} center is currently safe at ${peakStr} (${belowStr} below ${safeStr}), but hot edges will push it past the limit in ${fmtDuration(safeEvent.timeSec - elapsedSec)}.`;
    }
    return `${timeStr}, the ${activeName} (${material.name}, ${fmtLength(lengthCm)}) is ${status === 'caution' ? 'near limit' : 'safe'} at ${peakStr} — ${belowStr} below the ${safeStr} target limit.`;
  }, [
    activePresetId,
    material.name,
    elapsedSec,
    currentPeakC,
    safeC,
    unit,
    status,
    safeEvent,
    remainingToSafeSec,
    lengthCm,
  ]);

  const applyPreset = (preset: ScenarioPreset) => {
    setIsPlaying(false);
    setActivePresetId(preset.id);
    setMaterialId(preset.materialId);
    setLengthCm(preset.lengthCm);
    setPeak0C(preset.peak0C);
    setEdgeC(preset.edgeC);
    setSafeC(preset.safeC);
    setElapsedSec(0);
    setProbeFrac(0.5);
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(summarySentence);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  };

  // Thermal bar gradient normalized against full initial range so cooling visibly fades from hot -> cool
  const barRangeMin = Math.min(peak0C, edgeC, safeC);
  const barRangeMax = Math.max(peak0C, edgeC, safeC, barRangeMin + 1);
  const barGradientStops = useMemo(() => {
    const samples = 24;
    const parts: string[] = [];
    for (let i = 0; i <= samples; i++) {
      const f = i / samples;
      const tVal = tempAt(f, elapsedSec);
      const norm = (tVal - barRangeMin) / (barRangeMax - barRangeMin);
      parts.push(`${thermalColor(norm)} ${(f * 100).toFixed(1)}%`);
    }
    return `linear-gradient(90deg, ${parts.join(', ')})`;
  }, [elapsedSec, barRangeMin, barRangeMax, peak0C, edgeC, tauSec]);

  // Chart geometry constants
  const W = 480;
  const H = 220;
  const PAD = { left: 54, right: 16, top: 18, bottom: 32 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  // Shared vertical temperature scale across both charts for clean visual correspondence
  const yMinC = useMemo(() => {
    const lo = Math.min(peak0C, edgeC, safeC);
    const hi = Math.max(peak0C, edgeC, safeC);
    const pad = Math.max(5, (hi - lo) * 0.08);
    return lo - pad;
  }, [peak0C, edgeC, safeC]);

  const yMaxC = useMemo(() => {
    const lo = Math.min(peak0C, edgeC, safeC);
    const hi = Math.max(peak0C, edgeC, safeC);
    const pad = Math.max(5, (hi - lo) * 0.1);
    return hi + pad;
  }, [peak0C, edgeC, safeC]);

  const mapY = (c: number) =>
    PAD.top + plotH - ((c - yMinC) / Math.max(1e-6, yMaxC - yMinC)) * plotH;

  // Position profile chart SVG paths
  const profilePath = useMemo(() => {
    const n = 80;
    const cmds: string[] = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const px = PAD.left + f * plotW;
      const py = mapY(tempAt(f, elapsedSec));
      cmds.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
    }
    return cmds.join(' ');
  }, [elapsedSec, peak0C, edgeC, tauSec, yMinC, yMaxC]);

  // Shaded overheat cap path (segments above safe limit)
  const overheatAreaPath = useMemo(() => {
    if (currentPeakC <= safeC) return '';
    const n = 100;
    const safeY = mapY(safeC);
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const tVal = tempAt(f, elapsedSec);
      if (tVal >= safeC) {
        pts.push({ x: PAD.left + f * plotW, y: mapY(tVal) });
      }
    }
    if (pts.length < 2) return '';
    const first = pts[0];
    const last = pts[pts.length - 1];
    return (
      `M${first.x.toFixed(1)},${safeY.toFixed(1)} ` +
      pts.map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
      ` L${last.x.toFixed(1)},${safeY.toFixed(1)} Z`
    );
  }, [elapsedSec, peak0C, edgeC, safeC, tauSec, yMinC, yMaxC, currentPeakC]);

  // Cooling timeline chart SVG path
  const timelinePath = useMemo(() => {
    const n = 80;
    const cmds: string[] = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const tSec = f * tMaxSec;
      const px = PAD.left + f * plotW;
      const py = mapY(peakTempAt(tSec));
      cmds.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
    }
    return cmds.join(' ');
  }, [tMaxSec, peak0C, edgeC, tauSec, yMinC, yMaxC]);

  const safeY = mapY(safeC);
  const currentTimeX = PAD.left + (elapsedSec / Math.max(1e-6, tMaxSec)) * plotW;
  const currentPeakY = mapY(currentPeakC);
  const probeX = PAD.left + probeFrac * plotW;
  const probeY = mapY(probeTempC);

  const safeCrossPoint = useMemo(() => {
    if (
      (safeEvent.kind === 'cools-at' || safeEvent.kind === 'warms-past') &&
      safeEvent.timeSec !== null &&
      safeEvent.timeSec >= 0 &&
      safeEvent.timeSec <= tMaxSec
    ) {
      return {
        x: PAD.left + (safeEvent.timeSec / tMaxSec) * plotW,
        y: mapY(safeC),
        timeSec: safeEvent.timeSec,
      };
    }
    return null;
  }, [safeEvent, tMaxSec, safeC, yMinC, yMaxC]);

  const yTicks = useMemo(() => {
    const count = 4;
    const out: number[] = [];
    for (let i = 0; i <= count; i++) {
      out.push(yMinC + ((yMaxC - yMinC) * i) / count);
    }
    return out;
  }, [yMinC, yMaxC]);

  const updateProbeFromClientX = (el: Element | null, clientX: number, isSvgPlot: boolean) => {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    if (isSvgPlot) {
      const svgX = ((clientX - rect.left) / rect.width) * W;
      const frac = (svgX - PAD.left) / plotW;
      setProbeFrac(Math.max(0, Math.min(1, frac)));
    } else {
      const frac = (clientX - rect.left) / rect.width;
      setProbeFrac(Math.max(0, Math.min(1, frac)));
    }
  };

  const updateTimeFromClientX = (clientX: number) => {
    const el = timelineSvgRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const frac = Math.max(0, Math.min(1, (svgX - PAD.left) / plotW));
    setIsPlaying(false);
    setElapsedSec(frac * tMaxSec);
  };

  const StatusIcon = statusMeta.Icon;

  // Input bounds adapted gracefully to current scenario magnitude
  const tempDisplayBounds = useMemo(() => {
    const minC = Math.min(-50, edgeC - 50, safeC - 50, peak0C - 50);
    const maxC = Math.max(250, peak0C + 150, edgeC + 100, safeC + 150);
    return {
      minC: Math.floor(minC / 10) * 10,
      maxC: Math.ceil(Math.min(1400, maxC) / 10) * 10,
    };
  }, [peak0C, edgeC, safeC]);

  const tempFieldRow = (
    id: string,
    label: string,
    valueC: number,
    onChangeC: (nextC: number) => void,
    hint: string
  ) => {
    const dispVal = toDisplayTemp(valueC, unit);
    const dispMin = toDisplayTemp(tempDisplayBounds.minC, unit);
    const dispMax = toDisplayTemp(tempDisplayBounds.maxC, unit);
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={id} className="text-xs font-medium text-slate-700">
            {label}
          </label>
          <div className="flex items-center gap-1">
            <input
              id={`${id}-num`}
              type="number"
              step={unit === 'F' ? 1 : 0.5}
              value={Number(dispVal.toFixed(1))}
              onChange={(e) => {
                const parsed = parseFloat(e.target.value);
                if (!Number.isFinite(parsed)) return;
                const nextC = fromDisplayTemp(parsed, unit);
                setActivePresetId('');
                onChangeC(Math.max(-100, Math.min(2000, nextC)));
              }}
              className="w-20 px-2 py-1 text-right text-xs font-mono-tabular rounded-md border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
            />
            <span className="text-[11px] font-mono text-slate-500 w-5">{UNIT_LABEL[unit]}</span>
          </div>
        </div>
        <input
          id={id}
          type="range"
          min={dispMin}
          max={dispMax}
          step={unit === 'F' ? 1 : 0.5}
          value={Math.max(dispMin, Math.min(dispMax, dispVal))}
          onChange={(e) => {
            setActivePresetId('');
            onChangeC(fromDisplayTemp(parseFloat(e.target.value), unit));
          }}
          className="lab-slider"
        />
        <p className="text-[11px] text-slate-500">{hint}</p>
      </div>
    );
  };

  const progressPct = tMaxSec > 0 ? Math.min(100, Math.max(0, (elapsedSec / tMaxSec) * 100)) : 0;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Thermometer className="w-5 h-5 text-blue-600 shrink-0" />
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
              Real-Time Temperature Checker
            </h1>
          </div>
          <p className="text-sm text-slate-600 max-w-2xl">
            Pick a real-world object, set its temperatures and size, and instantly check whether it
            is safe right now and exactly when it cools down.
          </p>
        </div>

        {/* Unit Toggle */}
        <div
          className="inline-flex items-center p-0.5 rounded-md bg-slate-100 border border-slate-200"
          role="group"
          aria-label="Temperature unit"
        >
          {(['C', 'F', 'K'] as TempUnit[]).map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => setUnit(u)}
              className={`px-3 py-1.5 text-xs font-mono-tabular font-medium rounded transition-colors cursor-pointer ${
                unit === u
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {UNIT_LABEL[u]}
            </button>
          ))}
        </div>
      </div>

      {/* Real-World Scenario Quick Presets */}
      <section aria-label="Real-world scenario presets">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {SCENARIO_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            const mat = REAL_MATERIALS.find((m) => m.id === preset.materialId);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer panel-surface ${
                  active
                    ? 'bg-blue-50 border-blue-600'
                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div
                  className={`text-xs font-semibold truncate ${
                    active ? 'text-blue-700' : 'text-slate-900'
                  }`}
                >
                  {preset.label}
                </div>
                <div className="text-[11px] text-slate-500 truncate mt-0.5">{preset.subtitle}</div>
                <div className="text-[10px] font-mono-tabular text-slate-400 mt-1.5 truncate">
                  {mat?.name} · {fmtTemp(preset.peak0C, unit, 0)} → {fmtTemp(preset.safeC, unit, 0)}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Controls Panel */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-5 panel-surface">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">1. Object &amp; Material</h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Uses real room-temperature thermal conductivity, density, and specific heat.
            </p>
          </div>

          {/* Material Dropdown */}
          <div className="space-y-1.5">
            <label htmlFor="tc-material" className="text-xs font-medium text-slate-700">
              Material
            </label>
            <select
              id="tc-material"
              value={materialId}
              onChange={(e) => {
                setActivePresetId('');
                setMaterialId(e.target.value);
              }}
              className="w-full px-3 py-2 text-xs font-medium rounded-md border border-slate-200 bg-slate-50 dark:bg-slate-900 focus:bg-white text-slate-900 cursor-pointer"
            >
              {REAL_MATERIALS.map((m) => (
                <option key={m.id} value={m.id} className="bg-white dark:bg-slate-900 text-slate-900">
                  {m.name} — k = {m.k} W/(m·K)
                </option>
              ))}
            </select>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono-tabular text-slate-500">
              <span>k {material.k}</span>
              <span>ρ {material.rho.toLocaleString()}</span>
              <span>cₚ {material.cp}</span>
              <span>α {(alphaSI * 1e5).toFixed(2)}×10⁻⁵ m²/s</span>
            </div>
          </div>

          {/* Part Length */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="tc-length" className="text-xs font-medium text-slate-700">
                Part Length (L)
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="tc-length-num"
                  type="number"
                  min={1}
                  max={250}
                  step={1}
                  value={lengthCm}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (!Number.isFinite(v)) return;
                    setActivePresetId('');
                    setLengthCm(Math.max(1, Math.min(250, v)));
                  }}
                  className="w-16 px-2 py-1 text-right text-xs font-mono-tabular rounded-md border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
                />
                <span className="text-[11px] font-mono text-slate-500 w-5">cm</span>
              </div>
            </div>
            <input
              id="tc-length"
              type="range"
              min={2}
              max={200}
              step={1}
              value={Math.max(2, Math.min(200, lengthCm))}
              onChange={(e) => {
                setActivePresetId('');
                setLengthCm(parseFloat(e.target.value));
              }}
              className="lab-slider"
            />
            <p className="text-[11px] text-slate-500">
              Cooling time grows with L² (time constant τ = {fmtDuration(tauSec)}).
            </p>
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">2. Temperatures</h2>

            {tempFieldRow(
              'tc-peak0',
              'Start Peak Temp',
              peak0C,
              setPeak0C,
              'Hottest (or coldest) spot at the center at t = 0.'
            )}

            {tempFieldRow(
              'tc-edge',
              'Edge / Cooling Temp',
              edgeC,
              setEdgeC,
              'Constant temperature held at both outer ends.'
            )}

            {tempFieldRow(
              'tc-safe',
              'Safe Target Limit',
              safeC,
              setSafeC,
              'Maximum temperature allowed for safe operation or touch.'
            )}
          </div>

          {/* Check Time Control */}
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">3. Check Time</h2>
              <span className="text-xs font-mono-tabular font-semibold text-blue-700">
                {fmtDuration(elapsedSec)}
              </span>
            </div>

            <div className="relative h-5 flex items-center">
              <div className="absolute inset-x-0 h-1 rounded-full bg-slate-200/70 overflow-hidden pointer-events-none">
                <div
                  className="h-full bg-blue-600"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                id="tc-time"
                type="range"
                min={0}
                max={tMaxSec}
                step={Math.max(0.01, tMaxSec / 400)}
                value={elapsedSec}
                onChange={(e) => {
                  setIsPlaying(false);
                  setElapsedSec(parseFloat(e.target.value));
                }}
                aria-label="Elapsed check time"
                className="lab-slider relative z-10 bg-transparent!"
              />
            </div>

            <div className="flex items-center justify-between text-[10px] font-mono-tabular text-slate-400">
              <span>0 s</span>
              <span>{fmtDuration(tMaxSec * 0.5)}</span>
              <span>{fmtDuration(tMaxSec)}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  if (elapsedSec >= tMaxSec - 0.001) setElapsedSec(0);
                  setIsPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>

              {safeEvent.kind === 'cools-at' && safeEvent.timeSec !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setElapsedSec(safeEvent.timeSec ?? 0);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Jump to Safe
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setElapsedSec(0);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer ml-auto"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>
          </div>
        </aside>

        {/* Right Live Results Viewport */}
        <section className="lg:col-span-8 space-y-5">
          {/* Hero Safety Verdict Banner */}
          <div className={`border rounded-lg p-5 transition-colors panel-surface ${statusMeta.bg}`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className={`p-2 rounded-md shrink-0 ${statusMeta.badge}`}>
                  <StatusIcon className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-[11px] font-semibold tracking-wider uppercase px-2 py-0.5 rounded ${statusMeta.badge}`}
                    >
                      {statusMeta.label}
                    </span>
                    <span className={`text-sm font-semibold ${statusMeta.text}`}>
                      {statusMeta.headline}
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline gap-2.5">
                    <span className="text-3xl sm:text-4xl font-semibold font-mono-tabular tracking-tight text-slate-900">
                      {fmtTemp(currentPeakC, unit)}
                    </span>
                    <span className="text-xs text-slate-600">
                      center right now (limit {fmtTemp(safeC, unit)})
                    </span>
                  </div>
                </div>
              </div>

              <div className="text-left sm:text-right">
                <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Elapsed Time
                </div>
                <div className="text-lg font-mono-tabular font-semibold text-slate-900">
                  {fmtDuration(elapsedSec)}
                </div>
              </div>
            </div>

            {/* 3 Clear Supporting Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 pt-4 border-t border-slate-200/80">
              <div className="bg-white/90 border border-slate-200 rounded-md px-3.5 py-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Clock className="w-3.5 h-3.5" />
                  {timeMetricLabel}
                </div>
                <div className="text-base font-mono-tabular font-semibold text-slate-900 mt-0.5">
                  {timeMetricValue}
                </div>
              </div>

              <div className="bg-white/90 border border-slate-200 rounded-md px-3.5 py-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Gauge className="w-3.5 h-3.5" />
                  Margin vs. Limit
                </div>
                <div
                  className={`text-base font-mono-tabular font-semibold mt-0.5 ${
                    currentPeakC > safeC ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {currentPeakC > safeC
                    ? `+${toDisplayDelta(currentPeakC - safeC, unit).toFixed(1)} ${UNIT_LABEL[unit]} over`
                    : `${toDisplayDelta(safeC - currentPeakC, unit).toFixed(1)} ${UNIT_LABEL[unit]} safe`}
                </div>
              </div>

              <div className="bg-white/90 border border-slate-200 rounded-md px-3.5 py-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Flame className="w-3.5 h-3.5" />
                  Edge Heat Flux
                </div>
                <div className="text-base font-mono-tabular font-semibold text-slate-900 mt-0.5">
                  {fmtHeatFlux(edgeHeatFlux)}
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Physical Part Thermal Bar */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 space-y-3 panel-surface">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Live Temperature Along Part
                </h3>
                <p className="text-[11px] text-slate-500">
                  Hover or drag across the bar to inspect exact temperature at any point.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-mono-tabular">
                <span className="text-slate-500">x = {fmtLength(probePosCm)}:</span>
                <span className="font-semibold text-slate-900">{fmtTemp(probeTempC, unit)}</span>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded uppercase ${
                    probeTempC > safeC
                      ? 'bg-red-50 text-red-700 border border-red-200'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  {probeTempC > safeC ? 'Hot' : 'Safe'}
                </span>
              </div>
            </div>

            <div
              ref={barRef}
              onPointerMove={(e) => updateProbeFromClientX(barRef.current, e.clientX, false)}
              onPointerDown={(e) => updateProbeFromClientX(barRef.current, e.clientX, false)}
              className="relative h-10 rounded-md border border-slate-200 cursor-crosshair select-none overflow-hidden"
              style={{ background: barGradientStops }}
              role="slider"
              aria-label="Inspect position along the part"
              aria-valuemin={0}
              aria-valuemax={Number(lengthCm.toFixed(1))}
              aria-valuenow={Number(probePosCm.toFixed(1))}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') setProbeFrac((f) => Math.max(0, f - 0.05));
                if (e.key === 'ArrowRight') setProbeFrac((f) => Math.min(1, f + 0.05));
              }}
            >
              {/* Probe indicator line */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-white shadow-sm pointer-events-none"
                style={{ left: `${probeFrac * 100}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-500">
              <span>0 cm · {fmtTemp(edgeC, unit, 0)}</span>
              <span>
                Center ({fmtLength(lengthCm / 2)}) · {fmtTemp(currentPeakC, unit, 1)}
              </span>
              <span>
                {fmtLength(lengthCm)} · {fmtTemp(edgeC, unit, 0)}
              </span>
            </div>
          </div>

          {/* Side-by-Side SVG Charts */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Position Profile T(x, t) */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2 panel-surface">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  Temperature Across Part T(x, t)
                </h3>
                <span className="text-[11px] font-mono-tabular text-slate-500">
                  t = {fmtDuration(elapsedSec)}
                </span>
              </div>
              <svg
                ref={profileSvgRef}
                viewBox={`0 0 ${W} ${H}`}
                className="w-full h-auto cursor-crosshair select-none"
                onPointerMove={(e) =>
                  updateProbeFromClientX(profileSvgRef.current, e.clientX, true)
                }
                onPointerDown={(e) =>
                  updateProbeFromClientX(profileSvgRef.current, e.clientX, true)
                }
              >
                {/* Horizontal grid & Y labels */}
                {yTicks.map((tickC, idx) => {
                  const py = mapY(tickC);
                  return (
                    <g key={idx}>
                      <line
                        x1={PAD.left}
                        x2={W - PAD.right}
                        y1={py}
                        y2={py}
                        stroke="#e2e8f0"
                        strokeWidth="1"
                      />
                      <text
                        x={PAD.left - 8}
                        y={py + 3.5}
                        textAnchor="end"
                        className="fill-slate-500 text-[10px] font-mono-tabular"
                      >
                        {Math.round(toDisplayTemp(tickC, unit))}
                      </text>
                    </g>
                  );
                })}

                {/* Overheat shaded region above safe limit */}
                {overheatAreaPath && (
                  <path d={overheatAreaPath} fill="#ef4444" fillOpacity="0.18" />
                )}

                {/* Safe limit dashed reference */}
                <line
                  x1={PAD.left}
                  x2={W - PAD.right}
                  y1={safeY}
                  y2={safeY}
                  stroke="#dc2626"
                  strokeWidth="1.5"
                  strokeDasharray="5 4"
                />
                <text
                  x={W - PAD.right - 2}
                  y={Math.max(PAD.top + 10, safeY - 5)}
                  textAnchor="end"
                  className="fill-red-600 text-[9.5px] font-semibold"
                >
                  Limit {fmtTemp(safeC, unit, 0)}
                </text>

                {/* Main profile curve */}
                <path
                  d={profilePath}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />

                {/* Probe crosshair */}
                <line
                  x1={probeX}
                  x2={probeX}
                  y1={PAD.top}
                  y2={H - PAD.bottom}
                  stroke="#94a3b8"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={probeX}
                  cy={probeY}
                  r="4.5"
                  fill={probeTempC > safeC ? '#dc2626' : '#2563eb'}
                  stroke="#ffffff"
                  strokeWidth="2"
                />

                {/* X-axis ticks */}
                <text
                  x={PAD.left}
                  y={H - 10}
                  textAnchor="start"
                  className="fill-slate-500 text-[10px] font-mono-tabular"
                >
                  0 cm
                </text>
                <text
                  x={PAD.left + plotW / 2}
                  y={H - 10}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] font-mono-tabular"
                >
                  {fmtLength(lengthCm / 2)}
                </text>
                <text
                  x={W - PAD.right}
                  y={H - 10}
                  textAnchor="end"
                  className="fill-slate-500 text-[10px] font-mono-tabular"
                >
                  {fmtLength(lengthCm)}
                </text>
              </svg>
            </div>

            {/* Cooling Timeline T_peak(t) */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2 panel-surface">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  Peak Temperature Over Time
                </h3>
                <span className="text-[11px] text-slate-500">Click chart to scrub time</span>
              </div>
              <svg
                ref={timelineSvgRef}
                viewBox={`0 0 ${W} ${H}`}
                className="w-full h-auto cursor-pointer select-none"
                onPointerDown={(e) => {
                  draggingTimelineRef.current = true;
                  updateTimeFromClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (draggingTimelineRef.current) updateTimeFromClientX(e.clientX);
                }}
                onPointerUp={() => {
                  draggingTimelineRef.current = false;
                }}
                onPointerLeave={() => {
                  draggingTimelineRef.current = false;
                }}
              >
                {/* Horizontal grid & Y labels */}
                {yTicks.map((tickC, idx) => {
                  const py = mapY(tickC);
                  return (
                    <g key={idx}>
                      <line
                        x1={PAD.left}
                        x2={W - PAD.right}
                        y1={py}
                        y2={py}
                        stroke="#e2e8f0"
                        strokeWidth="1"
                      />
                      <text
                        x={PAD.left - 8}
                        y={py + 3.5}
                        textAnchor="end"
                        className="fill-slate-500 text-[10px] font-mono-tabular"
                      >
                        {Math.round(toDisplayTemp(tickC, unit))}
                      </text>
                    </g>
                  );
                })}

                {/* Safe limit dashed reference */}
                <line
                  x1={PAD.left}
                  x2={W - PAD.right}
                  y1={safeY}
                  y2={safeY}
                  stroke="#dc2626"
                  strokeWidth="1.5"
                  strokeDasharray="5 4"
                />

                {/* Cooling / heating peak curve */}
                <path
                  d={timelinePath}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />

                {/* Exact safe crossing point marker */}
                {safeCrossPoint && (
                  <g>
                    <circle
                      cx={safeCrossPoint.x}
                      cy={safeCrossPoint.y}
                      r="5"
                      fill="#10b981"
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                    <text
                      x={Math.min(W - PAD.right - 2, Math.max(PAD.left + 40, safeCrossPoint.x))}
                      y={Math.max(PAD.top + 12, safeCrossPoint.y - 10)}
                      textAnchor="middle"
                      className="fill-emerald-700 text-[9.5px] font-semibold font-mono-tabular"
                    >
                      {fmtDuration(safeCrossPoint.timeSec)}
                    </text>
                  </g>
                )}

                {/* Current time cursor */}
                <line
                  x1={currentTimeX}
                  x2={currentTimeX}
                  y1={PAD.top}
                  y2={H - PAD.bottom}
                  stroke="#2563eb"
                  strokeWidth="1.5"
                />
                <circle
                  cx={currentTimeX}
                  cy={currentPeakY}
                  r="4.5"
                  fill={currentPeakC > safeC ? '#dc2626' : '#10b981'}
                  stroke="#ffffff"
                  strokeWidth="2"
                />

                {/* X-axis ticks */}
                <text
                  x={PAD.left}
                  y={H - 10}
                  textAnchor="start"
                  className="fill-slate-500 text-[10px] font-mono-tabular"
                >
                  0 s
                </text>
                <text
                  x={PAD.left + plotW / 2}
                  y={H - 10}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] font-mono-tabular"
                >
                  {fmtDuration(tMaxSec * 0.5)}
                </text>
                <text
                  x={W - PAD.right}
                  y={H - 10}
                  textAnchor="end"
                  className="fill-slate-500 text-[10px] font-mono-tabular"
                >
                  {fmtDuration(tMaxSec)}
                </text>
              </svg>
            </div>
          </div>

          {/* Plain-English Summary & Quick Actions */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 panel-surface">
            <p className="text-xs sm:text-[13px] text-slate-700 leading-relaxed">
              {summarySentence}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopySummary}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copied ? 'Copied' : 'Copy Summary'}
              </button>
              {onAskAi && (
                <button
                  type="button"
                  onClick={() =>
                    onAskAi(
                      `Analyze this thermal safety scenario and suggest 2 practical ways to cool it faster: ${summarySentence}`,
                      `Temp Checker · ${material.name} · L=${fmtLength(lengthCm)} · Peak=${fmtTemp(currentPeakC, unit)} · Limit=${fmtTemp(safeC, unit)}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Ask Tutor
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
