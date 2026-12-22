"""Day 7: Ablation experiments on the 1D Heat PINN (why each ingredient matters)."""

from pathlib import Path
import numpy as np
import torch
import torch.nn as nn
import matplotlib.pyplot as plt
from solver_fd_1d import exact_solution

ALPHA = 0.05
T_MAX = 2.0
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")


class HeatMLP(nn.Module):
    """Configurable MLP mapping (x, t) -> temperature T."""

    def __init__(self, width: int = 32, depth: int = 3, act_cls=nn.Tanh) -> None:
        super().__init__()
        layers: list[nn.Module] = [nn.Linear(2, width), act_cls()]
        for _ in range(depth - 1):
            layers.extend([nn.Linear(width, width), act_cls()])
        layers.append(nn.Linear(width, 1))
        self.net = nn.Sequential(*layers)

        for m in self.net:
            if isinstance(m, nn.Linear):
                nn.init.xavier_uniform_(m.weight)
                nn.init.zeros_(m.bias)

    def forward(self, x: torch.Tensor, t: torch.Tensor) -> torch.Tensor:
        return self.net(torch.cat([x, t / T_MAX], dim=1))


def pde_residual(model: nn.Module, x: torch.Tensor, t: torch.Tensor) -> torch.Tensor:
    """Compute heat-equation residual dT/dt - alpha * d^2T/dx^2 via autograd."""
    x_in = x.clone().detach().requires_grad_(True)
    t_in = t.clone().detach().requires_grad_(True)
    T = model(x_in, t_in)
    dT_dt = torch.autograd.grad(T, t_in, torch.ones_like(T), create_graph=True)[0]
    dT_dx = torch.autograd.grad(T, x_in, torch.ones_like(T), create_graph=True)[0]
    d2T_dx2 = torch.autograd.grad(dT_dx, x_in, torch.ones_like(dT_dx), create_graph=True)[0]
    return dT_dt - ALPHA * d2T_dx2


def run_experiment(
    name: str,
    w_pde: float = 1.0,
    n_col: int = 2000,
    n_data: int = 0,
    use_ic_bc: bool = True,
    act_cls=nn.Tanh,
    epochs: int = 2500,
) -> tuple[float, np.ndarray, np.ndarray]:
    """Train one ablation variant and return (relative_L2, x_grid, T_pred_at_t1)."""
    torch.manual_seed(42)
    np.random.seed(42)

    x_col = torch.rand(n_col, 1, device=DEVICE)
    t_col = torch.rand(n_col, 1, device=DEVICE) * T_MAX

    x_ic = torch.linspace(0.0, 1.0, 100, device=DEVICE).unsqueeze(1)
    t_ic = torch.zeros_like(x_ic)
    T_ic_true = torch.sin(torch.pi * x_ic)

    t_bc = torch.rand(100, 1, device=DEVICE) * T_MAX
    x_bc0 = torch.zeros_like(t_bc)
    x_bc1 = torch.ones_like(t_bc)

    if n_data > 0:
        x_dat = torch.rand(n_data, 1, device=DEVICE)
        t_dat = torch.rand(n_data, 1, device=DEVICE) * T_MAX
        T_dat_true = torch.exp(-ALPHA * (torch.pi ** 2) * t_dat) * torch.sin(torch.pi * x_dat)

    model = HeatMLP(act_cls=act_cls).to(DEVICE)
    optimizer = torch.optim.Adam(model.parameters(), lr=1e-3)

    for _ in range(epochs):
        optimizer.zero_grad()
        loss = torch.tensor(0.0, device=DEVICE)

        if w_pde > 0.0:
            loss = loss + w_pde * torch.mean(pde_residual(model, x_col, t_col) ** 2)

        if use_ic_bc:
            loss_ic = torch.mean((model(x_ic, t_ic) - T_ic_true) ** 2)
            loss_bc = torch.mean(model(x_bc0, t_bc) ** 2) + torch.mean(model(x_bc1, t_bc) ** 2)
            loss = loss + 10.0 * (loss_ic + loss_bc)

        if n_data > 0:
            loss = loss + 10.0 * torch.mean((model(x_dat, t_dat) - T_dat_true) ** 2)

        loss.backward()
        optimizer.step()

    # Evaluate full-domain relative L2 error and t=1.0s slice
    x_grid = np.linspace(0.0, 1.0, 51)
    t_grid = np.linspace(0.0, T_MAX, 41)
    X_g, T_g = np.meshgrid(x_grid, t_grid)
    x_ev = torch.tensor(X_g.ravel(), dtype=torch.float32, device=DEVICE).unsqueeze(1)
    t_ev = torch.tensor(T_g.ravel(), dtype=torch.float32, device=DEVICE).unsqueeze(1)

    model.eval()
    with torch.no_grad():
        T_pred = model(x_ev, t_ev).cpu().numpy().reshape(X_g.shape)
        x_t1 = torch.tensor(x_grid, dtype=torch.float32, device=DEVICE).unsqueeze(1)
        T_t1 = model(x_t1, torch.ones_like(x_t1)).cpu().squeeze().numpy()

    T_exact = exact_solution(X_g, T_g, ALPHA)
    rel_l2 = float(np.linalg.norm(T_pred - T_exact) / np.linalg.norm(T_exact))
    print(f"{name:<30s} | rel L2 = {rel_l2:.6f}")
    return rel_l2, x_grid, T_t1


