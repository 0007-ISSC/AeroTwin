export interface FdSimulationResult {
  x: number[];
  uFd: number[];
  uExact: number[];
  dx: number;
  r: number;
  nSteps: number;
  relL2: number;
  maxAbsU: number;
  maxAbsExact: number;
  isStable: boolean;
  hasBlowUp: boolean;
}

export interface MaterialPreset {
  id: string;
  name: string;
  /** Scaled workbench diffusivity (matches real mm²/s × 10⁻³ so ratios are exact) */
  alpha: number;
  /** Real room-temperature thermal diffusivity in SI units (m²/s) */
  realAlphaLabel: string;
  note: string;
}

export const MATERIAL_PRESETS: MaterialPreset[] = [
  {
    id: 'copper',
    name: 'Copper',
    alpha: 0.111,
    realAlphaLabel: '1.11×10⁻⁴ m²/s',
    note: 'Highest conductivity; fastest decay and tightest CFL step limit.',
  },
  {
    id: 'aluminum',
    name: 'Aluminum',
    alpha: 0.097,
    realAlphaLabel: '9.70×10⁻⁵ m²/s',
    note: 'Light aerospace alloy with rapid thermal equilibration.',
  },
  {
    id: 'benchmark',
    name: 'Week 1 Default',
    alpha: 0.05,
    realAlphaLabel: '0.050 (scaled)',
    note: 'Original AeroTwin Week 1 benchmark diffusivity.',
  },
  {
    id: 'iron',
    name: 'Cast Iron',
    alpha: 0.023,
    realAlphaLabel: '2.30×10⁻⁵ m²/s',
    note: 'Moderate thermal diffusion; slower transient cooling.',
  },
  {
    id: 'steel',
    name: 'Steel',
    alpha: 0.012,
    realAlphaLabel: '1.20×10⁻⁵ m²/s',
    note: 'Low carbon/stainless steel; retains peak heat longest.',
  },
];

/** Exact analytical solution: u(x, t) = exp(-alpha * pi^2 * t) * sin(pi * x) */
export function exactSolution1D(x: number, t: number, alpha: number): number {
  return Math.exp(-alpha * Math.PI * Math.PI * t) * Math.sin(Math.PI * x);
}

/** Partial derivatives for Day 3 exact PDE verification */
export function exactDerivatives1D(x: number, t: number, alpha: number) {
  const pi = Math.PI;
  const decay = Math.exp(-alpha * pi * pi * t);
  const s = Math.sin(pi * x);
  const c = Math.cos(pi * x);
  const u = decay * s;
  const duDt = -alpha * pi * pi * decay * s;
  const duDx = pi * decay * c;
  const d2uDx2 = -pi * pi * decay * s;
  const residual = duDt - alpha * d2uDx2;
  return { u, duDt, duDx, d2uDx2, residual };
}

/** Compute relative L2 error ||pred - truth||_2 / ||truth||_2 */
export function relativeL2Error(pred: number[], truth: number[]): number {
  let numSq = 0;
  let denSq = 0;
  for (let i = 0; i < pred.length; i++) {
    const diff = pred[i] - truth[i];
    numSq += diff * diff;
    denSq += truth[i] * truth[i];
  }
  if (denSq === 0) return 0;
  return Math.sqrt(numSq) / Math.sqrt(denSq);
}

/**
 * Direct TypeScript port of /sciml/week1/bobby/solver_fd_1d.py
 * Explicit FTCS finite-difference scheme for u_t = alpha * u_xx
 * with IC u(x,0) = sin(pi*x) and BCs u(0,t) = u(1,t) = 0.
 */
