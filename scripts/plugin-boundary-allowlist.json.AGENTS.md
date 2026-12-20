# plugin-boundary-allowlist.json — index

Ratcheting baseline for `check-plugin-boundary.mjs`: `{ "rows": [...] }`, one row per `(from, to)` known core/plugin edge. Row fields: `from`, `to` (plugin dir under `packages/`), `kind` (`prod|test|pkg|css|host`), `reason`, `disposition`, `removedBy` (task id in `openspec/changes/decouple-plugins-from-core/tasks.md`).
- Seed: 76 rows = prod 11 / test 34 / pkg 6 / css 25.
- Dispositions: `invert`, `generate`, `swap-to-fixture`, `move-to-plugin`, `drop-dep`, `integration-keep` (permanent: core integration tests + setup files + their devDependency), `unassigned` (no task removes it yet).
- `integration-keep` rows: `server/src/__tests__/mcp-manifest-completeness.test.ts`, `host-gate-inject.test.ts`, `server/package.json` → `mcp-server-plugin`.
- Rows only shrink: a fix PR deletes the rows it removes (STALE fails otherwise). Edit via `--write-baseline`, never by hand-adding a row without a reason.
- Do not list manifest-derived exemptions here (generated registry, bundled client deps, fixture plugins in tests).

See change: decouple-plugins-from-core.

Phase 3A: AgentToolRenderer prod + test rows removed (renderer moved into the plugin); one `integration-keep` test row added for the vitest setup file `packages/client/src/test-support/subagents-reducer-slice.ts` → subagents-plugin. See change: decouple-plugins-from-core (tasks 4.3, 4.4).

Removed `custom-event-groups.ts` `^pi-flows-help$` row (the flows group is declared in the flows manifest `eventGroups`). See change: externalize-flows-and-subagents.

externalize-flows-and-subagents (task 5.6): the 5 `integration-keep` rows targeting flows/subagents are deleted; the moved flows→automation finalize test adds one `integration-keep` row (21 rows: prod 0 / test 20 / pkg 1; the removal tree drops the flows-owned row → 20). No row targets either externalized plugin (X6, `check-plugin-boundary.test.mjs`).

enforce-plugin-boundary-in-ci: edge-row `disposition` now `integration-keep` | `fix` only (gate validates; integration-keep only on test edges + devDependencies pkg edges). New `pluginLiteralRows` list `{file, literal, count, reason, disposition: keep|fix}` keyed `(file, literal)`: seeded 265 rows / 76 files / 343 occurrences, all `fix` (debt; `--strict` on develop + nightly is red until paid down). Debt only shrinks on PRs (`--debt-base`): never add a `fix` row or raise a `fix` count; a reasoned `keep` row is the reviewed escape. See change: enforce-plugin-boundary-in-ci.

P3: `integration-keep` test row `packages/extension/src/__tests__/model-resolve-roles-plugin.test.ts → roles-plugin` (A2-A4 against the real roles bridge provider). See change: extract-roles-from-core.

P7: `integration-keep` test rows `extension/src/__tests__/role-tools-plugin-only.test.ts` (A26), `welcome/src/__tests__/role-presets.test.ts` + `welcome/src/sdk/__tests__/protocol.test.ts` (`applyRolePreset` validated by the roles plugin handler) → roles-plugin. See change: extract-roles-from-core (P7).

P8 (task 8.1): `roleVocabRows` = EXACTLY the four D6 role-vocabulary keeps — `shared/src/home-bridge.ts` `roles` (Home status field), `shared/src/rest-api.ts` `unresolved-role` (`PI_MIRROR_SKIP_UNRESOLVED_ALIAS`, persisted `PiMirrorSkip`), `shared/src/route-tiers.ts` `/api/roles` + `/api/roles/used-by` (public read-only tier rows). Never widen: fix the core literal instead. See change: extract-roles-from-core (D6).
