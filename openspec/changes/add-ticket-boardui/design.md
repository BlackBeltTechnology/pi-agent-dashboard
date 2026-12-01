## Context

Source design: judo-ng `docs/ticket-boardui.md`. Decisions taken there: read-only board (open questions 2–4), ships before the Jira cutover (5), generic for every `tix` project (6), columns follow the workflow states that judo-ng maps from the Jira statuses (1).

Facts this design depends on (existing code, unchanged):
- Plugin manifest lives in `package.json` under `"pi-dashboard-plugin"` with `client`, `server`, `claims`, `projectTypes` (`packages/demo-plugin/package.json:21-88`) and optional `requires` (`packages/shared/src/dashboard-plugin/manifest-types.ts:265-277`). Markers are root-anchored patterns of 1–3 segments (`packages/shared/src/dashboard-plugin/project-markers.ts:18`, `:26-41`), validated fatally (`packages/dashboard-plugin-runtime/src/manifest-validator.ts:51-89`).
- The marker walk is bounded to 2000 entries and reports `truncated` when the budget runs out before every type matched (`packages/server/src/lib/folder-project.ts:1-19`); a 2-segment marker descends into the first segment's directory, a 1-segment marker matches any root entry of that name (`folder-project.ts:303-318`).
- A client plugin under the monorepo `packages/` is selected for the core bundle (`packages/dashboard-plugin-runtime/src/server/client-registry-set.ts:70-97`); bundled delivery is decided by `bundledPluginIds` of the served build (`openspec/specs/plugin-runtime-client-loading/spec.md:40-46`). Bundled clients need no operator trust. A bundled plugin is also listed in `packages/server/package.json` `piDashboard.bundledPlugins` (enforced by `packages/shared/src/__tests__/bundled-plugins-complete.test.ts`) and is a `packages/client/package.json` dependency (`scripts/check-plugin-boundary.mjs:20-26`).
- `shell-overlay-route` claims declare `path`, `depth`, `parentPath`, `presentation: "content"` (`packages/demo-plugin/package.json:43-50`; validator `manifest-validator.ts:302-395`). `sidebar-folder-section` claims take a `predicate` (`packages/demo-plugin/package.json:59-63`); `folderHasProjectType(type)` builds one (`packages/dashboard-plugin-runtime/src/folder-project.ts:186`).
- Embedded plugin apps use `<EmbeddedApp>` with a board-style top bar and an optional `projectScope`; on a type mismatch it renders "Not available for this folder" (`openspec/specs/plugin-embedded-app/spec.md:4`, `:23-24`, `:77-86`).
- `requires.binaries` are probed and reported as `PluginStatus.requirements` / `missingRequirements`, not used to unload the plugin (`packages/shared/src/dashboard-plugin/manifest-types.ts:265-277`, `packages/shared/src/dashboard-plugin/plugin-status.ts:125-139`).
- Plugin HTTP routes live under `/api/plugins/<id>/…`; every supplied `cwd` is admitted (403/503) before any fs access via `admitRouteCwdParam` (`packages/automation-plugin/src/server/routes.ts:1-30`, `packages/shared/src/plugin-route-cwd.ts`). Plugin routes mount `ctx.networkGuard` (`packages/dashboard-plugin-runtime/src/server/server-context.ts:779-786`, `:1420-1424`); `ctx.onShutdown` subscribes to shutdown (`server-context.ts:1445`).
- Server → client push: `ctx.broadcastToSubscribers({type, …})`, client `usePluginMessage(type, cb)` (`packages/chat-gateway/src/server/index.ts:369-372`, `packages/chat-gateway/src/client/team-controls-panel.tsx:177`).
- Subprocess: `execFileAsync` + `buildSafeArgv` (`packages/shared/src/platform/exec.ts:71`, `:248`); on Windows an extensionless or `.cmd` command runs through `cmd.exe /d /s /c` (`exec.ts:76-96`). Tree kill: `killProcess` (`packages/shared/src/platform/process.ts:271`; required by `openspec/specs/command-executor/spec.md` "Cross-platform tree termination uses killProcess"; on POSIX it kills a tree only when the pid leads its own process group). PATH lookup: `whichSync` (`packages/shared/src/platform/binary-lookup.ts:375`, synchronous) and the login-shell lookup `whichViaLoginShell` for GUI-started processes with a minimal PATH (`binary-lookup.ts:435`). Off-main-thread work: `node:worker_threads` as in `packages/server/src/lib/grep.ts:18`.
- A read-only `git status` must pass `--no-optional-locks`, else git refreshes `.git/index` (`packages/shared/src/platform/git.ts:254-262`).
- The repo's watcher pattern: per-cwd recursive `fs.watch`, debounce, silent degrade (`packages/server/src/openspec/openspec-change-watcher.ts:1-17`).
- `ticket-cli` (draft): `tix --version --json` (`openspec/changes/ticket-handler-cli/specs/ticket-cli/spec.md:16`), JSON envelope and exit codes (`:25`), person resolution order (`:113`), per-command result schemas under `cli-schemas/` incl. `show@1` (`:45-49`), `--root <dir>` (`:5`). Its design already describes this board as read-only, spawning only `tix show … --root` and `tix --version` (`openspec/changes/ticket-handler-cli/design.md:5`).
- `ticket-common-format` (draft): `config.yaml` defines `workflow` (`states`, `initial`, `transitions`, `category`), types, priorities, relation pairs, `people`; every `@1` schema is closed. States have no display label today.

