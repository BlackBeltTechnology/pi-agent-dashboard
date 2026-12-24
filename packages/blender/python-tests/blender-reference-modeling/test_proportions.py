"""proportion_check: 'same class, different model' gate. Feature/feature ratios of the model vs 2D measurements in a
reference image. A non-uniformly scaled model (Z x1.2) fails EXACTLY the height ratio and passes the others; the correct
model passes all; overall scale is irrelevant (ratios); fit_report folds a ``proportions`` block into its pass."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _synth as Sy  # noqa: E402
import _ref_lib as L  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
import fit_report  # noqa: E402
import proportion_check as PC  # noqa: E402


def part(name, rng, groups=None):
    bm = bmesh.new(); Sy.box_mesh(bm, rng)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for g, pred in (groups or {}).items():
        vg = ob.vertex_groups.new(name=g)
        vg.add([v.index for v in me.vertices if pred(v.co)], 1.0, "REPLACE")
    return ob


def empty(name, loc, parent=None):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.location = loc
    if parent:
        e.parent = parent
    return e


def build(scale=(1.0, 1.0, 1.0), overall=1.0):
    """Body + Tower (Sy.BODY / Sy.TOWER), landmarks as empties + vertex groups, all under a ROOT empty."""
    L.scene.reset_scene(); L.scene.units_metric(1.0)
    root = empty("ROOT", (0, 0, 0))
    body = part("Body", Sy.BODY)
    tower = part("Tower", Sy.TOWER, {"left": lambda c: c.x < 0.15, "right": lambda c: c.x > 0.25})
    lm_a = empty("LM_body_left", (-0.3, -0.2, 0.0))
    lm_b = empty("LM_tower_left", (0.1, -0.2, 0.3))
    for o in (body, tower, lm_a, lm_b):
        o.parent = root
    root.scale = tuple(s * overall for s in scale)
    bpy.context.view_layer.update()


# Reference = front view drawing of the TRUE object at an arbitrary 350 px/m, origin (120, 400), v down.
PPM, U0, V0 = 350.0, 120.0, 400.0
px = lambda x, z: [U0 + (x + 0.3) * PPM, V0 - z * PPM]  # noqa: E731
SPEC = {
    "tol_pct": 3.0,
    "base": "width",
    "ref_landmarks": {"body_l": px(-0.3, 0.0), "body_r": px(0.3, 0.0), "top": px(0.2, 0.5),
                      "tower_l": px(0.1, 0.4), "tower_r": px(0.3, 0.4), "body_l_top": px(-0.3, 0.3)},
    "features": {
        "width": {"ref": ["body_l", "body_r"], "model": {"object": "Body", "axis": "x"}},
        "height": {"ref": ["body_l", "top"], "ref_axis": "v", "model": {"root": "ROOT", "axis": "z"}},
        "tower_w": {"ref": ["tower_l", "tower_r"], "model": {"points": ["Tower:left", "Tower:right"], "axis": "x"}},
        "tower_off": {"ref": ["body_l_top", [px(0.1, 0.3)[0], px(0.1, 0.3)[1] + 2.0]], "ref_axis": "h",
                      "model": {"points": ["LM_body_left", "LM_tower_left"], "axis": "x"}},
    },
}

# ---- correct model, at a DIFFERENT overall size (ratios ignore scale) -> all pass ---------------------------
build(overall=1.7)
r = PC.check_proportions(SPEC)
print("correct:", [(x["ratio"], x["ref_ratio"], x["model_ratio"], x["err_pct"], x["pass"]) for x in r["ratios"]])
assert r["pass"] and len(r["ratios"]) == 3, r
assert {x["ratio"] for x in r["ratios"]} == {"height/width", "tower_w/width", "tower_off/width"}
assert all(abs(x["err_pct"]) < 0.5 for x in r["ratios"]), r["ratios"]

# ---- non-uniform: Z x1.2 -> exactly height/width fails --------------------------------------------------------
build(scale=(1.0, 1.0, 1.2))
r = PC.check_proportions(SPEC)
bad = sorted(x["ratio"] for x in r["ratios"] if not x["pass"])
print("distorted:", [(x["ratio"], x["err_pct"], x["pass"]) for x in r["ratios"]])
assert not r["pass"] and bad == ["height/width"], bad
h = next(x for x in r["ratios"] if x["ratio"] == "height/width")
assert 19.0 < h["err_pct"] < 21.0, h

# ---- explicit ratio list + per-ratio tolerance; X x1.04 fails at 3 % but passes a 5 % ratio ------------------
build(scale=(1.04, 1.0, 1.0))
spec2 = dict(SPEC, ratios=[["height", "width", 5.0], ["tower_w", "tower_off"]])
r = PC.check_proportions(spec2)
assert r["pass"] and [x["ratio"] for x in r["ratios"]] == ["height/width", "tower_w/tower_off"], r["ratios"]
r = PC.check_proportions(dict(SPEC, ratios=[["height", "width"]]))
assert not r["pass"], r["ratios"]

# ---- bad input is rejected with a readable error ---------------------------------------------------------------
for broken, msg in (({"features": {"a": {"ref": ["nope", [0, 0]], "model": {"object": "Body", "axis": "x"}}}}, "nope"),
                    ({"features": {"a": {"ref": [[0, 0], [9, 0]], "model": {"points": ["Tower:none", "ROOT"]}}}},
                     "none")):
    broken["features"]["b"] = SPEC["features"]["width"]
    try:
        PC.check_proportions(dict(broken, base="b", ref_landmarks=SPEC["ref_landmarks"]))
        raise SystemExit("expected ValueError")
    except ValueError as e:
        assert msg in str(e), e

# ---- fit_report: proportions block counts toward pass ---------------------------------------------------------
build(scale=(1.0, 1.0, 1.2))
rep = fit_report.fit_report({"proportions": SPEC})
assert not rep["pass"] and rep["proportions_pass"] is False and rep["proportions"]["ratios"], rep
build()
rep = fit_report.fit_report({"proportions": SPEC})
assert rep["pass"] and rep["proportions_pass"], rep
print("OK proportions")
