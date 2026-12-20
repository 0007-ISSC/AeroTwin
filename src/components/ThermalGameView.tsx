import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { Pause, Play, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react';
import { authFetch } from '../lib/firebase';

type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

interface LeaderboardRow {
  id: number;
  score: number;
  level: number;
  maxStabilitySec: number;
  player: string;
}

const BEST_SCORE_KEY = 'aerotwin-thermal-best-v1';
const NODES = 41;
const SAFE_MIN = 0.16;
const SAFE_MAX = 0.84;

function playTone(
  ctx: AudioContext | null,
  freq: number,
  duration = 0.12,
  type: OscillatorType = 'triangle',
  gainPeak = 0.08,
) {
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration + 0.02);
  } catch {
    // ignore audio scheduling failure
  }
}

export const ThermalGameView: React.FC<{ user: User | null }> = ({ user }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mutedRef = useRef(false);

  const [phase, setPhase] = useState<GamePhase>('title');
  const [muted, setMuted] = useState(false);
  const [hudScore, setHudScore] = useState(0);
  const [hudLevel, setHudLevel] = useState(1);
  const [hudTime, setHudTime] = useState(0);
  const [hudIntegrity, setHudIntegrity] = useState(100);
  const [bestScore, setBestScore] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(BEST_SCORE_KEY) || 0) || 0;
    } catch {
      return 0;
    }
  });
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const phaseRef = useRef<GamePhase>('title');
  phaseRef.current = phase;
  mutedRef.current = muted;

  const gameRef = useRef({
    u: new Float64Array(NODES),
    uNext: new Float64Array(NODES),
    nozzleX: 0.5,
    mode: -1 as -1 | 1, // -1 cooling, +1 heating
    score: 0,
    level: 1,
    elapsed: 0,
    integrity: 100,
    pulseTimer: 2.2,
    pulseX: 0.5,
    pulseKind: 1 as -1 | 1,
    pulseFlash: 0,
    coolBurstCooldown: 0,
    keys: new Set<string>(),
    lastFrame: 0,
  });

  const loadLeaderboard = useCallback(async () => {
    if (!user) return;
    try {
      const res = await authFetch('/api/db/scores');
      if (res.ok) {
        const data = await res.json();
        setLeaderboard(Array.isArray(data.scores) ? data.scores : []);
      }
    } catch {
      // silent if offline or unauthenticated
    }
  }, [user]);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard]);

  const unlockAudio = useCallback(() => {
    if (!audioCtxRef.current && typeof AudioContext !== 'undefined') {
      audioCtxRef.current = new AudioContext();
    }
    if (audioCtxRef.current?.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
  }, []);

  const resetSim = useCallback(() => {
    const g = gameRef.current;
    for (let i = 0; i < NODES; i++) {
      g.u[i] = 0.5 + 0.08 * Math.sin((i / (NODES - 1)) * Math.PI * 2);
      g.uNext[i] = g.u[i];
    }
    g.nozzleX = 0.5;
    g.mode = -1;
    g.score = 0;
    g.level = 1;
    g.elapsed = 0;
    g.integrity = 100;
    g.pulseTimer = 2.0;
    g.pulseFlash = 0;
    g.coolBurstCooldown = 0;
    g.lastFrame = performance.now();
    setHudScore(0);
    setHudLevel(1);
    setHudTime(0);
    setHudIntegrity(100);
    setSaveMessage(null);
  }, []);

  const startGame = useCallback(() => {
    unlockAudio();
    resetSim();
    setPhase('playing');
    if (!mutedRef.current) playTone(audioCtxRef.current, 523.25, 0.14, 'triangle', 0.09);
  }, [resetSim, unlockAudio]);

  const submitScore = useCallback(
    async (score: number, level: number, elapsed: number) => {
      if (score > bestScore) {
        setBestScore(score);
        try {
          localStorage.setItem(BEST_SCORE_KEY, String(score));
        } catch {
          // ignore storage failure
        }
      }
      if (!user) return;
      try {
        const res = await authFetch('/api/db/scores', {
          method: 'POST',
          body: JSON.stringify({
            score: Math.round(score),
            level,
            maxStabilitySec: Math.round(elapsed),
          }),
        });
        if (res.ok) {
          setSaveMessage('Score saved to Cloud SQL leaderboard.');
          await loadLeaderboard();
        }
      } catch {
        // non-blocking
      }
    },
    [bestScore, user, loadLeaderboard],
  );

  // Keyboard bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        if (phaseRef.current === 'playing') setPhase('paused');
        else if (phaseRef.current === 'paused') setPhase('playing');
      } else if (e.key === 'r' || e.key === 'R') {
        if (phaseRef.current === 'gameover' || phaseRef.current === 'paused') startGame();
      } else if (e.key === ' ' && phaseRef.current === 'playing') {
        e.preventDefault();
        gameRef.current.mode = gameRef.current.mode === -1 ? 1 : -1;
        if (!mutedRef.current) {
          playTone(
            audioCtxRef.current,
            gameRef.current.mode === -1 ? 440 : 660,
            0.09,
            'sine',
            0.06,
          );
        }
      }
      gameRef.current.keys.add(e.key.toLowerCase());
    };
    const onKeyUp = (e: KeyboardEvent) => {
      gameRef.current.keys.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [startGame]);

  // Main Canvas Physics Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let hudTick = 0;

    const draw = (w: number, h: number) => {
      const g = gameRef.current;

      // Dark scientific arena background
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, 0, w, h);

      // Subtle hairline grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 48) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += 48) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      const padX = Math.min(64, w * 0.06);
      const plotW = w - padX * 2;
      const plotTop = h * 0.2;
      const plotBottom = h * 0.78;
      const plotH = plotBottom - plotTop;

      const yForU = (uVal: number) => plotBottom - uVal * plotH;
      const xForI = (i: number) => padX + (i / (NODES - 1)) * plotW;

      // Safe operating band [0.16, 0.84]
      const yMax = yForU(SAFE_MAX);
      const yMin = yForU(SAFE_MIN);
      ctx.fillStyle = 'rgba(34, 197, 94, 0.08)';
      ctx.fillRect(padX, yMax, plotW, yMin - yMax);

      ctx.strokeStyle = 'rgba(239, 68, 68, 0.55)';
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(padX, yMax);
      ctx.lineTo(padX + plotW, yMax);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.beginPath();
      ctx.moveTo(padX, yMin);
      ctx.lineTo(padX + plotW, yMin);
      ctx.stroke();
      ctx.setLineDash([]);

      // Midline equilibrium target
      const yMid = yForU(0.5);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.beginPath();
      ctx.moveTo(padX, yMid);
      ctx.lineTo(padX + plotW, yMid);
      ctx.stroke();

      // Axis labels
      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px "IBM Plex Mono", monospace';
      ctx.fillText('HOT LIMIT (0.84)', padX + 6, yMax - 6);
      ctx.fillText('COLD LIMIT (0.16)', padX + 6, yMin + 14);
      ctx.fillText('EQ 0.50', padX + plotW - 58, yMid - 6);

      // Incoming pulse flash telegraph
      if (g.pulseFlash > 0) {
        const px = padX + g.pulseX * plotW;
        const grad = ctx.createRadialGradient(px, yMid, 4, px, yMid, 120);
        if (g.pulseKind > 0) {
          grad.addColorStop(0, `rgba(249, 115, 22, ${0.42 * g.pulseFlash})`);
          grad.addColorStop(1, 'rgba(249, 115, 22, 0)');
        } else {
          grad.addColorStop(0, `rgba(56, 189, 248, ${0.42 * g.pulseFlash})`);
          grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(px - 120, plotTop, 240, plotH);
      }

      // Glowing Metallic Heat Bar across bottom of plot
      const barY = plotBottom + 28;
      const barH = 18;
      for (let i = 0; i < NODES - 1; i++) {
        const val = Math.max(0, Math.min(1, (g.u[i] + g.u[i + 1]) * 0.5));
        const r = Math.round(val > 0.5 ? 255 * Math.min(1, (val - 0.35) * 1.6) : 30 + val * 120);
        const gr = Math.round(val > 0.5 ? 210 * (1 - (val - 0.5) * 1.7) : 130 + val * 140);
        const b = Math.round(val > 0.5 ? 70 * (1 - val) : 235 - val * 90);
        ctx.fillStyle = `rgb(${r},${gr},${b})`;
        ctx.fillRect(xForI(i), barY, plotW / (NODES - 1) + 1, barH);
      }
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
      ctx.strokeRect(padX, barY, plotW, barH);

      // Filled temperature curve
      ctx.beginPath();
      ctx.moveTo(xForI(0), yMid);
      for (let i = 0; i < NODES; i++) {
        ctx.lineTo(xForI(i), yForU(Math.max(-0.05, Math.min(1.05, g.u[i]))));
      }
      ctx.lineTo(xForI(NODES - 1), yMid);
      ctx.closePath();
      ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
      ctx.fill();

      // Main temperature curve stroke
      ctx.beginPath();
      for (let i = 0; i < NODES; i++) {
        const x = xForI(i);
        const y = yForU(Math.max(-0.05, Math.min(1.05, g.u[i])));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#f8fafc';
      ctx.stroke();

      // Violation highlights on nodes outside safe band
      for (let i = 0; i < NODES; i++) {
        const val = g.u[i];
        if (val > SAFE_MAX || val < SAFE_MIN) {
          ctx.beginPath();
          ctx.arc(xForI(i), yForU(Math.max(-0.05, Math.min(1.05, val))), 5, 0, Math.PI * 2);
          ctx.fillStyle = val > SAFE_MAX ? '#ef4444' : '#38bdf8';
          ctx.fill();
        }
      }

      // Player nozzle emitter marker
      const nx = padX + g.nozzleX * plotW;
      const isCool = g.mode === -1;
      ctx.fillStyle = isCool ? '#38bdf8' : '#f97316';
      ctx.beginPath();
      ctx.moveTo(nx, plotBottom + 22);
      ctx.lineTo(nx - 11, plotBottom + 4);
      ctx.lineTo(nx + 11, plotBottom + 4);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = isCool ? 'rgba(56, 189, 248, 0.45)' : 'rgba(249, 115, 22, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(nx, plotTop);
      ctx.lineTo(nx, plotBottom);
      ctx.stroke();

      ctx.fillStyle = isCool ? '#7dd3fc' : '#fdba74';
      ctx.font = 'bold 11px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(isCool ? 'COOLING [SPACE]' : 'HEATING [SPACE]', nx, plotTop - 10);
      ctx.textAlign = 'left';
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(300, Math.round(rect.width * dpr));
      const targetH = Math.max(300, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const g = gameRef.current;
      const dt = Math.min(0.04, Math.max(0.001, (now - (g.lastFrame || now)) / 1000));
      g.lastFrame = now;

      if (phaseRef.current === 'playing') {
        // Keyboard steering
        const speed = 0.85 * dt;
        if (g.keys.has('arrowleft') || g.keys.has('a')) g.nozzleX = Math.max(0.04, g.nozzleX - speed);
        if (g.keys.has('arrowright') || g.keys.has('d')) g.nozzleX = Math.min(0.96, g.nozzleX + speed);

        g.elapsed += dt;
        const newLevel = 1 + Math.floor(g.elapsed / 12);
        if (newLevel > g.level) {
          g.level = newLevel;
          if (!mutedRef.current) {
            playTone(audioCtxRef.current, 587.33, 0.12, 'triangle', 0.08);
            setTimeout(() => playTone(audioCtxRef.current, 880, 0.18, 'triangle', 0.08), 90);
          }
        }

        // Scheduled thermal disturbance pulses (inspired by heat-equation spikes)
        g.pulseTimer -= dt;
        if (g.pulseTimer <= 0) {
          g.pulseX = 0.12 + Math.random() * 0.76;
          g.pulseKind = Math.random() > 0.45 ? 1 : -1;
          g.pulseFlash = 1.0;
          const strength = 0.28 + Math.min(0.32, g.level * 0.035);
          for (let i = 0; i < NODES; i++) {
            const x = i / (NODES - 1);
            const dist = Math.abs(x - g.pulseX);
            g.u[i] += g.pulseKind * strength * Math.exp(-(dist * dist) / 0.009);
          }
          g.pulseTimer = Math.max(0.85, 2.5 - g.level * 0.18);
          if (!mutedRef.current) {
            playTone(audioCtxRef.current, g.pulseKind > 0 ? 220 : 310, 0.16, 'sawtooth', 0.045);
          }
        }
        g.pulseFlash = Math.max(0, g.pulseFlash - dt * 1.4);

        // Explicit FTCS heat diffusion step (stable r = 0.16)
        const r = 0.16;
        const substeps = 3;
        for (let s = 0; s < substeps; s++) {
          g.uNext[0] = g.u[0] + r * (0.5 - g.u[0]) + 0.08 * (g.u[1] - g.u[0]);
          g.uNext[NODES - 1] =
            g.u[NODES - 1] + r * (0.5 - g.u[NODES - 1]) + 0.08 * (g.u[NODES - 2] - g.u[NODES - 1]);
          for (let i = 1; i < NODES - 1; i++) {
            g.uNext[i] = g.u[i] + r * (g.u[i - 1] - 2 * g.u[i] + g.u[i + 1]);
          }
          // Player Gaussian nozzle influence
          for (let i = 0; i < NODES; i++) {
            const x = i / (NODES - 1);
            const dist = x - g.nozzleX;
            const influence = Math.exp(-(dist * dist) / 0.012);
            g.uNext[i] += g.mode * influence * dt * 0.72;
            g.uNext[i] = Math.max(0, Math.min(1, g.uNext[i]));
          }
          g.u.set(g.uNext);
        }

        // Compute violations & score
        let violations = 0;
        let eqBonus = 0;
        for (let i = 0; i < NODES; i++) {
          const val = g.u[i];
          if (val > SAFE_MAX || val < SAFE_MIN) violations++;
          else eqBonus += 1 - Math.abs(val - 0.5) * 2;
        }
        g.score += (eqBonus / NODES) * dt * (18 + g.level * 4);
        if (violations > 0) {
          g.integrity = Math.max(0, g.integrity - (violations / NODES) * dt * 62);
        } else {
          g.integrity = Math.min(100, g.integrity + dt * 3.5);
        }

        if (g.integrity <= 0) {
          setPhase('gameover');
          if (!mutedRef.current) {
            playTone(audioCtxRef.current, 196, 0.25, 'sawtooth', 0.09);
            setTimeout(() => playTone(audioCtxRef.current, 146.8, 0.35, 'sawtooth', 0.08), 140);
          }
          void submitScore(Math.round(g.score), g.level, Math.round(g.elapsed));
        }

        hudTick += dt;
        if (hudTick >= 0.08) {
          hudTick = 0;
          setHudScore(Math.round(g.score));
          setHudLevel(g.level);
          setHudTime(Math.floor(g.elapsed));
          setHudIntegrity(Math.round(g.integrity));
        }
      } else if (phaseRef.current === 'title') {
        // Gentle idle thermal wave preview
        const t = now * 0.001;
        for (let i = 0; i < NODES; i++) {
          const x = i / (NODES - 1);
          g.u[i] = 0.5 + 0.14 * Math.sin(x * Math.PI * 2 + t * 1.4) * Math.sin(x * Math.PI);
        }
      }

      draw(rect.width, rect.height);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [submitScore]);

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phaseRef.current !== 'playing') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const padX = Math.min(64, rect.width * 0.06);
    const norm = (e.clientX - rect.left - padX) / Math.max(1, rect.width - padX * 2);
    gameRef.current.nozzleX = Math.max(0.03, Math.min(0.97, norm));
  };

  return (
    <div className="space-y-4">
      <div className="relative w-full h-[580px] rounded-xl border border-slate-800 bg-[#0b1220] overflow-hidden select-none">
        <canvas
          ref={canvasRef}
          onPointerMove={handlePointerMove}
          onPointerDown={(e) => {
            if (phase === 'playing') {
              handlePointerMove(e);
              gameRef.current.mode = gameRef.current.mode === -1 ? 1 : -1;
            }
          }}
          className="w-full h-full block touch-none cursor-crosshair"
        />

        {/* Minimal corner HUD (>= 85% unobstructed playfield) */}
        <div className="absolute top-3 left-3 flex items-center gap-4 text-xs font-mono-tabular text-slate-200 pointer-events-none">
          <div>
            <span className="text-slate-400">SCORE </span>
            <span className="font-semibold text-white">{hudScore}</span>
          </div>
          <div>
            <span className="text-slate-400">LVL </span>
            <span className="font-semibold text-amber-300">{hudLevel}</span>
          </div>
          <div>
            <span className="text-slate-400">TIME </span>
            <span className="font-semibold text-white">{hudTime}s</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">INTEGRITY</span>
            <span className="inline-block w-20 h-2 bg-slate-800 border border-slate-700 overflow-hidden">
              <span
                className={`block h-full ${hudIntegrity > 45 ? 'bg-emerald-500' : 'bg-red-500'}`}
                style={{ width: `${hudIntegrity}%` }}
              />
            </span>
          </div>
        </div>

        <div className="absolute top-3 right-3 flex items-center gap-2">
          <button
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="p-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          {(phase === 'playing' || phase === 'paused') && (
            <button
              onClick={() => setPhase(phase === 'playing' ? 'paused' : 'playing')}
              aria-label={phase === 'playing' ? 'Pause game' : 'Resume game'}
              className="p-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              {phase === 'playing' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* Title Screen Overlay */}
        {phase === 'title' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/75 text-center p-6">
            <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-sky-400">
              1D Diffusion Arcade
            </p>
            <h1 className="text-4xl font-semibold tracking-tight text-white mt-2">
              Thermal Equilibrium
            </h1>
            <p className="text-sm text-slate-300 mt-3 max-w-md leading-relaxed">
              Move the nozzle with your mouse or <span className="font-mono text-white">A / D</span> and toggle cooling vs. heating with <span className="font-mono text-white">Space</span> (or click) to hold every rod node inside the green stability band.
            </p>
            <div className="flex items-center gap-4 mt-6">
              <button
                onClick={startGame}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-md text-sm font-medium text-slate-950 bg-white hover:bg-slate-100 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                Start Run
              </button>
              <span className="text-xs font-mono text-slate-400">
                Best: <span className="text-amber-300">{bestScore}</span>
              </span>
            </div>
          </div>
        )}

        {/* Pause Overlay */}
        {phase === 'paused' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/75 text-center p-6">
            <h2 className="text-2xl font-semibold text-white">Paused</h2>
            <div className="flex items-center gap-3 mt-5">
              <button
                onClick={() => setPhase('playing')}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-md text-sm font-medium text-slate-950 bg-white hover:bg-slate-100 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                Resume
              </button>
              <button
                onClick={startGame}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-md text-sm font-medium text-white border border-slate-600 hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Restart
              </button>
            </div>
          </div>
        )}

        {/* Game Over Overlay */}
        {phase === 'gameover' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/85 text-center p-6">
            <p className="text-xs font-mono uppercase tracking-widest text-red-400">
              Thermal Limit Breached
            </p>
            <h2 className="text-3xl font-semibold text-white mt-2">Run Complete</h2>
            <div className="flex items-center gap-6 mt-4 font-mono-tabular text-sm">
              <div>
                <p className="text-[11px] text-slate-400">SCORE</p>
                <p className="text-xl text-white font-semibold">{hudScore}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">LEVEL</p>
                <p className="text-xl text-amber-300 font-semibold">{hudLevel}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400">BEST</p>
                <p className="text-xl text-emerald-400 font-semibold">{bestScore}</p>
              </div>
            </div>
            {saveMessage && <p className="text-xs text-emerald-300 mt-3">{saveMessage}</p>}
            <button
              onClick={startGame}
              className="mt-6 inline-flex items-center gap-2 px-6 py-2.5 rounded-md text-sm font-medium text-slate-950 bg-white hover:bg-slate-100 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Play Again
            </button>
          </div>
        )}
      </div>

      {/* Cloud SQL Leaderboard */}
      <div className="bg-white border border-slate-200 rounded-lg panel-surface p-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-600" />
            <h3 className="text-sm font-semibold text-slate-900">Leaderboard (Cloud SQL)</h3>
          </div>
          {!user && (
            <span className="text-xs text-slate-500">Sign in to sync and view global scores</span>
          )}
        </div>
        {user && leaderboard.length === 0 && (
          <p className="text-xs text-slate-500">No cloud scores saved yet. Finish a run to post the first score.</p>
        )}
        {leaderboard.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-100">
                  <th className="py-1.5 font-medium">#</th>
                  <th className="py-1.5 font-medium">Player</th>
                  <th className="py-1.5 font-medium text-right">Score</th>
                  <th className="py-1.5 font-medium text-right">Level</th>
                  <th className="py-1.5 font-medium text-right">Survival</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono-tabular">
                {leaderboard.map((row, idx) => (
                  <tr key={row.id}>
                    <td className="py-1.5 text-slate-500">{idx + 1}</td>
                    <td className="py-1.5 font-sans text-slate-800">{row.player}</td>
                    <td className="py-1.5 text-right font-semibold text-slate-900">{row.score}</td>
                    <td className="py-1.5 text-right text-slate-600">{row.level}</td>
                    <td className="py-1.5 text-right text-slate-600">{row.maxStabilitySec}s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
