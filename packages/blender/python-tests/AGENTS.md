# DOX — packages/blender/python-tests

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `parity.json` | Source collection test file → `kept` / `wasm` / `excluded` + reason. Checked by `craft-package-content.test.ts` (E42). See change: port-blender-craft-skills. |
| `run-wasm.ts` | Runs `wasm-tests.txt` inside the pinned WASM runtime; `--all` tries every file (list refresh). See change: port-blender-craft-skills. |
| `run.sh` | Runs `*/test_*.py` on native Blender (`BLENDER_BIN` or found); `# needs: mpfb` tests skip without MPFB; `--wasm` delegates to `run-wasm.ts`. See change: port-blender-craft-skills. |
| `wasm-tests.txt` | Tests that pass on the WASM runtime. See change: port-blender-craft-skills. |
| `<skill>/` | Tests + `_*.py` kits of that skill; scripts resolved from `.pi/skills/<skill>/scripts`. Not shipped. See change: port-blender-craft-skills. |
