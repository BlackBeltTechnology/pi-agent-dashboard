"""Numeric framing QA for a camera: is the subject fully in frame, how much of it, with what margins,
is it occluded, is the camera clear of geometry. One JSON verdict (+ non-zero exit with --strict).

  blender -b --python framing_check.py -- --blend scene.blend --objects Crate --frames 1:120:10 \
      --min-margin 0.03 --coverage 0.3,0.9 --clearance 0.3 --strict
Metrics (normalised frame coords, origin bottom-left):
  margins.{left,right,bottom,top}  gap between subject bbox-of-projection and each edge (<0 = cropped)
  height_coverage / area_coverage  projected subject height / area as fraction of the frame
  thirds_error                      distance from subject centre to nearest rule-of-thirds power point
  headroom                          top margin (cinema rule of thumb: 0.05-0.15 for a person)
  occluded_fraction                 MAX over subjects of the share of visible surface samples (n~2500, deterministic,
                                    in frame) blocked by other geometry; own self-occlusion ignored, another subject
                                    blocks (unless --allow-mutual-occlusion)
  occlusion_per_subject             {subject: occluded_fraction, samples, by_subjects}; subject = listed object + children
  clearance_m / camera_inside       distance from the camera to the nearest scene geometry / camera is inside a closed mesh
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))   # blender does not add the script dir
import _cam_lib as L  # noqa: E402
import _clr_lib as C  # noqa: E402
import bpy
import numpy as np

POWER = [(1 / 3, 1 / 3), (2 / 3, 1 / 3), (1 / 3, 2 / 3), (2 / 3, 2 / 3)]


def check_frame(cam, objs, probes=True, occlusion_samples=2500, allow_mutual=False):
    sc = bpy.context.scene
    pts = L.world_points(objs)
    nx, ny, depth = L.project(cam, pts, sc)
    ext = L.frame_extent(cam, pts, sc)
    xmin, xmax, ymin, ymax = ext["xmin"], ext["xmax"], ext["ymin"], ext["ymax"]
    cx, cy = (xmin + xmax) / 2, (ymin + ymax) / 2
    # coverage measured on the visible part of the projection
    vx0, vx1, vy0, vy1 = max(xmin, 0), min(xmax, 1), max(ymin, 0), min(ymax, 1)
    rep = {"margins": {k: round(v, 5) for k, v in ext["margins"].items()},
           "min_margin": round(min(ext["margins"].values()), 5),
           "fully_in_frame": bool(ext["in_front"] and min(ext["margins"].values()) >= 0),
           "in_front": ext["in_front"],
           "height_coverage": round(float(max(vy1 - vy0, 0)), 5),
           "area_coverage": round(float(max(vx1 - vx0, 0) * max(vy1 - vy0, 0)), 5),
           "centre": [round(cx, 4), round(cy, 4)],
           "thirds_error": round(min(((cx - px) ** 2 + (cy - py) ** 2) ** 0.5 for px, py in POWER), 4),
           "headroom": round(ext["margins"]["top"], 5)}
    cpos = cam.matrix_world.translation
    bvh_all = C.obstacle_bvh(())
    if bvh_all is not None:
        dist, inside = C.camera_clearance(cpos, bvh_all)
        rep["clearance_m"] = 0.0 if inside else round(dist, 4)
        rep["camera_inside"] = inside
    else:
        rep["clearance_m"], rep["camera_inside"] = None, False
    rep["occluded_fraction"], rep["occlusion_samples"], rep["occlusion_per_subject"] = None, 0, {}
    if probes and ext["in_front"]:
        groups = C.subject_groups(objs)
        n = max(occlusion_samples // len(groups), min(occlusion_samples, 600)) if groups else 0

        def inframe(p):
            sx, sy, sd = L.project(cam, p, sc)
            return (sx >= 0) & (sx <= 1) & (sy >= 0) & (sy <= 1) & (sd > cam.data.clip_start)
        per = C.occlusion_per_subject(cpos, groups, n, sc, inframe, allow_mutual)
        rep["occlusion_per_subject"] = per
        rep["occluded_fraction"] = C.max_occlusion(per)[0]
        rep["occlusion_samples"] = sum(v["samples"] for v in per.values())
    return rep


def verdict(rep, min_margin=0.0, cov_range=None, clearance=0.0, max_occluded=0.34, max_occluded_per=None):
    """Issues list; occlusion is gated PER subject (``max_occluded_per`` {name: limit} overrides the global)."""
    issues = []
    if not rep["in_front"]:
        issues.append("subject behind camera / inside near clip")
    if rep["min_margin"] < min_margin:
        issues.append("margin %.3f < %.3f (%s)" % (rep["min_margin"], min_margin,
                                                   min(rep["margins"], key=rep["margins"].get)))
    if cov_range and not (cov_range[0] <= rep["height_coverage"] <= cov_range[1]):
        issues.append("height_coverage %.2f outside [%.2f, %.2f]" % ((rep["height_coverage"],) + tuple(cov_range)))
    if rep.get("camera_inside"):
        issues.append("camera is inside a closed mesh")
    if clearance and rep["clearance_m"] is not None and rep["clearance_m"] < clearance:
        issues.append("camera %.2f m from geometry < %.2f" % (rep["clearance_m"], clearance))
    per = rep.get("occlusion_per_subject")
    if per:
        for label, frac, lim in C.max_occlusion(per, max_occluded, max_occluded_per)[1]:
            issues.append("occluded fraction %.2f > %.2f (%s; %.2f by other subjects)"
                          % (frac, lim, label, per[label]["by_subjects"] or 0.0))
    elif rep["occluded_fraction"] is not None and rep["occluded_fraction"] > max_occluded:
        issues.append("occluded fraction %.2f > %.2f" % (rep["occluded_fraction"], max_occluded))
    return issues


def check_range(cam, objs, frames=None, allow_mutual=False, **thr):
    sc = bpy.context.scene
    cur = sc.frame_current
    fr = list(range(frames[0], frames[1] + 1, frames[2])) if frames else [cur]
    worst, per = None, []
    for f in fr:
        sc.frame_set(f)
        active = sc.camera if (cam is None) else cam
        rep = check_frame(active, objs, allow_mutual=allow_mutual)
        iss = verdict(rep, **thr)
        per.append({"frame": f, "camera": active.name, "min_margin": rep["min_margin"],
                    "height_coverage": rep["height_coverage"],
                    "occluded_fraction": rep["occluded_fraction"], "issues": iss})
        if worst is None or rep["min_margin"] < worst["min_margin"]:
            worst = dict(rep, frame=f)
    sc.frame_set(cur)
    bad = [p for p in per if p["issues"]]
    return {"ok": not bad, "frames_checked": len(fr), "frames_failing": [p["frame"] for p in bad],
            "worst": worst, "per_frame": per}


def main():
    a = L.bxio.parse_args(L.common_spec({
        "--camera": {"default": None, "help": "camera name (default: whichever is active per frame, honours markers)"},
        "--objects": {"default": None}, "--collection": {"default": None},
        "--frames": {"default": None, "help": "a:b[:step]; default current frame"},
        "--min-margin": 0.0, "--coverage": {"default": None, "help": "lo,hi allowed height coverage"},
        "--clearance": 0.0, "--max-occluded": 0.34, "--strict": False,
        "--max-occluded-per": {"default": None, "help": "per-subject limits, e.g. Crate=0.5,Robot=0.1"},
        "--allow-mutual-occlusion": {"action": "store_true", "default": False,
                                     "help": "subjects may hide each other (only non-subjects block)"},
    }), description=__doc__)
    L.open_blend(a.blend)
    cam = L.get_object(a.camera) if a.camera else None
    objs = L.resolve_objects(a.objects, a.collection)
    cov = tuple(float(v) for v in a.coverage.split(",")) if a.coverage else None
    rep = check_range(cam, objs, L.parse_frames(a.frames), min_margin=a.min_margin, cov_range=cov,
                      clearance=a.clearance, max_occluded=a.max_occluded,
                      max_occluded_per=C.parse_limits(a.max_occluded_per),
                      allow_mutual=a.allow_mutual_occlusion)
    ok = rep.pop("ok")
    if a.strict:
        L.bxio.gate(ok, "framing check failed", **rep)
    else:
        L.bxio.report(ok, **rep)


if __name__ == "__main__":
    main()
