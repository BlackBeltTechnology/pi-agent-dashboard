# Spike: Sculta → pi-blender (WASM) → render

Date 2026-12-21. Host: macOS arm64, Node 24.15, native Blender 5.3.0, cargo 1.100.

## Pipeline proven

```mermaid
flowchart LR
  S[sculta-3d eval<br/>npx, 30 ms] -->|flange.glb| W[pi-blender WASM<br/>import + bpy staging]
  W -->|staged.glb<br/>cameras+lights| J[Jolteon render<br/>fast 0.07 s / pt 1.3 s]
  W -->|staged.glb| B[native Blender<br/>Cycles CPU 3.5 s]
  W -.->|.blend 32-bit ✗| B
```

| Step | Result | Time |
|---|---|---|
| `npx sculta-3d@0.4.7 eval --scene --out flange.glb --render preview.png` | OK, 2 parts, materials kept | 1.6 s cold npx (eval 30 ms) |
| `pi-blender ensure` | 63 MB download, 178 MB cache | 4.9 s |
| WASM `blender_import flange.glb` | OK, materials `brushed_steel`, `copper` kept | 35 ms (+1.6 s boot) |
| WASM bpy: ground, camera, sun, world | OK | 9 ms |
| WASM `scene.render.engine = 'CYCLES'` | **FAIL**: enum only `BLENDER_EEVEE`, `BLENDER_WORKBENCH` | — |
| WASM `blender_export .blend` → native Blender 5.3.0 `-b x.blend` | **FAIL**: `Invalid struct size in SDNA file` (header `BLENDER_v503`, `_` = 32-bit pointers) | — |
| WASM `export_scene.gltf(export_cameras, export_lights)` → native import + Cycles CPU 64 spp 960×640 | OK | 3.5 s |
| Jolteon `render flange.glb --mode fast` (raw Sculta GLB, auto camera, studio env) | OK, good preview | 0.07 s |
| Jolteon `render staged.glb --mode pt --spp 64` | OK, honours glTF camera; **overexposed** (blown 97 %) | 1.3 s |
| Jolteon same with `--ev -10` | correct exposure | 1.3 s |
| Jolteon `render x.blend` (WASM .blend) | FAIL: shells to native Blender → same SDNA error | — |

## Findings

1. **The hand-off format must be GLB, not `.blend`.** A WASM `.blend` only round-trips back into WASM.
2. **Cycles is not in the WASM build.** The engine is chosen by the render backend, not stored in the scene.
3. **Lighting units mismatch.** Blender's glTF exporter writes sun strength in physical units (W/m² → lux), and Jolteon reads that ~10 EV too bright. Fix candidates: exporter `export_import_convert_lighting_mode='COMPAT'|'RAW'`, or normalise lights in the bridge, or let Jolteon own the lighting (`--env` preset, no glTF lights).
4. **Jolteon** (MIT) has no npm package or GitHub release binaries. The npm name `jolteon` belongs to an unrelated 2022 package. Options: cargo build at provision time (14 s here, needs rustup), or build `jolteon-wasm` (479 KB, zero imports) ourselves and pin a sha512 like blender-wasm.
5. **Sculta** (GPL-3.0-or-later): npm `sculta-3d` 0.4.7 (WASM, Node ≥ 18, no JSPI) plus GitHub release native binaries (macOS/Linux, sha256). Fetch on demand, never bundle; the package stays MIT. Its built-in `.blend` export needs native Blender, so don't use it. Use GLB → WASM instead.
6. The Sculta preview PNG (4-view, ms) and Jolteon `fast` are both viable "preview" renders. Jolteon `pt` or native Cycles is for the final render.

## Artifacts
`flange.glb`, `flange_preview.png` (Sculta), `flange_staged.{blend,glb}` (WASM), `blender_cycles.png`, `jolteon_fast_raw.png`, `jolteon_pt_ev-10.png`, `drive-blender.mjs`, `drive2.mjs`.

## Calibration (light units) — added during planning

WASM `export_scene.gltf(export_cameras=True, export_lights=True, export_import_convert_lighting_mode=M)` of a scene with a 3.5 W/m² sun, then `jolteon render --mode pt --spp 32 --env studio_soft`:

| Mode | glTF `intensity` | Jolteon p50 | blown |
|---|---|---|---|
| `SPEC` (default) | 2390.5 | 1.00 | 97.5 % |
| `COMPAT` | 3.5 | 0.78 | 0.0 % |
| `RAW` | 3.5 | 0.78 | 0.0 % |
| no lights | — | 0.81 | 0.0 % (Jolteon auto key + rim area lights) |

## Upstream facts checked during planning

- `sculta-macos-aarch64.tar.gz` (v0.4.7) members: `sculta`, `sculta-mcp` at archive root (gzip tar). Release assets: macos aarch64/x86_64, linux aarch64/x86_64 musl; no Windows.
- `sculta-mcp` 0.4.7 `tools/list`: `eval{code,out,part,scene,size,strict,view}`, `inspect{lint,part,topic}`, `tx{action,tag}`, `export{part,path,paths,scene,size,view}`.
- `sculta-mcp` writes files only at `crates/sculta-mcp/src/main.rs:302,343` (eval `out` / export paths); `--root` / `SCULTA_MCP_ROOT` confinement resolves symlinks (`crates/sculta-core/src/fs_roots.rs`).
- npm `sculta-3d@0.4.7`: `dist.integrity sha512-oeWFnEh7…lJ0lOg==`, unpacked 2.0 MB, `bin/sculta-mcp.mjs` imports `../lib/index.mjs` + `./blend-bridge.mjs`, supports `--root`.
- Sculta CLI strict approximate boolean → exit 3, no output (upstream README).
- Jolteon `211fdc4` (2026-12-11), MIT; npm name `jolteon` is an unrelated package.
