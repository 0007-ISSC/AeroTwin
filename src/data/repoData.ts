export interface AblationExperiment {
  id: number;
  name: string;
  shortName: string;
  wPde: number;
  nCol: number;
  nData: number;
  activation: 'Tanh' | 'ReLU';
  useIcBc: boolean;
  relL2: number;
  passedGateA: boolean;
  insight: string;
}

export interface TrainingLogPoint {
  epoch: number;
  total: number;
  pde: number;
  ic: number;
  bc: number;
}

export interface JournalEntry {
  day: number;
  date: string;
  title: string;
  files: string[];
  keyMetric: string;
  summary: string;
}

export interface VivaItem {
  id: number;
  question: string;
  answer: string;
}

export const REPO_META = {
  repo: '0007-ISSC/AeroTwin',
  branch: 'intern-bobby',
  author: 'Bobby Raj',
  week: 'Week 1',
  gateTarget: 0.01,
  gateStatus: 'PASSED',
  pythonEnv: 'Python 3.11.18 (aerotwin)',
  pytorchVersion: 'PyTorch 2.11.0+cu128',
  gpu: 'NVIDIA GeForce RTX 2050 (4.00 GB VRAM)',
  alphaDefault: 0.05,
  tMaxDefault: 2.0,
  day5FdRelL2: 0.000162,
  day6PinnRelL2: 0.006103,
  day7BaselineRelL2: 0.007757,
  day5UnstableMaxU: 4.67,
  day5UnstableExactMax: 0.804,
};

/** Exact logged training history from /sciml/week1/bobby/pinn_1d.ipynb (3000 Adam epochs, RTX 2050) */
export const DAY6_TRAINING_LOGS: TrainingLogPoint[] = [
  { epoch: 1, total: 5.97e0, pde: 3.8e-2, ic: 3.86e-1, bc: 2.07e-1 },
  { epoch: 500, total: 1.99e-2, pde: 1.01e-2, ic: 7.21e-4, bc: 2.56e-4 },
  { epoch: 1000, total: 4.4e-3, pde: 2.21e-3, ic: 1.77e-4, bc: 4.26e-5 },
  { epoch: 1500, total: 1.97e-3, pde: 1.14e-3, ic: 6.47e-5, bc: 1.87e-5 },
  { epoch: 2000, total: 1.43e-3, pde: 8.57e-4, ic: 3.82e-5, bc: 1.93e-5 },
  { epoch: 2500, total: 9.65e-4, pde: 6.96e-4, ic: 1.95e-5, bc: 7.45e-6 },
  { epoch: 3000, total: 7.52e-4, pde: 5.54e-4, ic: 1.41e-5, bc: 5.7e-6 },
];

/** Exact Day 7 ablation metrics from /sciml/week1/bobby/week1_summary.md (2500 epochs, RTX 2050 CUDA) */
export const DAY7_ABLATIONS: AblationExperiment[] = [
  {
    id: 1,
    name: '1. Baseline PINN (2k, tanh)',
    shortName: 'Baseline (2k, tanh)',
    wPde: 1.0,
    nCol: 2000,
    nData: 0,
    activation: 'Tanh',
    useIcBc: true,
    relL2: 0.007757,
    passedGateA: true,
    insight: 'Physics residual, initial condition, and boundary conditions work together cleanly to pass Gate A (≤ 0.01).',
  },
  {
    id: 2,
    name: '2. No PDE loss (w_pde = 0)',
    shortName: 'No PDE (w_pde=0)',
    wPde: 0.0,
    nCol: 2000,
    nData: 0,
    activation: 'Tanh',
    useIcBc: true,
    relL2: 0.374838,
    passedGateA: false,
    insight: 'Without the PDE residual, the network satisfies t = 0 and x = 0, 1 but fails inside the interior domain t > 0.',
  },
  {
    id: 3,
    name: '3. 10 data points only (plain NN)',
    shortName: '10 data pts only',
    wPde: 0.0,
    nCol: 0,
    nData: 10,
    activation: 'Tanh',
    useIcBc: false,
    relL2: 0.114114,
    passedGateA: false,
    insight: 'Plain supervised network interpolates 10 sparse sensors poorly with no conservation law guiding between them.',
  },
  {
    id: 4,
    name: '4. Collocation = 100',
    shortName: 'Collocation = 100',
    wPde: 1.0,
    nCol: 100,
    nData: 0,
    activation: 'Tanh',
    useIcBc: true,
    relL2: 0.011503,
    passedGateA: false,
    insight: 'Too few interior PDE checks leave small gaps that nudge relative L2 error just above the 0.01 Gate A limit.',
  },
  {
    id: 5,
    name: '5. Collocation = 1000',
    shortName: 'Collocation = 1000',
    wPde: 1.0,
    nCol: 1000,
    nData: 0,
    activation: 'Tanh',
    useIcBc: true,
    relL2: 0.007921,
    passedGateA: true,
    insight: 'Dense enough to enforce the heat equation smoothly across the 1-meter rod and [0, 2 s] time window.',
  },
  {
    id: 6,
    name: '6. Collocation = 5000',
    shortName: 'Collocation = 5000',
    wPde: 1.0,
    nCol: 5000,
    nData: 0,
    activation: 'Tanh',
    useIcBc: true,
    relL2: 0.007549,
    passedGateA: true,
    insight: 'Further slight gain (0.75% error); accuracy is now limited mainly by optimizer epochs and learning rate.',
  },
  {
    id: 7,
    name: '7. ReLU activation (2k)',
    shortName: 'ReLU (2k)',
    wPde: 1.0,
    nCol: 2000,
    nData: 0,
    activation: 'ReLU',
    useIcBc: true,
    relL2: 0.615094,
    passedGateA: false,
    insight: 'Fails completely: ReLU is piecewise linear so d²T/dx² = 0 almost everywhere, breaking the diffusion term.',
  },
];

