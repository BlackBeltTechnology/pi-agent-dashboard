"""Cycle-time budget: how long a loop of real machine moves physically takes, and how much it is time-compressed when forced shorter.

Pure Python (no bpy needed). A move is a dict:
  {"name": "drive", "distance": 9.0, "vmax": 2.0, "accel": 0.8}   trapezoid/triangle speed profile (accel omitted -> d / vmax)
  {"name": "reach", "time": 3.0}                                     fixed duration (datasheet reach time, dwell, pick pause)
  optional "group": "g1"  moves with the same group run CONCURRENTLY (duration = the longest), other moves run in series.
``plan_cycle(moves, loop_s=10, fps=24)`` returns the plausible duration, and for a forced ``loop_s`` the time-compression factor
``c = plausible / loop_s`` (c > 1 = faster than physical): speeds scale by c, accelerations by c^2, durations by 1/c. The loop is
``ok`` while c <= ``max_compression`` (default 1.15); beyond that say so ("time-lapse x1.8") or lengthen the loop / drop moves.
Usage: blender -b --factory-startup --python cycle_budget.py -- --demo
       blender -b --factory-startup --python cycle_budget.py -- --spec moves.json [--loop 10] [--fps 24]
"""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))


def move_time(distance, vmax=None, accel=None, time=None):
    """Physical duration of one move. ``time`` wins (fixed). Else |distance|/vmax, or with ``accel`` a rest-to-rest trapezoid
    (``d/v + v/a`` when it reaches vmax, i.e. d >= v^2/a) / triangle (``2 sqrt(d/a)``, peak ``sqrt(a d)``).
    Returns {"time_s", "peak_speed", "distance", "accel"}."""
    d = abs(distance or 0.0)
    if time is not None:
        return {"time_s": float(time), "peak_speed": (d / time if time > 0 and d else 0.0), "distance": d, "accel": accel}
    if not vmax or vmax <= 0:
        raise ValueError("move needs 'time' or a positive 'vmax'")
    if d == 0:
        return {"time_s": 0.0, "peak_speed": 0.0, "distance": 0.0, "accel": accel}
    if not accel:
        return {"time_s": d / vmax, "peak_speed": vmax, "distance": d, "accel": None}
    if d >= vmax * vmax / accel:
        return {"time_s": d / vmax + vmax / accel, "peak_speed": vmax, "distance": d, "accel": accel}
    return {"time_s": 2.0 * math.sqrt(d / accel), "peak_speed": math.sqrt(accel * d), "distance": d, "accel": accel}


def frames_for(seconds, fps=24):
    """Whole frames for ``seconds`` (loop length in frames; use ``f1 = f0 + frames``)."""
    return int(round(seconds * fps))


def plan_cycle(moves, loop_s=None, fps=24, max_compression=1.15):
    """Series/parallel schedule of ``moves`` -> {"plausible_s", "moves": [...], "compression", "ok", "verdict", "frames", "loop_s"}.

    Each returned move has name, start_s, time_s, peak_speed, group and, when ``loop_s`` is forced, forced_start_s, forced_time_s,
    forced_peak_speed, forced_accel (accel x c^2)."""
    out, t, groups = [], 0.0, {}
    for m in moves:
        mt = move_time(m.get("distance"), m.get("vmax"), m.get("accel"), m.get("time"))
        g = m.get("group")
        if g is not None and g in groups:
            start = groups[g]["start"]
            groups[g]["end"] = max(groups[g]["end"], start + mt["time_s"])
            t = max(t, groups[g]["end"])
        else:
            start = t
            t = start + mt["time_s"]
            if g is not None:
                groups[g] = {"start": start, "end": t}
        out.append({"name": m.get("name", "move%d" % len(out)), "start_s": start, "time_s": mt["time_s"],
                    "peak_speed": mt["peak_speed"], "distance": mt["distance"], "accel": mt["accel"], "group": g,
                    "dwell": bool(m.get("dwell"))})
    plausible = t
    rep = {"plausible_s": plausible, "moves": out, "loop_s": loop_s, "compression": None, "ok": True,
           "frames": frames_for(loop_s if loop_s else plausible, fps), "fps": fps,
           "verdict": "plausible duration %.2f s (%d frames @%g fps)" % (plausible, frames_for(plausible, fps), fps)}
    if loop_s:
        c = plausible / loop_s
        rep["compression"] = c
        for m in out:
            m["forced_start_s"] = m["start_s"] / c
            m["forced_time_s"] = m["time_s"] / c
            m["forced_peak_speed"] = m["peak_speed"] * c
            m["forced_accel"] = m["accel"] * c * c if m["accel"] else None
        rep["ok"] = c <= max_compression
        if c > max_compression:
            rep["verdict"] = ("COMPRESSED x%.2f: %.2f s of physical motion forced into %.2f s (speeds x%.2f, accelerations x%.2f) - "
                              "say 'time-lapse', lengthen the loop or drop moves" % (c, plausible, loop_s, c, c * c))
        elif c < 0.85:
            rep["verdict"] = "OK, slack %.2f s of %.2f s: add holds/dwell or slow the moves (x%.2f)" % (loop_s - plausible, loop_s, c)
        else:
            rep["verdict"] = "OK x%.2f (%.2f s physical in %.2f s)" % (c, plausible, loop_s)
    return rep


DEMO = [{"name": "drive", "distance": 9.0, "vmax": 2.0, "accel": 0.8}, {"name": "lift", "distance": 4.0, "vmax": 0.7, "accel": 0.5},
        {"name": "reach", "time": 3.0}, {"name": "pick", "time": 1.0, "dwell": True}]


def main():
    import _oa_lib
    a = _oa_lib.io.parse_args({"--demo": False, "--spec": "", "--loop": {"type": float, "default": None}, "--fps": 24,
                               "--max-compression": 1.15})
    moves = DEMO if a.demo or not a.spec else json.loads(Path(a.spec).read_text())
    loop_s = a.loop if a.loop else (10.0 if a.demo else None)
    rep = plan_cycle(moves, loop_s, a.fps, a.max_compression)
    _oa_lib.io.result(ok=True, plan_ok=rep.pop("ok"), **rep)


if __name__ == "__main__":
    main()
