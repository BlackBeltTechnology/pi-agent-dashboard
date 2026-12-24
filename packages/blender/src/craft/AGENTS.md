# DOX — packages/blender/src/craft

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `cli.ts` | `craftCommand(argv, deps)`: `pi-blender craft <skill> <script> … -- <args>`. `parseCraftArgs`, `craftExit(code)` (1 / 69 / 70). One Supervisor per call, `shutdown()` in `finally`. `--json` failure = `{code, message}`; report to stderr. See change: port-blender-craft-skills. |
| `loader.ts` | Python loader text for both backends: `LOADER_PY` (extract `_craft.zip`, import `_craft_boot`, clean up), `NATIVE_ENTRY_PY`, `CRAFT_ARCHIVE`, `SHARED_SCRIPTS`. Import-free: bundled into the host by `host/jobs.ts`. See change: port-blender-craft-skills. |
| `manifest.ts` | `manifest.json` = allowlist + argument types + capability matrix: `loadManifest`, `resolveScript`, `craftSkills`, `skillsDir`, `checkClosureSize` (4 MiB), `ScriptEntry`, `ARG_TYPES`, `CRAFT_NEEDS`. Every lookup failure → `script-not-found`. See change: port-blender-craft-skills. |
| `native.ts` | Native backend: `runNative` (temp dir `in/` `out/`, spawn, timeout, cancel, output collection), `nativeCraftArgv` (`--disable-autoexec`; no `--factory-startup` only for `mpfb`), `nativeEnv` allowlist, `findNativeBlender` → `backend-unavailable`. See change: port-blender-craft-skills. |
| `prepare.ts` | `prepareArgs`: type each flag by manifest, confine + read inputs, check spec JSON (pointers with `*`, default-deny for path-like strings, refs next to spec then root); `materialise(areas)` → argv, files, dirs. Runs before any backend. See change: port-blender-craft-skills. |
| `runner.ts` | `startCraft(req, deps)`: lookup → capabilities → args → sidecars → wasm (`Supervisor` op `craft`) or native → `readEnvelope` → commit. `wipes(entry, flags)`. Shared by tool + CLI. See change: port-blender-craft-skills. |
| `sidecar.ts` | `<name>.blend.craft.json` `{backend, sha256}`: `withSidecars` on commit, `checkSidecars` on input → `backend-mismatch`. See change: port-blender-craft-skills. |
| `tool.ts` | MCP `blender_craft`: `CRAFT_TOOL_DEF`, `parseCraftRequest`, `startCraftTool`, `isNativeCraft` (native calls skip idle clock, reset flag, JSPI gate). See change: port-blender-craft-skills. |
| `zip.ts` | `writeZip(files)`: minimal stored zip (UTF-8 names, fixed date, no zip64) for the closure. See change: port-blender-craft-skills. |
