# @blackbelt-technology/pi-dashboard-skap

Pi skill for code-first 3D game assets with [skap](https://github.com/prometheion/skap) (Apache-2.0).
The agent writes a plain three.js file (`*.asset.js`), renders it to PNG views, checks triangle/material
budgets, and exports GLB (clips, skins, LODs), STL (printable, manifold-3d) or a three.js module.

```bash
pi install npm:@blackbelt-technology/pi-dashboard-skap
```

Needs Node >= 20, git and network on first use (`scripts/setup_skap.sh` installs skap into `~/.cache/pi-skap`
plus headless Chromium). Triggers: "make a low-poly game asset", "*.asset.js", "GLB with LODs and clips",
"printable STL part". Pairs with `@blackbelt-technology/pi-dashboard-blender` (GLB in, FBX/OBJ/STL/.blend out).
