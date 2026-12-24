"""Camera refinement helpers for blender-reference-modeling (silhouette-driven pose/focal fit).

Pure numpy + bpy, no scipy. Used by ``fit_camera_to_silhouette.py``:
  * ``boundary_points`` / ``chamfer_px``: smooth shaping term (symmetric mean boundary distance, px, clipped);
  * ``soft_mask`` + ``lm_refine``: blurred-mask residuals + bounded Levenberg-Marquardt with a finite-difference
    Jacobian (no analytic derivatives), run coarse-to-fine by the caller;
  * ``CameraParam``: 7 normalised parameters in [-1, 1] -> orbit (2), dolly, pan/tilt (2), roll, zoom of the camera
    around the model centre (decoupled axes). The MODEL never moves.
"""
import math

import numpy as np
from mathutils import Matrix, Vector

import _ref_lib as L


# ----------------------------------------------------------------------------- silhouette distance
def boundary_points(mask, max_pts=1500):
    """(n, 2) float array of boundary pixel coords (row, col), deterministically strided to <= ``max_pts``."""
    pts = np.argwhere(L.boundary(mask)).astype(np.float32)
    if len(pts) > max_pts:
        pts = pts[np.linspace(0, len(pts) - 1, max_pts).astype(int)]
    return pts


def _nearest(a, b, chunk=512):
    """For each point of ``a`` the distance to the nearest point of ``b`` (brute force, chunked)."""
    out = np.empty(len(a), dtype=np.float32)
    for i in range(0, len(a), chunk):
        d = a[i:i + chunk, None, :] - b[None, :, :]
        out[i:i + chunk] = np.sqrt((d * d).sum(-1).min(1))
    return out


def chamfer_px(model_mask, ref_pts, clip_px):
    """Symmetric mean boundary distance in px (each one-sided distance clipped at ``clip_px``); ``clip_px`` when the
    model is empty. Smooth in the camera parameters, unlike F@tau/IoU, so it steers the search out of plateaus."""
    mp = boundary_points(model_mask)
    if len(mp) == 0 or len(ref_pts) == 0:
        return float(clip_px)
    a = np.minimum(_nearest(mp, ref_pts), clip_px).mean()
    b = np.minimum(_nearest(ref_pts, mp), clip_px).mean()
    return float(0.5 * (a + b))


def band_px(model_mask, ref_mask, ref_perimeter_px):
    """Mean outline displacement estimated from AREA: |model XOR ref| / reference perimeter (px). Averages over many
    pixels, so it keeps falling below 1 px where chamfer/F are pixel-quantised; with ``chamfer_px`` it pins weakly
    observable directions (orbit vs pan, dolly vs zoom)."""
    return float(np.logical_xor(model_mask, ref_mask).sum()) / float(max(1, ref_perimeter_px))


# ----------------------------------------------------------------------------- optimiser
def soft_mask(mask, radius):
    """Float mask blurred by two box passes of ``radius`` px (~Gaussian, sigma ~ 0.8 r); 0 = plain float mask.
    Blurred masks vary smoothly with the camera, so finite differences see sub-pixel motion."""
    m = np.asarray(mask, dtype=np.float32)
    r = int(round(radius))
    if r <= 0:
        return m
    for _ in range(2):
        for ax in (0, 1):
            p = np.pad(m, [(r + 1, r) if a == ax else (0, 0) for a in (0, 1)], mode="edge")
            c = np.cumsum(p, axis=ax, dtype=np.float64)
            hi = np.take(c, np.arange(2 * r + 1, c.shape[ax]), axis=ax)
            lo = np.take(c, np.arange(0, c.shape[ax] - 2 * r - 1), axis=ax)
            m = ((hi - lo) / (2 * r + 1)).astype(np.float32)
    return m


def lm_refine(residual, x0, h, lower=-1.0, upper=1.0, max_evals=200, lam=1e-2):
    """Bounded Levenberg-Marquardt with a central-difference Jacobian (per-axis steps ``h``). ``residual(x)`` -> 1-D
    array. Deterministic. Unobservable directions stay put (damping). Returns (x, cost, evals)."""
    x = np.clip(np.asarray(x0, float), lower, upper)
    h = np.asarray(h, float)
    r = residual(x); cost, evals = float(r @ r), 1
    n = len(x)
    while evals + 2 * n + 1 <= max_evals:
        J = np.empty((len(r), n))
        for i in range(n):
            e = np.zeros(n); e[i] = h[i]
            J[:, i] = (residual(np.clip(x + e, lower, upper)) - residual(np.clip(x - e, lower, upper))) / (2 * h[i])
        evals += 2 * n
        A, g = J.T @ J, J.T @ r
        D = np.diag(np.maximum(np.diag(A), 1e-9 * (np.trace(A) / n + 1e-12)))
        accepted = done = False
        for _ in range(6):
            if evals >= max_evals:
                break
            dx = np.linalg.solve(A + lam * D, -g)
            xn = np.clip(x + dx, lower, upper)
            rn = residual(xn); evals += 1
            cn = float(rn @ rn)
            if cn < cost:
                done = np.all(np.abs(xn - x) < 0.05 * h) or cost - cn < 1e-6 * cost
                x, r, cost, lam, accepted = xn, rn, cn, max(lam / 4.0, 1e-7), True
                break
            lam *= 4.0
        if not accepted or done:
            break
    return x, cost, evals


