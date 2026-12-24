# AeroTwin Learning Journal — Bobby Raj

## Day 1 — Environment Setup, CUDA Check, and Git Workflow (12 Dec 2026)

Today I set up my local AeroTwin development workspace and connected it to our team's GitHub repository (`0007-ISSC/AeroTwin`) on my personal branch `intern-bobby`. Because PyTorch and DeepXDE work most reliably on Python 3.11 (while my system default was Python 3.14), I created an isolated Conda environment named `aerotwin` with Python 3.11.18, CUDA-enabled PyTorch `2.11.0+cu128`, NumPy, SciPy, Matplotlib, DeepXDE, Trimesh, SymPy, and Jupyter. Running `env_check.py` confirmed that PyTorch detects my `NVIDIA GeForce RTX 2050` (4.00 GB VRAM) and executes tensor operations on the GPU (`cuda`). Next, I will push this first commit to `intern-bobby`, connect the branch in the Infotact dashboard, and move into Day 2 (NumPy arrays, broadcasting, and Matplotlib plotting).


## Day 2 — NumPy Arrays, Numerical Gradients, and 2D Heatmaps (13 Dec 2026)

Today I built and ran `numpy_practice.ipynb` across three small steps to learn the NumPy and Matplotlib building blocks used throughout AeroTwin. First, I used `np.linspace`, array slicing (`x[1:-1]` vs `x[[0, -1]]`), and vectorized broadcasting to evaluate the 1D heat formula $e^{-\alpha \pi^2 t}\sin(\pi x)$ across a 5-point rod without Python loops. Second, I compared `np.gradient(np.sin(x), x)` against the exact derivative `np.cos(x)` on 50 points over $[0, 2\pi]$, observing a maximum interior error of `0.002733` and learning why passing the coordinate array `x` to `np.gradient` is critical for accurate slope scaling. Finally, I built a `50 x 50` 2D plate grid with `np.meshgrid` and plotted $T(x, y) = \sin(\pi x)\sin(\pi y)$ using `plt.imshow` with `origin="lower"`, confirming a peak temperature of `0.9990` at the center and `0.0000` along the edges. Next, I will push this notebook to `intern-bobby` and start Day 3 (verifying the heat equation PDE by hand and with SymPy).


## Day 3 — Heat Equation Intuition, Hand Verification, and SymPy (14 Dec 2026)

Today I studied the physics of the 1D heat equation $\partial u/\partial t = \alpha \, \partial^2 u/\partial x^2$ and documented how curvature ($\partial^2 u/\partial x^2$) drives cooling at peaks and warming at dips in `heat_equation_notes.md`. Using SymPy in `verify_heat_eq.ipynb`, I verified symbolically that $u(x,t) = e^{-\alpha \pi^2 t}\sin(\pi x)$ produces an exact PDE residual of `0`, satisfies the initial condition $u(x, 0) = \sin(\pi x)$, and obeys the cold boundary conditions $u(0, t) = u(1, t) = 0$. Finally, I used `sp.lambdify` to plot the rod's temperature profile at $t = 0, 1, 3, 10\text{ s}$ ($\alpha = 0.05$), observing the peak temperature decay from `0.9999` down to `0.0072`. Next, I will push Day 3 to `intern-bobby` and move into Day 4 (PyTorch `autograd` and fitting a `tanh` neural network to $\sin(x)$).


## Day 4 — PyTorch Autograd (`create_graph=True`) and `tanh` vs `ReLU` MLPs (15 Dec 2026)

Today I built and ran `autograd_basics.ipynb` on my RTX 2050 GPU (`cuda`). In Part A, I used `torch.autograd.grad` with `requires_grad=True` and `create_graph=True` to compute the 1st and 2nd derivatives of $\sin(\pi x)$, matching exact calculus with `0.0` 1st-derivative error and `9.54e-7` 2nd-derivative error. In Part B, I built a 2-hidden-layer PyTorch `TinyMLP` (`1 -> 32 -> 32 -> 1`) and trained it with Adam for 1000 epochs to fit $\sin(\pi x)$ using both `nn.Tanh` and `nn.ReLU`. Both models fit the curve (`MSE = 0.000005` for `tanh`, `0.000702` for `ReLU`), but `ReLU`'s 2nd derivative was `0.0000` everywhere—proving why PINNs for the heat equation require smooth activations like `tanh` to compute curvature $\partial^2 T/\partial x^2$. Next, I will push Day 4 to `intern-bobby` and start Day 5 (a traditional 1D finite-difference heat solver).


## Day 5 — Explicit 1D Finite-Difference Heat Solver & CFL Stability Limit (17 Dec 2026)

Today I built `solver_fd_1d.py` to solve the 1D heat equation numerically on a uniform spatial grid ($nx = 51$, $\alpha = 0.05$) as our trusted reference solver. When the diffusion number satisfies the CFL stability condition $r = \alpha\,\Delta t / \Delta x^2 = 0.25 \le 0.5$ (`dt = 0.002`), the solver closely tracks the exact solution at $t = 2.0\text{ s}$ with a relative $L_2$ error of `0.000162`. When I intentionally broke the limit with `dt = 0.0052` ($r = 0.65 > 0.5$), numerical errors amplified each step into wild zig-zag oscillations reaching `4.67` by $t = 0.442\text{ s}$ (while the exact peak was `0.8040`), saved in `day5_fd_stability.png`.

