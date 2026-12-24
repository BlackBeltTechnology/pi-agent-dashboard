"""Resumable animation render: one image per frame, skip frames already on disk, optional time budget + sharding.

    blender -b lit.blend --python render_frames.py -- --out-dir out/frames --start 1 --end 240 --budget-seconds 1500
    ... --shard 0/4    # this process renders frames with index % 4 == 0 (run 4 processes for 4 machines/cores)

Frames are rendered to ``<name>.partial`` and renamed when complete, so a killed run never leaves a corrupt frame
that a re-run would skip. Re-running the same command continues where it stopped. Stop conditions: budget seconds,
``--max-frames``, or the range end. Prints per-frame timing and an ETA in the BX_RESULT line.
Encode afterwards, e.g. ``ffmpeg -framerate 24 -i frame_%04d.png -c:v libx264 -pix_fmt yuv420p -crf 16 out.mp4``.
"""
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _lr_lib  # noqa: E402
import bpy  # noqa: E402

EXT = {"PNG": "png", "JPEG": "jpg", "OPEN_EXR": "exr", "OPEN_EXR_MULTILAYER": "exr", "TIFF": "tif", "WEBP": "webp"}
FORMAT = {"png": "PNG", "jpg": "JPEG", "exr": "OPEN_EXR", "tif": "TIFF", "webp": "WEBP"}


def frame_path(out_dir, frame, prefix="frame_", ext="png", digits=4):
    return Path(out_dir) / ("%s%0*d.%s" % (prefix, digits, frame, ext))


def plan(start, end, step, out_dir, prefix, ext, overwrite=False, shard=(0, 1)):
    """Frames to render and frames already done (pure function; no Blender needed)."""
    todo, done = [], []
    for idx, f in enumerate(range(start, end + 1, step)):
        if idx % shard[1] != shard[0]:
            continue
        p = frame_path(out_dir, f, prefix, ext)
        (done if (p.exists() and p.stat().st_size > 0 and not overwrite) else todo).append(f)
    return todo, done


def render_frames(scene, out_dir, start=None, end=None, step=1, prefix="frame_", ext=None, overwrite=False,
                  budget_seconds=None, max_frames=None, shard=(0, 1), dry_run=False):
    """Render ``scene`` frames resumably. Returns a report dict (see module docstring)."""
    rd = scene.render
    start = scene.frame_start if start is None else start
    end = scene.frame_end if end is None else end
    if ext is None:
        ext = EXT.get(rd.image_settings.file_format, "png")
    out_dir = Path(_lr_lib.io.safe_path(out_dir))
    todo, done = plan(start, end, step, out_dir, prefix, ext, overwrite, shard)
    rep = {"out_dir": str(out_dir), "range": [start, end, step], "shard": list(shard), "ext": ext,
           "already_done": len(done), "to_render": len(todo)}
    if dry_run:
        return {**rep, "dry_run": True, "rendered": 0, "remaining": len(todo), "frames_todo": todo[:50]}
    if scene.camera is None:
        raise RuntimeError("scene has no camera")
    out_dir.mkdir(parents=True, exist_ok=True)
    layered = rd.image_settings.file_format == "OPEN_EXR_MULTILAYER" and ext == "exr"
    if not layered:
        rd.image_settings.file_format = FORMAT[ext]
    rd.use_file_extension = False
    t0 = time.time()
    times, rendered = [], []
    for f in todo:
        if budget_seconds is not None and times and (time.time() - t0) + (sum(times) / len(times)) > budget_seconds:
            break                                     # the next frame would overrun the budget
        if max_frames is not None and len(rendered) >= max_frames:
            break
        scene.frame_set(f)
        final = frame_path(out_dir, f, prefix, ext)
        tmp = final.with_name(final.name + ".partial")
        rd.filepath = str(tmp)
        t1 = time.time()
        bpy.ops.render.render(write_still=True)
        os.replace(tmp, final)
        times.append(time.time() - t1)
        rendered.append(f)
    remaining = len(todo) - len(rendered)
    avg = sum(times) / len(times) if times else None
    manifest = out_dir / "render_manifest.json"
    manifest.write_text(json.dumps({"rendered": rendered, "seconds": times, "range": [start, end, step]}, indent=1))
    return {**rep, "rendered": len(rendered), "rendered_frames": rendered[:50], "remaining": remaining,
            "seconds_total": round(time.time() - t0, 2), "seconds_per_frame": avg and round(avg, 3),
            "eta_seconds": avg and round(avg * remaining, 1), "complete": remaining == 0}


def main():
    a = _lr_lib.io.parse_args({
        "--blend": "", "--out-dir": {"default": "frames"}, "--start": {"type": int, "default": None},
        "--end": {"type": int, "default": None}, "--step": {"type": int, "default": 1},
        "--prefix": {"default": "frame_"}, "--ext": {"default": "", "help": "png|jpg|exr|tif (default: scene format)"},
        "--overwrite": False, "--budget-seconds": {"type": float, "default": None},
        "--max-frames": {"type": int, "default": None}, "--shard": {"default": "0/1", "help": "i/n"},
        "--dry-run": False,
    })
    sc = _lr_lib.open_blend(a.blend)
    i, n = (int(x) for x in a.shard.split("/"))
    rep = render_frames(sc, a.out_dir, a.start, a.end, a.step, a.prefix, a.ext or None, a.overwrite,
                        a.budget_seconds, a.max_frames, (i, n), a.dry_run)
    _lr_lib.io.result(ok=True, **rep)


if __name__ == "__main__":
    main()