export const VIVA_QA: VivaItem[] = [
  {
    id: 1,
    question: 'What are the three parts of a PINN loss?',
    answer:
      'PDE residual loss penalizes breaking ∂T/∂t − α∇²T = 0 at random interior collocation points. Boundary condition loss enforces known surface temperatures (T(0, t) = T(1, t) = 0). Initial condition loss enforces the starting profile T(x, 0) = sin(πx), with optional sensor data loss when measurements exist.',
  },
  {
    id: 2,
    question: 'How does PyTorch autograd compute uₓₓ?',
    answer:
      'Mark the coordinate tensor with requires_grad=True. Call torch.autograd.grad(u, x, ..., create_graph=True) to obtain uₓ while keeping the computation graph alive, then differentiate a second time to get uₓₓ so loss.backward() updates network weights through the curvature term.',
  },
  {
    id: 3,
    question: 'What are collocation points?',
    answer:
      'Random (x, t) coordinates sampled inside the domain where no temperature measurements exist. Evaluating the PDE residual at those points forces the neural network to obey conservation of heat everywhere.',
  },
  {
    id: 4,
    question: 'Why does a PINN work with little or zero interior data?',
    answer:
      'Because the PDE acts as an exact physical constraint across thousands of collocation points, ruling out unphysical curves between sparse sensors—whereas a plain neural network (0.114114 error on 10 points) has nothing guiding it where data is missing.',
  },
  {
    id: 5,
    question: 'How do you know a PINN is right?',
    answer:
      'Never trust low training loss alone. Validate on a benchmark with a known exact solution (1D rod) or a CFL-checked numerical solver (finite difference, r ≤ 0.5), report full-domain relative L2 error, and inspect the PDE residual on held-out points.',
  },
];

