## ADDED Requirements

### Requirement: Folder entry and board route
For a folder of project type `tix-tickets` the sidebar entry SHALL fetch `/summary` and render nothing while pending or when `isTicketRepo` is false; otherwise it SHALL render "Tickets", with the open count once `/summary` provides it, linking to the full-page `shell-overlay-route` `/folder/:encodedCwd/tickets/*?`. It SHALL refetch `/summary` when `ticket_board_changed` arrives for its folder. `/folder/:encodedCwd/tickets/<KEY>` SHALL open the board with that ticket's detail panel.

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
The folder menu of a ticket folder SHALL offer "Open ticket board", opening the board route. The item SHALL follow the sidebar entry's visibility, so it is absent wherever the entry is not rendered.

#### Scenario: Open from the folder menu
- **WHEN** the user picks "Open ticket board" in a ticket folder's menu
- **THEN** the board route of that folder SHALL open

### Requirement: Off per folder
The board SHALL be switched off per folder only through the existing card-section row `pill-ticket-boardui` ("Tickets pill", Directory Settings › Session cards). When that row resolves to hidden for a folder, the sidebar entry and the "Open ticket board" menu item SHALL NOT render. The board route SHALL show an off notice instead of the board only when the row is hidden by a folder or global setting; a hide decided by Focus mode SHALL NOT block the route (scenarios below).

#### Scenario: Hidden in a folder
- **WHEN** `pill-ticket-boardui` is set to Hide in judo-ng's Directory Settings
- **THEN** judo-ng SHALL show no Tickets entry and no "Open ticket board" item, and other ticket folders SHALL be unchanged

#### Scenario: Focus mode hides only the entry
- **WHEN** Focus mode is on with the built-in profile and the user opens `/folder/<judo-ng>/tickets`
- **THEN** judo-ng SHALL show no Tickets entry and no "Open ticket board" item, and the page SHALL render the board, requesting `/board`, with no off notice

#### Scenario: Deep link while off
- **WHEN** the user opens `/folder/<judo-ng>/tickets` while the row is hidden for judo-ng
- **THEN** the page SHALL show "The ticket board is off for this folder" and a control opening judo-ng's Session cards settings, and no `/board` request SHALL be made

### Requirement: Columns from the workflow

The board SHALL render one column per `workflow.states` entry of `/board` (active states only, `ticket-board-api` "Board returns the state order") in configured order, later `done`-category columns only while "Show closed" is on ("Closed tickets window"). Column headers SHALL use `workflow.labels.<state>` when configured, else the state key. The plugin SHALL contain no project-specific state, type, relation or field names.

#### Scenario: Configured order
- **WHEN** `config.yaml` lists states `backlog, todo, in-progress, in-review, done, not-planned, duplicate`
- **THEN** the visible columns SHALL be `backlog` to `done` in that order, and "Show closed" SHALL add `not-planned` and `duplicate` last, in that order

#### Scenario: Labels configured
- **WHEN** `workflow.labels` maps `in-review` to `Ready For Test`
- **THEN** the `in-review` column header SHALL read "Ready For Test"

### Requirement: Closed tickets window

The first `done`-category column SHALL show only tickets whose `resolved` UTC date is on or after today's UTC date minus 14 days; a done ticket with an empty `resolved` counts as older. One "Show closed" toggle SHALL request `closed=1` and reveal both the older done tickets and every later `done`-category state.

#### Scenario: Old done tickets
- **WHEN** a ticket in `done` has `resolved` 30 days ago
- **THEN** it SHALL be hidden by default and shown in the done column with "Show closed" on

### Requirement: Card content and order
Each card SHALL show key, title, type and priority badges, the assignee name, the parent key, a relation count, up to 3 `referenced_modules` chips plus a count, up to 3 label chips plus a count, and the comment count. Cards in a column SHALL be ordered by ascending `rank`, then `created`, then key in the format core's key order, with unranked cards after ranked ones.

#### Scenario: Unranked last
- **WHEN** a column holds tickets with rank 1000, rank 3000 and no rank
- **THEN** they SHALL render in the order 1000, 3000, unranked

#### Scenario: Label chips
- **WHEN** a ticket has labels `to-be-revised`, `ux`, `backend` and `infra`
- **THEN** its card SHALL show 3 label chips and "+1"

