"""Regression (pilot FINDINGS #1): every skill's helper module must have a unique name so several
skills can be imported in ONE Blender process without silently shadowing each other."""
import importlib, sys
from pathlib import Path

SKILLS = Path(__file__).resolve().parents[2] / ".pi" / "skills"
libs = {}
for d, sd in [(d, d / "scripts") for d in sorted(SKILLS.iterdir())] + [(SKILLS / "blender", SKILLS / "blender" / "scripts" / "common")]:
    if not sd.is_dir():
        continue
    assert not (sd / "_lib.py").exists(), f"{d.name}: generic _lib.py name collides across skills; rename to _<skill>_lib.py"
    for f in sd.glob("_*_lib.py"):
        assert f.stem not in libs, f"duplicate helper module name {f.stem}: {libs.get(f.stem)} and {d.name}"
        libs[f.stem] = d.name
        sys.path.insert(0, str(sd))
mods = {name: importlib.import_module(name) for name in libs}
for name, m in mods.items():
    assert libs[name] in Path(m.__file__).parts, f"{name} resolved to wrong skill: {m.__file__}"
assert len(mods) >= 13, sorted(mods)
print(f"OK {len(mods)} helper modules import side by side: {sorted(mods)}")
