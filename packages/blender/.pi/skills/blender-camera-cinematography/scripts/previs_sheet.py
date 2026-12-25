"""Previs contact sheet: render one still per camera-bound marker (shot) and tile them into one PNG.

  blender -b --python previs_sheet.py -- --blend previs.blend --out sheet.png --res 320 --at start,end
Fast by default (Workbench, studio light, burned-in stamp with shot marker, lens and frame). --engine
eevee|cycles for lit previews. Prints the shot -> frame -> image mapping.
"""
from pathlib import Path
import tempfile

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))   # blender does not add the script dir
import _cam_lib as L  # noqa: E402
import bpy
from bx import render as bxr


def shots_from_markers(sc):
    ms = sorted((m for m in sc.timeline_markers if m.camera is not None), key=lambda m: m.frame)
    out = []
    for i, m in enumerate(ms):
        end = ms[i + 1].frame - 1 if i + 1 < len(ms) else sc.frame_end
        out.append({"name": m.name, "camera": m.camera.name, "start": m.frame, "end": max(end, m.frame)})
    return out


def frames_for(shot, at):
    pick = {"start": shot["start"], "mid": (shot["start"] + shot["end"]) // 2, "end": shot["end"]}
    return [(k, pick[k]) for k in at]


def stamp(sc):
    r = sc.render
    r.use_stamp = True
    for flag in ("use_stamp_frame", "use_stamp_camera", "use_stamp_lens", "use_stamp_marker"):
        setattr(r, flag, True)
    for flag in ("use_stamp_date", "use_stamp_time", "use_stamp_render_time", "use_stamp_filename",
                 "use_stamp_scene", "use_stamp_memory", "use_stamp_hostname", "use_stamp_frame_range",
                 "use_stamp_sequencer_strip", "use_stamp_note"):
        if hasattr(r, flag):
            setattr(r, flag, False)
    r.stamp_font_size = 12
    r.use_stamp_labels = False


def render_sheet(out, res=320, at=("start",), engine="workbench", samples=8, outdir=None, with_stamp=True):
    sc = bpy.context.scene
    shots = shots_from_markers(sc)
    if not shots:
        raise RuntimeError("no markers with cameras bound (use shot_list.py or marker.camera)")
    aspect = L.scene_aspect(sc)
    w = int(res)
    h = max(int(round(w / aspect)), 2)
    bxr.setup_render(engine, samples, (w, h), denoise=False)
    if engine == "workbench":
        sh = sc.display.shading
        sh.light, sh.color_type = "STUDIO", "MATERIAL"
    if with_stamp:
        stamp(sc)
    keep = outdir is not None
    outdir = Path(outdir or tempfile.mkdtemp(prefix="previs_"))
    outdir.mkdir(parents=True, exist_ok=True)
    cur_cam, cur_f = sc.camera, sc.frame_current
    items = []
    for si, shot in enumerate(shots, 1):
        for label, f in frames_for(shot, at):
            sc.frame_set(f)
            sc.camera = bpy.data.objects[shot["camera"]]
            p = bxr.render_still(outdir / ("%02d_%s_%s.png" % (si, shot["name"], label)))
            items.append({"shot": shot["name"], "camera": shot["camera"], "frame": f, "at": label, "image": p})
    sc.camera = cur_cam
    sc.frame_set(cur_f)
    sheet = bxr.contact_sheet([i["image"] for i in items], out, cols=len(at) if len(at) > 1 else None)
    if not keep:                                     # the stills live in a temp dir: only the sheet is an output
        for i in items:
            del i["image"]
    return {"sheet": sheet, "tiles": len(items), "tile_px": [w, h], "items": items}


def main():
    a = L.bxio.parse_args(L.common_spec({
        "--out": "previs_sheet.png", "--res": 320, "--at": "start",
        "--engine": {"default": "workbench", "choices": ["workbench", "eevee", "cycles"]},
        "--samples": 8, "--keep-dir": {"default": None}, "--no-stamp": False,
    }), description=__doc__)
    L.open_blend(a.blend)
    rep = render_sheet(a.out, a.res, tuple(a.at.split(",")), a.engine, a.samples, a.keep_dir, not a.no_stamp)
    L.finish(a, **rep)


if __name__ == "__main__":
    main()