# ----------------------------------------------------------------------------- camera parametrisation
class CameraParam:
    """Maps x in [-1, 1]^7 to a camera pose relative to the START pose, ORBIT parametrisation (decoupled axes, so the
    long narrow "orbit vs pan" and "dolly vs zoom" valleys of a silhouette fit become axis-aligned):
    x[0], x[1] orbit the camera about ``pivot`` (model centre) around the start camera's local Y / X axes, * rot_range;
    x[2]       dolly: distance * exp(x * log(1 + loc_range)); with a free focal the focal follows (constant image
               scale of the pivot plane, i.e. a pure PERSPECTIVE change), with a fixed focal it is a plain dolly;
    x[3], x[4] pan/tilt: camera rotation about its own local Y / X axes, * rot_range;
    x[5]       roll about the view axis, * rot_range;
    x[6]       zoom: focal * exp(x * log(1 + focal_range)).
    ``fixed`` = indices pinned at 0 (6 = fixed focal)."""

    def __init__(self, cam, pivot, loc_range=0.15, rot_range_deg=10.0, focal_range=0.3, fixed=()):
        self.cam = cam
        self.M0 = cam.matrix_world.copy()
        self.lens0 = float(cam.data.lens)
        self.pivot = Vector(pivot)
        self.dist = max((self.M0.translation - self.pivot).length, 1e-9)
        self.loc_range, self.rot_range = float(loc_range), math.radians(rot_range_deg)
        self.ld, self.lf = math.log(1.0 + float(loc_range)), math.log(1.0 + float(focal_range))
        self.fixed = tuple(fixed)

    def apply(self, x):
        x = np.array(x, dtype=float)
        x[list(self.fixed)] = 0.0
        R0 = self.M0.to_3x3()
        ax_x, ax_y, ax_z = R0.col[0], R0.col[1], R0.col[2]
        orbit = Matrix.Rotation(x[0] * self.rot_range, 3, ax_y) @ Matrix.Rotation(x[1] * self.rot_range, 3, ax_x)
        k = math.exp(x[2] * self.ld)
        loc = self.pivot + orbit @ ((self.M0.translation - self.pivot) * k)
        R = orbit @ R0
        R = R @ Matrix.Rotation(x[3] * self.rot_range, 3, "Y") @ Matrix.Rotation(x[4] * self.rot_range, 3, "X") \
            @ Matrix.Rotation(x[5] * self.rot_range, 3, "Z")
        self.cam.matrix_world = Matrix.Translation(loc) @ R.to_4x4()
        follow = 1.0 if 6 in self.fixed else k
        self.cam.data.lens = self.lens0 * follow * math.exp(x[6] * self.lf)

    def reset(self):
        self.cam.matrix_world = self.M0
        self.cam.data.lens = self.lens0


def camera_pose(cam):
    """JSON-ready pose of a camera object: location (m), rotation (deg XYZ Euler), lens (mm)."""
    mw = cam.matrix_world
    return {"location": [round(c, 5) for c in mw.translation],
            "rotation_deg": [round(math.degrees(a), 4) for a in mw.to_euler("XYZ")],
            "lens_mm": round(float(cam.data.lens), 4)}


def pose_error(cam, ref_matrix, ref_lens, dist):
    """Pose difference of ``cam`` to a reference pose: location error (m and fraction of ``dist``), rotation angle
    (deg), focal error (fraction)."""
    mw = cam.matrix_world
    dl = (mw.translation - ref_matrix.translation).length
    q = ref_matrix.to_quaternion().rotation_difference(mw.to_quaternion())
    ang = math.degrees(q.angle)
    ang = min(ang, 360.0 - ang)
    return {"loc_m": round(dl, 5), "loc_frac": round(dl / dist, 5), "rot_deg": round(ang, 4),
            "focal_frac": round(abs(float(cam.data.lens) / ref_lens - 1.0), 5)}
