"""Week 2 DeepXDE benchmark: 1D transient heat equation solved with DeepXDE (PyTorch backend)."""

import json
import os
from pathlib import Path
import time
import numpy as np

os.environ.setdefault("DDE_BACKEND", "pytorch")
import deepxde as dde  # noqa: E402


def run_deepxde_1d_benchmark(
    alpha: float = 0.05,
    t_max: float = 2.0,
    n_domain: int = 2000,
    n_boundary: int = 200,
    n_initial: int = 100,
    iterations: int = 3000,
    seed: int = 42,
) -> dict:
    """Solve 1D heat equation u_t = alpha * u_xx with DeepXDE and report relative L2 error."""
    dde.config.set_random_seed(seed)

    def pde(x, y):
        dy_t = dde.grad.jacobian(y, x, i=0, j=1)
        dy_xx = dde.grad.hessian(y, x, i=0, j=0)
        return dy_t - alpha * dy_xx

    def exact_fn(x):
        return np.exp(-alpha * (np.pi ** 2) * x[:, 1:2]) * np.sin(np.pi * x[:, 0:1])

    geom = dde.geometry.Interval(0.0, 1.0)
    timedomain = dde.geometry.TimeDomain(0.0, t_max)
    geomtime = dde.geometry.GeometryXTime(geom, timedomain)

    bc = dde.icbc.DirichletBC(geomtime, lambda x: 0.0, lambda _, on_boundary: on_boundary)
    ic = dde.icbc.IC(geomtime, lambda x: np.sin(np.pi * x[:, 0:1]), lambda _, on_initial: on_initial)

    data = dde.data.TimePDE(
        geomtime,
        pde,
        [bc, ic],
        num_domain=n_domain,
        num_boundary=n_boundary,
        num_initial=n_initial,
        solution=exact_fn,
        num_test=1000,
    )

    net = dde.nn.FNN([2, 32, 32, 32, 1], "tanh", "Glorot normal")
    model = dde.Model(data, net)

    t0 = time.perf_counter()
    model.compile("adam", lr=1e-3, metrics=["l2 relative error"], loss_weights=[1.0, 10.0, 10.0])
    losshistory, _ = model.train(iterations=iterations, display_every=1000)
    elapsed_s = time.perf_counter() - t0

    # Evaluate on the exact same 51 x 41 grid used by Day 6 & Day 8 PyTorch benchmarks
    x_g, t_g = np.meshgrid(np.linspace(0.0, 1.0, 51), np.linspace(0.0, t_max, 41))
    xt = np.column_stack([x_g.ravel(), t_g.ravel()])
    pred = model.predict(xt)
    truth = exact_fn(xt)
    rel_l2 = float(np.linalg.norm(pred - truth) / np.linalg.norm(truth))

    result = {
        "framework": f"DeepXDE {dde.__version__} ({dde.backend.backend_name})",
        "architecture": "3 x 32 Tanh FNN (Glorot normal)",
        "iterations": iterations,
        "nDomain": n_domain,
        "nBoundary": n_boundary,
        "nInitial": n_initial,
        "relL2": round(rel_l2, 6),
        "trainSeconds": round(elapsed_s, 2),
        "finalTrainLoss": float(np.sum(losshistory.loss_train[-1])),
    }

    out_path = Path(__file__).resolve().parents[2] / "results" / "deepxde_1d_benchmark.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(f"DeepXDE 1D Heat PINN | rel L2 = {rel_l2:.6f} | time = {elapsed_s:.2f} s | saved to {out_path.name}")
    return result


if __name__ == "__main__":
    run_deepxde_1d_benchmark()
