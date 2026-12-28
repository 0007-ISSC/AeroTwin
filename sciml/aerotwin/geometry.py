"""Procedural high-resolution cambered 3D turbine-blade geometry and surface/volume sampling."""

import numpy as np
import trimesh


def naca_profile(
    n_side: int = 36,
    chord: float = 1.0,
    max_camber: float = 0.06,
    camber_pos: float = 0.4,
    thickness: float = 0.14,
) -> np.ndarray:
    """Generate a closed 2D cambered NACA 4-digit turbine-airfoil loop (counter-clockwise).

    Uses the closed trailing-edge coefficient (-0.1036) with exact trailing-edge snap
    so upper and lower surfaces meet cleanly with zero gap.
    """
    beta = np.linspace(0.0, np.pi, n_side)
    xc = 0.5 * (1.0 - np.cos(beta))  # Cosine spacing clusters points at leading & trailing edges

    yt = 5.0 * thickness * (
        0.2969 * np.sqrt(np.clip(xc, 0.0, 1.0))
        - 0.1260 * xc
        - 0.3516 * (xc ** 2)
        + 0.2843 * (xc ** 3)
        - 0.1036 * (xc ** 4)
    )
    yt[-1] = 0.0  # Exact closed trailing edge

    if max_camber > 0.0:
        p = camber_pos
        yc = np.where(
            xc < p,
            max_camber / (p ** 2) * (2.0 * p * xc - xc ** 2),
            max_camber / ((1.0 - p) ** 2) * ((1.0 - 2.0 * p) + 2.0 * p * xc - xc ** 2),
        )
        dyc_dx = np.where(
            xc < p,
            2.0 * max_camber / (p ** 2) * (p - xc),
            2.0 * max_camber / ((1.0 - p) ** 2) * (p - xc),
        )
        theta = np.arctan(dyc_dx)
    else:
        yc = np.zeros_like(xc)
        theta = np.zeros_like(xc)

    xu = (xc - yt * np.sin(theta)) * chord
    yu = (yc + yt * np.cos(theta)) * chord
    xl = (xc + yt * np.sin(theta)) * chord
    yl = (yc - yt * np.cos(theta)) * chord

    upper = np.column_stack([xu, yu])
    lower = np.column_stack([xl[-2:0:-1], yl[-2:0:-1]])
    loop = np.vstack([upper, lower])
    loop[:, 0] -= 0.42 * chord  # Center roughly around mid-chord stacking axis
    return loop


def naca_0012_profile(n_side: int = 24, chord: float = 1.0) -> np.ndarray:
    """Backward-compatible helper for a symmetric NACA 0012 profile."""
    return naca_profile(n_side=n_side, chord=chord, max_camber=0.0, thickness=0.12)