### Requirement: Status tones
Each column header SHALL be a status pill holding the category glyph and the header text, toned by `workflow.tones.<state>` when `/board` returns it (ticket-board-api "Tones are a repo opt-in"), else by the state's category (`todo` neutral, `in-progress` info, `done` success). The column SHALL carry a top rule in that tone, and the detail panel's status pill SHALL use the same tone.

#### Scenario: Tones configured
- **WHEN** `workflow.tones` maps `in-review` to `warning`
- **THEN** the `in-review` column header pill and top rule SHALL use the warning tone

#### Scenario: No tones
- **WHEN** `workflow.tones` is absent and `in-review` is in the `in-progress` category
- **THEN** the `in-review` column header SHALL use the info tone

### Requirement: Priority tones
The priority badge on cards and in the detail panel's Priority field SHALL be toned by the priority's position in `priorities`, split into four equal bands from highest: error, warning, info, neutral. Each band SHALL show its own chevron glyph next to the priority word, so colour is never the only signal. A priority missing from `priorities` SHALL stay untoned.

#### Scenario: Priority bands
- **WHEN** `priorities` is `blocker, critical, major, moderate, minor, trivial`
- **THEN** `blocker` and `critical` badges SHALL use the error tone, `major` warning, `moderate` and `minor` info, and `trivial` neutral

### Requirement: Read-only interaction

The board SHALL offer no control that changes a ticket: cards are not draggable and no move, claim, comment, reorder, create or edit action exists. The detail panel SHALL show a "Commands" block with the `tix` commands for the ticket (`tix move <KEY> <state>`, `tix claim <KEY>`, `tix note <KEY> "<text>"`, `tix edit <KEY>`, where `<text>`, `<reason>` and the `--of <KEY>` value are placeholders to replace), each with a copy button and no run button.

#### Scenario: No mutation request
- **WHEN** a user opens the board, filters, opens a detail panel and copies a command
- **THEN** the client SHALL have sent only `GET` requests to `/api/plugins/ticket-boardui/`

### Requirement: Offered commands follow the workflow

With no transition graph, the Commands block SHALL offer `tix move <KEY> <state>` for every state in `workflow.states` other than the ticket's current status that matches `^[a-z][a-z0-9_-]*$`, in configured order. A target ranked before the current status by `/board`'s `stateRank` (a backward move; `tix` warns `move-backward`) SHALL be marked `↩` (e.g. "↩ in-progress"), also in the accessible name.

#### Scenario: Any state is offered
- **WHEN** a `todo` ticket is shown with the template workflow
- **THEN** the block SHALL offer moves to `backlog`, `in-progress`, `in-review`, `done`, `not-planned` and `duplicate`, and no move to `todo`

#### Scenario: Backward targets marked
- **WHEN** an `in-review` ticket is shown with the template workflow
- **THEN** `backlog`, `todo` and `in-progress` SHALL be marked `↩`, and `done`, `not-planned` and `duplicate` SHALL be unmarked

#### Scenario: Closed states rank equal
- **WHEN** a `done` ticket is shown with the template workflow
- **THEN** `not-planned` and `duplicate` SHALL be unmarked, and `backlog`, `todo`, `in-progress` and `in-review` SHALL be marked `↩`

#### Scenario: Unsafe state name
- **WHEN** `config.yaml` defines a state `done; rm -rf ~`
- **THEN** no `tix move` command for that state SHALL be offered

### Requirement: Move command placeholders and chips

A `done`-category move target other than the first `done`-category state SHALL carry `--reason "<reason>"`; a target named `duplicate` SHALL also carry `--of <KEY>` (a name `tix` reserves). With more than 4 move targets the block SHALL show one `tix move <KEY> <state>` command line plus one copyable chip per target state, each copying the full command for that state (with its `↩` mark, `--reason` and `--of` parts); with 4 or fewer it SHALL show one command line per target.

#### Scenario: Later done state carries a reason
- **WHEN** the `todo` ticket `T-1` is shown with the template workflow
- **THEN** the `not-planned` command SHALL be `tix move T-1 not-planned --reason "<reason>"`, the `duplicate` command `tix move T-1 duplicate --of <KEY> --reason "<reason>"` (`<KEY>` the placeholder for the original ticket), and the `done` command SHALL carry no `--reason`

