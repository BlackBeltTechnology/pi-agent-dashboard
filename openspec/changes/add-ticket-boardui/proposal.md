## Why

Git-native tickets (`tickets/`, format `add-ticket-common-format`, operations `add-ticket-api`, CLI `ticket-handler-cli`) replace Jira for judo-ng: the JNG Jira project is frozen read-only at cutover (judo-ng `import-jira-tickets`). After that, humans have `tix list` in a terminal but no board. The cutover plan requires a board view to ship **before** the freeze (judo-ng spec `jira-cutover`, requirement "Ticket boardUI ships before cutover"), so nobody loses a board.

Nothing in the dashboard reads `tickets/` today. This change adds a **read-only** ticket board as a dashboard plugin, following [`docs/ticket-boardui.md`](../../../docs/ticket-boardui.md) (open questions 2–6 decided; 1 decided except column header names, see design).

## What Changes

- **New plugin package** `packages/ticket-boardui-plugin` → `@blackbelt-technology/pi-dashboard-ticket-boardui-plugin` (naming rule 1, `openspec/specs/package-naming-convention/spec.md`). Client and server entry; as a `packages/` plugin its client is part of the core bundle and it ships with a dashboard release, enabled by default and inert in folders without tickets.
- **Read-only by contract.** The board never changes a ticket: no drag and drop, no write routes, no write operation of the ticket API is ever called. Tickets are drafted with `tix new` by the person raising the issue; every later change (move, claim, note, ordering via `rank`, field edits) is a `tix` command in a terminal. The detail panel shows those commands with copy buttons.
- **Opt-in per folder**: a one-segment `projectTypes` marker `tickets` (cheap for the bounded marker walk) confirmed by a server check for `tickets/config.yaml`. Any `tix` project gets the board; folders without tickets see nothing. No project-specific code: states, their order and labels, types, priorities, relations and people come from that folder's `config.yaml`.
- **Surface:** a `sidebar-folder-section` entry ("Tickets", open count once the board was opened) and a full-page `shell-overlay-route` `/folder/:encodedCwd/tickets/*?` mounted in `<EmbeddedApp>` (board-style top bar), with deep links `/tickets/<KEY>`.
  - Columns = `config.yaml` active workflow states in configured order (`retired: true` states get no column; a ticket still in one is listed as a read error; a ticket with a `formerly` status stands in the current state's column) (template: `backlog`, `todo`, `in-progress`, `in-review`, `done`, `not-planned`, `duplicate`, headed Backlog … Duplicate via `workflow.labels`; `not-planned`, `duplicate` and done tickets older than 14 days behind "Show closed").
  - Column headers use the optional `workflow.labels` map of `config.yaml` (accepted in `add-ticket-common-format`; Jira names for judo-ng). Without it headers show state keys.
  - Colour by meaning: headers are status pills toned by the repo-opt-in `workflow.tones` map (else the state's category), and priority badges are toned by rank in the configured `priorities` (four bands, highest first). No state or priority names in code (design D5, D6), except `duplicate`, the move target `tix` itself reserves for `--of`.
  - Cards sorted by `rank`, then `created`, then key; unranked last. Parent key, relation count, up to 3 module and 3 label chips; no project-named relation chips.
  - Off per folder: Directory Settings › Session cards "Tickets pill" (the row every plugin pill already gets) set to Hide removes the sidebar entry and the folder-menu item; a deep link says the board is off there and links back to the switch (design D7).
  - Filter bar (text, status, assignee, component, module, type, priority, label; status narrows the board to the chosen columns) with state in the URL query. No "Mine" shortcut in v1 (design D9).
  - Detail panel from the ticket API's `show`, called in-process, plus a "Commands" block. The content equals what `tix show KEY --json` prints as `result`. No transition graph: it offers `tix move` to every other state, marks backward targets (`stateRank` from the API) `↩`, and offers `tix claim <KEY> --backward` when the claim would move backward.
  - Header: current branch, uncommitted ticket changes, "default branch has newer ticket changes".
- **Server:** read-only `GET` routes under `/api/plugins/ticket-boardui/` (`summary`, `board`, `ticket`, `header`); a per-folder in-memory index filled by the ticket API's `board` operation (no symlinks followed; the plugin opens no ticket file itself, decided 2026-12-23); a bounded default payload (open + recently done, `closed=1` for the rest, `keys=` for refetch); an `fs.watch` on `tickets/` with a 5-minute backstop re-scan (60 s when the watch is down), pushed to clients as `ticket_board_changed`. Detail via `tickets.show(<KEY>)` from `@blackbelt-technology/tix-api/api`, opened in tree mode on the folder, in a worker thread of its own (10 s limit, bounded queue), degrading to card fields. No `tix` command is installed, bundled or run. Git is read with `--no-optional-locks` only.
- **Ready for cutover** = a dashboard release containing the plugin is installed on the team's dashboards.
- **Design process:** the UI is designed with the `frontend-mockup-loop-dashboard` skill (live-component mocks) during planning, against the dashboard `ui-contract.md`; the approved mockups live in this change's `mockups/` and are the UI reference for implementation.
- Out of scope: any write from the board, attachment upload, "start session on ticket", swimlanes, a board of `origin/<default>` without checkout, a shared board primitive with the OpenSpec board.

## Capabilities

### New Capabilities

- `ticket-board-api`: the plugin's server side. Folder admission, read-only routes (board list, ticket detail, header state), the per-folder index and the ticket detail, both read only through the ticket API in worker threads, `fs.watch` invalidation and the change message, the no-write guarantee, performance budget.
- `ticket-board-ui`: the plugin's client side. Folder entry and route, columns from `config.yaml`, card content, `rank` ordering, filters in the URL, detail panel with copyable commands, git header, read-only interaction model, responsive and accessibility rules, behaviour when details fail.

### Modified Capabilities

- `session-card-section-visibility`: plugins can read, read-only, whether their own section (pill, badge, action bar) is visible in a folder, so the ticket board can say it is off (design D7).

Cross-change request (the draft is unarchived and unimplemented):
- `add-ticket-common-format`: optional `workflow.labels` map (state → text) in the config schema for Jira-named column headers (design D5) — already accepted in that change's spec; needs only its implementation. No `workflow.tones` request: tones are a repo opt-in (a repo declares a closed `workflow.tones` object in its `tickets/.schema/config.json`); otherwise headers use category tones (design D5). A template-level `tones` is the sync companion's request to `add-ticket-common-format-two-way-sync`.
- `add-ticket-api-board-reads` (new, 2026-12-23): the read operations `board` and `preview` and parallel whole-tree reads (design D2).
- `add-ticket-api`: no change to the `show` result requested; the detail panel renders the sections `show` returns, best-effort (design D2).

## Discipline Skills

- `security-hardening`: the server reads untrusted committed files (ticket frontmatter can come from a public Jira import) and calls the ticket API with a key taken from the URL. Keys must be pattern-checked before any path use or call, the API is opened in tree mode without an identity, skipped symlinked keys are never passed to it, every `cwd` is admitted, and rendered ticket text goes through the sanitizing markdown primitive only.
- `performance-optimization`: budget of under 300 ms warm board list for 6,322 tickets, under 3 s first index build, change visible within 1 s.
- `doubt-driven-review`: the read-only contract, the cutover dependency and the new plugin-runtime section-visibility read hook (a public plugin API) are decisions other changes rely on; review before they stand.
- `observability-instrumentation`: four new endpoints, a detail worker and a watcher. Log index builds and re-scans with duration and ticket count, watch attach failures and the switch to `liveUpdates: false`, and detail timeouts, worker restarts, too-large results and `busy` refusals.

## Shipping

Shipped as one batch with the `ship-batch` skill over the board group **Ticketing** (`ticketing`), which holds six ticket changes. Order comes from the `dependencies.yaml` `blocked_by` edges, not the group's column order: wave 1 `add-ticket-common-format` → wave 2 `add-ticket-api` → wave 3 `add-ticket-api-board-reads` + `ticket-handler-cli` + `add-ticket-handling-tool` → wave 4 `add-ticket-boardui`. This change: wave 4, after `add-ticket-common-format`, `add-ticket-api` and `add-ticket-api-board-reads` (declared `blocked_by`). A blocker that ends unshipped makes the runner skip its dependents.

```bash
npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --group ticketing --dry-run   # must list the waits above
nohup npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --group ticketing > /tmp/ship-batch-ticketing.log 2>&1 &
npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --status --group ticketing
```

Before launch: clean `develop` (no conflict or staged foreign work), dashboard reachable with `spawnStrategy: "headless"`, init hook trusted. Questions from the `ship-it` sessions go to the dashboard's question stack; the runner never answers them.

## Impact

- New `packages/ticket-boardui-plugin/` (manifest with `routeTiers`, `src/client/**`, its i18n catalog `src/i18n.ts` (zh-CN + hu), `src/server/**`, tests, `AGENTS.md`, README).
- Release wiring: `.github/workflows/publish.yml` `PACKAGES` (enforced by `packages/shared/src/__tests__/publish-allowlist-complete.test.ts`), tarball hygiene.
- Dependencies: `@blackbelt-technology/tix-api` only: `openTickets` at `./api` (from `add-ticket-api`) with `board` and `preview` (from `add-ticket-api-board-reads`). Nothing needs to be on the server host's `PATH`. Blocked until those changes are implemented. The `tix` command is not a dependency; users need it only to run the copied commands.
- Release: first publish needs the npm trusted-publisher setup for the new package.
- No change to core client or server source, kb, the openspec board or other plugins, except: the four routes' `observe` tiers live in the plugin manifest `routeTiers`, not in core `route-tiers.ts` (design D11); the read-only section-visibility hook in `packages/dashboard-plugin-runtime` plus the `packages/client` host seam that feeds it the card-section prefs (task 2.4, design D7); and new read-only `--no-optional-locks` git recipes in `packages/shared/src/platform/git.ts` (design D8); `packages/server/package.json` and `packages/client/package.json` gain the plugin entries (task 2.2) and the core client bundle gains this plugin.
- Downstream: judo-ng `import-jira-tickets` task 7.2a (cutover readiness check) requires a dashboard release containing this plugin, installed on the team's dashboards.

## Open Questions

None. The shape of the detail sections is deliberately not pinned (design D2).
