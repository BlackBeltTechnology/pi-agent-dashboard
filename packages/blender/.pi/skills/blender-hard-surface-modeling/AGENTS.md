# DOX — packages/blender/.pi/skills/blender-hard-surface-modeling

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `SKILL.md` | Agent instructions: mm-spec parts, assemblies, booleans, kitbash, racks, audit, LODs. Calls only `blender_craft` / `pi-blender craft`. Description ≤ 400 chars, no `: `. See change: port-blender-craft-skills. |
| `manifest.json` | Script allowlist, typed flags, backends, needs, closure. Checked by `src/__tests__/craft-package-content.test.ts` (flags, reachable capabilities, imports). See change: port-blender-craft-skills. |
| `scripts/` | Standalone bpy scripts; `_*.py` = helpers. Failures only via `io.fail` / `io.gate`; outputs via `io.out_dir()` / typed flags. See change: port-blender-craft-skills. |
| `references/` | Craft knowledge loaded on demand. See change: port-blender-craft-skills. |