## Goals / Non-Goals

**Goals:**
- A board view of `tickets/` for every folder with `tickets/config.yaml`, live within 1 s of a `tix` command or `git pull`.
- Read-only by construction: no code path in the plugin changes a ticket file or the git index.
- Ships before the judo-ng Jira cutover in a dashboard release.

**Non-Goals:**
- Any write from the UI (move, claim, comment, reorder, create, edit), attachment upload.
- A board of a ref other than the checked-out working tree.
- A shared board primitive with the OpenSpec board.
- Changes to `tix`.

## Decisions

### D1. Read-only by construction
The server registers only `GET` routes. It spawns only `tix show` and `tix --version`, runs only read-only git commands with `--no-optional-locks`, never writes under the folder, and holds no `tickets/.lock`. The client renders no drag handles and no mutation controls. The "Commands" block builds `tix move <KEY> <state>`, `tix claim <KEY>`, `tix note <KEY> "…"`, `tix edit <KEY>` for copying only; a state is offered only when it matches `^[a-z][a-z0-9-]*$` (the key is already validated), so a copied command never carries shell metacharacters from `config.yaml`.
*Alternative rejected:* writes through `tix --json` (the earlier design). Rejected by the product decision that tickets change through the CLI only.

### D2. List from the format core, detail from `tix show`
The board list is built in-process with the `ticket-cycle` format core from the frontmatter of `ticket.md`, `relations.md` and `comments.md` (comment count) plus `config.yaml`. `events.jsonl` is not folded. State is defined as the fold of the events; the board relies on the format invariant that `tix` (and CI `tix validate`) keep derived frontmatter equal to that fold, so it shows the validated state. A tree left inconsistent by a crashed write or a hand edit can differ from `tix list` until `tix validate --fix-derived` runs (see Risks). The detail view runs `tix show <KEY> --json --root <cwd>` so `tix` reads the same tree as the index and owns history and relation rendering. The server validates the `result` against the package's `cli-schemas/show@1`; on a mismatch (e.g. a newer `tix`) the client renders the sections it recognises and the card fields for the rest. The `tix` version comes from `tix --version --json`, cached per process. When `config.yaml` or the tickets declare a schema version the bundled format core does not know (e.g. `ticket@2` written by a newer `tix`), the board shows one banner ("tickets use a newer format; update the dashboard") instead of per-card diagnostics.

### D3. Index, watcher and lifecycle
- One index per admitted folder, built lazily on the first `/board` request (never by the sidebar), keyed by ticket key. Builds and re-scans parse in a worker thread, so the server keeps answering; at most one build or re-scan runs server-wide at a time, others queue.
- A recursive `fs.watch` on `<cwd>/tickets/` marks touched keys dirty; after a 250 ms debounce the server re-parses only dirty tickets and broadcasts `{type: "ticket_board_changed", cwd, keys}`. A `config.yaml` change, or a window with more than 200 changed keys (a large `git pull`), rebuilds the index and broadcasts `keys: "*"`. `.lock` and `tix` temp files are ignored.
- A recursive watch costs about one inotify watch per directory on Linux (~6,300 for judo-ng), shared with every other watcher of the user. At most 3 folders are watched at once; a further in-use folder runs in the 60 s re-scan mode below.
- Backstop: while the index is in use, a full re-scan runs every 5 minutes even with the watch attached (catches partial attach and dropped events). When the watch fails to attach or errors later, the server re-scans every 60 s instead and `/header` reports `liveUpdates: false`.
- "In use" = a `/board`, `/ticket` or `/header` request for that folder within the last 10 minutes (`/summary` does not count). The open board refreshes `/header` every 60 s, so an open board keeps its index; a closed one lets it go. An unused index is dropped and its watcher closed; all watchers close on `ctx.onShutdown`.

