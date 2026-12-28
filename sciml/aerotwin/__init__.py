"""AeroTwin SciML package: reusable PINN models, PDE residuals, losses, sampling, and geometry."""

from .geometry import build_twisted_blade_mesh, naca_profile, sample_blade_points
from .losses import compute_pinn_loss
from .model import HeatPINN
from .pde import heat_flux_magnitude, heat_residual
from .sampling import sample_2d_square_points, sample_unit_hypercube
from .solver_fd_2d import exact_solution_2d, solve_heat_fd_2d
from .train import set_seed, train_1d_benchmark

__all__ = [
    "HeatPINN",
    "heat_residual",
    "heat_flux_magnitude",
    "compute_pinn_loss",
    "sample_unit_hypercube",
    "sample_2d_square_points",
    "exact_solution_2d",
    "solve_heat_fd_2d",
    "naca_profile",
    "build_twisted_blade_mesh",
    "sample_blade_points",
    "set_seed",
    "train_1d_benchmark",
]
