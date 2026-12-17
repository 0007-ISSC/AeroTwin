"""Day 5: Explicit 1D finite-difference heat solver and CFL stability experiment."""

from pathlib import Path
import numpy as np
import matplotlib.pyplot as plt


def exact_solution(x: np.ndarray, t: float, alpha: float) -> np.ndarray:
    """Analytical solution u(x, t) = exp(-alpha * pi^2 * t) * sin(pi * x)."""
    return np.exp(-alpha * (np.pi ** 2) * t) * np.sin(np.pi * x)


def solve_heat_fd_1d(
    nx: int = 51,
    alpha: float = 0.05,
    dt: float = 0.002,
    t_end: float = 2.0,
) -> tuple[np.ndarray, np.ndarray, float]:
    """Solve 1D heat equation u_t = alpha * u_xx with u(0,t)=u(1,t)=0, u(x,0)=sin(pi*x)."""
    x = np.linspace(0.0, 1.0, nx)
    dx = x[1] - x[0]
    r = alpha * dt / (dx ** 2)  # Diffusion number; explicit scheme requires r <= 0.5
    n_steps = int(round(t_end / dt))

    u = np.sin(np.pi * x)
    u[0] = 0.0
    u[-1] = 0.0

    for _ in range(n_steps):
        u_next = u.copy()
        # Update interior points: u_i^{n+1} = u_i^n + r * (u_{i+1}^n - 2*u_i^n + u_{i-1}^n)
        u_next[1:-1] = u[1:-1] + r * (u[2:] - 2.0 * u[1:-1] + u[:-2])
        u_next[0] = 0.0
        u_next[-1] = 0.0
        u = u_next

    return x, u, r


def relative_l2_error(pred: np.ndarray, truth: np.ndarray) -> float:
    """Compute relative L2 error ||pred - truth||_2 / ||truth||_2."""
    return float(np.linalg.norm(pred - truth) / np.linalg.norm(truth))


def main() -> None:
    """Run stable vs unstable FD simulations, print errors, and save stability plot."""
    alpha = 0.05
    nx = 51

    # 1. Stable check across multiple times (r = 0.25 <= 0.5)
    dt_stable = 0.002
    t_check = 2.0
    x, u_stable, r_stable = solve_heat_fd_1d(nx=nx, alpha=alpha, dt=dt_stable, t_end=t_check)
    u_exact = exact_solution(x, t_check, alpha)
    err_stable = relative_l2_error(u_stable, u_exact)
    print(f"Stable run   (r = {r_stable:.2f} <= 0.5) at t={t_check}s: rel L2 error = {err_stable:.6f}")

    # 2. Unstable check (r = 0.65 > 0.5) — blows up with zig-zag oscillations!
    dt_unstable = 0.0052
    t_blowup = 0.442  # 85 steps of dt=0.0052
    _, u_unstable, r_unstable = solve_heat_fd_1d(nx=nx, alpha=alpha, dt=dt_unstable, t_end=t_blowup)
    u_exact_blowup = exact_solution(x, t_blowup, alpha)
    print(
        f"Unstable run (r = {r_unstable:.2f} >  0.5) at t={t_blowup}s: "
        f"max |u| = {np.max(np.abs(u_unstable)):.2f} (exact max = {u_exact_blowup.max():.4f})"
    )

    # 3. Save two-panel comparison figure
    fig, axes = plt.subplots(1, 2, figsize=(11, 4))

    for t_snap in [0.0, 0.5, 1.0, 2.0]:
        _, u_fd_snap, _ = solve_heat_fd_1d(nx=nx, alpha=alpha, dt=dt_stable, t_end=t_snap)
        u_ex_snap = exact_solution(x, t_snap, alpha)
        axes[0].plot(x, u_ex_snap, "-", linewidth=2, label=f"Exact t={t_snap}s")
        axes[0].plot(x[::3], u_fd_snap[::3], "o", markersize=4, label=f"FD t={t_snap}s" if t_snap == 0.0 else None)
    axes[0].set_title(f"Stable FD (r = {r_stable:.2f} <= 0.5) vs Exact")
    axes[0].set_xlabel("x (m)")
    axes[0].set_ylabel("Temperature u(x, t)")
    axes[0].legend(fontsize=8)
    axes[0].grid(True, alpha=0.3)

    axes[1].plot(x, u_exact_blowup, "k-", linewidth=2, label="Exact solution")
    axes[1].plot(x, u_unstable, "r.-", label=f"Unstable FD (r={r_unstable:.2f})")
    axes[1].set_title(f"CFL Violation (r = {r_unstable:.2f} > 0.5) at t={t_blowup}s")
    axes[1].set_xlabel("x (m)")
    axes[1].set_ylabel("Temperature u(x, t)")
    axes[1].legend(fontsize=8)
    axes[1].grid(True, alpha=0.3)

    plt.tight_layout()
    out_path = Path(__file__).resolve().parent / "day5_fd_stability.png"
    plt.savefig(out_path, dpi=150)
    plt.close(fig)
    print(f"Saved stability plot to: {out_path.name}")


if __name__ == "__main__":
    main()
