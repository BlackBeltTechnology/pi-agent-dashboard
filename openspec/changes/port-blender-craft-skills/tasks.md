# Tasks

## 1. P0 - Shell, `bx`, capability probe

- [x] 1.1 Baseline: `HOME=$(mktemp -d) npx vitest run packages/blender` green; read `src/mcp/tools.ts`, `src/host/jobs.ts`, `src/render/blender-native.ts`, `src/bin/blender.ts`; cite real seams in design.md
- [x] 1.2 Spike: on the pinned WASM runtime stage a multi-file tree at `/in`, `sys.path` import, `runpy` a script with argv, read `BX_RESULT`; record input-cap numbers; resolve design Open Questions with the user
- [ ] 1.3 Tests first (vitest): runner staging, `BX_RESULT` extraction (none/multiple/garbled), error mapping, injection-string case, `backend-unsupported`
- [ ] 1.4 `src/craft/` runner + bootstrap; `bx` copied and made subprocess/network-free
- [ ] 1.5 Capability probe script + `capabilities.ts` matrix
- [ ] 1.6 `pi-blender craft` verb + `blender_craft` MCP tool; `scripts/build.mjs` ships `.py`
- [ ] 1.7 Parity table (source test file -> kept / WASM-gated / excluded + reason) below
- [ ] 1.8 Package-size budget test

## 2. P1 - Hard-surface
- [ ] 2.1 Copy scripts/assets/references; adapt for WASM (no subprocess, no Subsurf); spec-invalid reporting
- [ ] 2.2 Skill dir + SKILL.md rewrite (no `bx`/`blender -b` refs; Sculta routing note)
- [ ] 2.3 Tests: native + `BLENDER_WASM_E2E` subset

## 3. P2 - Object animation, materials
- [ ] 3.1 object-animation port + tests
- [ ] 3.2 materials-texturing port; bake marked `native`; tests

## 4. P3 - Camera, lighting-render, reference-modeling
- [ ] 4.1 camera-cinematography; contact sheets via TS or `native`
- [ ] 4.2 lighting-render; stills via existing `render` tool; Cycles-only features `native`
- [ ] 4.3 reference-modeling; IoU `native` until a TS image path is justified
- [ ] 4.4 Skills + tests

## 5. P4 - Human, character animation
- [ ] 5.1 human-character (MPFB paths `native`)
- [ ] 5.2 character-animation (retarget, foot lock, cycles, QA)
- [ ] 5.3 Skills + tests

## 6. Docs, registration, release
- [ ] 6.1 `blender` skill routing table; README; DOX rows; knip entry; NOTICE carry-over
- [ ] 6.2 Docs prose via DocScribe; CHANGELOG
- [ ] 6.3 Full verification: `npm test`, quality ratchet, E2E on pinned runtime, no `bx` / `blender -b` references in any SKILL.md

## Parity table (source `collection/skills/*/tests/test_*.py` -> disposition)
<!-- filled in 1.7 -->
