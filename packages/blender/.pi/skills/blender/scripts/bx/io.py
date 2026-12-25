"""Script arguments (after ``--``), the script result, failure codes, path rules and .blend saving.

Under ``blender_craft`` the bootstrap calls :func:`configure`: paths are then confined to the staged input and
output areas and the result is handed back through :func:`recorded` (never parsed from stdout). Without it (unit
tests on a plain Blender) paths are ordinary paths and the result is also printed as one ``BX_RESULT`` line.
"""
import argparse
import json
import os
import sys

import bpy

RESULT_PREFIX = "BX_RESULT "
FAIL_CODES = ("spec-invalid", "gate-failed", "script-failed")
_STATE = {"in": None, "out": None, "result": None}


def configure(in_dir=None, out_dir=None):
    """Set the staged input / output areas (bootstrap only) and forget any earlier result."""
    areas = {k: os.path.normpath(v) if v else None for k, v in (("in", in_dir), ("out", out_dir))}
    _STATE.update({**areas, "result": None})


def recorded():
    """The last recorded result dict (``None`` when the script never reported one)."""
    return _STATE["result"]


def out_dir():
    """Directory for files a script writes without an explicit output flag."""
    return _STATE["out"] or os.getcwd()


def inside(path, *roots):
    """Whether ``path`` is one of ``roots`` or below it, compared the way this platform compares paths."""
    norm = [os.path.normcase(os.path.normpath(p)) for p in (path, *(r for r in roots if r))]
    return any(norm[0] == r or norm[0].startswith(r + os.sep) for r in norm[1:])


def safe_path(path):
    """Absolute path of ``path``. Under ``blender_craft`` a ``~`` path, a ``..`` part or a location outside the
    staged areas fails ``spec-invalid``; a relative path resolves below the output area."""
    raw = str(path)
    if _STATE["out"] is None:
        return os.path.abspath(os.path.expanduser(raw))
    if raw.startswith("~") or ".." in raw.replace("\\", "/").split("/"):
        fail("spec-invalid", "path %r leaves the staged areas" % raw)
    full = os.path.normpath(raw if os.path.isabs(raw) else os.path.join(_STATE["out"], raw))
    if not inside(full, _STATE["in"], _STATE["out"]):
        fail("spec-invalid", "path %r leaves the staged areas" % raw)
    return full


def script_args(argv=None):
    """Return the argv slice after the first ``--`` (Blender's own args come before it)."""
    argv = sys.argv if argv is None else argv
    return argv[argv.index("--") + 1:] if "--" in argv else []


def parse_args(spec, argv=None, description=None):
    """Parse script args given after ``--``.

    ``spec`` maps a flag to either a default value (type inferred; ``bool`` defaults make a
    ``store_true``/``store_false`` switch) or a dict with any of ``type, default, help,
    required, choices, nargs, action``. Example::

        a = parse_args({"--res": 256, "--out": {"default": "out.png", "help": "png path"},
                        "--wire": False})
    Returns an ``argparse.Namespace`` (``--out-dir`` becomes ``out_dir``).
    """
    p = argparse.ArgumentParser(description=description, prog="script")
    p.error = lambda message: fail("spec-invalid", "bad script arguments: " + message, usage=p.format_usage())
    for flag, cfg in spec.items():
        flags = flag if isinstance(flag, (tuple, list)) else (flag,)
        if not isinstance(cfg, dict):
            cfg = {"default": cfg}
        kw = dict(cfg)
        default = kw.get("default")
        if isinstance(default, bool) and "action" not in kw:
            kw["action"] = "store_false" if default else "store_true"
            kw.pop("type", None)
        elif "type" not in kw and default is not None and "action" not in kw:
            if isinstance(default, (list, tuple)):
                # list default: infer element type (never type=list, which splits strings into chars)
                kw.setdefault("nargs", "*")
                if default:
                    kw["type"] = type(default[0])
            else:
                kw["type"] = type(default)
        p.add_argument(*flags, **kw)
    args = script_args(argv)
    if "--help" in args:
        result(ok=True, usage=p.format_help())
        raise SystemExit(0)
    return p.parse_args(args)


def _jsonable(o):
    """Fallback serializer: numpy scalars/arrays, mathutils vectors/matrices, sets, paths."""
    if hasattr(o, "tolist"):
        return o.tolist()
    if hasattr(o, "to_tuple"):
        return list(o.to_tuple())
    if hasattr(o, "__iter__") and not isinstance(o, (str, bytes, dict)):
        return list(o)
    if isinstance(o, (set, frozenset)):
        return sorted(o)
    return str(o)


def result(**kw):
    """Record the script's result (one per run; the last call wins). Returns the dict.

    Failures do not come through here: use :func:`fail` or :func:`gate`.
    """
    _STATE["result"] = json.loads(json.dumps(kw, default=_jsonable))
    if _STATE["out"] is None:
        sys.stdout.write(RESULT_PREFIX + json.dumps(kw, default=_jsonable, sort_keys=True) + "\n")
        sys.stdout.flush()
    return kw


def fail(code, message, **fields):
    """Record a failed result and end the script. ``code``: ``spec-invalid`` (bad arguments or spec),
    ``gate-failed`` (a numeric check failed) or ``script-failed``. The only way a script may fail on purpose."""
    if code not in FAIL_CODES:
        raise ValueError("unknown failure code %r" % (code,))
    fields.pop("ok", None)
    result(**{**fields, "ok": False, "code": code, "message": str(message)})
    raise SystemExit(1)


def report(passed, **fields):
    """Record a finished check that is information, not a gate: ``ok: true`` plus ``passed``."""
    return result(ok=True, passed=bool(passed), **fields)


def gate(passed, message, **fields):
    """Record ``fields`` with ``ok: true`` when ``passed``, else :func:`fail` with ``gate-failed``."""
    fields.pop("ok", None)
    if not passed:
        fail("gate-failed", message, **fields)
    return result(ok=True, **fields)


def save_blend(path):
    """Save the current session to ``path`` (.blend, dirs created, compressed off). Returns abs path."""
    path = safe_path(path)
    if not path.endswith(".blend"):
        path += ".blend"
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=path, compress=False)
    return path
