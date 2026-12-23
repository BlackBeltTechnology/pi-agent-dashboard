# Tasks

## 1. Contribution API

Blocked by: none

- [ ] 1.1 Write failing tests for `useFactLine` and `FactLineHost` (seam: `useFactLine` with `FactLineHost`): valid line, missing parts, unknown state, third action, unmount, same plugin on two surfaces, stamped identity, one throwing plugin, no host. Implement both. Verify: tests pass.
- [ ] 1.2 Compare lines by content in the host store. Verify: a render-count test shows no extra host render for an equal line.
- [ ] 1.3 Export the hook and types, raise the host API to 3.4.0 and update the snapshot. Verify: the surface snapshot test passes and an older host refuses a plugin that needs 3.4.0.

## 2. Tools line

Blocked by: 1

- [ ] 2.1 Collect folder and worktree lines behind Tools, with summaries, a count when healthy, "+N" when they do not fit, and More. Verify: SessionList tests cover errors first, all healthy, none, and hidden plugins.
- [ ] 2.2 Render remaining markup below the line. Verify: a test plugin with a `SlotPill` still shows and works.
- [ ] 2.3 Check fit, keyboard order and touch size. Verify: Playwright at 280, 340 and 375 px.

## 3. Session lines

Blocked by: 1

- [ ] 3.1 Collect flow and badge lines on rows, on the selected row, and in the composer's Status group. Verify: SessionList and composer tests cover one line per surface, follow-up text, actions, and no empty panel or label.

## 4. Folder tools move to lines

Blocked by: 2

- [ ] 4.1 Knowledge base: all states, resolve and reindex. Verify: its unit tests cover each state word; `kb-folder-slot.spec.ts` is updated and passes.
- [ ] 4.2 MCP: counts, off, parse error, loading, not tracked, retries. Verify: its unit tests and `mcp-client-folder-mobile.spec.ts` pass.
- [ ] 4.3 Code graph: all row states and their action. Verify: its unit tests pass.
- [ ] 4.4 Automations and goals. Verify: their unit tests cover zero, some and invalid entries.
- [ ] 4.5 Harness memory, team, agent teams' Start team, skill atlas and demo. Verify: each plugin's unit tests pass and each entry opens what it opened before.

## 5. Session plugins move to lines

Blocked by: 3

- [ ] 5.1 Flows: running, waiting, mixed, finished, Abort, Ask session. Verify: unit tests check the exact messages; the flow Playwright specs pass.
- [ ] 5.2 Goals, team role, automation run and browser relay, keeping their gates. Verify: unit tests cover the relay with no row mounted, after a reconnect, and after a failed refresh.

## 6. Plugin author docs and texts

Blocked by: 4, 5

- [ ] 6.1 Update `slot-taxonomy.md`, `plugin-context-api.md` and `host-design.md` in the plugin scaffold skill, and `ui-contract.md`. Verify: the skill's example compiles against the new API.
- [ ] 6.2 Add plugin strings in every shipped language. Verify: `node scripts/i18n-lint.mjs --strict` and `node scripts/i18n-parity.mjs` pass.
- [ ] 6.3 Delegate to DocScribe: promote D1 and D2 into `docs/architecture.md`, and add a migration note next to `docs/migration/slot-pill-actions-to-folder-menu.md`. Verify: both exist and name the version.

## 7. User documentation

Blocked by: 4, 5

- [ ] 7.1 Rewrite `packages/docs-site/src/content/docs/flows-subagents/folder-tiles.mdx` for the Tools line, keeping its address. Verify: `pnpm --filter ./packages/docs-site build` passes.
- [ ] 7.2 Update `openspec-packages/knowledge-base.mdx` for the stale state and its actions. Verify: docs build passes.
- [ ] 7.3 Update `sessions/folders.mdx`. Verify: docs build passes.
- [ ] 7.4 Update the feature catalog: the bullet in `docs/user-features.md` through DocScribe and its map entry. Verify: `check-inventory` passes.
- [ ] 7.5 Re-record the affected screens with `capture`. Verify: `check-frames` passes.

## 8. Integration checks

Blocked by: 4, 5

- [ ] 8.1 Compare the running dashboard with the accepted mock, all bundled plugins on: the selected row is at most 260 px tall and a folder's first session starts at most 150 px below its name at 340 px. Verify: a Playwright spec asserts both.
- [ ] 8.2 Load an external plugin built against 3.3.0. Verify: the plugin-lane Playwright specs pass and its tile still works.
- [ ] 8.3 Run the full unit suite and the plugin Playwright specs. Verify: both logs show no failure.
