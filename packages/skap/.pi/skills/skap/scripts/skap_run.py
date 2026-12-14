#!/usr/bin/env python3
"""Run a skap CLI command and return one JSON line (plain python3, not bpy).

  python3 skap_run.py check  chair.asset.js [--max-tris 8000]
  python3 skap_run.py render chair.asset.js --views front,right,top,iso
  python3 skap_run.py export chair.asset.js --format glb|stl|module|obj
  python3 skap_run.py <any skap subcommand and flags>

Prints SKAP_RESULT {"ok","status","cmd","paths":[...],"tris","lines":[last output lines],"error"}.
ok = exit 0 AND (for check) status != broken AND (for export stl of a 'part') not "not watertight".
Locates skap via $SKAP_BIN, `skap` on PATH, or ~/.cache/pi-skap/bin/skap.js (run setup_skap.sh first).
Runs with cwd = the asset's folder so .skap/renders and exports/ land beside the asset.
"""
import json, os, re, shutil, subprocess, sys
from pathlib import Path


def find_skap():
    if os.environ.get("SKAP_BIN"):
        return ["node", os.environ["SKAP_BIN"]]
    if shutil.which("skap"):
        return ["skap"]
    p = Path.home() / ".cache" / "pi-skap" / "bin" / "skap.js"
    return ["node", str(p)] if p.exists() else None


def main(argv):
    max_tris = None
    if "--max-tris" in argv:
        i = argv.index("--max-tris"); max_tris = int(argv[i + 1]); del argv[i:i + 2]
    res = {"ok": False, "status": None, "cmd": argv[:1], "paths": [], "tris": None, "lines": [], "error": None}
    skap = find_skap()
    if not skap:
        res["error"] = "skap not installed: run scripts/setup_skap.sh"
    elif not argv:
        res["error"] = "no subcommand"
    else:
        asset = next((a for a in argv[1:] if a.endswith(".asset.js")), None)
        cwd = None
        if asset:
            ap = Path(asset).resolve(); cwd = str(ap.parent)
            argv = [str(ap) if a == asset else a for a in argv]
        p = subprocess.run(skap + argv, capture_output=True, text=True, timeout=int(os.environ.get("SKAP_CLI_TIMEOUT", "300")), cwd=cwd)
        out = (p.stdout + p.stderr).strip()
        res["lines"] = [l for l in out.splitlines() if "THREE." not in l][-12:]
        m = re.search(r"^status: (ok|warn|broken)", out, re.M)
        res["status"] = m.group(1) if m else None
        t = re.search(r"([\d,]+) tris", out)
        res["tris"] = int(t.group(1).replace(",", "")) if t else None
        res["paths"] = re.findall(r"(\S+\.(?:png|glb|stl|obj|mp4|js|json))\b", out)
        err = None
        if p.returncode != 0:
            err = out[-600:]
        elif res["status"] == "broken":
            err = "asset status broken"
        elif argv[0] == "export" and re.search(r"not watertight|open edges", out, re.I):
            err = "export not watertight"
        elif max_tris is not None and res["tris"] is not None and res["tris"] > max_tris:
            err = "tris %d > max %d" % (res["tris"], max_tris)
        res["error"] = err
        res["ok"] = err is None
    print("SKAP_RESULT " + json.dumps(res))
    return 0 if res["ok"] else 1


sys.exit(main(sys.argv[1:]))
