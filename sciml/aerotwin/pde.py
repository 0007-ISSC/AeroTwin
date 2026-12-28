"""Autograd PDE residual and heat-flux gradient helpers for 1D, 2D, or 3D heat PINNs."""

from typing import Callable
import torch


def heat_residual(
    field_fn: Callable[[torch.Tensor, torch.Tensor], torch.Tensor],
    coords: torch.Tensor,
    t: torch.Tensor,
    alpha: float | torch.Tensor,
) -> torch.Tensor:
    """Compute r = dT/dt - alpha * laplacian(T) for coords (N, D) and time t (N, 1)."""
    coords_in = coords.clone().detach().requires_grad_(True)
    t_in = t.clone().detach().requires_grad_(True)

    T = field_fn(coords_in, t_in)
    dT_dt = torch.autograd.grad(T, t_in, torch.ones_like(T), create_graph=True)[0]
    grad_T = torch.autograd.grad(T, coords_in, torch.ones_like(T), create_graph=True)[0]

    laplacian = torch.zeros_like(T)
    for dim in range(coords_in.shape[1]):
        dT_dxi = grad_T[:, dim : dim + 1]
        d2T_dxi2 = torch.autograd.grad(
            dT_dxi, coords_in, torch.ones_like(dT_dxi), create_graph=True
        )[0][:, dim : dim + 1]
        laplacian = laplacian + d2T_dxi2

    return dT_dt - alpha * laplacian


def heat_flux_magnitude(
    field_fn: Callable[[torch.Tensor, torch.Tensor], torch.Tensor],
    coords: torch.Tensor,
    t: torch.Tensor,
    conductivity_k: float = 1.0,
) -> torch.Tensor:
    """Compute |q| = k * ||grad(T)|| (Fourier's law magnitude) via autograd."""
    coords_in = coords.clone().detach().requires_grad_(True)
    t_in = t.clone().detach()
    T = field_fn(coords_in, t_in)
    grad_T = torch.autograd.grad(T, coords_in, torch.ones_like(T), create_graph=False)[0]
    return conductivity_k * torch.linalg.norm(grad_T, dim=1, keepdim=True)
