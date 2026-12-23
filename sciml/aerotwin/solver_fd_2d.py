"""Day 9: Explicit 2D finite-difference heat solver on a unit square plate."""

from pathlib import Path
import time
import numpy as np
import matplotlib.pyplot as plt


def exact_solution_2d(
    X: np.ndarray,
    Y: np.ndarray,
    t: float,
    alpha: float,
) -> np.ndarray:
    """Analytical 2D solution exp(-2 * alpha * pi^2 * t) * sin(pi * x) * sin(pi * y)."""
    return np.exp(-2.0 * alpha * (np.pi ** 2) * t) * np.sin(np.pi * X) * np.sin(np.pi * Y)


def solve_heat_fd_2d(
    nx: int = 41,
    ny: int = 41,
    alpha: float = 0.05,
    dt: float = 0.002,
    t_end: float = 2.0,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, float]:
    """Solve 2D heat equation u_t = alpha * (u_xx + u_yy) on [0, 1]^2."""
    x = np.linspace(0.0, 1.0, nx)
    y = np.linspace(0.0, 1.0, ny)
    X, Y = np.meshgrid(x, y)

    dx = x[1] - x[0]
    dy = y[1] - y[0]
    rx = alpha * dt / (dx ** 2)
    ry = alpha * dt / (dy ** 2)
    if rx + ry > 0.5:
        raise ValueError(f"2D CFL unstable: rx + ry = {rx + ry:.3f} > 0.5")

    n_steps = int(round(t_end / dt))
    T = np.sin(np.pi * X) * np.sin(np.pi * Y)
    T[0, :] = T[-1, :] = T[:, 0] = T[:, -1] = 0.0

    for _ in range(n_steps):
        T_next = T.copy()
        lap_x = rx * (T[1:-1, 2:] - 2.0 * T[1:-1, 1:-1] + T[1:-1, :-2])
        lap_y = ry * (T[2:, 1:-1] - 2.0 * T[1:-1, 1:-1] + T[:-2, 1:-1])
        T_next[1:-1, 1:-1] = T[1:-1, 1:-1] + lap_x + lap_y
        T_next[0, :] = T_next[-1, :] = T_next[:, 0] = T_next[:, -1] = 0.0
        T = T_next

    return X, Y, T, rx + ry


def main() -> None:
    """Validate 2D FD solver against exact solution and save heatmap comparison."""
    alpha = 0.05
    t_eval = 1.0
    t0 = time.perf_counter()
    X, Y, T_fd, cfl_sum = solve_heat_fd_2d(nx=41, ny=41, alpha=alpha, dt=0.002, t_end=t_eval)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    T_exact = exact_solution_2d(X, Y, t_eval, alpha)
    abs_err = np.abs(T_fd - T_exact)
    rel_l2 = float(np.linalg.norm(T_fd - T_exact) / np.linalg.norm(T_exact))
    print(
        f"2D FD at t={t_eval}s (rx+ry={cfl_sum:.2f} <= 0.5): "
        f"rel L2 = {rel_l2:.6f} | max |err| = {abs_err.max():.6f} | time = {elapsed_ms:.1f} ms"
    )

    fig, axes = plt.subplots(1, 3, figsize=(13, 4))
    panels = [
        (T_exact, f"Exact Solution (t={t_eval}s)", "inferno", 0.0, T_exact.max()),
        (T_fd, f"2D FD Solver (rel L2={rel_l2:.4f})", "inferno", 0.0, T_exact.max()),
        (abs_err, "Absolute Error |FD - Exact|", "viridis", 0.0, abs_err.max()),
    ]
    for ax, (field, title, cmap, vmin, vmax) in zip(axes, panels):
        im = ax.imshow(field, origin="lower", extent=[0, 1, 0, 1], cmap=cmap, vmin=vmin, vmax=vmax)
        ax.set_title(title)
        ax.set_xlabel("x (m)")
        ax.set_ylabel("y (m)")
        plt.colorbar(im, ax=ax, fraction=0.046, pad=0.04)

    plt.tight_layout()
    out_dir = Path(__file__).resolve().parents[2] / "results"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "day9_fd_2d.png"
    plt.savefig(out_path, dpi=150)
    plt.close(fig)
    print(f"Saved 2D FD heatmap plot to: {out_path}")


if __name__ == "__main__":
    main()
