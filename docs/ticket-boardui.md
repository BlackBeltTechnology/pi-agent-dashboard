# Ticket boardUI

Status: **implemented, not merged, not released.** Openspec change [`openspec/changes/add-ticket-boardui`](../openspec/changes/add-ticket-boardui/proposal.md). `design.md` wins on conflict; its dated "Decided" entries override older text.
- Pending: detail panel "Commands" block (specified, not built). Waits for mock approval.

Read-only dashboard board over `tickets/`. Humans keep a board view after the JNG Jira project goes read-only. Tickets change only through the `tix` CLI.

Separate proposal: own package, own openspec change. Consumes the other ticket designs, adds nothing to them:
- [Ticket common](ticket-common.md): published format (`ticket.md`, `relations.md` frontmatter, `config.yaml`). No new keys.
- [Local ticket cycle](local-ticket-cycle.md): board calls `show` of the `tix-api` library in-process. No new commands or flags.
- [Jira import](https://github.com/BlackBeltTechnology/judo-ng/blob/develop/docs/jira-ticket-mirror.md): none in the format. Imported tickets are ordinary tickets. Timing only: board ships before cutover.

## Intent
- **Replace the Jira board as a view:** see open tickets by status and rank, filter, open a ticket's detail, share a filtered board as a link.
- **Read-only:** board never changes a ticket. Draft with `tix new`. Moves, claims, notes, ordering, field edits are `tix` commands run in a terminal.
- **No own data:** column = `status`, order = `rank`, rest = frontmatter. Board stores nothing in `tickets/` or elsewhere.

## What exists (and what does not fit)
Nothing in `pi-agent-dashboard` read `tickets/` before this change. Pattern sources (copied, not shared):

| Existing | What it is | Reused for |
|---|---|---|
| OpenSpec board (`packages/client/src/components/openspec/OpenSpecBoardView.tsx`, `/folder/:encodedCwd/openspec`) | Full-page kanban, columns, status pill, responsive rules | Column layout, responsive rules (not drag and drop) |
| Agent-teams `TaskBoard.tsx` (`packages/agent-teams-plugin/src/client/`) | Read-only task board, owner filter, dependency chips | Read-only model, card content, filter by person |

Not a fit: ArtCraft web apps (editors). Team-plugin Kanban (planned, about personas).

## Packaging
| Piece | Where | Notes |
|---|---|---|
| Package | `packages/ticket-boardui-plugin` → `@blackbelt-technology/pi-dashboard-ticket-boardui-plugin` | Plugin id `ticket-boardui`, display name "Tickets" |
| Bundled | `piDashboard.bundledPlugins` of `packages/server/package.json` | Client in core bundle. No operator trust step. Enabled by default, inert in folders without tickets |
| Server | `src/server/index.ts`, routes in `src/server/routes.ts` | Index worker `index-worker.mjs`; detail worker `detail-worker.mjs` |
| Client | `src/client/` (`BoardRoute.tsx`, `Columns.tsx`, `Detail.tsx`, `FilterBar.tsx`) | Lazy route chunk |
| Library | dependency `@blackbelt-technology/tix-api`, imported as `…/api` | `openTickets`, `board`, `show`, `preview` |
| No `tix` | none | No `tix` from PATH, no bundled `tix`, no `requires.binaries`. Users without `tix` see no "Needs setup" pill. Detail works without a CLI |
| Opt-in | `projectTypes`: type `tix-tickets`, marker `tickets` (one segment, root-anchored) | Confirmed by server check of `tickets/config.yaml`. Folders without tickets see nothing |

## Dashboard surface
- **Folder entry:** `sidebar-folder-section` claim, "Tickets" pill with `openCount`, links to board. Shown only when `isTicketRepo` is true.
- **Board route:** `shell-overlay-route` at `/folder/:encodedCwd/tickets/*?`, full page.
- **Deep link:** `/folder/:encodedCwd/tickets/<KEY>` opens that ticket's detail.
- **Folder menu:** "Open ticket board" item.
- **Off per folder:** Directory Settings › Session cards › "Tickets pill" (Global / Show / Hide). Hide removes pill and menu item. Board route shows notice "The ticket board is off for this folder" with link to Session cards. Route does not fetch `/board`. No new setting.
- **No ticket folder:** board shows "No tickets in this folder" with `tix init` hint.

### Columns
- One column per active entry of `workflow.states`, configured order. Retired states get no column.
- First `done`-category state = done column.
- Header text: `workflow.labels.<state>` when set, else state key. Optional key, accepted by format.
- Header tone fixed by state category: `todo` neutral, `in-progress` info, `done` success. Repo cannot choose tones. `workflow.tones` ignored.
- Header = `SettingsStatusPill` (category glyph + text). Column top rule 3 px, `--severity-<tone>-border`.
- States of one category share a tone (template `in-progress`, `in-review`), differ by header text.
- Done window: default payload = open tickets + done tickets with `resolved` UTC date on or after today − 14 days. Empty `resolved` = older.
- "Show closed" toggle → `closed=1`: older done tickets and later `done`-category states.
- No project names in code. Judo-ng columns come from judo-ng `config.yaml`.

### Template workflow (free, no transition graph)
- States: `backlog`, `todo`, `in-progress`, `in-review`, `done`, `not-planned`, `duplicate`.
- `blocked` is not a state: it is the `blocks` / `is_blocked_by` relation.
- To Be Revised is not a state: it is label `to-be-revised` on `todo`. Shown as label chip and filter.
- Any move between two active states valid. Backward move (by `stateRank`) is a warning only.

### Cards
- Shows: key, title, type and priority badges, assignee chip, parent key (built-in `parent` relation), relation count, up to 3 `referenced_modules` chips + count, up to 3 label chips + count, comment count.
- Not draggable. Keyboard focusable. Enter opens detail.
- Priority badge toned by rank, not name: active `priorities` (highest first) split into 4 bands (`error`, `warning`, `info`, `neutral`; band = floor(index × 4 / count)). Chevron glyph + word (WCAG 1.4.1). Priority missing from list = untoned.
- Priority does not change card order.

### Filter bar
- Filters: text (case-insensitive substring of key or title), assignee, component, module, type, priority, label, status.
- Status options = active `workflow.states` in order, as header pills. Picking a `done`-category state after the first turns `closed=1` on, visibly.
- Different filters AND. Repeated key in URL (`label=a&label=b`) = OR.
- Filter state in URL query → shareable link.
- URL value matching nothing = active filter, zero results. Link never silently changed.
- Former-name value (`status`/`type`/`priority`) rewritten to current name, with notice naming both.
- No "Mine" in v1. Assignee filter covers it. Host user is not used as identity.

### Order and `rank`
- Column order: ascending `rank`, then `created`, then key (numeric suffix). Unranked after ranked.
- Priority never sorts.
- Ordering changed only by `tix edit KEY` (sets `rank`) in a terminal. Board shows the result.

### Detail panel
- Source: `show` result of `tix-api`. Same object as `tix show --json` `result`.
- Renders recognised sections: description (`ui:markdown-content`), history, comments, relations (every configured direction), linked openspec changes (opens OpenSpec board), PRs, commits, attachments.
- Unknown sections ignored.
- Attachments: relative `attachments/<id>-<name>` text, not inline. Git LFS: clone may hold only a pointer. `tix fetch` pulls file.
- Links clickable only for `http:` / `https:`. Other ticket strings escaped. Markdown only via `ui:markdown-content`.
- **Too large** (result > 16 MiB JSON, measured in detail worker): `preview` instead.
  - Description cut at last line break before 16,000 chars (open code fence closed).
  - Relations kept. Latest 20 comments, each cut at 4,000 chars.
  - Partial object: shown/total counts, plus sections only `show` gives (history, openspec changes, PRs, commits, attachments).
  - Banner names what is shown and not shown, plus `tix show <KEY>`. Each cut marked in place.
- **Commands block (not built, waits for mock approval):** copy-only `tix` commands for the ticket's status.
  - `tix move <KEY> <state>` for every other state; backward targets marked `↩`; `--reason "<reason>"` after first `done`-category target; `--of <KEY>` for `duplicate`.
  - Above 4 targets: one line + copy chip per state.
  - `tix claim <KEY>` for unassigned tickets; `tix claim <KEY> --backward` (`↩`) when status ranks after `workflow.start`.
  - `tix note <KEY> "<text>"`, `tix edit <KEY>`.
  - Placeholders (`<text>`, `<reason>`, `--of` value) replaced by user. Never run by board.
- Failure hints: `tix show <KEY>` command to run in terminal. Busy (503) → card fields + "busy, retry" with retry button.

### Git header
- Shows folder working tree, branch checked out there.
- Current branch: `git symbolic-ref --short -q HEAD`; detached `HEAD` → short commit id.
- "N tickets changed, not committed": keys from `git status --porcelain=v1 -z -uall -- tickets/`.
- "default branch has newer ticket changes": `git rev-list --count HEAD..origin/HEAD -- tickets/` > 0.
- Local refs only. Never fetches. `origin/HEAD` unset → flag omitted.
- Git missing, failing or timed out → 200, git fields omitted. Not a git repo → branch, keys, flag omitted.
- Recipes in `packages/shared/src/platform/git.ts`, all with `--no-optional-locks`, `GIT_TIMEOUT`.

## Server

### Routes
All `GET`. Tier `observe` (manifest `routeTiers`). Every `cwd` admitted via `admitRouteCwdParam`. `ctx.networkGuard` mounted. No write routes.

| Route | Returns |
|---|---|
| `/api/plugins/ticket-boardui/summary?cwd=` | `isTicketRepo`, `openCount`, `root` |
| `/api/plugins/ticket-boardui/board?cwd=` | cards, `workflow` (states, labels, `stateRank`, `initial`, `start`, `ready`), `formerNames`, `diagnostics`, `diagnosticsTotal`, `configError`, `removedKeys`, `priorities`, `root` (canonical folder path) |
| `/api/plugins/ticket-boardui/board` params | `closed=1`, `keys=K1,K2` (at most 200 keys; refetch; returns cards regardless of done window). No filter params: filters run in client |
| `/api/plugins/ticket-boardui/ticket?cwd=&key=` | `show` result, or `preview` partial, or card fields + `detailError` |
| `/api/plugins/ticket-boardui/header?cwd=` | branch, uncommitted keys, `liveUpdates`, newer-changes flag |

- Key check: `^[A-Z][A-Z0-9]*-[1-9][0-9]{0,14}$`. Else 400 `invalid_key`.
- Not a ticket repo: 404 `not_a_ticket_repo`. `/board`, `/ticket`, `/header`.
- `/ticket` unknown key: 404 `unknown-key`. Key in `diagnostics`: 404 `unreadable_ticket` with message. `show` never runs for skipped keys.
- `configError` (not HTTP error): 200, no cards. Names file + first error + `tix validate`.

### Index
- One index per folder, keyed by canonical real path. Built lazily on first `/board` or `/ticket` request only. `/header` and `/summary` never build one. Not by sidebar.
- Build and re-scan: index worker calls `board()` in a worker thread. At most one build or re-scan server-wide; others queue.
- Index worker reads only. Cards and change sequence numbers live in main thread. Watch lives in index worker: attaching ~6,300 folders blocks its thread 160–210 ms (measured 2026-12-23).
- Worker crash during build → 503 `index_unavailable`; next request starts new build. Failed re-scan keeps existing index.
- Watch: recursive `fs.watch` on `tickets/`. Touched keys marked dirty.
- Debounce: 250 ms trailing, flushed at latest 750 ms after first event.
- Dirty re-parse (≤ 200 keys) does not wait in build queue.
- Stale parse discarded: per-key sequence number; older result never overwrites newer card.
- Changes to `config.yaml`, other files, events without filename, or > 200 changed keys → full rebuild, broadcast `keys: "*"`.
- Ignored: `.lock`, `*.tix-tmp`.
- Broadcast: `ticket_board_changed` `{cwd, keys}` over plugin WS. `cwd` = canonical root path. Client refetches `/board?keys=`, drops `removedKeys`. No ticket content in message.
- Backstop: while in use, re-scan every 5 min (lstat, changed mtime/size → `board({keys})`).
- Watch attach fails or errors → re-scan every 60 s; `/header` reports `liveUpdates: false`.
- At most 3 watched folders. Further folders run in 60 s re-scan mode.
- "In use" = `/board`, `/ticket` or `/header` request within 10 min. Idle index dropped, watcher closed. All watchers close on `ctx.onShutdown`.
- Budgets (checked by `speed.budget.test`): warm board list < 300 ms; first build < 3 s; `tix` change visible < 1 s.
- Payload budgets: default ~1,000 open tickets < 1 MiB; `closed=1` ~6,300 cards < 5 MiB.

### Detail worker
- `detail-worker.mjs`: plain `.mjs`, `execArgv: []`, imports compiled `./api`.
- Per request: `openTickets({root: <canonical real path>, mode: "tree"})`, then `show(<KEY>, {signal})`. Handle holds options only. No identity. Starts no `git`. No `tix` process.
- One call at a time. Up to 16 queued requests. More → 503 `busy`.
- 10 s timer in main thread per call. Timeout → card fields + `detail_timeout`, worker terminated, new one started for next request.
- Worker exit or throw outside call → card fields + `detail_failed`; next request starts new worker. Start failure fails one request per attempt, never loops.
- Queued > 10 s → 503 `busy`.
- Error mapping: `TicketError` `unknown-key` → 404. `not-a-ticket-repo` → 404 `not_a_ticket_repo`. Other codes or errors → 200, card fields, `detailError: "detail_failed"`, `detailCode` when `TicketError`.
- Worker sends plain data: result, or `{code, message}`.
- Detail restart does not affect index, live updates or running build.

### Security
- Read-only by construction: only read operations of `tix-api` (`board`, `show`, `preview`) and read-only git. No file under folder written. No `tickets/.lock`.
- Symlinks never followed: `lstat` on `tickets/` and config. API refuses symlinked ticket folder or file → plain-text diagnostic.
- API opened with explicit root and no identity. Reads no env var, uses no cwd, runs no committed code.
- Ticket markdown only via `ui:markdown-content`. Other strings escaped.

## Responsive and accessibility
- Desktop: horizontal columns. ≤ 900 px: columns wrap. ≤ 540 px: stacked (OpenSpec board rules).
- Long columns virtualized (`@tanstack/react-virtual`).
- Cards keyboard focusable, Enter opens detail. Copy buttons labelled with full command.

## Design process: mockups
- Designed with `frontend-mockup-loop-dashboard` skill before React code. Mocks in `openspec/changes/add-ticket-boardui/mockups/`.
- Accepted 2026-12-08: `ticket-tag-colours`, `ticket-status-filter`, `ticket-board-off`, `ticket-too-large-partial`.
- Commands block: offered-commands mock must be re-made (all states, `↩`, state chips, `claim --backward`) and approved before build.
- Dropped since 2026-12-22 (not built): missing-`tix` state, footer `tix` version line, hints that say `tix` was slow or failed. Mock error names `tix_timeout`, `tix_failed`, `tixCode` now `detail_timeout`, `detail_failed`, `detailCode`.

## Later (not v1)
- Shared board primitive extracted from OpenSpec board, used by both.
- Swimlanes by parent epic or assignee.
- "Mine" shortcut (needs dashboard principal → `people` mapping).
- "Start session on ticket" on a card. Starts session, does not change ticket.
- Read-only board of `origin/<default>` without switching branches.

## Decided questions
All questions closed. How each was decided:
1. **Columns:** config-driven. One column per active state, headers from optional `workflow.labels`, else state key. No judo names in code. Judo-ng Jira names come from its `config.yaml`.
2. **Triage commits:** not applicable. Board makes no changes. Ticket-only changes via `tix` reach default branch like any `tix` change.
3. **Who writes:** nobody through the board. Board needs only tier `observe`.
4. **Field edits:** CLI only (`tix edit`, including `rank` and new tickets).
5. **Timing:** ship before Jira cutover. Cutover readiness check gets a boardUI line.
6. **Which projects:** every `tix` project with `tickets/config.yaml`. Project specifics from its `config.yaml`.
- 2026-12-16 (free workflow): no transition graph. Backward move = warning `move-backward`.
- 2026-12-17 (retired / former names): retired states get no column; tickets in them are diagnostics; `formerly` names shown as written on card, filtered as current name.
- 2026-12-18 (claim): `tix claim` offered for every unassigned ticket, incl. one in `workflow.start`.
- 2026-12-22 (library): board uses `tix-api` in-process. No `tix` binary, no `requires.binaries`.
- 2026-12-23 (reads and tones): all reads through `board` and `show`. Tones fixed by category; `workflow.tones` dropped.

## Risks
- Board is not full Jira replacement. No triage on board.
- No named blocker chips. Relation chips and `blocked` label carry blocking info.
- Derived state trusted: inconsistent tree can differ from `tix list` until `tix validate --fix-derived`.
- Watch gaps: 5 min backstop while in use; 60 s when watch down or 3-folder cap hit.
- inotify budget: ~6,300 watches per judo-ng folder, shared with other watchers. Partial attach degrades to 60 s re-scan.
- Submodule or subdirectory: copied `tix` command without `--root` may target another tree.
- One detail call at a time: stuck ticket delays other details ≤ 10 s.
- Symlinks inside ticket folder: `show` refuses symlinked file (`validation-failed`). Panel shows `detail_failed`.
- Cold load: parallel read implemented. First build of 6,322 tickets measured 2.1 s (2026-12-23, 8 cores), budget 3 s.

## Migration
New bundled plugin. Folders gain board when `tix init` creates `tickets/config.yaml`. Rollback: disable plugin or ship release without it.
