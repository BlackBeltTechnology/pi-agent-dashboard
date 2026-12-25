"""Bootstrap of one ``blender_craft`` call: run a shipped script and return its outcome as an envelope dict.

``run(cfg)`` is called by the runner's loader (``src/craft/loader.ts``) on both backends. ``cfg``:

``script``       absolute path of the script inside the extracted package closure
``argv``         script arguments (paths already rewritten to the staged areas)
``path``         directories put on ``sys.path``
``in``/``out``   staged input / output area
``closure``      private directory holding the closure (its modules are dropped afterwards)
``guard_scene``  refuse to run when the live scene holds work (WASM, ``wipesScene``)
``output_label`` root-relative output directory, used for paths in the result

Envelope: ``{"status": "ok" | "failed" | "error" | "reset-required", "result"?, "code"?, "message"?}``.
"""
import json
import math
import os
import posixpath
import re
import runpy
import sys
import threading
import time
import traceback

import bpy
from bx import io          # the loader has the shared scripts on sys.path while it imports this module

_FACTORY = {
    "Cube": ("MESH", (0.0, 0.0, 0.0)),
    "Light": ("LIGHT", (4.0762, 1.0055, 5.9039)),
    "Camera": ("CAMERA", (7.3589, -6.9258, 4.9583)),
}


def scene_holds_work():
    """False for an empty scene and for the untouched factory scene (Cube, Light, Camera)."""
    objs = list(bpy.data.objects)
    if not objs:
        return False
    if {o.name for o in objs} != set(_FACTORY):
        return True
    for o in objs:
        kind, loc = _FACTORY[o.name]
        if o.type != kind or any(abs(a - b) > 1e-3 for a, b in zip(o.location, loc)):
            return True
        if o.modifiers or o.constraints or o.animation_data:
            return True
        if kind == "MESH" and (len(o.data.vertices) != 8 or any(abs(d - 2.0) > 1e-4 for d in o.dimensions)):
            return True
    return False


def watch_parent(pid):
    """Exit this process when the server ``pid`` dies (also by SIGKILL). Daemon thread, 1 s period."""
    first = os.getppid()

    def alive():
        if sys.platform == "win32":
            import ctypes
            k = ctypes.windll.kernel32
            k.OpenProcess.restype = ctypes.c_void_p
            handle = k.OpenProcess(0x00100000, False, pid)      # SYNCHRONIZE
            if not handle:
                return False
            try:
                return k.WaitForSingleObject(ctypes.c_void_p(handle), 0) == 0x102   # WAIT_TIMEOUT: still running
            finally:
                k.CloseHandle(ctypes.c_void_p(handle))
        if os.getppid() != first:
            return False
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return False
        except PermissionError:
            pass
        return True

    def loop():
        while alive():
            time.sleep(1.0)
        os._exit(1)

    threading.Thread(target=loop, daemon=True).start()


def _packer(areas):
    @bpy.app.handlers.persistent
    def pack_staged(*_):
        """Before every save: images living in the staged areas are packed, so the .blend is self-contained."""
        for img in bpy.data.images:
            if img.source != "FILE" or img.packed_file or not img.filepath:
                continue
            full = os.path.normpath(bpy.path.abspath(img.filepath))
            if io.inside(full, *areas) and os.path.isfile(full):
                img.pack()
                img.filepath_raw = "//" + os.path.basename(full)
    return pack_staged


def _spellings(area):
    """An area as the runner sends it (forward slashes) and as ``os.path`` writes it (backslashes on Windows)."""
    return list(dict.fromkeys((area, os.path.normpath(area))))


def _tail(text, area):
    """The part of the path ``text`` below ``area`` with forward slashes; ``None`` when it does not start there."""
    if text.startswith((area + "/", area + os.sep)):
        return text[len(area) + 1:].replace(os.sep, "/")
    return None


def _converter(areas):
    """``str -> str``: replace staged areas (``(area, replacement directory)``) by their project paths.

    Only a path start matches: ``a/in/b`` must not match the ``/in`` area.
    """
    table = [(spelling, repl) for area, repl in areas for spelling in _spellings(area)]

    def convert(text):
        for area, repl in table:
            if text == area:
                return repl or "."
            tail = _tail(text, area)
            if tail is not None:
                return posixpath.normpath(posixpath.join(repl, tail))
            if area in text:
                text = re.sub(r"(?<![\w./~-])" + re.escape(area) + r"[/\\]", lambda _m, r=repl: r + "/" if r else "", text)
        return text
    return convert