#### Scenario: Chips above 4 targets
- **WHEN** a ticket has 6 offered move targets
- **THEN** the block SHALL show one `tix move <KEY> <state>` line and 6 copyable state chips

### Requirement: Claim command follows the start state

`tix claim <KEY>` SHALL be offered for every unassigned ticket in an active state, including one already in `workflow.start` (`tix` then assigns without a move, ticket-cli "Claim and release"). When the status ranks after `workflow.start` (the claim's move would be backward, which `tix` refuses without the flag) the offered command SHALL be `tix claim <KEY> --backward`, marked `↩`.

#### Scenario: Claim from the backlog
- **WHEN** an unassigned `backlog` ticket is shown and `workflow.start` is `in-progress`
- **THEN** the block SHALL offer `tix claim <KEY>` without a `↩` mark

#### Scenario: Backward claim
- **WHEN** an unassigned `in-review` ticket is shown and `workflow.start` is `in-progress`
- **THEN** the block SHALL offer `tix claim <KEY> --backward`, marked `↩`, and no plain `tix claim <KEY>`

#### Scenario: Claim in the start state
- **WHEN** an unassigned ticket is `in-progress` and `workflow.start` is `in-progress`
- **THEN** the block SHALL offer `tix claim <KEY>` without a `↩` mark and without `--backward`

#### Scenario: No claim of an assigned ticket
- **WHEN** a `todo` ticket is assigned to `ada`
- **THEN** no `tix claim` command SHALL be offered

### Requirement: Filters in the URL
The filter bar SHALL filter by text (key or title), status, assignee, component, module, type, priority and label. Filter state SHALL live in the URL query. There SHALL be no "Mine" shortcut in v1.

#### Scenario: Shared filter link
- **WHEN** a user opens `/folder/<encodedCwd>/tickets?module=judo-tatami&priority=high`
- **THEN** only tickets with module `judo-tatami` and priority `high` SHALL be shown and the filter bar SHALL show both filters active

#### Scenario: Own tickets via the assignee filter
- **WHEN** a user opens `/folder/<encodedCwd>/tickets?assignee=ada`
- **THEN** only tickets assigned to `ada` SHALL be shown, and the filter bar SHALL offer no "Mine" control

### Requirement: Status filter
The status filter SHALL offer every `workflow.states` entry in configured order, shown with its header text and tone, including states with no tickets. Choosing statuses SHALL narrow the board to those columns in configured order. Choosing a `done`-category state after the first one SHALL turn "Show closed" on.

#### Scenario: Two statuses
- **WHEN** a user opens `/folder/<encodedCwd>/tickets?status=in-review&status=backlog`
- **THEN** only the `backlog` and `in-review` columns SHALL be shown, in configured order, and the filter bar SHALL show both as active filters

#### Scenario: Not planned turns Show closed on
- **WHEN** "Show closed" is off and the user chooses `not-planned`, a `done`-category state after `done`
- **THEN** "Show closed" SHALL turn on and the `not-planned` column SHALL be shown

### Requirement: Filter semantics
Different filters SHALL combine with AND. A filter key repeated in the URL (`label=a&label=b`) SHALL match any of its values. The text filter SHALL match a case-insensitive substring of the key or the title. A URL value that matches no ticket SHALL stay shown as an active filter with zero results.

#### Scenario: Several values of one filter
- **WHEN** a user opens `/folder/<encodedCwd>/tickets?label=ux&label=backend&priority=high`
- **THEN** only `high`-priority tickets carrying `ux` or `backend` SHALL be shown

#### Scenario: Case-insensitive text
- **WHEN** the text filter is `jng-12`
- **THEN** tickets `JNG-12` and `JNG-120` SHALL be shown

#### Scenario: Unknown value kept
- **WHEN** a user opens a board URL with `module=no-such-module`
- **THEN** the filter bar SHALL show that filter active and the board SHALL show zero tickets

### Requirement: Former filter values map to current names
A URL `status`, `type` or `priority` value that is a key of the matching `/board` `formerNames` map SHALL filter as the mapped current name, as the search tool does (`add-ticket-handling-tool` "Filter values use current names"). The filter bar SHALL show the current name and a visible notice naming both ("in-review is now review"), and the URL SHALL be updated to the current name. A value in no map and matching no ticket SHALL stay as "Unknown value kept".

#### Scenario: Former status value in a shared link
- **WHEN** `/board` `formerNames.status` is `{in-review: "review"}` and a user opens a board URL with `status=in-review`
- **THEN** the board SHALL show the `review` column, the filter bar SHALL show `review` active with the notice "in-review is now review", and the URL SHALL carry `status=review`

### Requirement: Detail panel
The detail panel SHALL render the `tix show` sections it recognises and SHALL NOT depend on any beyond the title and description: description and comments through `ui:markdown-content`, history, relations grouped by configured direction, linked openspec changes opening on the OpenSpec board, PRs and commits, attachments. It SHALL show the card fields for anything missing and the `tix` version. Every other ticket string SHALL render as escaped text.

#### Scenario: Ticket markdown is sanitized
- **WHEN** a ticket description contains `<script>` or an `onerror` attribute
- **THEN** the rendered panel SHALL contain no executable script or event handler

#### Scenario: Partial show result
- **WHEN** the `tix show` result lacks a comments section
- **THEN** the panel SHALL render the other sections and show the comment count from the card

#### Scenario: Unrecognised section shape
- **WHEN** the `tix show` result carries `history` in a shape the panel does not recognise
- **THEN** the panel SHALL render the title, the description, every recognised section and the card fields, omit `history`, and show no error

### Requirement: Safe links
Links in the detail panel SHALL be clickable only for `http:` and `https:`; Git LFS attachment paths (`attachments/<id>-<name>`) and repository references SHALL render as copyable text; any other scheme SHALL render as plain text.

#### Scenario: LFS attachment path
- **WHEN** an attachment row's location is `attachments/58123-screenshot.png`
- **THEN** it SHALL render as copyable text, not as a link

#### Scenario: Unsafe link scheme
- **WHEN** an attachment row points to `javascript:alert(1)`
- **THEN** it SHALL render as plain text, not as a link

### Requirement: Detail errors
With a `detailError` the panel SHALL show the card fields and a matching hint: reinstall or update the dashboard when its bundled `tix` is missing, retry after a timeout, open the ticket with `tix show <KEY>` in a terminal for a too-large detail or a `tix_failed` (naming the `tixCode` when present). A 503 `busy` answer SHALL show the card fields and a "busy, retry" hint with a retry button.

#### Scenario: Busy detail
- **WHEN** `/ticket` answers 503 `busy`
- **THEN** the panel SHALL show the card fields, a "busy" hint and a retry button that refetches `/ticket`

#### Scenario: tix error hint
- **WHEN** the detail response carries `detailError: "tix_failed"` and `tixCode: "validation-failed"`
- **THEN** the panel SHALL show the card fields, `validation-failed`, and the command `tix show <KEY>` to run in a terminal

#### Scenario: Deep link to an unreadable ticket
- **WHEN** the user opens `/folder/<encodedCwd>/tickets/T-3` and `/ticket` answers 404 `unreadable_ticket`
- **THEN** the board SHALL show that the ticket could not be read, with the diagnostic message, instead of a detail panel

#### Scenario: tix missing hint
- **WHEN** the detail response carries `detailError: "tix_missing"`
- **THEN** the panel SHALL show the card fields and a hint to reinstall or update the dashboard

### Requirement: Partial detail
When a `detail_too_large` response carries `partial`, the panel SHALL show, before the card fields, a warning that the ticket is too large to show everything here, naming what is shown and what is not, with the copyable command `tix show <KEY>`. It SHALL then render the partial `show` sections, marking a cut description ("first N of M characters"), fewer comments than the total ("latest N of M") and each shortened comment.

#### Scenario: Partial too-large ticket
- **WHEN** the response carries `detail_too_large` and `partial` with a description cut at 15,979 of 29,116 characters and 2 of 2 comments
- **THEN** the panel SHALL show the warning first, the description with "first 15,979 of 29,116 characters", both comments, and history, OpenSpec changes, pull requests, commits and attachments named as not shown

### Requirement: Read errors
When `/board` returns `diagnostics`, the top bar SHALL show "N tickets could not be read" (N = `diagnosticsTotal`), opening a list of each key with its plain-text message. When `diagnosticsTotal` exceeds the returned entries, the list SHALL end with "and M more — run tix validate" (M = `diagnosticsTotal` minus the entries shown). Cards SHALL carry no error badge.

#### Scenario: More errors than returned
- **WHEN** `/board` returns 200 `diagnostics` and `diagnosticsTotal: 500`
- **THEN** the top bar SHALL read "500 tickets could not be read" and the list SHALL show 200 entries followed by "and 300 more — run tix validate"

#### Scenario: Unreadable ticket listed
- **WHEN** `/board` returns `diagnostics` for `T-2` with the message `invalid frontmatter`
- **THEN** the top bar SHALL read "1 ticket could not be read" and its list SHALL show `T-2` with `invalid frontmatter`

### Requirement: Live board

The client SHALL refetch the affected cards with `/board?keys=` when it receives `ticket_board_changed` for its folder (the whole board for `keys: "*"`), and refetch the open detail panel when its key is affected, without a page reload and without losing filter, scroll or open-panel state. While open, it SHALL refresh `/header` every 60 s.

#### Scenario: Terminal move shows up
- **WHEN** `tix move T-1 in-review` runs while the board is open
- **THEN** within 1 s `T-1` SHALL appear in the `in-review` column and the open detail panel SHALL stay open

#### Scenario: Open panel follows its ticket
- **WHEN** the detail panel of `T-1` is open and `tix note T-1 "x"` runs
- **THEN** the panel SHALL refetch `/ticket?key=T-1` within 1 s and stay open

### Requirement: Live board drops and repairs cards

After a key refetch the client SHALL drop the cards listed in `removedKeys` and the cards whose keys it lists in `diagnostics`, and SHALL refetch the whole board when it lists a key in `diagnostics` or returns a card for a key on the read-error list, so the list and N stay exact.

#### Scenario: Deleted ticket leaves the board
- **WHEN** a refetch answers with `removedKeys: ["T-2"]`
- **THEN** the card for `T-2` SHALL no longer be shown

#### Scenario: Ticket breaks while the board is open
- **WHEN** `T-3`'s frontmatter becomes malformed and the refetch lists `T-3` in `diagnostics`
- **THEN** the client SHALL refetch the whole board, the card for `T-3` SHALL no longer be shown and the read-error list SHALL name `T-3`

#### Scenario: Fixed ticket leaves the read-error list
- **WHEN** `T-3` is on the read-error list and a refetch returns a card for `T-3`
- **THEN** the client SHALL refetch the whole board and `T-3` SHALL no longer be on the read-error list

### Requirement: Git header
The top bar SHALL show the current branch (when the header reports one), "N tickets changed, not committed" with the keys, "default branch has newer ticket changes" when reported, and "live updates off" with a refresh button when `liveUpdates` is false.

#### Scenario: Uncommitted changes listed
- **WHEN** the header state lists `T-1` and `T-2` as uncommitted
- **THEN** the header SHALL read "2 tickets changed, not committed" and list both keys

### Requirement: Responsive and accessible
The board SHALL lay out columns horizontally on desktop, wrap them at ≤ 900 px and stack them at ≤ 540 px. Columns SHALL be virtualized: a column holding 1,000 cards SHALL mount at most 60 card elements at once. Cards SHALL be keyboard-focusable and open the detail panel with Enter; copy buttons SHALL carry an accessible name containing the full command. The UI SHALL meet WCAG 2.2 AA contrast in dark and light themes using only `ui-contract.md` tokens.

#### Scenario: Keyboard open
- **WHEN** a keyboard user tabs to a card and presses Enter
- **THEN** that ticket's detail panel SHALL open and receive focus

#### Scenario: Long column
- **WHEN** a column holds 1,000 cards
- **THEN** at most 60 card elements SHALL be mounted, and scrolling the column to its end SHALL show the last card

#### Scenario: Phone width
- **WHEN** the board renders at 375 px width
- **THEN** columns SHALL be stacked vertically with no horizontal page scroll
