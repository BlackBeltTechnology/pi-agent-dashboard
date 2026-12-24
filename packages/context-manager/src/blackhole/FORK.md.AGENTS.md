# FORK.md — index

Pull-only condensed map. Source: packages/context-manager/src/blackhole/FORK.md. See change: context-manager-blackhole-fork.

## Upstream

- `pi-blackhole` v0.5.20, tag `v0.5.20`, commit `72f1d646`. Source = git tag (tarball has no tests).
- Layout: `src/blackhole/<upstream path>`; `tests/<x>` → `__tests__/<x>`.
- devDependency `pi-blackhole@0.5.20` for compatibility tests only.

## Headers

- Forked: `// Forked from pi-blackhole v0.5.20 <path> (MIT, © 2026 k0valik).`
- Vendored pi: `// Copied from @earendil-works/pi-coding-agent <version> <dist path> (MIT).`
- Fork-added: `// Part of the pi-blackhole fork; not upstream code.`
- Asserted by `__tests__/provenance.test.ts`.

## Pi version

- Installed + floor: pi 1.11.0. Vendored copies taken from 1.8.0, byte-identical in 1.11.0. Design text said 1.7.0. See change: update-pi-core-1-11-adopt-apis.

## Dropped

- `pi-base/**` (8447 LOC), `changelog/**` (645), `om/status-bar.ts` (415), `om/inline-compaction.ts` (1116), `core/settings.ts` (10).
- `hasTrailingUnpairedToolCall` moved to `om/unpaired.ts`.
- `core/unified-config.ts` writers removed. Fork never writes config.
- Kept ~29.9k LOC.

## Key modifications

- `bind.ts` (new): shim `pi`, `publish()`, per-session routing.
- `om/compaction-trigger.ts`: boundary consumer (`turn_end`, `agent_before_settle`). Draft `details["context-manager.boundary"] = true`.
- `hooks/before-compact.ts`: `buildCompactionResult` extracted. `session_before_compact` thin wrapper.
- `hooks/boundary-compactions.ts` (new): `onBoundaryCompactions`, `BOUNDARY_MARKER`.
- `commands/*`: `/context compact|memory|recall|export`. Flag `--context-export`.
- `om/provider-streams-key.ts` (new): `PROVIDER_STREAMS_KEY`.

## pi-vendor

- `prepare-compaction.ts`, `file-ops.ts`, `compaction-settings.ts` from pi 1.8.0 `dist/`.
- Drift guard: `preparation-parity.contract.test.ts`, every pi bump.
- Re-vendor: copy logic, update headers + `NOTICE` version, rerun parity test.

## Tests

- 155 of 162 upstream tests ported. 7 not ported (dropped modules / upstream-only manifests).
- Rewritten for chassis: `blackhole-command`, `index-factory`, `memory-command`, `compaction-trigger`, `auto-compact-permutations`, `compact-failed`.
- New: `*.contract.test.ts` (real `AgentSession`, faux provider), `boundary-*.test.ts`, `boundary.perf.budget.test.ts`.
