"""Unit tests verifying PDE residuals on exact heat-equation solutions."""

import sys
from pathlib import Path
import torch

# Allow importing aerotwin from sciml/ when running pytest from repo root.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sciml"))

from aerotwin.model import HeatPINN
from aerotwin.pde import heat_residual


def test_exact_1d_heat_residual_is_zero() -> None:
    """Exact 1D solution exp(-alpha * pi^2 * t) * sin(pi * x) must give residual ~ 0."""
    alpha = 0.05
    coords = torch.rand(50, 1)
    t = torch.rand(50, 1) * 2.0

    def exact_1d(x: torch.Tensor, time: torch.Tensor) -> torch.Tensor:
        return torch.exp(-alpha * (torch.pi ** 2) * time) * torch.sin(torch.pi * x)

    res = heat_residual(exact_1d, coords, t, alpha)
    assert res.abs().max().item() < 1e-5


def test_exact_2d_heat_residual_is_zero() -> None:
    """Exact 2D solution exp(-2 * alpha * pi^2 * t) * sin(pi * x) * sin(pi * y) -> residual ~ 0."""
    alpha = 0.05
    coords = torch.rand(50, 2)
    t = torch.rand(50, 1) * 2.0

    def exact_2d(xy: torch.Tensor, time: torch.Tensor) -> torch.Tensor:
        x = xy[:, 0:1]
        y = xy[:, 1:2]
        return torch.exp(-2.0 * alpha * (torch.pi ** 2) * time) * torch.sin(torch.pi * x) * torch.sin(torch.pi * y)

    res = heat_residual(exact_2d, coords, t, alpha)
    assert res.abs().max().item() < 1e-5


def test_heat_pinn_forward_shape_3d() -> None:
    """HeatPINN(spatial_dim=3) must map (x, y, z) and t to shape (N, 1)."""
    model = HeatPINN(spatial_dim=3, hidden_layers=2, hidden_units=16)
    coords = torch.rand(12, 3)
    t = torch.rand(12, 1)
    out = model(coords, t)
    assert out.shape == (12, 1)
