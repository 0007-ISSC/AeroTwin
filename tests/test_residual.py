"""Unit tests verifying PDE residuals (1D/2D/3D), losses, sampling, and blade geometry."""

import sys
from pathlib import Path
import numpy as np
import torch

# Allow importing aerotwin from sciml/ when running pytest from repo root.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sciml"))

from aerotwin import (
    HeatPINN,
    build_twisted_blade_mesh,
    compute_pinn_loss,
    heat_flux_magnitude,
    heat_residual,
    sample_2d_square_points,
    sample_blade_points,
    solve_heat_fd_2d,
    exact_solution_2d,
)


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


def test_exact_3d_heat_residual_is_zero() -> None:
    """Exact 3D solution exp(-3 * alpha * pi^2 * t) * sin(pi*x)*sin(pi*y)*sin(pi*z) -> residual ~ 0."""
    alpha = 0.05
    coords = torch.rand(40, 3)
    t = torch.rand(40, 1) * 2.0

    def exact_3d(xyz: torch.Tensor, time: torch.Tensor) -> torch.Tensor:
        return (
            torch.exp(-3.0 * alpha * (torch.pi ** 2) * time)
            * torch.sin(torch.pi * xyz[:, 0:1])
            * torch.sin(torch.pi * xyz[:, 1:2])
            * torch.sin(torch.pi * xyz[:, 2:3])
        )

    res = heat_residual(exact_3d, coords, t, alpha)
    assert res.abs().max().item() < 1e-5


def test_heat_flux_magnitude_linear_field() -> None:
    """For T = 3x + 4y, Fourier flux magnitude |k * grad(T)| must equal 5k."""
    coords = torch.rand(20, 2)
    t = torch.zeros(20, 1)
    q = heat_flux_magnitude(lambda c, _: 3.0 * c[:, 0:1] + 4.0 * c[:, 1:2], coords, t, conductivity_k=2.0)
    assert torch.allclose(q, torch.full_like(q, 10.0), atol=1e-5)


def test_heat_pinn_forward_shape_3d() -> None:
    """HeatPINN(spatial_dim=3) must map (x, y, z) and t to shape (N, 1)."""
    model = HeatPINN(spatial_dim=3, hidden_layers=2, hidden_units=16)
    coords = torch.rand(12, 3)
    t = torch.rand(12, 1)
    out = model(coords, t)
    assert out.shape == (12, 1)


def test_sampling_exact_counts_non_divisible_bc() -> None:
    """sample_2d_square_points must honor exact n_bc even when not divisible by 4."""
    pts = sample_2d_square_points(n_col=64, n_ic=16, n_bc=50, method="sobol", seed=7)
    assert pts["xy_col"].shape == (64, 2)
    assert pts["xy_ic"].shape == (16, 2)
    assert pts["xy_bc"].shape == (50, 2)
    assert pts["t_bc"].shape == (50, 1)


def test_compute_pinn_loss_dual_bc() -> None:
    """compute_pinn_loss must include both BC terms and optional data term cleanly."""
    res = torch.ones(4, 1)
    loss, metrics = compute_pinn_loss(
        residual=res,
        T_bc_pred=torch.ones(4, 1),
        T_bc_true=torch.zeros(4, 1),
        T_ic_pred=torch.zeros(4, 1),
        T_ic_true=torch.zeros(4, 1),
        weights={"pde": 2.0, "bc": 5.0, "ic": 10.0, "data": 3.0},
        T_bc2_pred=torch.full((4, 1), 2.0),
        T_bc2_true=torch.zeros(4, 1),
        T_data_pred=torch.ones(4, 1),
        T_data_true=torch.zeros(4, 1),
    )
    # pde=1*2 + bc=(1+4)*5 + ic=0 + data=1*3 = 30
    assert abs(loss.item() - 30.0) < 1e-6
    assert abs(metrics["bc"] - 5.0) < 1e-6


def test_blade_mesh_watertight_and_root_sampling() -> None:
    """Cambrered twisted blade mesh must be watertight and root points must stay on root cap."""
    mesh = build_twisted_blade_mesh(n_side=20, n_span=12)
    assert mesh.is_watertight
    pts = sample_blade_points(mesh, n_interior=200, n_outer=150, n_root=100, seed=11)
    assert pts["interior"].shape == (200, 3)
    assert pts["outer"].shape == (150, 3)
    assert pts["root"].shape == (100, 3)
    assert float(pts["root"][:, 2].max()) <= float(mesh.bounds[0, 2]) + 0.02


def test_solver_fd_2d_matches_exact() -> None:
    """2D FD solver must match exact solution within 0.002 relative L2 error."""
    X, Y, T_fd, cfl_sum = solve_heat_fd_2d(nx=21, ny=21, alpha=0.05, dt=0.005, t_end=0.5)
    assert cfl_sum <= 0.5
    T_ex = exact_solution_2d(X, Y, 0.5, 0.05)
    rel = float(np.linalg.norm(T_fd - T_ex) / np.linalg.norm(T_ex))
    assert rel < 0.002
