# FORK.md — index

Pull-only condensed map. Source: packages/context-manager/src/blackhole/FORK.md. See change: context-manager-blackhole-fork. See change: adopt-pi-blackhole-0-6.

## Upstream

- `pi-blackhole` v0.6.0, tag `v0.6.0`, commit `daea673c`. First import v0.5.20. Source = git tag (tarball has no tests).
- Layout: `src/blackhole/<upstream path>`; `tests/<x>` → `__tests__/<x>`.
- devDependency `pi-blackhole@0.6.0` for compatibility tests only.
- Next re-base: v0.6.1 (GitHub only).
- Delta table: 64 upstream paths, one disposition each (`adopted` / `adapted (<why>)` / `n/a (<reason>)`). List `__tests__/upstream-delta.ts`.
- Re-base procedure: normalize both tags, `git merge-file` per kept file, hand-merge fork-modified files, re-stamp headers.

## Headers

- Forked: `// Forked from pi-blackhole v0.6.0 <path> (MIT, © 2026 k0valik).`
- Vendored pi: `// Copied from @earendil-works/pi-coding-agent <version> <dist path> (MIT).`
- Fork-added: `// Part of the pi-blackhole fork; not upstream code.`
- Asserted by `__tests__/provenance.test.ts`.

## Pi version

- Installed + floor: pi 1.11.0. Vendored copies taken from 1.8.0, byte-identical in 1.11.0. Design text said 1.7.0. See change: update-pi-core-1-11-adopt-apis.

## Dropped

- `pi-base/**` (8447 LOC), `changelog/**` (645), `om/status-bar.ts` (415), `om/inline-compaction.ts` (1166), `core/settings.ts` (10).
- `hasTrailingUnpairedToolCall` moved to `om/unpaired.ts`.
- `core/unified-config.ts` writers removed. Fork never writes config.
- Kept ~32.2k LOC.

## Key modifications

- `bind.ts` (new): shim `pi`, `publish()`, per-session routing.
- `om/compaction-trigger.ts`: boundary consumer (`turn_end`, `agent_before_settle`). Draft `details["context-manager.boundary"] = true`.
- `hooks/before-compact.ts`: `buildCompactionResult` extracted. `session_before_compact` thin wrapper.
- `hooks/boundary-compactions.ts` (new): `onBoundaryCompactions`, `BOUNDARY_MARKER`.
- `commands/*`: `/context compact|memory|recall|export`. Flag `--context-export`.
- `core/regex-budget.ts` (new): model regex over 75 ms or 512 characters → literal search + note. Upstream issue #232.
- `core/context-window.ts`: unchanged, coupled to chassis `context` consumers.
- `om/provider-streams-key.ts` (new): `PROVIDER_STREAMS_KEY`.

## pi-vendor

- `prepare-compaction.ts`, `file-ops.ts`, `compaction-settings.ts` from pi 1.8.0 `dist/`.
- Drift guard: `preparation-parity.contract.test.ts`, every pi bump.
- Re-vendor: copy logic, update headers + `NOTICE` version, rerun parity test.

## Tests

- 160 of 167 upstream tests ported. 7 not ported (dropped modules / upstream-only manifests).
- Rewritten for chassis: `blackhole-command`, `index-factory`, `memory-command`, `compaction-trigger`, `auto-compact-permutations`, `compact-failed`.
- New: `*.contract.test.ts` (real `AgentSession`, faux provider), `boundary-*.test.ts`, `boundary.perf.budget.test.ts`, `recall-fork.test.ts`, `observer-system-prompt.contract.test.ts`, `recall-latency.perf.budget.test.ts`.
