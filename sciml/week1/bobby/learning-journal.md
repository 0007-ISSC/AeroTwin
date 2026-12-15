# AeroTwin Learning Journal — Bobby Raj

## Day 1 — Environment Setup, CUDA Check, and Git Workflow (12 Dec 2026)

Today I set up my local AeroTwin development workspace and connected it to our team's GitHub repository (`0007-ISSC/AeroTwin`) on my personal branch `intern-bobby`. Because PyTorch and DeepXDE work most reliably on Python 3.11 (while my system default was Python 3.14), I created an isolated Conda environment named `aerotwin` with Python 3.11.18, CUDA-enabled PyTorch `2.11.0+cu128`, NumPy, SciPy, Matplotlib, DeepXDE, Trimesh, SymPy, and Jupyter. Running `env_check.py` confirmed that PyTorch detects my `NVIDIA GeForce RTX 2050` (4.00 GB VRAM) and executes tensor operations on the GPU (`cuda`). Next, I will push this first commit to `intern-bobby`, connect the branch in the Infotact dashboard, and move into Day 2 (NumPy arrays, broadcasting, and Matplotlib plotting).


## Day 2 — NumPy Arrays, Numerical Gradients, and 2D Heatmaps (13 Dec 2026)

Today I built and ran `numpy_practice.ipynb` across three small steps to learn the NumPy and Matplotlib building blocks used throughout AeroTwin. First, I used `np.linspace`, array slicing (`x[1:-1]` vs `x[[0, -1]]`), and vectorized broadcasting to evaluate the 1D heat formula $e^{-\alpha \pi^2 t}\sin(\pi x)$ across a 5-point rod without Python loops. Second, I compared `np.gradient(np.sin(x), x)` against the exact derivative `np.cos(x)` on 50 points over $[0, 2\pi]$, observing a maximum interior error of `0.002733` and learning why passing the coordinate array `x` to `np.gradient` is critical for accurate slope scaling. Finally, I built a `50 x 50` 2D plate grid with `np.meshgrid` and plotted $T(x, y) = \sin(\pi x)\sin(\pi y)$ using `plt.imshow` with `origin="lower"`, confirming a peak temperature of `0.9990` at the center and `0.0000` along the edges. Next, I will push this notebook to `intern-bobby` and start Day 3 (verifying the heat equation PDE by hand and with SymPy).


## Day 3 — Heat Equation Intuition, Hand Verification, and SymPy (14 Dec 2026)

Today I studied the physics of the 1D heat equation $\partial u/\partial t = \alpha \, \partial^2 u/\partial x^2$ and documented how curvature ($\partial^2 u/\partial x^2$) drives cooling at peaks and warming at dips in `heat_equation_notes.md`. Using SymPy in `verify_heat_eq.ipynb`, I verified symbolically that $u(x,t) = e^{-\alpha \pi^2 t}\sin(\pi x)$ produces an exact PDE residual of `0`, satisfies the initial condition $u(x, 0) = \sin(\pi x)$, and obeys the cold boundary conditions $u(0, t) = u(1, t) = 0$. Finally, I used `sp.lambdify` to plot the rod's temperature profile at $t = 0, 1, 3, 10\text{ s}$ ($\alpha = 0.05$), observing the peak temperature decay from `0.9999` down to `0.0072`. Next, I will push Day 3 to `intern-bobby` and move into Day 4 (PyTorch `autograd` and fitting a `tanh` neural network to $\sin(x)$).


## Day 4 — PyTorch Autograd (`create_graph=True`) and `tanh` vs `ReLU` MLPs (15 Dec 2026)

Today I built and ran `autograd_basics.ipynb` on my RTX 2050 GPU (`cuda`). In Part A, I used `torch.autograd.grad` with `requires_grad=True` and `create_graph=True` to compute the 1st and 2nd derivatives of $\sin(\pi x)$, matching exact calculus with `0.0` 1st-derivative error and `9.54e-7` 2nd-derivative error. In Part B, I built a 2-hidden-layer PyTorch `TinyMLP` (`1 -> 32 -> 32 -> 1`) and trained it with Adam for 1000 epochs to fit $\sin(\pi x)$ using both `nn.Tanh` and `nn.ReLU`. Both models fit the curve (`MSE = 0.000005` for `tanh`, `0.000702` for `ReLU`), but `ReLU`'s 2nd derivative was `0.0000` everywhere—proving why PINNs for the heat equation require smooth activations like `tanh` to compute curvature $\partial^2 T/\partial x^2$. Next, I will push Day 4 to `intern-bobby` and start Day 5 (a traditional 1D finite-difference heat solver).