export function solveHeatFd1D(
  nx = 51,
  alpha = 0.05,
  dt = 0.002,
  tEnd = 2.0,
): FdSimulationResult {
  const safeNx = Math.max(5, Math.min(151, Math.round(nx)));
  const dx = 1.0 / (safeNx - 1);
  const r = (alpha * dt) / (dx * dx);
  const nSteps = Math.max(0, Math.round(tEnd / dt));
  const actualT = nSteps * dt;

  const x: number[] = new Array(safeNx);
  let u: number[] = new Array(safeNx);
  const uNext: number[] = new Array(safeNx);

  for (let i = 0; i < safeNx; i++) {
    const xi = i * dx;
    x[i] = xi;
    u[i] = Math.sin(Math.PI * xi);
  }
  u[0] = 0;
  u[safeNx - 1] = 0;

  // Clamp extreme overflow only to prevent NaN/Infinity breaking SVG rendering
  let overflowed = false;
  for (let step = 0; step < nSteps; step++) {
    uNext[0] = 0;
    uNext[safeNx - 1] = 0;
    for (let i = 1; i < safeNx - 1; i++) {
      const val = u[i] + r * (u[i + 1] - 2.0 * u[i] + u[i - 1]);
      if (!Number.isFinite(val) || Math.abs(val) > 1e6) {
        overflowed = true;
        uNext[i] = Math.sign(val || 1) * 1e6;
      } else {
        uNext[i] = val;
      }
    }
    const tmp = u;
    u = uNext.slice();
    // swap not strictly needed since we sliced, keep clean
    void tmp;
    if (overflowed) break;
  }

  const uExact = x.map((xi) => exactSolution1D(xi, actualT, alpha));
  let maxAbsU = 0;
  let maxAbsExact = 0;
  for (let i = 0; i < safeNx; i++) {
    if (Math.abs(u[i]) > maxAbsU) maxAbsU = Math.abs(u[i]);
    if (Math.abs(uExact[i]) > maxAbsExact) maxAbsExact = Math.abs(uExact[i]);
  }

  const relL2 = relativeL2Error(u, uExact);

  return {
    x,
    uFd: u,
    uExact,
    dx,
    r,
    nSteps,
    relL2,
    maxAbsU,
    maxAbsExact,
    isStable: r <= 0.5,
    hasBlowUp: maxAbsU > 1.25 || overflowed,
  };
}

/** 2D plate temperature field (Day 2 extension): T(x, y, t) = exp(-2*alpha*pi^2*t) * sin(pi*x) * sin(pi*y) */
export function exactPlate2D(x: number, y: number, t: number, alpha: number): number {
  return Math.exp(-2 * alpha * Math.PI * Math.PI * t) * Math.sin(Math.PI * x) * Math.sin(Math.PI * y);
}

/** Day 2 Part B: central-difference numerical gradient (matching numpy.gradient) vs exact cos(x) */
export function computeGradientBenchmark(nPoints = 50) {
  const n = Math.max(10, Math.min(200, Math.round(nPoints)));
  const x: number[] = [];
  const y: number[] = [];
  const exact: number[] = [];
  const dx = (2 * Math.PI) / (n - 1);

  for (let i = 0; i < n; i++) {
    const xi = i * dx;
    x.push(xi);
    y.push(Math.sin(xi));
    exact.push(Math.cos(xi));
  }

  const approx: number[] = new Array(n);
  // First-order endpoint differences, second-order interior (matches np.gradient default)
  approx[0] = (y[1] - y[0]) / dx;
  approx[n - 1] = (y[n - 1] - y[n - 2]) / dx;
  for (let i = 1; i < n - 1; i++) {
    approx[i] = (y[i + 1] - y[i - 1]) / (2 * dx);
  }

  let maxInteriorErr = 0;
  for (let i = 1; i < n - 1; i++) {
    const err = Math.abs(approx[i] - exact[i]);
    if (err > maxInteriorErr) maxInteriorErr = err;
  }

  return {
    x,
    approx,
    exact,
    maxInteriorErr,
    startErr: Math.abs(approx[0] - exact[0]),
    endErr: Math.abs(approx[n - 1] - exact[n - 1]),
  };
}