def _rewrite(value, convert):
    """``value`` with every string (keys too) passed through ``convert`` and non-finite numbers replaced by null."""
    if isinstance(value, str):
        return convert(value)
    if isinstance(value, float) and not math.isfinite(value):
        return None               # NaN / Infinity are not JSON
    if isinstance(value, list):
        return [_rewrite(v, convert) for v in value]
    if isinstance(value, dict):
        return {_rewrite(k, convert): _rewrite(v, convert) for k, v in value.items()}
    return value


def _clean_json_outputs(cfg):
    """Rewrite staged paths inside JSON outputs so that they are relative to the JSON file itself."""
    out, label = cfg["out"], cfg["output_label"]
    for folder, _dirs, names in os.walk(out):
        here = os.path.relpath(folder, out).replace(os.sep, "/")
        up = posixpath.relpath(".", here)
        home = posixpath.relpath(".", posixpath.normpath(posixpath.join(label or ".", here)))
        convert = _converter([(out, up), (cfg["in"], home)])

        def relative(text, here=here, convert=convert):
            tails = [t for t in (_tail(text, area) for area in _spellings(out)) if t is not None]
            return posixpath.relpath("/" + tails[0], "/" + here) if tails else convert(text)     # siblings: "a.png", not "../ref/a.png"

        for name in names:
            if not name.lower().endswith(".json"):
                continue
            path = os.path.join(folder, name)
            with open(path, encoding="utf-8", errors="surrogateescape") as f:
                text = f.read()
            try:
                doc = json.loads(text)
            except ValueError:
                continue
            clean = _rewrite(doc, relative)
            if clean != doc:
                with open(path, "w", encoding="utf-8") as f:
                    json.dump(clean, f, indent=2)


def _execute(cfg):
    io.configure(cfg["in"], cfg["out"])
    message = None
    code = 0
    try:
        runpy.run_path(cfg["script"], run_name="__main__")
    except SystemExit as exc:
        code = exc.code
        if isinstance(code, str):
            message = code
    except BaseException as exc:  # noqa: BLE001 - every script failure becomes a result
        traceback.print_exc()
        code = 1
        message = "%s: %s" % (type(exc).__name__, exc)
    result = io.recorded()
    failed_result = result is not None and result.get("ok") is False
    if code in (None, 0) and result is not None and not failed_result:
        _clean_json_outputs(cfg)
        return {"status": "ok", "result": result}
    if failed_result:
        return {"status": "failed", "code": result.get("code"), "message": result.get("message") or message or "the script reported a failure", "result": result}
    return {"status": "error", "message": message or ("the script exited with code %s" % code if code else "the script produced no result")}


def run(cfg):
    if cfg.get("parent_pid"):
        watch_parent(cfg["parent_pid"])
    if cfg.get("guard_scene") and scene_holds_work():
        return {"status": "reset-required"}
    saved_path, saved_argv, cwd = list(sys.path), list(sys.argv), os.getcwd()
    handler = _packer((cfg["in"], cfg["out"]))
    bpy.app.handlers.save_pre.append(handler)
    try:
        sys.path[:0] = cfg["path"]
        sys.argv = ["blender", "--python", cfg["script"], "--"] + list(cfg["argv"])
        os.chdir(cfg["out"])
        envelope = _execute(cfg)
    finally:
        os.chdir(cwd)
        sys.path[:] = saved_path
        sys.argv[:] = saved_argv
        if handler in bpy.app.handlers.save_pre:
            bpy.app.handlers.save_pre.remove(handler)
        for name, mod in list(sys.modules.items()):
            origin = getattr(mod, "__file__", None)
            if name != "__main__" and isinstance(origin, str) and io.inside(origin, cfg["closure"]):
                del sys.modules[name]
    return _rewrite(envelope, _converter([(cfg["out"], cfg["output_label"]), (cfg["in"], "")]))
