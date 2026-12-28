"""Config-driven 3D turbine-blade conduction PINN trainer and JSON exporter for React."""

import json
from pathlib import Path
import time
import numpy as np
import torch
import yaml

from .geometry import build_twisted_blade_mesh, sample_blade_points
from .losses import compute_pinn_loss
from .model import HeatPINN
from .pde import heat_flux_magnitude, heat_residual
from .train import set_seed

KEYFRAME_TIMES_DEFAULT = [0.0, 2.5, 5.0, 7.5, 10.0]


def load_config(config_path: Path | None = None) -> dict:
    """Load YAML run config from configs/blade_demo.yaml."""
    root = Path(__file__).resolve().parents[2]
    path = config_path or (root / "configs" / "blade_demo.yaml")
    if not path.exists():
        raise FileNotFoundError(f"Config file not found: {path}")
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def export_blade_demo(
    config_path: Path | None = None,
    out_dir: Path | None = None,
) -> None:
    """Build cambered blade mesh, train 3D PINN with smooth startup ramp, audit, and export JSON."""
    cfg = load_config(config_path)
    gcfg = cfg["geometry"]
    pcfg = cfg["physics"]
    scfg = cfg["sampling"]
    mcfg = cfg["model"]
    tcfg = cfg["training"]

    seed = int(tcfg["seed"])
    set_seed(seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Device: {device} | Config: {cfg['run_name']}")

    root = Path(__file__).resolve().parents[2]
    if out_dir is None:
        out_dir = root / "public" / "exports" / cfg["run_name"]
    out_dir.mkdir(parents=True, exist_ok=True)
    ckpt_dir = root / "results"
    ckpt_dir.mkdir(parents=True, exist_ok=True)

    t_init_k = float(pcfg["t_init_k"])
    t_root_k = float(pcfg["t_root_k"])
    t_outer_k = float(pcfg["t_outer_k"])
    t_max_s = float(pcfg["t_max_s"])
    t_ramp_s = float(pcfg["t_ramp_s"])
    alpha_eff = float(pcfg["alpha_eff"])
    n_frames = int(pcfg["n_frames"])

    def temp_to_kelvin(theta: np.ndarray) -> np.ndarray:
        return t_init_k + theta * (t_outer_k - t_init_k)

    def outer_theta_target(t_tensor: torch.Tensor) -> torch.Tensor:
        # Smooth exponential hot-start ramp avoids instantaneous t=0 IC/BC shock
        return 1.0 - torch.exp(-t_tensor / t_ramp_s)

    def root_theta_target(t_tensor: torch.Tensor) -> torch.Tensor:
        theta_root_ss = (t_root_k - t_init_k) / (t_outer_k - t_init_k)
        return theta_root_ss * (1.0 - torch.exp(-t_tensor / t_ramp_s))

    # 1. Build high-resolution watertight cambered, twisted, tapered turbine blade
    mesh = build_twisted_blade_mesh(
        n_side=int(gcfg["n_side"]),
        n_span=int(gcfg["n_span"]),
        chord_root=float(gcfg["chord_root"]),
        chord_tip=float(gcfg["chord_tip"]),
        span=float(gcfg["span"]),
        twist_deg=float(gcfg["twist_deg"]),
        lean_x=float(gcfg["lean_x"]),
        sweep_y=float(gcfg["sweep_y"]),
        max_camber=float(gcfg["max_camber"]),
        thickness_root=float(gcfg["thickness_root"]),
        thickness_tip=float(gcfg["thickness_tip"]),
    )
    print(f"Mesh: {len(mesh.vertices)} vertices, {len(mesh.faces)} faces, watertight={mesh.is_watertight}")

    bounds_min = mesh.bounds[0].astype(np.float32)
    bounds_max = mesh.bounds[1].astype(np.float32)
    center = 0.5 * (bounds_min + bounds_max)
    scale = float(np.max(bounds_max - bounds_min) * 0.5)

    def normalize(pts: np.ndarray) -> np.ndarray:
        return (pts - center) / scale

    # 2. Sample interior collocation, outer gas BC, cooled root BC, and held-out full-window audit
    n_col = int(scfg["n_collocation"])
    n_outer = int(scfg["n_outer_bc"])
    n_root = int(scfg["n_root_bc"])
    n_ic = int(scfg["n_initial"])
    n_audit = int(scfg["n_audit"])

    pts_train = sample_blade_points(mesh, n_interior=n_col, n_outer=n_outer, n_root=n_root, seed=seed)
    pts_audit = sample_blade_points(mesh, n_interior=n_audit, n_outer=250, n_root=100, seed=seed + 99)

    rng = np.random.default_rng(seed)
    xyz_col = torch.tensor(normalize(pts_train["interior"]), device=device)
    t_col = torch.tensor(rng.uniform(0.0, t_max_s, (len(xyz_col), 1)), dtype=torch.float32, device=device)

    xyz_outer = torch.tensor(normalize(pts_train["outer"]), device=device)
    t_outer = torch.tensor(rng.uniform(0.0, t_max_s, (len(xyz_outer), 1)), dtype=torch.float32, device=device)
    theta_outer = outer_theta_target(t_outer)

    xyz_root = torch.tensor(normalize(pts_train["root"]), device=device)
    t_root = torch.tensor(rng.uniform(0.0, t_max_s, (len(xyz_root), 1)), dtype=torch.float32, device=device)
    theta_root = root_theta_target(t_root)

    xyz_ic = torch.tensor(normalize(pts_train["interior"][:n_ic]), device=device)
    t_ic = torch.zeros((len(xyz_ic), 1), device=device)
    theta_ic = torch.zeros((len(xyz_ic), 1), device=device)

    # 3. Train 3D transient heat-conduction PINN reusing compute_pinn_loss
    epochs = int(tcfg["epochs"])
    model = HeatPINN(
        spatial_dim=3,
        hidden_layers=int(mcfg["hidden_layers"]),
        hidden_units=int(mcfg["hidden_units"]),
        t_max=t_max_s,
    ).to(device)
    optimizer = torch.optim.Adam(model.parameters(), lr=float(tcfg["lr"]))
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs, eta_min=1e-4)
    weights = {"pde": float(tcfg["w_pde"]), "bc": float(tcfg["w_bc"]), "ic": float(tcfg["w_ic"])}

    loss_log = []
    t_train_start = time.perf_counter()
    for epoch in range(1, epochs + 1):
        optimizer.zero_grad()
        res = heat_residual(model, xyz_col, t_col, alpha_eff)
        loss, metrics = compute_pinn_loss(
            residual=res,
            T_bc_pred=model(xyz_outer, t_outer),
            T_bc_true=theta_outer,
            T_bc2_pred=model(xyz_root, t_root),
            T_bc2_true=theta_root,
            T_ic_pred=model(xyz_ic, t_ic),
            T_ic_true=theta_ic,
            weights=weights,
        )
        loss.backward()
        optimizer.step()
        scheduler.step()

        if epoch == 1 or epoch % 50 == 0 or epoch == epochs:
            loss_log.append({
                "epoch": epoch,
                "total": round(metrics["total"], 6),
                "pde": round(metrics["pde"], 6),
                "bc": round(metrics["bc"], 6),
                "ic": round(metrics["ic"], 6),
            })
        if epoch == 1 or epoch % 500 == 0 or epoch == epochs:
            print(
                f"Epoch {epoch:4d} | total={metrics['total']:.2e} "
                f"| pde={metrics['pde']:.2e} | bc={metrics['bc']:.2e} | ic={metrics['ic']:.2e}"
            )
    train_seconds = time.perf_counter() - t_train_start

    # Save reusable PyTorch checkpoint for downstream inspection / inference
    ckpt_path = ckpt_dir / "blade_pinn_3d.pt"
    torch.save(
        {
            "state_dict": model.state_dict(),
            "config": cfg,
            "center": center,
            "scale": scale,
        },
        ckpt_path,
    )

    # 4. FULL-WINDOW Physics Audit on held-out interior collocation points (0.0 to 10.0 s)
    model.eval()
    xyz_audit_col = torch.tensor(normalize(pts_audit["interior"]), device=device)
    t_audit_col = torch.tensor(rng.uniform(0.0, t_max_s, (len(xyz_audit_col), 1)), dtype=torch.float32, device=device)
    audit_res = heat_residual(model, xyz_audit_col, t_audit_col, alpha_eff).detach().cpu().abs().squeeze().numpy()

    # Early window audit check (0 to 0.5 s) reported transparently
    early_mask = t_audit_col.cpu().squeeze().numpy() <= 0.5
    early_mean = float(audit_res[early_mask].mean()) if early_mask.any() else 0.0

    # Keyframe per-vertex residual and Fourier heat-flux magnitude |grad(T)|
    verts_norm = torch.tensor(normalize(mesh.vertices.astype(np.float32)), device=device)
    keyframe_times = [float(t) for t in KEYFRAME_TIMES_DEFAULT if t <= t_max_s]
    keyframe_residuals = []
    keyframe_flux = []
    for kt in keyframe_times:
        t_vec = torch.full((len(verts_norm), 1), kt, device=device)
        vr = heat_residual(model, verts_norm, t_vec, alpha_eff).detach().cpu().abs().squeeze().numpy()
        vf = heat_flux_magnitude(model, verts_norm, t_vec, conductivity_k=1.0).detach().cpu().squeeze().numpy()
        keyframe_residuals.append(np.round(vr, 5).tolist())
        keyframe_flux.append(np.round(vf, 4).tolist())

    # Held-out BC accuracy against the smooth ramp target
    with torch.no_grad():
        xyz_ao = torch.tensor(normalize(pts_audit["outer"]), device=device)
        t_ao = torch.tensor(rng.uniform(0.0, t_max_s, (len(xyz_ao), 1)), dtype=torch.float32, device=device)
        pred_ao_k = temp_to_kelvin(model(xyz_ao, t_ao).cpu().numpy())
        true_ao_k = temp_to_kelvin(outer_theta_target(t_ao).cpu().numpy())
        outer_err_k = float(np.abs(pred_ao_k - true_ao_k).mean())

        xyz_ar = torch.tensor(normalize(pts_audit["root"]), device=device)
        t_ar = torch.tensor(rng.uniform(0.0, t_max_s, (len(xyz_ar), 1)), dtype=torch.float32, device=device)
        pred_ar_k = temp_to_kelvin(model(xyz_ar, t_ar).cpu().numpy())
        true_ar_k = temp_to_kelvin(root_theta_target(t_ar).cpu().numpy())
        root_err_k = float(np.abs(pred_ar_k - true_ar_k).mean())

    # 5. Evaluate temperatures across N_FRAMES (track raw unclipped min/max honestly!)
    times = np.linspace(0.0, t_max_s, n_frames, dtype=np.float32)
    t_inf_start = time.perf_counter()
    frames_k = []
    hotspot_timeline = []
    raw_min_k = float("inf")
    raw_max_k = float("-inf")
    overshoot_count = 0

    with torch.no_grad():
        for t_val in times:
            t_vec = torch.full((len(verts_norm), 1), float(t_val), device=device)
            theta_raw = model(verts_norm, t_vec).cpu().squeeze().numpy()
            temps_raw_k = temp_to_kelvin(theta_raw)
            raw_min_k = min(raw_min_k, float(temps_raw_k.min()))
            raw_max_k = max(raw_max_k, float(temps_raw_k.max()))
            overshoot_count += int(np.sum((temps_raw_k < t_init_k - 1.0) | (temps_raw_k > t_outer_k + 1.0)))

            # Store honest unclipped temperatures rounded to 1 decimal place
            rounded = np.round(temps_raw_k, 1)
            frames_k.append(rounded.tolist())
            hotspot_idx = int(np.argmax(rounded))
            hotspot_timeline.append({
                "t": round(float(t_val), 2),
                "minK": float(rounded.min()),
                "meanK": round(float(rounded.mean()), 1),
                "maxK": float(rounded.max()),
                "hotspotVertex": hotspot_idx,
                "pctAbove973K": round(float(np.mean(rounded >= 973.0) * 100.0), 1),
                "pctAbove1100K": round(float(np.mean(rounded >= 1100.0) * 100.0), 1),
            })
    inference_ms = (time.perf_counter() - t_inf_start) * 1000.0

    counts, edges = np.histogram(audit_res, bins=16)
    hist = [
        {"binStart": round(float(edges[i]), 5), "binEnd": round(float(edges[i + 1]), 5), "count": int(counts[i])}
        for i in range(len(counts))
    ]

    # 6. Export clean JSON contract
    mesh_payload = {
        "name": "Cambered Twisted Turbine Blade",
        "units": "normalized_m",
        "watertight": bool(mesh.is_watertight),
        "bounds": {"min": np.round(bounds_min, 4).tolist(), "max": np.round(bounds_max, 4).tolist()},
        "vertices": np.round(mesh.vertices, 4).tolist(),
        "faces": mesh.faces.tolist(),
        "collocationPoints": np.round(pts_train["interior"][:750], 4).tolist(),
        "outerBoundaryPoints": np.round(pts_train["outer"][:350], 4).tolist(),
        "rootBoundaryPoints": np.round(pts_train["root"][:180], 4).tolist(),
    }

    temp_payload = {
        "times": [round(float(t), 2) for t in times],
        "tMinK": t_init_k,
        "tMaxK": t_outer_k,
        "tRootK": t_root_k,
        "tRampS": t_ramp_s,
        "temperatures": frames_k,
        "keyframeTimes": keyframe_times,
        "vertexResiduals": keyframe_residuals,
        "vertexFluxMag": keyframe_flux,
        "hotspotTimeline": hotspot_timeline,
    }

    # Read DeepXDE result dynamically if available instead of hardcoding stale values
    benchmarks = [
        {"label": "Day 5: 1D FD Solver (r=0.25)", "relL2": 0.000162, "status": "Reference"},
        {"label": "Day 6: 1D Heat PINN (PyTorch)", "relL2": 0.006103, "status": "PASS"},
        {"label": "Day 8: Refactored 1D PINN", "relL2": 0.008093, "status": "PASS"},
        {"label": "Day 9: 2D FD Plate Solver (40 ms)", "relL2": 0.000467, "status": "Reference"},
        {"label": "Day 10: 2D PINN vs FD (t=1.0 s)", "relL2": 0.008768, "status": "PASS"},
        {"label": "Day 10: 2D PINN full (x, y, t)", "relL2": 0.010796, "status": "Near 1%"},
    ]
    dde_json = root / "results" / "deepxde_1d_benchmark.json"
    if dde_json.exists():
        dde_res = json.loads(dde_json.read_text(encoding="utf-8"))
        benchmarks.insert(
            2,
            {
                "label": f"DeepXDE 1D Heat PINN ({dde_res['trainSeconds']:.0f}s)",
                "relL2": float(dde_res["relL2"]),
                "status": "PASS" if float(dde_res["relL2"]) <= 0.01 else "Check",
            },
        )

    metrics_payload = {
        "dataSource": (
            f"Synthetic conduction-only PINN (config: configs/blade_demo.yaml, "
            f"smooth {t_ramp_s:.1f}s hot-start ramp to {int(t_outer_k)} K outer, "
            f"{int(t_root_k)} K cooled root, {int(t_init_k)} K initial)"
        ),
        "device": str(device),
        "architecture": f"{mcfg['hidden_layers']} x {mcfg['hidden_units']} Tanh MLP (x, y, z, t -> theta)",
        "epochs": epochs,
        "nCollocation": n_col,
        "nOuterBC": n_outer,
        "nRootBC": n_root,
        "nInitial": n_ic,
        "nAuditHeldOut": n_audit,
        "auditWindow": f"0.0 - {t_max_s:.1f} s (full window incl. startup)",
        "earlyWindowResidualMean": round(early_mean, 5),
        "rawMinK": round(raw_min_k, 1),
        "rawMaxK": round(raw_max_k, 1),
        "overshootVertices": overshoot_count,
        "trainSeconds": round(train_seconds, 2),
        "inferenceMsAllFrames": round(inference_ms, 2),
        "nFrames": n_frames,
        "nVertices": int(len(mesh.vertices)),
        "nFaces": int(len(mesh.faces)),
        "checkpoint": "results/blade_pinn_3d.pt",
        "auditResidual": {
            "mean": round(float(audit_res.mean()), 5),
            "median": round(float(np.median(audit_res)), 5),
            "p95": round(float(np.percentile(audit_res, 95)), 5),
            "max": round(float(audit_res.max()), 5),
        },
        "outerBoundaryMAE_K": round(outer_err_k, 2),
        "rootBoundaryMAE_K": round(root_err_k, 2),
        "residualHistogram": hist,
        "lossHistory": loss_log,
        "benchmarks": benchmarks,
    }

    (out_dir / "mesh.json").write_text(json.dumps(mesh_payload), encoding="utf-8")
    (out_dir / "temperatures.json").write_text(json.dumps(temp_payload), encoding="utf-8")
    (out_dir / "metrics.json").write_text(json.dumps(metrics_payload, indent=2), encoding="utf-8")

    print(
        f"Exported to {out_dir} ({len(mesh.vertices)} verts, {len(mesh.faces)} faces) | "
        f"audit mean={audit_res.mean():.5f}, median={np.median(audit_res):.5f}, p95={np.percentile(audit_res, 95):.5f} | "
        f"outer MAE={outer_err_k:.2f} K, root MAE={root_err_k:.2f} K | "
        f"raw=[{raw_min_k:.1f}, {raw_max_k:.1f}] K (overshoots={overshoot_count}) | "
        f"inference={inference_ms:.1f} ms"
    )


if __name__ == "__main__":
    export_blade_demo()
