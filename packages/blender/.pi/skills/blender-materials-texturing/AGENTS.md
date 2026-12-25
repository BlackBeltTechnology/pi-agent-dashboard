# DOX — packages/blender/.pi/skills/blender-materials-texturing

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `SKILL.md` | Agent instructions: PBR sets, wear, decals, bake, audit; presets live in `blender/scripts/common/`. Calls only `blender_craft` / `pi-blender craft`. Description ≤ 400 chars, no `: `. See change: port-blender-craft-skills. |
| `manifest.json` | Script allowlist, typed flags, backends, needs, closure. Checked by `src/__tests__/craft-package-content.test.ts` (flags, reachable capabilities, imports). See change: port-blender-craft-skills. |
| `scripts/` | Standalone bpy scripts; `_*.py` = helpers. Failures only via `io.fail` / `io.gate`; outputs via `io.out_dir()` / typed flags. See change: port-blender-craft-skills. |
| `references/` | Craft knowledge loaded on demand. See change: port-blender-craft-skills. |
