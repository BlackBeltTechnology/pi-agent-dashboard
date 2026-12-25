# DOX — packages/blender/.pi/skills/blender/scripts

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `_craft_boot.py` | Bootstrap of one `blender_craft` call: scene guard, `runpy` of the script, `SystemExit`/exception capture, image packing in `save_pre`, staged-path rewriting in JSON outputs + result, module cleanup, parent watchdog (native). Returns the envelope. See change: port-blender-craft-skills. |
| `bx/` | Shared helpers: `io` (args, `result`, `fail`, `gate`, `report`, `safe_path`, `out_dir`), `scene`, `render`, `compat`, `checks`. See change: port-blender-craft-skills. |
| `common/` | `material_presets.py` + `_mat_lib.py`: used by materials, hard-surface and human scripts. See change: port-blender-craft-skills. |
