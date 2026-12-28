# AeroTwin

Transient heat-conduction Physics-Informed Neural Networks (PINNs) for a gas-turbine blade, validated against exact solutions and explicit finite-difference solvers, with an interactive React + Three.js dashboard.

> **Scope & honesty note (Weeks 1–2):** The solver models **solid heat conduction** ($\partial T / \partial t = \alpha \nabla^2 T$) with synthetic Dirichlet boundary conditions (hot gas ramp on the blade surface, cooled root cap, uniform initial state). It is **not** full coupled Navier–Stokes CFD or thermoelastic stress.

## What's in this repo

- `sciml/week1/bobby/` — Week 1 progression: CUDA sanity check, NumPy gradients, SymPy PDE check, autograd `tanh` vs `ReLU`, explicit 1D FD solver (with CFL blow-up demo), baseline 1D Heat PINN, 7-experiment ablation suite, and daily journal.
- `sciml/aerotwin/` — Reusable N-D SciML package:
  - `model.py` — `HeatPINN` MLP (`tanh`, normalized time, Xavier init)
  - `pde.py` — Autograd N-D heat residual and Fourier heat-flux magnitude `|q| = k ||∇T||`
  - `losses.py` — Weighted multi-term MSE loss (PDE, primary/secondary BCs, IC, optional sensor data)
  - `sampling.py` — Sobol / LHS / uniform sampler (independent sequence per 2D edge; exact `n_bc` count)
  - `solver_fd_2d.py` — Vectorized explicit 2D plate FD solver with CFL guard (`rx + ry <= 0.5`)
  - `geometry.py` — Watertight cambered, twisted, tapered, bowed 3D NACA turbine-blade mesh generator + area-weighted root-cap sampling
  - `deepxde_bench.py` — DeepXDE (`DDE_BACKEND=pytorch`) 1D heat benchmark
  - `export_frontend.py` — Config-driven (`configs/blade_demo.yaml`) 3D PINN trainer, checkpoint saver, full-window Physics Audit, and JSON exporter
- `configs/blade_demo.yaml` — Geometry, thermal ramp, sampling, model, and training parameters for the 3D export.
- `tests/test_residual.py` — 9 `pytest` checks covering 1D/2D/3D exact residuals, heat flux, dual-BC loss, Sobol edge counts, watertight blade geometry, and 2D FD accuracy.
- `src/` — React 19 + TypeScript + Three.js dashboard with focused tabs: `Overview`, `Blade Heatmap`, `PINN Lab`, `FD Solver`, `2D Plate`, and `Journal`.
- `public/exports/aerotwin_demo/` — Exported mesh (`mesh.json`), 41-frame temperature/flux/residual data (`temperatures.json`), and audit metrics (`metrics.json`).

## Results (measured on RTX 2050, 4 GB VRAM)

| Experiment | Metric | Result | Notes |
| --- | --- | --- | --- |
| Day 5: 1D FD solver (`r = 0.25`) | Relative L₂ | `0.000162` | Reference; blows up at `r = 0.65` (`max |u| = 4.67`) |
| Day 6: 1D Heat PINN (PyTorch, 0 data) | Relative L₂ | `0.006103` | `3×32 tanh`, 3,000 Adam epochs |
| Week 2: DeepXDE 1.15.1 (PyTorch) | Relative L₂ | `0.003543` | `3×32 tanh`, 3,000 Adam epochs (`156.65 s` shared GPU) |
| Day 8: Refactored `sciml/aerotwin` 1D | Relative L₂ | `0.008093` | Same package used by tests |
| Day 9: 2D FD plate (`41×41`) | Relative L₂ | `0.000467` | `40.0 ms` runtime, `rx + ry = 0.32 ≤ 0.5` |
| Day 10: 2D PINN vs FD (`t = 1.0 s`) | Relative L₂ | `0.008768` | `4×64 tanh`, 4,096 Sobol collocation points |
| Day 10: 2D PINN full `(x, y, t)` | Relative L₂ | `0.010796` | Slightly above `0.01` across full time domain |
| 3D cambered blade export | Audit `mean` / `p95` | `0.04692` / `0.15866` | 1,822 verts, 3,640 faces, full `[0, 10 s]` window |

Known limitations on the 3D demo (reported unclipped): outer surface MAE is `25.74 K`, cooled root-cap MAE is `34.74 K` (driven by the sharp boundary seam where the hot outer surface meets the cooled root), and unclipped temperatures span `[258.9, 1371.7] K` with `17,138` out-of-range vertex-frames out of `74,702`. Inference for all 41 frames takes `135.7 ms` on CUDA. There is no independent 3D FD/FEM reference solver yet.

## Running locally

### 1. Python (SciML + tests)

Tested on Windows with Python 3.11 and PyTorch `2.11.0+cu128`. On low-VRAM GPUs or CPU, lower `n_collocation` and `epochs` in `configs/blade_demo.yaml`.

```bash
conda create -n aerotwin python=3.11 -y
conda activate aerotwin
pip install torch --index-url https://download.pytorch.org/whl/cu128
pip install -r requirements.txt

pytest -v tests/test_residual.py
```

Run individual scripts from the repo root:

```bash
# PowerShell
$env:PYTHONPATH="sciml"
python -m aerotwin.train               # Day 8 1D benchmark
python -m aerotwin.solver_fd_2d        # Day 9 2D FD plate check
$env:DDE_BACKEND="pytorch"
python -m aerotwin.deepxde_bench       # DeepXDE 1D benchmark
python -m aerotwin.export_frontend     # Re-train & export 3D blade JSON
```

### 2. Web dashboard

```bash
npm install
npm run dev      # http://localhost:3000
npm run lint     # tsc --noEmit
npm run build    # production build -> dist/
```

The `Blade Heatmap` tab includes alloy creep-limit checks (`Inconel 718` / `CMSX-4` / `TBC-Coated`), `|∇T|` Fourier heat-flux view, a span cutaway slice plane, animated gas-flow streamlines, a live hotspot beacon, click-to-probe thermocouple sparklines with time-interpolated PDE residuals, and CSV snapshot export.
