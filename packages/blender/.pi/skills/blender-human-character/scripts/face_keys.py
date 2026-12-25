"""Face shape keys + expressions for an MPFB human: built-in MakeHuman face units, ARKit-52 style API, mini viseme set.

  blender -b --python scripts/face_keys.py -- --blend in.blend --expression smile --out out.blend
  blender -b --python scripts/face_keys.py -- --blend in.blend --timeline "1:neutral,12:surprise,24:smile" --out out.blend
  blender -b --python scripts/face_keys.py -- --blend in.blend --arkit '{"jawOpen":0.7,"browInnerUp":0.4}'
  blender -b --python scripts/face_keys.py -- --blend in.blend --native-arkit        # real ARKit-52 keys, needs the MPFB faceunits01 pack

Default source = the 34 face-unit targets that ship INSIDE MPFB (no extra download). They are combined into 28 ARKit-named shape
keys (e.g. ``jawOpen``, ``mouthSmileLeft``; left/right halves via a soft x-mask) on the basemesh and interpolated onto
eyebrows/eyelashes/eyes/hair/clothes (MPFB only interpolates ARKit/viseme-named keys, hence the naming). This is an APPROXIMATION
of ARKit-52 (no cheekPuff, tongueOut, eyeLook*, mouthRoll*, ...); use --native-arkit when exact ARKit/viseme shapes are required.
"""
import importlib
import json
import os
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _human_lib  # noqa: E402
from bx import compat, io  # noqa: E402

# ARKit name -> [(builtin unit, factor, side)]; side "L"/"R" masks the (symmetric) unit to that half of the face
# (character's left = +X) with a soft 8 mm blend over the midline; None = use the unit as is.
ARKIT_MAP = {
    "eyeBlinkLeft": [("eye-left-closure", 1.0, None)], "eyeBlinkRight": [("eye-right-closure", 1.0, None)],
    "eyeSquintLeft": [("eye-left-slit", 1.0, None)], "eyeSquintRight": [("eye-right-slit", 1.0, None)],
    "eyeWideLeft": [("eye-left-opened-up", 1.0, None)], "eyeWideRight": [("eye-right-opened-up", 1.0, None)],
    "browDownLeft": [("eyebrows-left-down", 1.0, None)], "browDownRight": [("eyebrows-right-down", 1.0, None)],
    "browInnerUp": [("eyebrows-left-inner-up", 1.0, None), ("eyebrows-right-inner-up", 1.0, None)],
    "browOuterUpLeft": [("eyebrows-left-extern-up", 1.0, None)], "browOuterUpRight": [("eyebrows-right-extern-up", 1.0, None)],
    "jawOpen": [("mouth-open", 1.0, None)], "mouthClose": [("mouth-compression", 1.0, None)],
    "mouthSmileLeft": [("mouth-corner-puller", 1.0, "L")], "mouthSmileRight": [("mouth-corner-puller", 1.0, "R")],
    "mouthFrownLeft": [("mouth-depression-retraction", 1.0, "L")], "mouthFrownRight": [("mouth-depression-retraction", 1.0, "R")],
    "mouthPucker": [("mouth-pursing", 1.0, None)], "mouthFunnel": [("mouth-protusion", 1.0, None)],
    "mouthUpperUpLeft": [("mouth-elevation", 1.0, "L")], "mouthUpperUpRight": [("mouth-elevation", 1.0, "R")],
    "mouthLowerDownLeft": [("mouth-depression", 1.0, "L")], "mouthLowerDownRight": [("mouth-depression", 1.0, "R")],
    "noseSneerLeft": [("nose-left-elevation", 1.0, None)], "noseSneerRight": [("nose-right-elevation", 1.0, None)],
    "mouthStretchLeft": [("mouth-retraction", 1.0, "L")], "mouthStretchRight": [("mouth-retraction", 1.0, "R")],
}
TEMP_PREFIX = "fu_"

# Named expressions in ARKit vocabulary (mapped through ARKIT_MAP for the built-in set).
EXPRESSIONS = {
    "neutral": {},
    "smile": {"mouthSmileLeft": 0.8, "mouthSmileRight": 0.8, "eyeSquintLeft": 0.25, "eyeSquintRight": 0.25},
    "surprise": {"browInnerUp": 0.9, "browOuterUpLeft": 0.8, "browOuterUpRight": 0.8, "eyeWideLeft": 1.0,
                 "eyeWideRight": 1.0, "jawOpen": 0.55},
    "anger": {"browDownLeft": 1.0, "browDownRight": 1.0, "eyeSquintLeft": 0.6, "eyeSquintRight": 0.6,
              "mouthClose": 0.5, "noseSneerLeft": 0.4, "noseSneerRight": 0.4},
    "sad": {"browInnerUp": 0.8, "mouthFrownLeft": 0.9, "mouthFrownRight": 0.9, "eyeSquintLeft": 0.15, "eyeSquintRight": 0.15},
    "blink": {"eyeBlinkLeft": 1.0, "eyeBlinkRight": 1.0},
    "talk_open": {"jawOpen": 0.5},
}

