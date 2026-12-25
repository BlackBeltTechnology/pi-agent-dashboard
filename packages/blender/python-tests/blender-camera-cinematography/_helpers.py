"""Test helpers: path setup, scene builders, CLI runner."""
import json
import subprocess
import tempfile
import sys
from pathlib import Path

SKILL = (Path(__file__).resolve().parents[2] / ".pi" / "skills" / Path(__file__).resolve().parent.name)
SCRIPTS = SKILL / "scripts"
TMP = Path(tempfile.mkdtemp(prefix="bx_cam_"))
sys.path.insert(0, str(SCRIPTS))
sys.path.insert(0, str(SKILL.parent / "blender" / "scripts"))

import bpy  # noqa: E402

from bx import scene as bxscene  # noqa: E402


def fresh(res=(640, 360)):
    sc = bxscene.reset_scene()
    sc.render.resolution_x, sc.render.resolution_y = res
    for m in list(sc.timeline_markers):      # bx.reset_scene leaves timeline markers behind
        sc.timeline_markers.remove(m)
    return sc


def add_box(name, size, loc, color=(0.8, 0.3, 0.2)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = size
    mat = bpy.data.materials.new(name + "_m")
    mat.diffuse_color = (*color, 1.0)
    o.data.materials.append(mat)
    bpy.context.view_layer.update()
    return o


def add_floor(size=30.0):
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 0, 0))
    o = bpy.context.object
    o.name = "Floor"
    return o


def run_cli(script, *args, expect=0):
    """Run a skill script in a fresh headless Blender; returns (BX_RESULT dict or None, returncode, log)."""
    cmd = [bpy.app.binary_path, "-b", "--factory-startup", "--python-exit-code", "1",
           "--python", str(SCRIPTS / script), "--", *map(str, args)]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    res = None
    for line in p.stdout.splitlines():
        if line.startswith("BX_RESULT "):
            res = json.loads(line[len("BX_RESULT "):])
    assert p.returncode == expect, "%s exited %d (expected %d)\n%s" % (script, p.returncode, expect, (p.stdout + p.stderr)[-1500:])
    return res, p.returncode, p.stdout
