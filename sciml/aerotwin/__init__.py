"""AeroTwin SciML package: reusable PINN models, PDE residuals, losses, and training."""

from .model import HeatPINN
from .pde import heat_residual
from .losses import compute_pinn_loss

__all__ = ["HeatPINN", "heat_residual", "compute_pinn_loss"]
