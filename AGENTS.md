# AeroTwin — Engineering Notes & Repo Conventions

AeroTwin models transient heat conduction inside a gas-turbine blade using Physics-Informed Neural Networks (PyTorch and DeepXDE), validated against analytical solutions and explicit finite-difference solvers, and visualized in a React + Three.js dashboard.

## Scope (Weeks 1–2)
- **Physical model:** Transient heat conduction in a solid blade (`∂T/∂t = α∇²T`) with Dirichlet boundary conditions (hot gas ramp on outer surface, cooled root cap, uniform initial temperature). Full coupled Navier–Stokes CFD and thermoelastic stress are outside Weeks 1–2 scope.
- **Data:** Synthetic analytical/FD solutions and procedural cambered NACA blade geometry (`trimesh`). External reference datasets are documented in `docs/08_extended_scope_and_datasets.md`.
- **Hardware constraint:** Sized for a laptop GPU (`NVIDIA GeForce RTX 2050, 4 GB VRAM`) with compact `tanh` MLPs (`3×32` for 1D, `4×64` for 2D/3D) so training and export stay fast and low-memory.

## Repo Layout
- `sciml/week1/bobby/` — Week 1 scripts, notebooks, ablations, plots, and journal.
- `sciml/aerotwin/` — Reusable N-D package (`model.py`, `pde.py`, `losses.py`, `sampling.py`, `solver_fd_2d.py`, `geometry.py`, `train.py`, `deepxde_bench.py`, `export_frontend.py`).
- `configs/blade_demo.yaml` — YAML configuration for the 3D blade demo run.
- `tests/test_residual.py` — `pytest` suite covering 1D/2D/3D PDE residuals, Fourier heat flux, dual-BC loss, Sobol sampling counts, watertight blade geometry, and 2D FD accuracy.
- `src/` — React 19 + TypeScript + Three.js dashboard (`Overview`, `Blade Heatmap`, `PINN Lab`, `FD Solver`, `2D Plate`, `Journal`).
- `public/exports/aerotwin_demo/` — Exported mesh, frame temperatures, keyframe residuals, Fourier flux magnitudes, and audit metrics consumed by `BladeDigitalTwinView.tsx`.
- `docs/` — Reference project briefs, Git workflow, and source PDFs (`docs/source/` is authoritative).

## Working Rules
- Validate numerically on 1D and 2D problems with known answers before trusting 3D results.
- Never fabricate metrics, datasets, or plots; report unclipped min/max temperatures and full-window `[0, 10 s]` residuals honestly.
- Label synthetic runs clearly as synthetic conduction-only PINNs.
- Keep commits small and descriptive on `intern-bobby`. Never commit `.venv/`, `node_modules/`, `__pycache__/`, `.pytest_cache/`, or secrets.
- Run `pytest -v tests/test_residual.py` after touching `sciml/aerotwin/`, and `npm run lint && npm run build` after touching `src/`.
