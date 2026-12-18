# Week 1 Summary & Gate A Report — Bobby Raj

## 1. Gate A Status: PASSED ✔
- **Target (`09_30_day_plan.md`):** 1D Heat PINN full-domain relative $L_2$ error $\lesssim 0.01$ (`1e-2`).
- **Day 6 Baseline PINN (`pinn_1d.ipynb`, 3000 epochs, `2,000` collocation pts):** **`0.006103`** (`0.61%` error).
- **Day 5 Reference FD Solver (`solver_fd_1d.py`, $r = 0.25 \le 0.5$):** **`0.000162`** at $t = 2.0\text{ s}$.

---

## 2. Day 7 Ablation Results (`day7_experiments.py`, 2500 epochs, RTX 2050 CUDA)

| Experiment | Relative $L_2$ Error | What Happened & Why |
|---|---:|---|
| 1. Baseline PINN (`2k`, `tanh`) | **`0.007757`** | Physics + IC + BC work together cleanly (passes Gate A). |
| 2. No PDE loss (`w_pde = 0`) | `0.374838` | Without the PDE, the network learns $t=0$ and $x=0,1$, then fails inside $t > 0$. |
| 3. `10` data points only (plain NN) | `0.114114` | Plain NN overfits/interpolates 10 points poorly with no physics to guide between them. |
| 4. Collocation = `100` | `0.011503` | Too few interior PDE checks leave small gaps above the `0.01` Gate A threshold. |
| 5. Collocation = `1000` | `0.007921` | Dense enough to enforce the PDE smoothly across the rod and time window. |
| 6. Collocation = `5000` | `0.007549` | Further slight improvement (`0.75%`); accuracy is now limited mainly by optimizer epochs/LR. |
| 7. `ReLU` activation (`2k`) | `0.615094` | Fails completely: `ReLU` is piecewise linear so $\partial^2 T/\partial x^2 = 0$ almost everywhere. |

See [day7_ablations.png](day7_ablations.png) for the error bar chart and $t = 1.0\text{ s}$ curve comparison.

---

## 3. Week-1 Viva Q&A (Ready for Team Teaching & Review)

1. **What are the three parts of a PINN loss?**
   - **PDE residual loss** ($\mathcal{L}_{\text{pde}}$): penalizes breaking $\partial T/\partial t - \alpha \nabla^2 T = 0$ at random interior collocation points.
   - **Boundary condition loss** ($\mathcal{L}_{\text{bc}}$): enforces known surface temperatures (e.g., $T(0,t)=T(1,t)=0$).
   - **Initial condition loss** ($\mathcal{L}_{\text{ic}}$): enforces starting temperature $T(x,0)=\sin(\pi x)$. *(Plus optional sensor data loss $\mathcal{L}_{\text{data}}$ when measurements exist.)*

2. **How does PyTorch `autograd` compute $u_{xx}$?**
   - First we mark the coordinate tensor with `requires_grad=True`. We call `torch.autograd.grad(u, x, ..., create_graph=True)` to get $u_x$; `create_graph=True` keeps the computation graph alive so calling `torch.autograd.grad(u_x, x, ..., create_graph=True)` differentiates a second time to get $u_{xx}$ (and lets `loss.backward()` update network weights through $u_{xx}$).

3. **What are collocation points?**
   - Random `(x, y, z, t)` coordinates sampled inside the domain where **no temperature measurements exist**. We only evaluate the PDE residual at those points to force the network to obey conservation of heat everywhere.

4. **Why does a PINN work with little or zero interior data?**
   - Because the PDE itself acts as an exact physical constraint across thousands of collocation points, ruling out unphysical curves between sparse sensors—whereas a plain neural network (`0.114114` error on 10 points) has nothing guiding it where data is missing.

5. **How do you know a PINN is right?**
   - Never trust low training loss alone. Validate on a benchmark with a **known exact solution** (1D rod) or **trusted numerical solver** (finite difference, checked for CFL stability $r \le 0.5$), report **relative $L_2$ error**, and check the **PDE residual at held-out points** with no training data.

---

## 4. Week-1 Dashboard Write-Up Draft

During Week 1 of AeroTwin, I set up a reproducible Python 3.11 + PyTorch CUDA (`RTX 2050`) environment on my personal branch `intern-bobby` and built the complete 1D heat-conduction foundation step by step. After mastering NumPy vectorization/gradients (`numpy_practice.ipynb`) and verifying the exact 1D heat equation solution $u(x,t)=e^{-\alpha\pi^2 t}\sin(\pi x)$ symbolically with SymPy (`verify_heat_eq.ipynb`), I implemented second-order automatic differentiation with `torch.autograd.grad(..., create_graph=True)` (`autograd_basics.ipynb`), proving why smooth `tanh` activations are essential while `ReLU` yields zero curvature. I then built a reference explicit 1D finite-difference solver (`solver_fd_1d.py`), demonstrating `0.000162` relative $L_2$ accuracy inside the CFL limit ($r=0.25 \le 0.5$) and numerical blow-up above it ($r=0.65$). Finally, I trained my first 1D Heat PINN (`pinn_1d.ipynb`) from scratch with zero interior data, achieving `0.006103` relative $L_2$ error (passing Gate A), and ran 7 ablation experiments (`day7_experiments.py`) quantifying how PDE loss, collocation density, and smooth activations govern accuracy.