# Mini viseme set (approximate) for rough lip-sync hooks when the native viseme pack is absent.
VISEMES = {
    "sil": {}, "MBP": {"mouthClose": 0.9}, "AH": {"jawOpen": 0.8}, "OO": {"mouthPucker": 0.9, "jawOpen": 0.2},
    "EE": {"mouthStretchLeft": 0.9, "mouthStretchRight": 0.9, "jawOpen": 0.2},
    "FV": {"mouthUpperUpLeft": 0.8, "mouthUpperUpRight": 0.8, "jawOpen": 0.12},
}


def units_dir(race):
    """Directory with the built-in face-unit targets for ``race`` (african/asian/caucasian)."""
    ns = _human_lib.mpfb()
    return os.path.join(str(ns.LocationService.get_mpfb_data("targets")), "expression", "units", race)


def dominant_race(body):
    """Race folder best matching the body's race macros (falls back to caucasian)."""
    try:
        hop = importlib.import_module(_human_lib.mpfb().pkg + ".entities.objectproperties").HumanObjectProperties
        vals = {r: float(hop.get_value(r, entity_reference=body)) for r in _human_lib.RACES}
        return max(vals, key=vals.get)
    except Exception:
        return "caucasian"


def face_meshes(body):
    """Body + the meshes that share its rig (eyebrows, lashes, eyes, hair, clothes are rig children, not body children)."""
    root = body.parent or body
    return [body] + [o for o in root.children_recursive if o.type == "MESH" and o is not body]


def arkit_names():
    return sorted(ARKIT_MAP)


def build_arkit_keys(body, race=None):
    """Create ARKit-named shape keys (value 0) on the basemesh from the built-in face units and interpolate them onto
    eyebrows/lashes/eyes/hair/clothes. Idempotent (existing keys are kept). Returns the list of ARKit key names."""
    import numpy as np
    ns = _human_lib.mpfb()
    race = race or dominant_race(body)
    root = units_dir(race)
    if not os.path.isdir(root):
        raise FileNotFoundError("face-unit targets not found: " + root)
    if body.data.shape_keys is None:
        body.shape_key_add(name="Basis", from_mix=False)
    kbs = body.data.shape_keys.key_blocks
    missing = [n for n in ARKIT_MAP if n not in kbs]
    if not missing:
        return arkit_names()
    n = len(body.data.vertices)
    basis = np.empty(n * 3, dtype=np.float32)
    kbs["Basis"].data.foreach_get("co", basis)
    basis = basis.reshape(-1, 3)
    needed = {u for name in missing for (u, _f, _s) in ARKIT_MAP[name]}
    deltas = {}
    for unit in needed:                                     # load unit as a temp key, read its delta, remove it
        path = os.path.join(root, unit + ".target.gz")
        ns.TargetService.load_target(body, path, weight=0.0, name=TEMP_PREFIX + unit)
        buf = np.empty(n * 3, dtype=np.float32)
        body.data.shape_keys.key_blocks[TEMP_PREFIX + unit].data.foreach_get("co", buf)
        deltas[unit] = buf.reshape(-1, 3) - basis
        body.shape_key_remove(body.data.shape_keys.key_blocks[TEMP_PREFIX + unit])
    xs = basis[:, 0]
    left = np.clip((xs + 0.004) / 0.008, 0.0, 1.0)[:, None]  # 0 on the right half, 1 on the left half
    for name in missing:
        off = np.zeros_like(basis)
        for unit, factor, side in ARKIT_MAP[name]:
            mask = 1.0 if side is None else (left if side == "L" else 1.0 - left)
            off += deltas[unit] * factor * mask
        kb = body.shape_key_add(name=name, from_mix=False)
        kb.data.foreach_set("co", (basis + off).astype(np.float32).ravel())
        kb.value = 0.0
    try:
        ns.FaceService.interpolate_targets(body)
    except Exception as exc:                                 # pragma: no cover - older MPFB
        print("warning: interpolate_targets failed:", exc)
    return arkit_names()


