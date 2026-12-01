## 1. Preconditions

- [ ] 1.1 Confirm `add-ticket-common-format` (format core exported from `@blackbelt-technology/pi-dashboard-ticket-cycle`) and `ticket-handler-cli` (`tix show --json --root`, `tix --version --json`, `cli-schemas/show@1`) are implemented on develop; record their versions in the package `dependencies`. Record whether `workflow.labels` made it into `config@1` (design D5). Verify: the format core and `cli-schemas/show@1.json` import; `tix --version --json` succeeds.
- [ ] 1.2 Planning gate (owner: change author, before implementation starts): approved mockups exist in `openspec/changes/add-ticket-boardui/mockups/` from the `frontend-mockup-loop` run, on dry-run or generated judo-ng-like data (design D13). Verify: every screen in spec `ticket-board-ui` has a mockup; `validate_mockup` gates pass in dark and light.

## 2. Package skeleton and release

- [ ] 2.1 Create `packages/ticket-boardui-plugin` as `@blackbelt-technology/pi-dashboard-ticket-boardui-plugin`, modelled on `packages/demo-plugin/package.json`: manifest id `ticket-boardui`, `client`, `server`, `projectTypes: [{type: "tix-tickets", markers: ["tickets"]}]`, `requires.binaries: ["tix"]`, claims `sidebar-folder-section` (predicate `folderHasProjectType("tix-tickets")`) and `shell-overlay-route` `/folder/:encodedCwd/tickets/*?` (`depth` 2, `parentPath` `/folder/:encodedCwd`, `presentation` `content`). Verify: manifest passes `manifest-validator.ts`; the plugin appears in the core client bundle (design D12).
- [ ] 2.2 Release wiring: add the package to `packages/server/package.json` `piDashboard.bundledPlugins` and as a `packages/client/package.json` dependency (design D12), to `.github/workflows/publish.yml` `PACKAGES`, `files` with `!**/AGENTS.md`, `license`, README, `AGENTS.md` rows; set up the npm trusted publisher for the first publish. Verify: `bundled-plugins-complete.test.ts`, `scripts/check-plugin-boundary.mjs`, `publish-allowlist-complete.test.ts` and `publish-tarball-hygiene.test.ts` pass; an Electron build contains the plugin.

## 3. Server

- [ ] 3.1 Route registration under `/api/plugins/ticket-boardui/` with `ctx.networkGuard` and `admitRouteCwdParam` on every route, `GET` only (design D1, D11).
- [ ] 3.2 `GET /summary`: `tickets/config.yaml` check, `openCount` only from an existing index, never builds one (design D7).
- [ ] 3.3 Per-folder index in a worker thread (one build/re-scan server-wide at a time) with the format core over `ticket.md`, `relations.md`, `comments.md` frontmatter and `config.yaml`; `lstat`/realpath containment; plain-text diagnostics; `configError` on an unparsable config; `formatTooNew` for an unknown schema version (design D2, D3, D5, D11).
- [ ] 3.4 `GET /board`: workflow incl. optional `labels`, default payload (open + done within 14 UTC days), `closed=1`, `keys=`, diagnostics, `not_a_ticket_repo` 404 (design D4).
- [ ] 3.5 `tix` runner: absolute path via `whichSync` then `whichViaLoginShell`, cached; refuse a path inside the opened folder; `spawn` + `buildSafeArgv`, `detached` on POSIX; home as working directory, stripped `TIX_*` environment, Windows metacharacter refusal for `cwd`, own 10 s timer with `killProcess` tree kill, byte-counted 16 MiB cap, 4 concurrent / 16 queued / 503 `busy`, cached `tix --version --json` (design D11).
- [ ] 3.6 `GET /ticket`: key pattern check, `tix show <key> --json --root <cwd>`, `show@1` validation → `schemaValid`, error pass-through, typed `detailError` fallback (design D2, D10).
- [ ] 3.7 Watcher: recursive `fs.watch`, 250 ms debounce, dirty-key re-parse, `config.yaml` or >200-key full rebuild (`keys: "*"`), 3-folder watch cap, ignore `.lock`/temp files, one `ticket_board_changed` per window; 5-minute backstop re-scan while in use, 60 s and `liveUpdates: false` when the watch is down; idle eviction closes the watcher; close all on `ctx.onShutdown` (design D3).
- [ ] 3.8 `GET /header`: branch, uncommitted keys via `git --no-optional-locks status --porcelain -- tickets/`, `liveUpdates`, `hostPerson` in `tix` person order (design D9), newer-on-`origin/HEAD` flag from local refs, omitted when unresolvable; no fetch (design D8).

## 4. Client

- [ ] 4.1 Sidebar entry rendering nothing until `/summary` confirms `isTicketRepo`, count when present; folder-menu "Open ticket board" item via `useFolderMenuItem`; lazy route chunk mounting `<EmbeddedApp projectScope={{type: "tix-tickets"}}>` with the board-style top bar; "No tickets in this folder", `configError` and `formatTooNew` states (design D2, D5, D7).
- [ ] 4.2 Columns from the workflow with `labels` fallback, 14-day UTC done window, single "Show closed" toggle requesting `closed=1` (design D4, D5).
- [ ] 4.3 Cards (assignee name, parent key, relation count, module chips, comment count), `rank` ordering, virtualized columns, tokens mapped 1:1 from the approved mockups (design D6).
- [ ] 4.4 Filter bar with URL query state and "Mine" filtering on `hostPerson` from `/header` (design D9).
- [ ] 4.5 Detail panel: render recognised `show@1` sections, card-field fallback, `ui:markdown-content` for description and comments, escaped text elsewhere, http(s)-only links, copyable `gs://`/repo references, OpenSpec-board links, "Commands" block with the state-name guard and copy buttons, `detailError` hints, `tix` version (design D1, D2, D11).
- [ ] 4.6 Top-bar header with 60 s refresh, live refetch via `/board?keys=` on `ticket_board_changed` (`keys: "*"` → full refetch) through `usePluginMessage`, preserving filter, scroll and panel state; "live updates off" + refresh (design D3, D8).
- [ ] 4.7 Responsive breakpoints (900 / 540 px), keyboard focus, accessible names.

## 5. Documentation and rollout

- [ ] 5.1 README: what the board shows, the read-only contract, the `tix` requirement, the generated-data mockups; `AGENTS.md` per-file rows.
- [ ] 5.2 Cross-repo follow-ups in the PR description: judo-ng `docs/ticket-boardui.md` status and the `workflow.labels` request to `add-ticket-common-format` (dependencies.yaml).

<!-- Test tasks are folded from test-plan.md by plan-proposal step 3 (scenario-design); do not hand-author them here. -->
