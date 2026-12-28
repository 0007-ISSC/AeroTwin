"""Quasi-random (Sobol / LHS / uniform) point sampling helpers for PINNs."""

import numpy as np
import torch
from scipy.stats import qmc


def sample_unit_hypercube(
    n_points: int,
    dim: int,
    method: str = "sobol",
    seed: int = 42,
    device: torch.device | str = "cpu",
) -> torch.Tensor:
    """Sample n_points in [0, 1]^dim using Sobol sequence, LHS, or uniform random."""
    if n_points <= 0:
        raise ValueError(f"n_points must be positive, got {n_points}")

    if method == "sobol":
        sampler = qmc.Sobol(d=dim, scramble=True, seed=seed)
        # random_base2 gives optimal low-discrepancy balance when n_points is a power of 2
        if (n_points & (n_points - 1)) == 0:
            pts = sampler.random_base2(m=int(np.log2(n_points)))
        else:
            pts = sampler.random(n=n_points)
    elif method == "lhs":
        sampler = qmc.LatinHypercube(d=dim, seed=seed)
        pts = sampler.random(n=n_points)
    elif method == "uniform":
        rng = np.random.default_rng(seed)
        pts = rng.random((n_points, dim))
    else:
        raise ValueError(f"Unknown sampling method: {method}")

    return torch.tensor(pts, dtype=torch.float32, device=device)


def sample_2d_square_points(
    n_col: int = 4096,
    n_ic: int = 512,
    n_bc: int = 512,
    t_max: float = 2.0,
    method: str = "sobol",
    seed: int = 42,
    device: torch.device | str = "cpu",
) -> dict[str, torch.Tensor]:
    """Sample interior collocation, t=0 IC, and 4-edge BC points on [0, 1]^2 x [0, t_max].

    Each edge receives its own independent low-discrepancy sequence so Sobol
    balance is preserved per boundary face rather than degraded by slicing.
    """
    col = sample_unit_hypercube(n_col, dim=3, method=method, seed=seed, device=device)
    xy_col = col[:, :2]
    t_col = col[:, 2:3] * t_max

    xy_ic = sample_unit_hypercube(n_ic, dim=2, method=method, seed=seed + 1, device=device)
    t_ic = torch.zeros((n_ic, 1), dtype=torch.float32, device=device)

    # Distribute remainder across the first edges so total count ALWAYS equals n_bc
    base_per_edge, rem = divmod(n_bc, 4)
    edge_counts = [base_per_edge + (1 if i < rem else 0) for i in range(4)]

    xy_edges: list[torch.Tensor] = []
    t_edges: list[torch.Tensor] = []
    for i, count in enumerate(edge_counts):
        if count == 0:
            continue
        es = sample_unit_hypercube(count, dim=2, method=method, seed=seed + 10 + i, device=device)
        s = es[:, 0:1]
        tau = es[:, 1:2] * t_max
        zeros = torch.zeros((count, 1), dtype=torch.float32, device=device)
        ones = torch.ones((count, 1), dtype=torch.float32, device=device)
        if i == 0:
            xy_edges.append(torch.cat([zeros, s], dim=1))  # x = 0 (left)
        elif i == 1:
            xy_edges.append(torch.cat([ones, s], dim=1))   # x = 1 (right)
        elif i == 2:
            xy_edges.append(torch.cat([s, zeros], dim=1))  # y = 0 (bottom)
        else:
            xy_edges.append(torch.cat([s, ones], dim=1))   # y = 1 (top)
        t_edges.append(tau)

    return {
        "xy_col": xy_col,
        "t_col": t_col,
        "xy_ic": xy_ic,
        "t_ic": t_ic,
        "xy_bc": torch.cat(xy_edges, dim=0),
        "t_bc": torch.cat(t_edges, dim=0),
    }
