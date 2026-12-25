# DOX — packages/skap

Files in this directory. One row per source file.
Skill-only package `@blackbelt-technology/pi-dashboard-skap` (public, MIT). Registers the `skap` skill. skap CLI is cloned at use time, not vendored. GLB hand-off to `packages/blender`.

| File | Purpose |
|------|---------|
| `NOTICE` | MIT notice + Apache-2.0 attribution for copied skap guide/examples. |
| `README.md` | Public npm readme. Install + triggers. |
| `package.json` | Public: `pi.skills=[".pi/skills/skap"]`, `publishConfig.access=public`, MIT, `files[]` (.pi/skills/ README NOTICE). No runtime deps; dev: vitest, shared. |
| `vitest.config.ts` | Test project: node env, forks, 30 s timeout, isolated HOME check. `src/__tests__/skap-run.test.ts` runs the wrapper against a fake CLI. |
| `.pi/skills/skap/SKILL.md` | The skill. Setup, render/check/export loop, 8-step procedure, Blender-WASM + native hand-off, pitfalls. |
| `.pi/skills/skap/assets/*.asset.js` | starter crate, chair, printable bracket. Copied from skap (Apache-2.0). |
| `.pi/skills/skap/references/skap-agent-guide.md` | skap's own agent guide (header, params, kit rigging, textures, LOD, commands). |
| `.pi/skills/skap/references/skap-LICENSE-Apache-2.0.txt` | Upstream licence. |
| `.pi/skills/skap/scripts/setup_skap.sh` | Clone/install/build skap to `~/.cache/pi-skap` (`SKAP_HOME`); falls back to symlinking a cached chromium_headless_shell revision; prints `SKAP_BIN=`. |
| `.pi/skills/skap/scripts/skap_run.ts` | Wrapper, run with `npx --yes tsx`: runs skap with cwd=real asset dir, prints `SKAP_RESULT` JSON (also on timeout / start failure); gates broken / `--max-tris` / non-watertight export. `SKAP_CLI_TIMEOUT` s (300) → SIGKILL. Export `runSkap(argv)`. Built-ins only. See change: port-skill-scripts-to-typescript. |
| `.pi/skills/skap/scripts/import_glb.py` | bpy script (native Blender): import skap GLB, keep one LOD, print `SKAP_BLENDER_RESULT`. |