### D4. Board payload
`/board` returns open tickets plus done tickets resolved within 14 days (UTC dates) by default; `closed=1` adds older done tickets and later `done`-category states. `/board?keys=K1,K2` returns only those cards (the client's refetch after `ticket_board_changed`). Budget: the default payload for judo-ng (~1,000 open tickets) stays under 1 MiB, the `closed=1` payload (~6,300 cards) under 5 MiB.

### D5. Columns, labels and config failures
Columns are `workflow.states` in configured order. The first state whose `category` is `done` is the done column. One "Show closed" toggle requests `closed=1` and shows the older done tickets and the later `done`-category states. Column headers use `workflow.labels.<state>` when present, else the state key. No project-specific names in code.
`workflow.labels` is not in `config@1`; because `@1` is closed, judo-ng can only use it after `add-ticket-common-format` adds it (unimplemented, so it can still enter `@1`). The board works without it.
When `config.yaml` fails to parse, `/board` returns 200 with `configError` and no cards; the UI shows the error and `tix validate` as the fix. Config validation warnings are listed in `diagnostics`; the board still renders when the states parse.

### D6. Ordering and card relations
Within a column: ascending `rank`, unranked after ranked by `created` then key. Priority is a badge only. Relation names are repo-configured, so the card shows the parent key (built-in `parent`) and a relation count; the detail panel lists every configured relation direction.

### D7. Folder detection and embedding
The manifest marker is the one-segment `tickets` (type `tix-tickets`), matched at the root without descending, so the walk budget is never spent inside `tickets/`. A folder with an unrelated `tickets/` entry also matches, so the sidebar entry component fetches `GET /summary?cwd=` and renders nothing while it is pending or when `isTicketRepo` is false, and the board confirms the same way (`isTicketRepo` = `tickets/config.yaml` exists; `openCount` = tickets not in a `done`-category state, present only once the index exists). The route mounts `<EmbeddedApp projectScope={{type: "tix-tickets"}}>` with the board-style top bar; when `isTicketRepo` is false the app renders its own "No tickets in this folder" state with `tix init` as the hint. The sidebar predicate is `folderHasProjectType("tix-tickets")`. A deep link to a folder without any `tickets` entry gets `<EmbeddedApp>`'s own "Not available for this folder" state. The folder menu gains an "Open ticket board" item via `useFolderMenuItem`, as `plugin-embedded-app` prescribes for folder apps.

### D8. Git header state
`GET /header?cwd=` returns current branch, the ticket keys with uncommitted changes (`git --no-optional-locks status --porcelain -- tickets/`), `liveUpdates`, and whether `origin/HEAD` has commits touching `tickets/` that `HEAD` lacks (`git rev-list --count HEAD..origin/HEAD -- tickets/`), from local refs only; the plugin never fetches. Not a git repo or `origin/HEAD` unset → the newer-changes flag is omitted.

### D9. "Mine"
"Mine" uses the dashboard **host** user, resolved by the server in `tix`'s order (`ticket-cli/spec.md:113`): `TIX_PERSON`, the `people` entry whose aliases contain `$USER` (`%USERNAME%` on Windows) or `git config user.name`, else that raw name as is. `/header` returns it as `hostPerson`; the client filters on `assignee == hostPerson`. Nothing resolvable → disabled with a hint. A remote or paired viewer gets the host user's tickets; accepted for v1 (see Risks).

### D10. Missing `tix`
`requires.binaries: ["tix"]` reports the gap in plugin status. Board, filters and header still work; the detail panel shows the card fields plus an install hint.

### D11. Security
- Keys from the URL must match `^[A-Z][A-Z0-9]*-[0-9]+$` before any path or argv use; otherwise 400 `invalid_key`.
- `cwd` admitted via `admitRouteCwdParam` on every route; routes mount `ctx.networkGuard`.
- The index never follows symlinks: `tickets/`, ticket folders and files are `lstat`ed; a symlink or a real path outside `<cwd>/tickets` is skipped with a plain-text diagnostic, never file content.
- `tix` is resolved once to an absolute path (`whichSync`, then `whichViaLoginShell` for a GUI-started server) and cached until the plugin's requirement probes refresh; a path inside the opened folder is refused (`tix_missing`), so a committed `tix.cmd` never runs. The process is started with `spawn` + `buildSafeArgv`, `detached` on POSIX so it leads its process group, the user's home as working directory (`--root` selects the tree), and no `TIX_ROOT`, `TIX_BASE`, `TIX_PERSON`. The server's own 10 s timer kills the tree with `killProcess`; output is counted and the process killed past 16 MiB. On Windows, where `.cmd` shims run through `cmd.exe`, a `cwd` containing `& | < > ^ % ! "` is refused with `detailError: "unsafe_path"`.
- At most 4 `tix show` processes run at once; up to 16 wait; more → 503 `busy`.
- Ticket markdown (description, comments) renders only through `ui:markdown-content`; every other ticket string renders as escaped text. Links are clickable only for `http:`/`https:`; `gs://` and repo references are copyable text.
- `ticket_board_changed` carries only `cwd` and keys, no ticket content. It reaches every dashboard socket like other domain broadcasts; all sockets belong to the same authenticated dashboard, and a client still needs an admitted `cwd` to read any card.

### D12. Delivery
The package lives under `packages/`, so its client is part of the core bundle (no operator trust step) and it ships with a dashboard release. It is enabled by default and inert in folders without tickets. "Ready for cutover" = a dashboard release containing the plugin is installed on the team's dashboards.

### D13. Mockup loop
The UI is designed with `frontend-mockup-loop` before implementation, because the loop needs a human reviewing served mockups. Ground: OpenSpec board and `TaskBoard.tsx`; contract: root `ui-contract.md` (tokens in `packages/client/src/index.css`); mockups in `openspec/changes/add-ticket-boardui/mockups/`. Data: a judo-ng dry-run import when available, else a generated tree with realistic keys, titles, people and the judo-ng workflow, so the mockups do not wait for the importer. Scored at 375 / 768 / 1440 px, dark and light, accessibility gate first. Task 1.2 blocks implementation until they are approved.

## Risks / Trade-offs

- **[Board is not a full Jira replacement]** → No triage on the board; triage is `tix` on the default branch. Accepted; the "Commands" block lowers the cost.
- **[No named blocker chips]** → Generic relations (D6) lose the at-a-glance "waits for" chip; the `blocked` column and detail panel carry it.
- **["Mine" is the host user]** → Wrong for remote viewers. Accepted for v1; a per-viewer identity needs a dashboard principal → people mapping, a follow-up.
- **[Derived state trusted]** → The board shows derived frontmatter, not a fresh fold; an inconsistent tree (crashed write, hand edit) can differ from `tix list` until `tix validate --fix-derived`. Accepted: CI runs `tix validate` on every PR, and folding 6,322 event logs would break the build budget.
- **[Stale view]** → The board shows the local working tree; the header flags newer default-branch ticket commits.
- **[Watch gaps and inotify]** → 5-minute backstop re-scan only while the board is in use, serialized server-wide; 60 s when the watch is down or the 3-folder watch cap is reached.
- **[Jira-named headers may slip]** → If `workflow.labels` does not land in `config@1` before cutover, judo-ng headers read `in-review` etc. judo-ng must choose: accept state keys at cutover or move the date (judo-ng `docs/ticket-boardui.md` open question 1).
- **[Dependency chain before cutover]** → Needs `add-ticket-common-format` and `ticket-handler-cli` implemented first and a dashboard release; the cutover date moves if this is late (judo-ng `jira-cutover`).

## Migration Plan

New bundled plugin; no migration. Folders gain the board when `tix init` creates `tickets/config.yaml`. Rollback: disable the plugin in settings or ship a release without it.

## Open Questions

- Will `add-ticket-common-format` take the optional `workflow.labels` map (D5)?