def main() -> None:
    """Run all Day 7 ablations and save a summary comparison plot."""
    print(f"Using device: {DEVICE}")
    experiments = [
        ("1. Baseline PINN (2k, tanh)", dict(w_pde=1.0, n_col=2000)),
        ("2. No PDE loss (w_pde=0)", dict(w_pde=0.0, n_col=2000)),
        ("3. 10 data pts only (plain NN)", dict(w_pde=0.0, n_data=10, use_ic_bc=False)),
        ("4. Collocation = 100", dict(w_pde=1.0, n_col=100)),
        ("5. Collocation = 1000", dict(w_pde=1.0, n_col=1000)),
        ("6. Collocation = 5000", dict(w_pde=1.0, n_col=5000)),
        ("7. ReLU activation", dict(w_pde=1.0, n_col=2000, act_cls=nn.ReLU)),
    ]

    results = []
    for label, kwargs in experiments:
        rel_l2, x_grid, T_t1 = run_experiment(label, **kwargs)
        results.append((label, rel_l2, x_grid, T_t1))

    # Plot bar chart of relative L2 errors + t=1.0s curve comparison
    fig, axes = plt.subplots(1, 2, figsize=(13, 4.5))

    labels = [r[0] for r in results]
    errors = [r[1] for r in results]
    colors = ["#2ca02c" if e <= 0.01 else "#d62728" for e in errors]
    axes[0].barh(labels[::-1], errors[::-1], color=colors[::-1])
    axes[0].axvline(0.01, color="black", linestyle="--", label="Gate A (0.01)")
    axes[0].set_xlabel("Relative L2 Error (lower is better)")
    axes[0].set_title("Day 7 Ablations: Full-Domain Relative L2 Error")
    axes[0].legend()
    axes[0].grid(True, axis="x", alpha=0.3)

    T_exact_t1 = exact_solution(x_grid, 1.0, ALPHA)
    axes[1].plot(x_grid, T_exact_t1, "k-", linewidth=2.5, label="Exact (t=1s)")
    for idx in [0, 1, 2, 6]:  # Baseline, w_pde=0, 10-data NN, ReLU
        lbl, _, xg, pred_t1 = results[idx]
        axes[1].plot(xg, pred_t1, "--", label=lbl)
    axes[1].set_title("Predictions at t = 1.0 s (What Breaks & Why)")
    axes[1].set_xlabel("x (m)")
    axes[1].set_ylabel("Temperature T(x, 1.0)")
    axes[1].legend(fontsize=8)
    axes[1].grid(True, alpha=0.3)

    plt.tight_layout()
    out_path = Path(__file__).resolve().parent / "day7_ablations.png"
    plt.savefig(out_path, dpi=150)
    plt.close(fig)
    print(f"Saved ablation figure to: {out_path.name}")


if __name__ == "__main__":
    main()
