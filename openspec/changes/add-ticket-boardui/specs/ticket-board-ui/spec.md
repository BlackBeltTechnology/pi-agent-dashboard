## ADDED Requirements

### Requirement: Folder entry and board route
For a folder of project type `tix-tickets` the sidebar entry SHALL fetch `/summary` and render nothing while pending or when `isTicketRepo` is false; otherwise it SHALL render "Tickets", with the open count once `/summary` provides it, linking to the full-page `shell-overlay-route` `/folder/:encodedCwd/tickets/*?`. `/folder/:encodedCwd/tickets/<KEY>` SHALL open the board with that ticket's detail panel.

#### Scenario: Deep link
- **WHEN** the user opens `/folder/<encodedCwd>/tickets/T-7`
- **THEN** the board SHALL render with the detail panel of `T-7` open

#### Scenario: Folder without tickets
- **WHEN** a folder has no `tickets/config.yaml`
- **THEN** no "Tickets" entry SHALL appear in its sidebar section

#### Scenario: Deep link to an unrelated tickets directory
- **WHEN** a folder has a `tickets/` directory without `config.yaml` and the user opens its board URL
- **THEN** the app SHALL render a "No tickets in this folder" state naming `tix init`

#### Scenario: Broken config shown
- **WHEN** `/board` answers with `configError`
- **THEN** the board SHALL show the error and suggest `tix validate`, with no columns

#### Scenario: Count appears after first open
- **WHEN** the board of a folder has not been opened since server start
- **THEN** the sidebar entry SHALL show "Tickets" without a count, and SHALL show the count after the board was opened once

### Requirement: Embedded app
The board route SHALL mount `<EmbeddedApp>` with `projectScope: {type: "tix-tickets"}` and the board-style top bar.

#### Scenario: Folder without a tickets entry
- **WHEN** the board URL of a folder with no `tickets` entry is opened
- **THEN** `<EmbeddedApp>` SHALL render its "Not available for this folder" state

### Requirement: Folder menu entry
The folder menu of a ticket folder SHALL offer "Open ticket board", opening the board route.

#### Scenario: Open from the folder menu
- **WHEN** the user picks "Open ticket board" in a ticket folder's menu
- **THEN** the board route of that folder SHALL open

### Requirement: Columns from the workflow
The board SHALL render one column per `workflow.states` entry in configured order. Column headers SHALL use `workflow.labels.<state>` when configured, else the state key. The first `done`-category state SHALL show only tickets resolved within the last 14 days (UTC dates). One "Show closed" toggle SHALL request `closed=1` and reveal both the older done tickets and every later `done`-category state. The plugin SHALL contain no project-specific state, type, relation or field names.

#### Scenario: Configured order
- **WHEN** `config.yaml` lists states `todo, in-progress, in-review, blocked, done, cancelled`
- **THEN** the visible columns SHALL be those states in that order without `cancelled`, and "Show closed" SHALL add `cancelled` last

#### Scenario: Old done tickets
- **WHEN** a ticket in `done` has `resolved` 30 days ago
- **THEN** it SHALL be hidden by default and shown in the done column with "Show closed" on

#### Scenario: Labels configured
- **WHEN** `workflow.labels` maps `in-review` to `Ready For Test`
- **THEN** the `in-review` column header SHALL read "Ready For Test"

### Requirement: Card content and order
Each card SHALL show key, title, type and priority badges, the assignee name, the parent key, a relation count, up to 3 `referenced_modules` chips plus a count, and the comment count. Cards in a column SHALL be ordered by ascending `rank`, unranked cards after ranked ones by `created` then key.

#### Scenario: Unranked last
- **WHEN** a column holds tickets with rank 1000, rank 3000 and no rank
- **THEN** they SHALL render in the order 1000, 3000, unranked

### Requirement: Read-only interaction
The board SHALL offer no control that changes a ticket: cards are not draggable and no move, claim, comment, reorder, create or edit action exists. The detail panel SHALL show a "Commands" block with the `tix` commands for the ticket (`tix move <KEY> <state>`, `tix claim <KEY>`, `tix note <KEY> "…"`, `tix edit <KEY>`), each with a copy button and no run button. A `move` command SHALL be offered only for states matching `^[a-z][a-z0-9-]*$`.

#### Scenario: Unsafe state name
- **WHEN** `config.yaml` defines a state `done; rm -rf ~`
- **THEN** no `tix move` command for that state SHALL be offered

