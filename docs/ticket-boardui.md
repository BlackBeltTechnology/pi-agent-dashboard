# Ticket boardUI — openspec change `add-ticket-boardui`

Status: **openspec change proposed**: [`openspec/changes/add-ticket-boardui`](../openspec/changes/add-ticket-boardui/proposal.md) (proposal, design, specs `ticket-board-api` + `ticket-board-ui`, tasks; doubt-reviewed in 3 cycles, scenario-design and commit pending). This is the change's extended design (mockups, rationale, decision history); where details differ (e.g. card relation chips, marker, delivery as a bundled plugin), the change's `design.md` wins.

A **read-only** dashboard board over `tickets/`, so humans keep a board view after the JNG Jira project is frozen read-only. Tickets are written only through the `tix` CLI (open question 3). Ticket boardUI is a **separate proposal**: its own package and its own openspec change. It consumes the other ticket designs and adds nothing to them:
- [Ticket common](ticket-common.md): reads the published format (`ticket.md` / `relations.md` frontmatter, `config.yaml`); no new keys.
- [Local ticket cycle](local-ticket-cycle.md): calls only `tix show --json` for the detail view; no new commands or flags. Every change to a ticket stays a `tix` command in a terminal.
- [Jira import](https://github.com/BlackBeltTechnology/judo-ng/blob/develop/docs/jira-ticket-mirror.md): none in the format; imported tickets are ordinary tickets. Timing only: boardUI ships before the cutover (open question 5).

## Intent
- **Replace the Jira board as a view:** see open tickets by status and backlog order, filter, open a ticket's detail, share a filtered board as a link.
- **Read-only:** the board never changes a ticket. The person raising an issue drafts the ticket with `tix new`; moves, claims, comments, ordering and field edits are `tix` commands. The board shows the `tix` command for an action where it helps (copy button), but never runs it.
- **No own data:** column = `status`, order = `rank`, everything else = frontmatter. boardUI stores nothing in `tickets/` or elsewhere.

## What exists (and what does not fit)
Nothing in `pi-agent-dashboard` reads `tickets/` today. Two boards come close and are the pattern sources:

| Existing | What it is | Reused for |
|---|---|---|
| OpenSpec board (`packages/client/src/components/openspec/OpenSpecBoardView.tsx`, route `/folder/:encodedCwd/openspec`) | Full-page kanban: columns, draggable cards (`@dnd-kit`), persisted manual order merged with a default sort (`openspec-board-order.ts`), status pill, responsive (≤900 px wrap, ≤540 px stack) | Column layout, responsive rules (not drag and drop) |
| Agent-teams `TaskBoard.tsx` (`packages/agent-teams-plugin/src/client/`) | Read-only task board: owner chip, `blocked` flag, dependency chips ("waits for #9"), owner filter, details mounted on open | Read-only model, card content: assignee, `is_blocked_by` chips, filter by person |

Both live inside core or another plugin and are not exported, so v1 copies the patterns; extracting a shared board primitive is a follow-up (see [Later](#later-not-v1)).

Not a fit: the **ArtCraft web apps** (`craft-web-plugin`: WordCraft, GridCraft, …). They are editors; the board edits nothing. The **team-plugin Kanban** is only planned (Phase 3) and is about personas, not tickets.

## Packaging
| Piece | Where | Notes |
|---|---|---|
| Package | `packages/ticket-boardui-plugin` → `@blackbelt-technology/pi-dashboard-ticket-boardui-plugin` (dashboard naming rule 1: plugins end in `-plugin`) | Own package, own openspec change (`add-ticket-boardui`), own release |
| Server half | Plugin server entry | Reads frontmatter itself (format is public); detail via `tix show --json` |
| Client half | Runtime-loaded plugin client, lazy route chunk | Off the dashboard entry bundle |
| Requires | `tix` on the server host's `PATH` (manifest `requires.binaries: ["tix"]`) | Missing `tix` → board still shows the cards from frontmatter; the detail panel shows an install hint |
| Opt-in per folder | Manifest `projectTypes` marker `tickets/config.yaml` | Folders without tickets see nothing |

## Dashboard surface
- **Folder entry:** `sidebar-folder-section` claim, a "Tickets" pill with the open count, linking to the board. Rendered only when the folder has the marker.
- **Board route:** `shell-overlay-route` at `/folder/:encodedCwd/tickets/*?`, full page like the OpenSpec board (a kanban needs horizontal width). `/tickets/JNG-6440` deep-links to a ticket's detail.
- **Columns:** based on the Jira statuses (open question 1), one column per Jira status in the Jira order, through the importer's [status map](https://github.com/BlackBeltTechnology/judo-ng/blob/develop/docs/jira-ticket-mirror.md#mapping-jira-to-the-lifecycle): To Do (`todo`), In Progress (`in-progress`), Ready For Test (`in-review`), Blocked (`blocked`), Done (`done`); Wont fix (`cancelled`) behind a toggle. To Be Revised has no state of its own (`todo` + label `to-be-revised`), so it shows as a label chip and filter in To Do, not as a column. `done` shows tickets resolved in the last 14 days; older ones are reached through search.
- **Card:** key, title, type and priority badges, assignee chip (a pi session id links to its session), `is_blocked_by` chips, `referenced_modules` chips (first 3 + count), comment count. Cards are not draggable.
- **Filter bar:** text (title/key), assignee, component, module, type, priority, label; "Mine" shortcut. Filter state in the URL query, so a filtered board is a shareable link.
- **Detail panel:** the `tix show --json` view: description (rendered through the `ui:markdown-content` primitive), history, comments, relations, linked openspec changes (open the change on the OpenSpec board), attachments as links (relative `attachments/<id>-<name>` links to the Git LFS files, no inline embeds: a clone holds pointer files). A "Commands" block lists the `tix` commands for this ticket (`tix move KEY …`, `tix claim KEY`, `tix note KEY …`, `tix edit KEY`) with copy buttons.

### Order and `rank`
- **Within a column the board sorts by `rank` only** (lower first), unranked tickets last by `created`. Priority is a badge, not a sort key.
- Ordering is changed with `tix edit KEY` setting `rank`, in a terminal; the board only displays the result.

## Server
- **Read only:** `GET /api/plugins/ticket-boardui/board?cwd=…&<filters>` returns the state of the matching tickets from `ticket.md` and `relations.md` frontmatter only (no `events.jsonl` parsing for the list). `GET …/ticket/:key` returns `tix show KEY --json`. No write routes.
- **Cache + watch:** one in-memory index per folder, built on first request, kept fresh by an `fs.watch` on `tickets/` (same approach as `packages/server/src/openspec/openspec-change-watcher.ts`). A change pushes `tickets_changed {keys}` to subscribed clients over the plugin WS route; clients refetch the affected cards. A `tix` command in a terminal or a `git pull` that brings 50 tickets is one debounced update.
- **Access:** tier `observe`; the folder must pass the usual cwd admission. Nothing needs `control` or `operate`, because the board changes nothing.
- **Budget (to measure in the change):** board list for 6,322 tickets, warm, under 300 ms; first build of the folder index under 3 s; a `tix` change visible on the board within 1 s.

## Git: what the board shows
The board shows the **folder's working tree**, i.e. the branch currently checked out there, exactly like `tix list` in a terminal. This is the main difference from Jira, where every change was global and instant.

- **Header:** current branch, and "N tickets changed, not committed" (changes made with `tix` in this folder) with the list.
- **Staleness:** other people's ticket changes arrive with `git pull`. The header shows "develop has newer ticket changes" when `origin/develop` touches `tickets/` beyond the local branch (checked on fetch, not on every render).

## Responsive and accessibility
- Desktop: horizontal columns. ≤900 px: columns wrap. ≤540 px: stacked columns (same rules as the OpenSpec board).
- Long columns are virtualized (an imported backlog can hold hundreds of `todo` cards).
- Cards are keyboard-focusable and open the detail panel with Enter; copy buttons are labelled with the full command.

## Design process: mockup loop
The board UI is designed with the **`frontend-mockup-loop`** skill before any React code is written. Its loop is ground → contract → mockup → test → fix → promote → learn.

| Step | For boardUI |
|---|---|
| Ground | The running dashboard and the source of the OpenSpec board (`OpenSpecBoardView.tsx`) and agent-teams `TaskBoard.tsx`: their exact tokens, spacing, dark + light. Public rules for a read-only kanban: Hick's Law for the filter bar, WCAG 2.2 AA |
| Contract | The dashboard's existing `ui-contract.md` (tokens in `packages/client/src/index.css`). No new contract file: a token the board needs is added to the theme layer first, then cited there |
| Mockup | Standalone HTML mockups in the change folder `openspec/changes/add-ticket-boardui/mockups/` (made during planning, before the worktree boundary), served with `serve_mockup` and reviewed live (also on a phone): board with the 5 columns, card, filter bar, detail panel with the "Commands" block, header with branch / uncommitted changes / "develop has newer ticket changes", `tix` missing (install hint). Data: a realistic sample from the dry-run `tickets/` (real keys, titles, people), not placeholder data |
| Test + fix | `score_mockup` at 375 / 768 / 1440 px in dark and light, then the skill's rubric (accessibility gate first) and `validate_mockup`; one failing item fixed per round until every line passes |
| Promote | The approved mockup becomes the `add-ticket-boardui` change's UI reference. The React components map its tokens 1:1 |
| Learn | Board-specific decisions go into `ui-contract.md`, so the board and the OpenSpec board stay consistent |

The approved mockups are an input to the openspec change, next to this document.

## Later (not v1)
- Shared board primitive extracted from the OpenSpec board, used by both boards.
- Swimlanes by parent epic or assignee.
- "Start session on ticket" on a card (spawn a pi session primed with `tix show KEY`, like the OpenSpec card's `+ Session`). Starts a session; does not change the ticket.
- Read-only board of `origin/develop` without switching branches (read the tree with `git cat-file --batch`).

## Open questions
1. ~~Columns~~ — decided: **based on the Jira statuses**. One column per Jira status, in the Jira order, so the board reads like the Jira board people know (see [Dashboard surface](#dashboard-surface)). Open detail: the column headers show the Jira names ("Ready For Test", not `in-review`). That needs a display name per state in `config.yaml` (a ticket-common format addition, seeded by the importer for judo-ng), because boardUI stores no data of its own and hard-codes no judo names (open question 6). Card order within a column is `rank` only (see [Order and rank](#order-and-rank)).
2. ~~Triage commits~~ — no longer applies: the board makes no changes, so there are no board changes to commit. Ticket-only changes made with `tix` on develop (reordering the backlog, assigning, cancelling stale tickets) reach develop like any other `tix` change; how that works is a [local ticket cycle](local-ticket-cycle.md) concern, not a boardUI one.
3. ~~Who may write~~ — decided: **nobody writes through the board**. The person raising an issue drafts the ticket with `tix new`; every later change is a `tix` command too. Tickets cannot be modified through the UI, so the board needs only tier `observe`.
4. ~~Field edits~~ — decided: **fields are set from the CLI, not from boardUI**, and with open question 3 that covers everything, including `rank` (ordering) and new tickets. `tix edit` setting fields without an editor is a CLI matter, not a board prerequisite.
5. ~~Timing~~ — decided: **ship before the Jira cutover**, so humans never lose a board view. boardUI v1 is a cutover prerequisite: the cutover readiness check (import change task 7.2a, spec `jira-cutover`) gets a boardUI line, and a missing board moves the date like any other gap. Nothing in this document blocks the cutover date except the column-header detail of open question 1.
6. ~~Board in judo-ng only, or every `tix` project~~ — decided: **every `tix` project**. Any folder with the `tickets/config.yaml` marker gets the board. Everything project-specific comes from that project's `config.yaml` (states, their order and display names, types, priorities, `people:`); boardUI contains no judo-specific columns, fields or names. The Jira-based columns of open question 1 are judo-ng's `config.yaml`, not boardUI code.

## Next steps
1. ~~Write the `add-ticket-boardui` openspec change~~ — drafted in `pi-agent-dashboard` (proposal, design, specs, tasks, `dependencies.yaml`).
2. Settle the column-header detail of open question 1: an optional `workflow.labels` map in `config@1`, proposed to `add-ticket-common-format` (until then the board shows state keys).
3. Run the [mockup loop](#design-process-mockup-loop) until the mockups are approved.
4. Finish `plan-proposal` for the change: ~~doubt-driven-review~~ (done, 3 cycles) → scenario-design → test fold → commit on develop.