## Day 6 — First 1D Heat-Equation PINN (`pinn_1d.ipynb`) (17 Dec 2026)

Today I built and trained my first Physics-Informed Neural Network (`HeatPINN1D`, 3 hidden layers × 32 `tanh` neurons) in `pinn_1d.ipynb` on my RTX 2050 GPU (`cuda`) with zero interior temperature data. Using `2,000` random interior collocation points for the PDE residual $\partial T/\partial t - \alpha\,\partial^2 T/\partial x^2$, `100` initial-condition points at $t=0$, and `100` points on each boundary ($x=0, 1$), Adam training for `3,000` epochs reduced total loss from `5.97e+00` to `7.52e-04` (`pde=5.54e-04`, `ic=1.41e-05`, `bc=5.70e-06`). Evaluating on a `51 x 41` `(x, t)` grid gave a full-domain relative $L_2$ error of `0.006103` (`~0.61%`, passing Week 1 Gate A's `1e-2` target) and closely overlapped both the exact solution and Day 5's finite-difference curves. Next, I will run Day 7 ablation experiments (`tanh` vs `ReLU`, loss weights, collocation counts, and sparse-data-only vs PINN).


## Day 7 — PINN Ablation Experiments, Week-1 Summary, and Gate A (18 Dec 2026)

Today I ran 7 controlled ablation experiments in `day7_experiments.py` (2500 Adam epochs each on RTX 2050) to prove why every piece of a PINN is necessary, and compiled `week1_summary.md` with Week-1 viva Q&A and my dashboard write-up draft. While the baseline `tanh` PINN (`2,000` collocation points) achieved `0.007757` relative $L_2$ error, dropping the PDE loss (`w_pde=0`) degraded error to `0.374838`, training a plain NN on only `10` data points gave `0.114114`, reducing collocation points to `100` missed Gate A (`0.011503` vs `0.007921` at `1k` and `0.007549` at `5k`), and switching `tanh` to `ReLU` failed catastrophically (`0.615094`) due to zero second derivatives. With Gate A passed, I am ready for Day 8 (refactoring into the modular `sciml/aerotwin/` package and writing our first `pytest` residual test).


## Day 8 — Branch Sync, `sciml/aerotwin/` Package Refactor, and `pytest` (22 Dec 2026)

Today I created `main` on GitHub (`0007-ISSC/AeroTwin`), merged `main` into `intern-bobby`, and restored all Week-1 files in `sciml/week1/bobby/` so both the team's React web app and my SciML work live cleanly together. Next, I refactored the Week-1 1D PINN into a reusable N-dimensional Python package under `sciml/aerotwin/`: `model.py` (`HeatPINN` supporting 1D/2D/3D inputs with normalized time and Xavier initialization), `pde.py` (`heat_residual` computing the Laplacian across `D` spatial dimensions), `losses.py` (`compute_pinn_loss`), and `train.py` (fixed-seed benchmark runner achieving `0.008093` relative $L_2$ error). I also added `tests/test_residual.py` with `pytest`, verifying that exact 1D and 2D heat-equation solutions yield PDE residuals $< 10^{-5}$ (`3 passed`). Next is Day 9 (2D finite-difference plate solver).


## Day 9 — Explicit 2D Finite-Difference Plate Solver (23 Dec 2026)

Today I built `sciml/aerotwin/solver_fd_2d.py` to solve the 2D transient heat equation $\partial T/\partial t = \alpha(\partial^2 T/\partial x^2 + \partial^2 T/\partial y^2)$ on a `41 x 41` unit square plate ($x,y \in [0,1]$, $\alpha=0.05$). In 2D, each interior point exchanges heat with 4 neighbors instead of 2, making the explicit CFL stability condition twice as strict ($r_x + r_y \le 0.5$, i.e. $r \le 0.25$ for a square grid). Using `dt = 0.002` ($r_x + r_y = 0.32 \le 0.5$), the solver finished in `40.0 ms` and matched the exact 2D analytical solution $\sin(\pi x)\sin(\pi y)e^{-2\alpha\pi^2 t}$ at $t=1.0\text{ s}$ with a relative $L_2$ error of `0.000467` and max error `0.000174` (plotted in `results/day9_fd_2d.png`). Next is Day 10: training a 2D PINN on `(x, y, t)` using Sobol/LHS sampling (`scipy.stats.qmc`).


## Day 10 — 2D Heat-Equation PINN with Sobol Sampling (`notebooks/pinn_2d.ipynb`) (24 Dec 2026)

Today I added quasi-random `scipy.stats.qmc` sampling (`Sobol` and `LatinHypercube`) in `sciml/aerotwin/sampling.py` so collocation points fill space-time evenly without random clumps or gaps. Using our refactored `HeatPINN(spatial_dim=2, hidden_layers=4, hidden_units=64)` and `heat_residual` in `notebooks/pinn_2d.ipynb` with `4,096` Sobol interior points, `512` IC points, and `512` boundary points across the 4 plate edges, 4,000 Adam epochs on RTX 2050 reduced total loss from `2.28e+00` to `6.77e-04`. Across the full `41 x 41 x 21` `(x, y, t)` evaluation grid, the 2D PINN achieved `0.010796` relative $L_2$ error against the exact 2D solution and `0.008768` against Day 9's 2D FD solver at $t = 1.0\text{ s}$. Next is Day 11: Physics Audit v1 (residual maps in held-out no-data regions + tuning to complete the Mid minimum package).