#### Scenario: No mutation request
- **WHEN** a user opens the board, filters, opens a detail panel and copies a command
- **THEN** the client SHALL have sent only `GET` requests to `/api/plugins/ticket-boardui/`

### Requirement: Filters in the URL
The filter bar SHALL filter by text (key or title), assignee, component, module, type, priority and label, plus a "Mine" shortcut. Filter state SHALL live in the URL query. "Mine" SHALL filter on `assignee` equal to the `hostPerson` from `/header` and SHALL be disabled with a hint when `hostPerson` is absent.

#### Scenario: Shared filter link
- **WHEN** a user opens `/folder/<encodedCwd>/tickets?module=judo-tatami&priority=high`
- **THEN** only tickets with module `judo-tatami` and priority `high` SHALL be shown and the filter bar SHALL show both filters active

#### Scenario: Unknown host user
- **WHEN** no `people` entry matches the host user
- **THEN** "Mine" SHALL be disabled and explain why

### Requirement: Detail panel
The detail panel SHALL render the sections of the `tix show` result it recognises (description and comments through the `ui:markdown-content` primitive, history, relations grouped by configured direction, linked openspec changes opening on the OpenSpec board, attachments), the card fields for anything missing, and the `tix` version. Every other ticket string SHALL render as escaped text.

#### Scenario: Ticket markdown is sanitized
- **WHEN** a ticket description contains `<script>` or an `onerror` attribute
- **THEN** the rendered panel SHALL contain no executable script or event handler

#### Scenario: Partial show result
- **WHEN** the `tix show` result lacks a comments section
- **THEN** the panel SHALL render the other sections and show the comment count from the card

### Requirement: Safe links
Links in the detail panel SHALL be clickable only for `http:` and `https:`; `gs://` and repository references SHALL render as copyable text; any other scheme SHALL render as plain text.

#### Scenario: Unsafe link scheme
- **WHEN** an attachment row points to `javascript:alert(1)`
- **THEN** it SHALL render as plain text, not as a link

### Requirement: Detail errors
With a `detailError` the panel SHALL show the card fields and a matching hint: install `tix`, retry after a timeout, open the ticket with `tix show` for a too-large detail, or use a terminal for an unsafe folder path.

#### Scenario: tix missing hint
- **WHEN** the detail response carries `detailError: "tix_missing"`
- **THEN** the panel SHALL show the card fields and an install hint for `tix`

### Requirement: Newer format banner
When `/board` carries `formatTooNew`, the board SHALL show one banner asking to update the dashboard and no per-card errors.

#### Scenario: Banner instead of errors
- **WHEN** `/board` returns `formatTooNew: true`
- **THEN** one banner SHALL be shown and no card SHALL show an error badge

### Requirement: Live board
The client SHALL refetch the affected cards with `/board?keys=` when it receives `ticket_board_changed` for its folder (the whole board for `keys: "*"`), without a page reload and without losing filter, scroll or open-panel state. While open, it SHALL refresh `/header` every 60 s.

#### Scenario: Terminal move shows up
- **WHEN** `tix move T-1 in-review` runs while the board is open
- **THEN** within 1 s `T-1` SHALL appear in the `in-review` column and the open detail panel SHALL stay open

### Requirement: Git header
The top bar SHALL show the current branch, "N tickets changed, not committed" with the keys, "default branch has newer ticket changes" when reported, and "live updates off" with a refresh button when `liveUpdates` is false.

#### Scenario: Uncommitted changes listed
- **WHEN** the header state lists `T-1` and `T-2` as uncommitted
- **THEN** the header SHALL read "2 tickets changed, not committed" and list both keys

### Requirement: Responsive and accessible
The board SHALL lay out columns horizontally on desktop, wrap them at ≤ 900 px and stack them at ≤ 540 px. Long columns SHALL be virtualized. Cards SHALL be keyboard-focusable and open the detail panel with Enter; copy buttons SHALL carry an accessible name containing the full command. The UI SHALL meet WCAG 2.2 AA contrast in dark and light themes using only `ui-contract.md` tokens.

#### Scenario: Keyboard open
- **WHEN** a keyboard user tabs to a card and presses Enter
- **THEN** that ticket's detail panel SHALL open and receive focus

#### Scenario: Phone width
- **WHEN** the board renders at 375 px width
- **THEN** columns SHALL be stacked vertically with no horizontal page scroll