def clear(body):
    """Zero every ARKit key."""
    for kb in body.data.shape_keys.key_blocks:
        if kb.name in ARKIT_MAP:
            kb.value = 0.0


def set_arkit(body, weights):
    """Set ARKit-named key values (0..1) on the body; all others are zeroed. Returns ``{key: value}`` that were set.
    Children (eyebrows/lashes...) share the key names, so their values are mirrored too."""
    clear(body)
    vals = {}
    for name, w in weights.items():
        if name not in ARKIT_MAP:
            raise KeyError("ARKit name %r not available (supported: %s)" % (name, ", ".join(arkit_names())))
        vals[name] = min(1.0, max(0.0, float(w)))
    objs = face_meshes(body)
    for o in objs:
        if o.data.shape_keys is None:
            continue
        kbs = o.data.shape_keys.key_blocks
        for k in kbs:
            if k.name in ARKIT_MAP:
                k.value = vals.get(k.name, 0.0)
    return vals


def key_values(body, frame):
    """Insert keyframes for every ARKit key (body + children that carry them) at ``frame``."""
    objs = face_meshes(body)
    for o in objs:
        sk = o.data.shape_keys
        if sk is None:
            continue
        for kb in sk.key_blocks:
            if kb.name in ARKIT_MAP:
                sk.keyframe_insert(data_path='key_blocks["%s"].value' % kb.name, frame=frame)


def key_timeline(body, items):
    """``items`` = ``[(frame, name_or_dict)]`` with names from EXPRESSIONS/VISEMES. Returns ``{keys, frames}``."""
    table = dict(EXPRESSIONS, **{"v_" + k: v for k, v in VISEMES.items()})
    for frame, what in items:
        weights = table[what] if isinstance(what, str) else what
        set_arkit(body, weights)
        key_values(body, frame)
    sk = body.data.shape_keys
    curves = compat.action_fcurves(sk.animation_data.action) if sk.animation_data and sk.animation_data.action else []
    return {"fcurves": len(curves), "frames": [f for f, _ in items]}


def unit_displacement(body, key_name):
    """Max vertex displacement (m) of one shape key relative to Basis (rest, local space)."""
    kb = body.data.shape_keys.key_blocks
    basis, k = kb["Basis"], kb[key_name]
    return max((k.data[i].co - basis.data[i].co).length for i in range(len(basis.data)))


def find_body():
    ns = _human_lib.mpfb()
    for o in bpy.data.objects:
        if o.type == "MESH" and ns.ObjectService.object_is_basemesh(o):
            return o
    io.fail("script-failed", "no MPFB basemesh in scene")


def native_arkit(body):
    """Load the real ARKit-52 + Meta visemes keys (MPFB faceunits01 / visemes packs). Raises with a hint if absent."""
    ns = _human_lib.mpfb()
    if not ns.FaceService.is_faceunits01_installed(force_recheck=True):
        raise FileNotFoundError("MPFB faceunits01 asset pack not installed (MPFB panel -> Assets -> download packs). "
                                "Use the built-in set (default) instead.")
    ns.FaceService.load_targets(body, load_microsoft_visemes=False, load_meta_visemes=True, load_arkit_faceunits=True)
    ns.FaceService.interpolate_targets(body)
    return [k.name for k in body.data.shape_keys.key_blocks if k.name.startswith("!ex-") or k.name.startswith("viseme_")]


def main():
    a = io.parse_args({"--blend": {"default": None}, "--expression": {"default": None},
                       "--arkit": {"default": None, "help": "JSON object of ARKit weights"},
                       "--timeline": {"default": None, "help": "frame:expression,frame:expression"},
                       "--race": {"default": None}, "--native-arkit": False, "--out": {"default": None}})
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=a.blend)
    body = find_body()
    res = {}
    if a.native_arkit:
        res["native_keys"] = len(native_arkit(body))
    names = build_arkit_keys(body, a.race)
    res["arkit_keys"] = len(names)
    if a.expression:
        res["set"] = set_arkit(body, EXPRESSIONS[a.expression])
    if a.arkit:
        res["set"] = set_arkit(body, json.loads(a.arkit))
    if a.timeline:
        items = []
        for tok in a.timeline.split(","):
            f, _, n = tok.partition(":")
            items.append((int(f), n.strip()))
        res["timeline"] = key_timeline(body, items)
    if a.out:
        res["blend"] = io.save_blend(a.out)
    io.result(ok=True, **res)


if __name__ == "__main__":
    main()