def build_twisted_blade_mesh(
    n_side: int = 36,
    n_span: int = 26,
    chord_root: float = 0.96,
    chord_tip: float = 0.62,
    span: float = 1.95,
    twist_deg: float = 34.0,
    lean_x: float = 0.14,
    sweep_y: float = 0.08,
    max_camber: float = 0.065,
    thickness_root: float = 0.155,
    thickness_tip: float = 0.105,
) -> trimesh.Trimesh:
    """Build a watertight cambered, twisted, tapered, bowed 3D turbine-blade solid mesh."""
    z_levels = np.linspace(0.0, span, n_span)
    base_len = len(naca_profile(n_side=n_side, chord=1.0, max_camber=max_camber, thickness=thickness_root))

    vertices = []
    for z in z_levels:
        frac = float(z / span)
        scale = chord_root * (1.0 - frac) + chord_tip * frac
        thick = thickness_root * (1.0 - frac) + thickness_tip * frac
        # Slight increase in camber toward tip like modern axial gas-turbine blades
        camber = max_camber * (0.85 + 0.35 * frac)
        profile = naca_profile(n_side=n_side, chord=1.0, max_camber=camber, thickness=thick)

        angle = np.deg2rad(twist_deg * (frac ** 1.08))
        c, s = np.cos(angle), np.sin(angle)
        x = (profile[:, 0] * c - profile[:, 1] * s) * scale + lean_x * (frac ** 1.6)
        y = (profile[:, 0] * s + profile[:, 1] * c) * scale + sweep_y * np.sin(np.pi * frac)
        vertices.append(np.column_stack([x, y, np.full(base_len, z)]))

    verts = np.vstack(vertices)
    faces = []

    for k in range(n_span - 1):
        r0 = k * base_len
        r1 = (k + 1) * base_len
        for i in range(base_len):
            inext = (i + 1) % base_len
            faces.append([r0 + i, r0 + inext, r1 + inext])
            faces.append([r0 + i, r1 + inext, r1 + i])

    # Cap root (z=0) and tip (z=span) with centroid fans for a watertight solid
    root_center_idx = len(verts)
    tip_center_idx = root_center_idx + 1
    root_center = verts[:base_len].mean(axis=0)
    tip_center = verts[(n_span - 1) * base_len : n_span * base_len].mean(axis=0)
    verts = np.vstack([verts, root_center, tip_center])

    t0 = (n_span - 1) * base_len
    for i in range(base_len):
        inext = (i + 1) % base_len
        faces.append([root_center_idx, inext, i])
        faces.append([tip_center_idx, t0 + i, t0 + inext])

    mesh = trimesh.Trimesh(vertices=verts, faces=np.array(faces, dtype=np.int64), process=True)
    trimesh.repair.fix_normals(mesh)
    return mesh


def _sample_faces_area_weighted(
    mesh: trimesh.Trimesh,
    face_indices: np.ndarray,
    n_samples: int,
    rng: np.random.Generator,
) -> np.ndarray:
    """Sample points uniformly over a specific subset of mesh triangles by area."""
    tris = mesh.triangles[face_indices]
    areas = mesh.area_faces[face_indices]
    probs = areas / areas.sum()
    chosen = rng.choice(len(face_indices), size=n_samples, p=probs)
    picked = tris[chosen]

    r1 = np.sqrt(rng.random((n_samples, 1)))
    r2 = rng.random((n_samples, 1))
    pts = (1.0 - r1) * picked[:, 0] + r1 * (1.0 - r2) * picked[:, 1] + r1 * r2 * picked[:, 2]
    return pts.astype(np.float32)


def sample_blade_points(
    mesh: trimesh.Trimesh,
    n_interior: int = 4000,
    n_outer: int = 1400,
    n_root: int = 450,
    root_tol: float = 0.015,
    seed: int = 42,
) -> dict[str, np.ndarray]:
    """Sample interior collocation points, hot outer surface, and cooled root cap uniformly.

    Separates root cap triangles from hot-gas outer triangles directly by triangle
    centroid height so the root disk is ALWAYS sampled cleanly by area (no vertex fallback).
    """
    rng = np.random.default_rng(seed)

    # Interior rejection sampling inside watertight blade solid
    lo, hi = mesh.bounds
    interior_chunks = []
    collected = 0
    while collected < n_interior:
        batch = rng.uniform(lo, hi, size=(max(n_interior * 3, 6000), 3))
        mask = mesh.contains(batch)
        hits = batch[mask]
        if len(hits) > 0:
            interior_chunks.append(hits)
            collected += len(hits)
    interior = np.vstack(interior_chunks)[:n_interior].astype(np.float32)

    z_min = float(mesh.bounds[0, 2])
    tri_centroids_z = mesh.triangles_center[:, 2]
    root_faces = np.nonzero(tri_centroids_z <= z_min + root_tol)[0]
    outer_faces = np.nonzero(tri_centroids_z > z_min + root_tol)[0]

    if len(root_faces) == 0 or len(outer_faces) == 0:
        raise ValueError("Failed to separate root cap and outer blade triangles.")

    root_pts = _sample_faces_area_weighted(mesh, root_faces, n_root, rng)
    outer_pts = _sample_faces_area_weighted(mesh, outer_faces, n_outer, rng)

    return {
        "interior": interior,
        "outer": outer_pts,
        "root": root_pts,
    }
