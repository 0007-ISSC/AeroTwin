"""Weighted multi-term PINN loss (PDE residual + BC + optional secondary BC + IC + sensor data)."""

import torch


def compute_pinn_loss(
    residual: torch.Tensor,
    T_bc_pred: torch.Tensor,
    T_bc_true: torch.Tensor,
    T_ic_pred: torch.Tensor,
    T_ic_true: torch.Tensor,
    weights: dict[str, float] | None = None,
    T_data_pred: torch.Tensor | None = None,
    T_data_true: torch.Tensor | None = None,
    T_bc2_pred: torch.Tensor | None = None,
    T_bc2_true: torch.Tensor | None = None,
) -> tuple[torch.Tensor, dict[str, float]]:
    """Combine physics, boundary (single or dual outer/root), initial, and optional sensor MSE terms."""
    w = {"pde": 1.0, "bc": 10.0, "ic": 10.0, "data": 1.0}
    if weights is not None:
        w.update(weights)

    loss_pde = torch.mean(residual ** 2)
    loss_bc = torch.mean((T_bc_pred - T_bc_true) ** 2)
    if T_bc2_pred is not None and T_bc2_true is not None:
        loss_bc = loss_bc + torch.mean((T_bc2_pred - T_bc2_true) ** 2)
    loss_ic = torch.mean((T_ic_pred - T_ic_true) ** 2)

    total = w["pde"] * loss_pde + w["bc"] * loss_bc + w["ic"] * loss_ic
    metrics = {
        "pde": float(loss_pde.item()),
        "bc": float(loss_bc.item()),
        "ic": float(loss_ic.item()),
    }

    if T_data_pred is not None and T_data_true is not None:
        loss_data = torch.mean((T_data_pred - T_data_true) ** 2)
        total = total + w["data"] * loss_data
        metrics["data"] = float(loss_data.item())

    metrics["total"] = float(total.item())
    return total, metrics
