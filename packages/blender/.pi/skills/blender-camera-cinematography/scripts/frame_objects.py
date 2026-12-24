"""Place a camera so objects fill the frame with an exact margin (solves distance for a focal length,
or focal length for a fixed distance). Handles sensor fit, aspect, lens shift-free perspective cameras.

  blender -b --python frame_objects.py -- --objects Crate,Forklift --azimuth 35 --elevation 20 \
      --focal 50 --margin 0.08 --save out.blend
Options: --frames a:b[:step] frames the union over an animation; --distance D solves the focal instead.
Clearance (on by default, no-op without other meshes): --clearance 0.3 --max-occluded 0.15 --min-focal 14
  --fixed-focal --obstacles A,B --no-avoid. If the requested pose puts the camera inside / too close to other
  geometry or hides the subject, azimuth/elevation/focal are searched nearest-first; report key ``avoid``.
Azimuth convention (top view, +Y up the page):   az 0 = camera on -Y looking +Y;  +90 = camera on +X looking -X;
  +-180 = camera on +Y;  -90 = camera on -X.  Elevation: degrees above the XY plane.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))   # blender does not add the script dir
import _cam_lib as L  # noqa: E402
import _clr_lib as C  # noqa: E402
import bpy
import numpy as np
from mathutils import Vector


def _solve(cd, aspect, direction, pts, margin, distance, recenter, focal):
    """Camera pose for one (direction, focal): returns (pos, aim, d, focal_mm). ``distance`` set -> solve focal."""
    cd.lens = float(focal)
    tx, ty = L.tan_half(cd, aspect)
    lo, hi = pts.min(axis=0), pts.max(axis=0)
    aim = Vector((lo + hi) / 2.0)
    for _ in range(6 if recenter else 1):
        if distance:
            # fixed distance: smallest focal (largest FOV) so that everything fits -> scale tan by factor
            d = float(distance)
            f = 1.0
            for _i in range(60):
                if L.fits(direction, aim, d, pts, tx * f, ty * f, margin):
                    break
                f *= 1.1
            lo_f, hi_f = f / 1.1, f
            for _i in range(50):
                mid = 0.5 * (lo_f + hi_f)
                if L.fits(direction, aim, d, pts, tx * mid, ty * mid, margin):
                    hi_f = mid
                else:
                    lo_f = mid
            txs, tys = tx * hi_f, ty * hi_f
        else:
            d = L.solve_distance(direction, aim, pts, tx, ty, margin, cd.clip_start)
            txs, tys = tx, ty
        if not recenter:
            break
        # shift the aim point so the projected extents are centred (keeps the same view direction)
        nx0, nx1, ny0, ny1, _ok = L._extent_for(direction, aim, d, pts, txs, tys)
        pos = aim + direction * d
        fwd = (aim - pos).normalized()
        right = fwd.cross(Vector((0, 0, 1))).normalized()
        up = right.cross(fwd)
        off_x, off_y = ((nx0 + nx1) / 2 - 0.5) * 2 * txs * d, ((ny0 + ny1) / 2 - 0.5) * 2 * tys * d
        if abs(off_x) < 1e-6 and abs(off_y) < 1e-6:
            break
        aim = aim + right * off_x + up * off_y
    pos = aim + direction * d
    if distance:
        # solved FOV factor -> focal length
        size = cd.sensor_height if cd.sensor_fit == "VERTICAL" else cd.sensor_width
        t_fit = tx if L.fit_axis(cd, aspect) == "HORIZONTAL" else ty
        focal = size / (2.0 * t_fit * (txs / tx))
    return pos, aim, d, float(focal)


def _hull_points(pts, n_dirs=64):
    """Cheap stand-in for ``pts`` in the candidate search: extreme points along fixed directions + bbox corners."""
    lo, hi = pts.min(axis=0), pts.max(axis=0)
    corners = np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])])
    if len(pts) <= 256:
        return pts
    i = np.arange(n_dirs) + 0.5          # Fibonacci sphere directions (deterministic)
    phi = np.arccos(1 - 2 * i / n_dirs)
    th = np.pi * (1 + 5 ** 0.5) * i
    dirs = np.stack([np.cos(th) * np.sin(phi), np.sin(th) * np.sin(phi), np.cos(phi)], axis=1)
    return np.unique(np.vstack([corners, pts[np.argmax(pts @ dirs.T, axis=0)]]), axis=0)


def _skip_names(subject_names, obstacles):
    """Names excluded from the obstacle set: the subject, and everything outside an explicit ``obstacles`` list."""
    if obstacles is None:
        return set(subject_names)
    keep = {o.name for o in obstacles}
    return set(subject_names) | {o.name for o in bpy.context.scene.objects if o.name not in keep}


def _clear_search(cam, cd, aspect, pts, subj, az, el, margin, focal, distance, recenter, clearance,
                  max_occluded, min_focal, allow_focal, obstacles, samples=300, max_occluded_per=None,
                  allow_mutual=False):
    """Rank (azimuth, elevation, focal) candidates by closeness to the request; return the first that keeps
    framing, ``clearance`` m from every obstacle (and not inside a closed one) and line of sight to the subject."""
    names = C.subject_names(subj)
    bvh = C.obstacle_bvh(_skip_names(names, obstacles))
    groups = C.subject_groups(subj)
    if bvh is None and (len(groups) < 2 or allow_mutual):
        return None          # nothing to avoid (no obstacles, no subject that could hide another)
    cache = {}
    hull = _hull_points(pts)
    el_set = {max(-89.0, min(89.0, el))}
    for dv in (10, 20, 35, 50, 65):
        for sgn in (1, -1):
            v = el + sgn * dv
            if -5.0 <= v <= 88.0 or el < -5.0:
                el_set.add(float(v))
    azs = [az + k * 15.0 for k in range(-11, 13)]
    ratios = [1.0] + ([0.85, 0.7, 0.55, 0.4, 0.3] if (allow_focal and not distance) else [])
    focals = []
    for ra in ratios:
        f = max(min(focal * ra, focal), min(min_focal, focal))
        if all(abs(f - g) > 1e-6 for g in focals):
            focals.append(f)
    cands = []
    for f in focals:
        for e in el_set:
            for a in azs:
                cost = 0.5 * abs(a - az) / 180.0 + 0.6 * abs(e - el) / 90.0 + 1.5 * (1.0 - f / focal)
                cands.append((cost, a, e, f))
    cands.sort(key=lambda c: (round(c[0], 9), c[1], c[2]))
    rejected, examples, tried, best = {}, [], 0, None
    chosen = None
    for cost, a, e, f in cands:
        tried += 1
        direction = L.direction_from_angles(a, e)
        try:
            pos, aim, d, fm = _solve(cd, aspect, direction, hull, margin, distance, recenter, f)
        except RuntimeError:
            rejected["no_fit"] = rejected.get("no_fit", 0) + 1
            continue
        clr, inside = C.camera_clearance(pos, bvh) if bvh is not None else (float("inf"), False)
        reason = None
        if inside:
            reason = "inside_geometry"
        elif clr < clearance:
            reason = "too_close"
        occ = 0.0
        if reason is None:
            per = C.occlusion_per_subject(pos, groups, samples, None, None, allow_mutual, cache=cache)
            fr, over = C.max_occlusion(per, max_occluded, max_occluded_per)
            occ = 0.0 if fr is None else fr     # gate = MAX per-subject occlusion, never a sum/average
            if fr is None:
                reason = "subject_not_visible"
            elif over:
                reason = "occluded"
        viol = (1.0 if inside else 0.0) + occ + \
            (max(0.0, clearance - clr) / max(clearance, 1e-9) if bvh is not None else 0.0)
        if best is None or viol < best[0]:
            best = (viol, a, e, f, clr, occ, inside)
        if reason:
            rejected[reason] = rejected.get(reason, 0) + 1
            if len(examples) < 6:
                examples.append({"azimuth": a, "elevation": e, "focal_mm": round(f, 2), "reason": reason,
                                 "clearance_m": round(clr, 3) if clr != float("inf") else None,
                                 "occluded": round(occ, 3)})
            continue
        chosen = (a, e, f, clr, occ)
        break
    return {"chosen": chosen, "best_effort": best, "tried": tried, "rejected": rejected, "examples": examples}


def frame_objects(cam, objs, azimuth=30.0, elevation=15.0, margin=0.08, focal=None, distance=None,
                  frames=None, recenter=True, include_children=True, avoid_geometry=True, clearance=0.3,
                  max_occluded=0.15, min_focal=14.0, allow_focal=True, obstacles=None, max_occluded_per=None,
                  allow_mutual=False):
    """Aim ``cam`` at ``objs`` from (azimuth, elevation); returns a report dict. Camera is left at the
    current scene frame. ``margin`` = minimum gap to every frame edge as a fraction of the frame.

    ``avoid_geometry`` (default on; a no-op when the scene has no other meshes): if the requested pose puts
    the camera inside / closer than ``clearance`` m to non-subject geometry, or more than ``max_occluded`` of
    the visible subject surface is hidden, search azimuth (+-180 deg, 15 deg steps), elevation and - unless
    ``distance`` is fixed or ``allow_focal`` is False - a wider lens down to ``min_focal`` mm (wider = camera
    can sit closer), nearest-to-request first. ``obstacles`` limits the geometry considered (default: every
    visible mesh outside the subject). Obstacles are evaluated at the current frame. Report key ``avoid``
    lists chosen/requested pose, naive pose metrics, ``rejected`` reason counts, examples, ``satisfied``.
    Occlusion is gated PER subject (each listed top-level object + children): the MAX share hidden must stay
    <= ``max_occluded`` (or its ``max_occluded_per`` {name: limit}); another subject counts as a blocker
    unless ``allow_mutual``. ``avoid.occlusion_per_subject`` reports each subject."""
    sc = bpy.context.scene
    cd = cam.data
    if cd.type != "PERSP":
        raise ValueError("frame_objects supports perspective cameras only")
    cd.shift_x = cd.shift_y = 0.0        # the solver assumes a centred frame
    focal = float(focal) if focal else float(cd.lens)
    cur = sc.frame_current
    chunks = []
    if frames:
        for f in range(frames[0], frames[1] + 1, frames[2]):
            sc.frame_set(f)
            chunks.append(L.world_points(objs, include_children))
        sc.frame_set(cur)
        pts = np.concatenate(chunks)
    else:
        pts = L.world_points(objs, include_children)
    aspect = L.scene_aspect(sc)
    el0 = max(-89.0, min(89.0, elevation))
    avoid = None
    az_c, el_c, focal_c = azimuth, el0, focal
    if avoid_geometry:
        s = _clear_search(cam, cd, aspect, pts, objs, azimuth, el0, margin, focal, distance, recenter,
                          clearance, max_occluded, min_focal, allow_focal, obstacles,
                          max_occluded_per=max_occluded_per, allow_mutual=allow_mutual)
        if s is not None:
            ch = s["chosen"]
            ok = ch is not None
            if ok:
                az_c, el_c, focal_c = ch[0], ch[1], ch[2]
            elif s["best_effort"] is not None:
                _v, az_c, el_c, focal_c = s["best_effort"][:4]
            avoid = {"satisfied": ok, "requested": {"azimuth": azimuth, "elevation": el0, "focal_mm": focal},
                     "tried": s["tried"], "rejected": s["rejected"], "examples": s["examples"],
                     "clearance_req": clearance, "max_occluded_req": max_occluded,
                     "max_occluded_per_req": dict(max_occluded_per or {}), "allow_mutual": allow_mutual}
            if not ok:
                avoid["warning"] = "no pose met clearance/visibility; best-effort pose used - move obstacles or relax limits"
    direction = L.direction_from_angles(az_c, el_c)
    pos, aim, d, focal_out = _solve(cd, aspect, direction, pts, margin, distance, recenter, focal_c)
    cd.lens = focal_out
    L.place_camera(cam, pos, aim)
    ext = L.frame_extent(cam, pts, sc)
    rep = {"camera": cam.name, "distance": round(float(d), 5), "focal_mm": round(cd.lens, 4),
           "aim": [round(c, 5) for c in aim], "location": [round(c, 5) for c in pos],
           "azimuth": az_c, "elevation": el_c, "margin_req": margin,
           "margins": {k: round(v, 5) for k, v in ext["margins"].items()},
           "min_margin": round(min(ext["margins"].values()), 5), "in_front": ext["in_front"]}
    if avoid is not None:
        names = C.subject_names(objs)
        bvh = C.obstacle_bvh(_skip_names(names, obstacles))
        clr, inside = C.camera_clearance(pos, bvh) if bvh is not None else (float("inf"), False)
        per = C.occlusion_per_subject(pos, C.subject_groups(objs), 300, sc, None, allow_mutual)
        fr, over = C.max_occlusion(per, max_occluded, max_occluded_per)
        avoid.update({"clearance_m": round(clr, 4) if clr != float("inf") else None, "inside_geometry": inside,
                      "occluded_fraction": fr, "occlusion_per_subject": per})
        if avoid["satisfied"]:
            avoid["satisfied"] = (not inside) and clr >= clearance - 1e-6 and not over
        rep["avoid"] = avoid
    return rep


def main():
    a = L.bxio.parse_args(L.common_spec({
        "--objects": {"default": None, "help": "comma separated object names (default: all visible meshes)"},
        "--collection": {"default": None},
        "--camera": {"default": None, "help": "camera object name (default: scene camera, else created)"},
        "--azimuth": 30.0, "--elevation": 15.0, "--margin": 0.08,
        "--focal": {"type": float, "default": None, "help": "mm; keep camera's if omitted"},
        "--distance": {"type": float, "default": None, "help": "fixed distance (m): solve focal instead"},
        "--sensor": {"type": float, "default": None, "help": "sensor width mm (default keep)"},
        "--res": {"default": None, "help": "WxH, e.g. 1920x1080"},
        "--frames": {"default": None, "help": "a:b[:step] union over animation"},
        "--no-recenter": False,
        "--no-avoid": {"action": "store_true", "default": False, "help": "disable clearance/line-of-sight search"},
        "--clearance": {"type": float, "default": 0.3, "help": "min camera distance to other geometry (m)"},
        "--max-occluded": {"type": float, "default": 0.15, "help": "max share of the visible subject surface hidden"},
        "--min-focal": {"type": float, "default": 14.0, "help": "widest lens the search may use (mm)"},
        "--fixed-focal": {"action": "store_true", "default": False, "help": "search azimuth/elevation only"},
        "--obstacles": {"default": None, "help": "comma separated names (default: every visible mesh outside the subject)"},
        "--max-occluded-per": {"default": None, "help": "per-subject limits, e.g. Crate=0.5,Robot=0.1"},
        "--allow-mutual-occlusion": {"action": "store_true", "default": False,
                                     "help": "subjects may hide each other (only non-subjects block)"},
    }), description=__doc__)
    L.open_blend(a.blend)
    sc = bpy.context.scene
    if a.res:
        sc.render.resolution_x, sc.render.resolution_y = (int(v) for v in a.res.lower().split("x"))
    cam = L.get_object(a.camera) if a.camera else (sc.camera or L.new_camera())
    if a.sensor:
        cam.data.sensor_width = a.sensor
    sc.camera = cam
    objs = L.resolve_objects(a.objects, a.collection)
    rep = frame_objects(cam, objs, a.azimuth, a.elevation, a.margin, a.focal, a.distance,
                        L.parse_frames(a.frames), not a.no_recenter, avoid_geometry=not a.no_avoid,
                        clearance=a.clearance, max_occluded=a.max_occluded, min_focal=a.min_focal,
                        allow_focal=not a.fixed_focal, max_occluded_per=C.parse_limits(a.max_occluded_per),
                        allow_mutual=a.allow_mutual_occlusion,
                        obstacles=[L.get_object(n) for n in a.obstacles.split(",")] if a.obstacles else None)
    L.finish(a, **rep)


if __name__ == "__main__":
    main()