export const JOURNAL_ENTRIES: JournalEntry[] = [
  {
    day: 1,
    date: '12 Dec 2026',
    title: 'Environment Setup, CUDA Check, and Git Workflow',
    files: ['env_check.py'],
    keyMetric: 'RTX 2050 · 4.00 GB VRAM · Python 3.11.18',
    summary:
      'Created an isolated Conda environment named aerotwin with Python 3.11.18, CUDA-enabled PyTorch 2.11.0+cu128, NumPy, SciPy, Matplotlib, DeepXDE, Trimesh, SymPy, and Jupyter. Confirmed GPU tensor execution on branch intern-bobby.',
  },
  {
    day: 2,
    date: '13 Dec 2026',
    title: 'NumPy Arrays, Numerical Gradients, and 2D Heatmaps',
    files: ['numpy_practice.ipynb'],
    keyMetric: 'np.gradient max interior err: 0.002733 · 2D peak: 0.9990',
    summary:
      'Used slicing and vectorized broadcasting to evaluate the 1D heat formula across a rod without loops, benchmarked np.gradient(sin(x), x) against cos(x) over 50 points, and plotted a 50×50 2D plate sin(πx)sin(πy).',
  },
  {
    day: 3,
    date: '14 Dec 2026',
    title: 'Heat Equation Intuition, Hand Verification, and SymPy',
    files: ['heat_equation_notes.md', 'verify_heat_eq.ipynb'],
    keyMetric: 'Symbolic PDE residual: 0 · Peak decay 0.9999 → 0.0072',
    summary:
      'Documented how curvature (∂²u/∂x²) drives peak cooling and dip warming. Verified symbolically with SymPy that u(x,t) = exp(−απ²t)sin(πx) produces zero residual and obeys IC/BCs, plotting profiles at t = 0, 1, 3, and 10 s.',
  },
  {
    day: 4,
    date: '15 Dec 2026',
    title: 'PyTorch Autograd (create_graph=True) and tanh vs ReLU MLPs',
    files: ['autograd_basics.ipynb'],
    keyMetric: 'tanh d²y/dx²: 18.0824 · ReLU d²y/dx²: 0.0000',
    summary:
      'Verified 1st and 2nd derivatives of sin(πx) with autograd (0.0 and 9.54e−7 max error). Compared TinyMLP (1→32→32→1) with Tanh (MSE 0.000005) vs ReLU (MSE 0.000702), proving why PINNs require smooth activations.',
  },
  {
    day: 5,
    date: '17 Dec 2026',
    title: 'Explicit 1D Finite-Difference Heat Solver & CFL Stability Limit',
    files: ['solver_fd_1d.py', 'day5_fd_stability.png'],
    keyMetric: 'r=0.25 err: 0.000162 · r=0.65 max |u|: 4.67',
    summary:
      'Built the reference explicit FD solver (nx = 51, α = 0.05). Verified 0.000162 relative L2 error at t = 2.0 s inside the CFL limit (r = 0.25 ≤ 0.5), and captured zig-zag blow-up when violating CFL at r = 0.65 (dt = 0.0052).',
  },
  {
    day: 6,
    date: '17 Dec 2026',
    title: 'First 1D Heat-Equation PINN',
    files: ['pinn_1d.ipynb'],
    keyMetric: 'Relative L2: 0.006103 (0.61% error) · Gate A passed',
    summary:
      'Trained HeatPINN1D (3×32 tanh) on CUDA with zero interior temperature data using 2,000 collocation points, 100 IC points, and 100 BC points per end. Total loss dropped from 5.97e+00 to 7.52e−04 over 3,000 Adam epochs.',
  },
  {
    day: 7,
    date: '18 Dec 2026',
    title: 'PINN Ablation Experiments, Week-1 Summary, and Gate A',
    files: ['day7_experiments.py', 'day7_ablations.png', 'week1_summary.md'],
    keyMetric: '7 ablations · Baseline 0.007757 vs ReLU 0.615094',
    summary:
      'Executed 7 controlled ablations (2,500 Adam epochs each) quantifying PDE loss weight, sparse sensor data, collocation density (100/1k/2k/5k), and tanh vs ReLU. Ready for Day 8 modularization into sciml/aerotwin/.',
  },
];

export const WEEK1_WRITEUP =
  'During Week 1 of AeroTwin, I set up a reproducible Python 3.11 + PyTorch CUDA (RTX 2050) environment on my personal branch intern-bobby and built the complete 1D heat-conduction foundation step by step. After mastering NumPy vectorization/gradients (numpy_practice.ipynb) and verifying the exact 1D heat equation solution u(x,t) = e^(−απ²t)sin(πx) symbolically with SymPy (verify_heat_eq.ipynb), I implemented second-order automatic differentiation with torch.autograd.grad(..., create_graph=True) (autograd_basics.ipynb), proving why smooth tanh activations are essential while ReLU yields zero curvature. I then built a reference explicit 1D finite-difference solver (solver_fd_1d.py), demonstrating 0.000162 relative L2 accuracy inside the CFL limit (r = 0.25 ≤ 0.5) and numerical blow-up above it (r = 0.65). Finally, I trained my first 1D Heat PINN (pinn_1d.ipynb) from scratch with zero interior data, achieving 0.006103 relative L2 error (passing Gate A), and ran 7 ablation experiments (day7_experiments.py) quantifying how PDE loss, collocation density, and smooth activations govern accuracy.';
