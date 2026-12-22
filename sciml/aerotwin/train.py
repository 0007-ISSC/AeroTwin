"""Config-driven 1D heat-equation training script using the aerotwin package."""

import random
import numpy as np
import torch

from .losses import compute_pinn_loss
from .model import HeatPINN
from .pde import heat_residual


def set_seed(seed: int) -> None:
    """Fix Python, NumPy, and PyTorch random seeds for reproducibility."""
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def train_1d_benchmark(
    alpha: float = 0.05,
    t_max: float = 2.0,
    n_col: int = 2000,
    n_ic: int = 100,
    n_bc: int = 100,
    epochs: int = 3000,
    lr: float = 1e-3,
    seed: int = 42,
) -> tuple[HeatPINN, float]:
    """Train HeatPINN on the 1D rod benchmark and return (model, relative_L2)."""
    set_seed(seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    x_col = torch.rand(n_col, 1, device=device)
    t_col = torch.rand(n_col, 1, device=device) * t_max

    x_ic = torch.linspace(0.0, 1.0, n_ic, device=device).unsqueeze(1)
    t_ic = torch.zeros_like(x_ic)
    T_ic_true = torch.sin(torch.pi * x_ic)

    t_bc = torch.rand(n_bc, 1, device=device) * t_max
    x_bc = torch.cat([torch.zeros_like(t_bc), torch.ones_like(t_bc)], dim=0)
    t_bc_all = torch.cat([t_bc, t_bc], dim=0)
    T_bc_true = torch.zeros_like(x_bc)

    model = HeatPINN(spatial_dim=1, hidden_layers=3, hidden_units=32, t_max=t_max).to(device)
    optimizer = torch.optim.Adam(model.parameters(), lr=lr)

    for epoch in range(1, epochs + 1):
        optimizer.zero_grad()
        res = heat_residual(model, x_col, t_col, alpha)
        loss, metrics = compute_pinn_loss(
            residual=res,
            T_bc_pred=model(x_bc, t_bc_all),
            T_bc_true=T_bc_true,
            T_ic_pred=model(x_ic, t_ic),
            T_ic_true=T_ic_true,
        )
        loss.backward()
        optimizer.step()

        if epoch % 1000 == 0 or epoch == 1:
            print(
                f"Epoch {epoch:4d} | total={metrics['total']:.2e} "
                f"| pde={metrics['pde']:.2e} | ic={metrics['ic']:.2e} | bc={metrics['bc']:.2e}"
            )

    # Validate against exact analytical solution on a 51 x 41 grid
    x_g, t_g = np.meshgrid(np.linspace(0.0, 1.0, 51), np.linspace(0.0, t_max, 41))
    x_ev = torch.tensor(x_g.ravel(), dtype=torch.float32, device=device).unsqueeze(1)
    t_ev = torch.tensor(t_g.ravel(), dtype=torch.float32, device=device).unsqueeze(1)

    model.eval()
    with torch.no_grad():
        T_pred = model(x_ev, t_ev).cpu().numpy().reshape(x_g.shape)

    T_exact = np.exp(-alpha * (np.pi ** 2) * t_g) * np.sin(np.pi * x_g)
    rel_l2 = float(np.linalg.norm(T_pred - T_exact) / np.linalg.norm(T_exact))
    print(f"Validation Relative L2 Error (1D refactored package): {rel_l2:.6f}")
    return model, rel_l2


if __name__ == "__main__":
    train_1d_benchmark()
