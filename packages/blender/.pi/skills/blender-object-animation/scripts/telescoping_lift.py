"""Staged telescoping mast (forklift / scissor-free lift / telescopic boom) with forks/carriage, driven by ONE number.

A controller empty holds float custom property ``lift`` (0..1). Python-free driver expressions (``min``/``max`` only)
turn it into the Z offset of each stage:
  sequential   stage k starts moving after stages < k are fully extended  (typical free-lift -> mast stages order)
  proportional all stages extend together, each a fixed fraction of the total (typical 2:1 chain mast)
Stage travel is limited to ``stage_height - min_overlap`` so a stage never leaves its parent. The carriage (forks) rides
the innermost stage; ``carriage_ratio`` = extra fork travel relative to the last stage (chain 2:1 -> 1.0 extra).
Two entry points:
  build_lift       demo helper that creates its own boxes (equal heights; ``sequential`` = stages first, carriage LAST,
                   i.e. a chain-driven fork travel - NOT a free-lift mast).
  build_lift_from  rigs YOUR modelled parts (stages of any height, carriage, forks): FREE-LIFT FIRST (the carriage rises on
                   its stage up to ``free_lift``), then stage 1, stage 2 ... extend in order; per-stage travel is limited so
                   that the overlap with the parent stage stays >= ``min_overlap``. ``lift_report_from`` verifies it.
Usage: blender -b --factory-startup --python telescoping_lift.py -- --demo [--stages 3] [--stage-height 1.6] [--mode sequential]
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _oa_lib  # noqa: E402
import bpy  # noqa: E402


def _driver(obj, idx, ctl, expr, path="location"):
    fc = obj.driver_add(path, idx)
    d = fc.driver
    d.type = "SCRIPTED"
    d.expression = expr
    v = d.variables.new()
    v.name, v.type = "lift", "SINGLE_PROP"
    v.targets[0].id = ctl
    v.targets[0].data_path = '["lift"]'
    return d


def build_lift(stages=3, stage_height=1.6, width=0.25, depth=0.12, min_overlap=0.25, mode="sequential",
               carriage_ratio=1.0, fork_len=1.0, base=(0, 0, 0)):
    """Build the mast. Returns dict(controller, stages[list of objects], carriage, forks, max_travel, total_extension).

    Stage 0 is fixed. Stage k (k>=1) is parented to stage k-1 and slides in local Z by ``travel_k = stage_height -
    min_overlap`` at most. The carriage is parented to the last stage.
    """
    ctl = _oa_lib.new_empty("LiftCtl", base, "SINGLE_ARROW", 0.3)
    ctl["lift"] = 0.0
    travel = stage_height - min_overlap
    objs, prev = [], None
    for k in range(stages):
        w, d = width - 0.03 * k, depth - 0.01 * k
        ob = _oa_lib.new_box("Stage%d" % k, (w, d, stage_height),
                          (0, 0, 0) if k else (base[0], base[1], base[2] + stage_height / 2),
                          parent=prev, origin_offset=(0, 0, 0))
        objs.append(ob)
        prev = ob
    n_moving = stages - 1
    extra = travel * carriage_ratio
    total = travel * n_moving + extra                  # lift == 1 -> this many metres at the forks
    for k in range(1, stages):
        if mode == "sequential":
            expr = "min(max(lift*%r-%r,0),%r)" % (total, travel * (k - 1), travel)
        else:
            expr = "lift*%r" % travel
        _driver(objs[k], 2, ctl, expr)
    carriage = _oa_lib.new_box("Carriage", (width * 1.5, depth * 0.8, 0.3), (0, depth, 0.0), parent=objs[-1])
    forks = [_oa_lib.new_box("Fork%d" % i, (0.08, fork_len, 0.04), (sx * width * 0.5, depth + fork_len / 2, -0.13), parent=objs[-1])
             for i, sx in enumerate((-1, 1))]
    if extra > 0:                                      # carriage/forks slide on the innermost stage (chain ratio)
        expr = ("min(max(lift*%r-%r,0),%r)" % (total, travel * n_moving, extra)) if mode == "sequential" else "lift*%r" % extra
        for o in [carriage] + forks:
            _driver(o, 2, ctl, "%r+%s" % (o.location.z, expr))
    return {"controller": ctl, "stages": objs, "carriage": carriage, "forks": forks, "travel_per_stage": travel,
            "max_travel": total, "mode": mode}


AX = {"X": 0, "Y": 1, "Z": 2}


def _extent(obj, ax):
    """(min, max) of the evaluated world bbox of ``obj`` along axis index ``ax``."""
    lo, hi = _oa_lib.scene.bbox_world(obj)
    return lo[ax], hi[ax]


def build_lift_from(stages, carriage, forks=(), free_lift=0.0, min_overlap=0.25, travels=None, axis="Z",
                    carriage_stage=-1, controller=None, reparent=True):
    """Rig user-modelled telescoping parts (no boxes are created) under ONE controller property ``lift`` (0..1).

    ``stages``: [fixed outer, stage 1, stage 2, ...] objects (any heights, any rest offsets); ``carriage``: object that rides on
    ``stages[carriage_stage]`` (default the innermost); ``forks``: parts that ride the carriage. Parts are parented (keeping their
    pose; ``reparent=False`` raises instead if a part already has a different parent) stage k -> stage k-1, carriage -> its stage,
    forks -> carriage, and moved along parent-local ``axis`` by python-free drivers. Order of motion (one lift value, metres
    ``t = lift * total_travel``): carriage ``min(t, free_lift)`` first, then stage 1 ``min(max(t - free_lift, 0), s1)``, stage 2 ... in
    order. Travel limit per stage ``s_k = parent_top - stage_bottom - min_overlap`` (rest extents measured from the evaluated
    meshes, so unequal heights work); ``travels`` may request less (more is clamped and listed in ``clamped``). The free lift is
    clamped the same way against the carriage stage. Returns dict(controller, stages, carriage, forks, free_lift,
    travel_per_stage, total_travel, top_height_full, clamped, axis, mode="free_lift_first").
    """
    ax = AX[axis]
    stages = list(stages)
    n = len(stages)
    cs = stages[carriage_stage]
    # rest extents BEFORE touching anything
    ext = [_extent(o, ax) for o in stages]
    cext = _extent(carriage, ax)
    clamped = []
    s_max = [ext[k - 1][1] - ext[k][0] - min_overlap for k in range(1, n)]
    travel = []
    for k in range(1, n):
        want = s_max[k - 1] if not travels else travels[k - 1]
        if want > s_max[k - 1] + 1e-9:
            clamped.append({"stage": k, "requested": want, "limit": s_max[k - 1], "reason": "min_overlap with parent"})
            want = s_max[k - 1]
        travel.append(max(want, 0.0))
    cs_ext = ext[carriage_stage % n]
    f_max = cs_ext[1] - cext[0] - min_overlap
    free = free_lift
    if free > f_max + 1e-9:
        clamped.append({"stage": "carriage", "requested": free, "limit": f_max, "reason": "min_overlap with carriage stage"})
        free = f_max
    free = max(free, 0.0)
    total = free + sum(travel)
    if total <= 0:
        raise ValueError("lift has no travel (free_lift and stage travels are all 0)")

    ctl = controller or _oa_lib.new_empty("LiftCtl", (0, 0, 0), "SINGLE_ARROW", 0.3)
    ctl["lift"] = 0.0

    def adopt(child, parent):
        if child.parent is parent:
            return
        if child.parent is not None and not reparent:
            raise ValueError("%s already has parent %s" % (child.name, child.parent.name))
        _oa_lib.parent_keep(child, parent)

    for k in range(1, n):
        adopt(stages[k], stages[k - 1])
    adopt(carriage, cs)
    for fk in forks:
        adopt(fk, carriage)
    start = free
    for k in range(1, n):
        rest = stages[k].location[ax]
        _driver(stages[k], ax, ctl, "%r+min(max(lift*%r-%r,0),%r)" % (rest, total, start, travel[k - 1]))
        start += travel[k - 1]
    _driver(carriage, ax, ctl, "%r+min(lift*%r,%r)" % (carriage.location[ax], total, free))
    top_full = ext[-1][1] + sum(travel)                  # top of the innermost stage at lift = 1
    return {"controller": ctl, "stages": stages, "carriage": carriage, "forks": list(forks), "free_lift": free,
            "travel_per_stage": travel, "total_travel": total, "top_height_full": top_full, "clamped": clamped,
            "axis": axis, "min_overlap": min_overlap, "mode": "free_lift_first", "carriage_stage": cs.name}


def lift_report_from(lift, steps=41):
    """Sweep ``lift`` 0..1 (plus every breakpoint) on a ``build_lift_from`` rig and measure from the evaluated meshes:
    ``order_ok`` (carriage first, then stage 1, 2 ... each starts only when the previous is fully out), ``min_overlap_m``
    (stage-parent and carriage-stage extent overlap, worst case), ``top_height_m`` (top of the innermost stage at lift 1),
    ``carriage_travel_m``, ``stage_travel_m``."""
    ctl, st, car, ax = lift["controller"], lift["stages"], lift["carriage"], AX[lift["axis"]]
    total, travel, free = lift["total_travel"], lift["travel_per_stage"], lift["free_lift"]
    marks = {0.0, 1.0}
    acc = free
    marks.add(acc / total)
    for t in travel:
        acc += t
        marks.add(acc / total)
    vals = sorted(marks | {i / (steps - 1) for i in range(steps)})
    cs = next(o for o in st if o.name == lift["carriage_stage"])
    elems = [car] + st[1:]
    full = [free] + travel
    rest, tops, over, order_ok = None, None, 1e9, True
    for v in vals:
        _oa_lib.set_prop(ctl, "lift", v)
        ex = {o.name: _extent(o, ax) for o in st + [car]}
        if rest is None:
            rest = {k: e[0] for k, e in ex.items()}
        off = [ex[o.name][0] - rest[o.name] for o in elems]
        # offsets are relative to the parent frame at rest -> convert to ABSOLUTE slide of each element vs. its parent
        slide = [off[0] - (ex[cs.name][0] - rest[cs.name])] + [off[i] - (ex[elems[i].parent.name][0] - rest[elems[i].parent.name])
                                                              for i in range(1, len(elems))]
        for i in range(1, len(elems)):
            if slide[i] > 1e-6 and slide[i - 1] < full[i - 1] - 1e-6:
                order_ok = False
        for k in range(1, len(st)):
            over = min(over, min(ex[st[k].name][1], ex[st[k - 1].name][1]) - max(ex[st[k].name][0], ex[st[k - 1].name][0]))
        over = min(over, min(ex[car.name][1], ex[cs.name][1]) - max(ex[car.name][0], ex[cs.name][0]))
        if v == 1.0:
            tops = ex[st[-1].name][1]
            end_off = {o.name: ex[o.name][0] - rest[o.name] for o in st + [car]}
    _oa_lib.set_prop(ctl, "lift", 0.0)
    return {"order_ok": order_ok, "min_overlap_m": over, "top_height_m": tops, "carriage_travel_m": end_off[car.name],
            "stage_travel_m": [end_off[o.name] for o in st]}


def stage_offsets(lift_obj, ctl, value):
    """World-Z of every stage origin and of the carriage at ``ctl['lift'] = value``. Returns list of floats."""
    _oa_lib.set_prop(ctl, "lift", float(value))
    return [o.matrix_world.translation.z for o in lift_obj["stages"]] + [lift_obj["carriage"].matrix_world.translation.z]


def lift_report(lift, steps=11, min_overlap=0.25):
    """Sweep lift 0..1: checks monotone motion, per-stage overlap with parent >= min_overlap, total travel."""
    ctl, st = lift["controller"], lift["stages"]
    zs, worst_overlap = [], 1e9
    H = st[0].dimensions.z
    for i in range(steps):
        _oa_lib.set_prop(ctl, "lift", i / (steps - 1))
        z = [o.matrix_world.translation.z for o in st] + [lift["carriage"].matrix_world.translation.z]
        zs.append(z)
        for k in range(1, len(st)):
            rel = z[k] - z[k - 1]                              # slide of stage k relative to its parent
            worst_overlap = min(worst_overlap, H - rel)        # equal-height stages: overlap = H - slide
    mono = all(zs[i + 1][j] >= zs[i][j] - 1e-9 for i in range(steps - 1) for j in range(len(zs[0])))
    return {"monotonic": mono, "top_travel_m": zs[-1][-1] - zs[0][-1], "min_overlap_m": worst_overlap,
            "stage_travel_m": [zs[-1][k] - zs[0][k] for k in range(len(st))]}


def main():
    a = _oa_lib.io.parse_args({"--demo": False, "--stages": 3, "--stage-height": 1.6, "--mode": {"default": "sequential", "choices": ["sequential", "proportional"]}, "--out": ""})
    if not a.demo:
        _oa_lib.io.fail("spec-invalid", "pass --demo: this script builds a self-contained rig")
    _oa_lib.scene.reset_scene()
    lift = build_lift(a.stages, a.stage_height, mode=a.mode)
    ctl = lift["controller"]
    _oa_lib.key(ctl, '["lift"]', 1, 0.0)
    _oa_lib.key(ctl, '["lift"]', 48, 1.0)
    for fc in _oa_lib.fcurves(ctl):
        _oa_lib.apply_easing(fc, "ease_in_out")
    info = lift_report(lift)
    info["max_travel"] = lift["max_travel"]
    if a.out:
        info["saved"] = _oa_lib.io.save_blend(a.out)
    _oa_lib.io.result(ok=True, **info)


if __name__ == "__main__":
    main()
