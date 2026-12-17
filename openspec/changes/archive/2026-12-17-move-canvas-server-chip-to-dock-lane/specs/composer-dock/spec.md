# Spec Delta

## ADDED Requirements

### Requirement: Preview lane shows the declared server

A live dock SHALL render a **Preview** lane while the bound session's canvas state holds a declared server (from a `canvas` server or loopback-URL declare, or a bridge `canvas_server_declare`). The lane SHALL NOT be expandable in row layout. In compact mode it is a disclosure chip like every other lane, and its sheet holds the row. Its row SHALL show:
- the server's title, or "Preview dev server" when none was declared, capped at 32ch with an ellipsis;
- the address `127.0.0.1:<port><path>` as secondary text, omitting a root or absent path;
- an **Open** action.

The `127.0.0.1:<port>` part SHALL NOT shrink; only the path, then the title, truncates. The row's Open action SHALL have the accessible name `<title> — 127.0.0.1:<port><path>` followed by "Tap to probe 127.0.0.1 and open a restricted preview". Activating Open SHALL probe the loopback port and open the restricted preview exactly as the former server chip did:
- no fetch or probe happens before the activation;
- while the probe runs, the action is disabled;
- a refused connection shows "Server not running" in the row;
- no response within 3 000 ms shows "Server not responding" in the row;
- in either failure case, no preview opens.

The full title SHALL be the row's tooltip. The lane's plain-text summary SHALL be `1 preview server`.

Each declaration SHALL surface at most once per session. A declaration's identity is the `canvas` declare's id, or the port for a bridge announcement without one, so a re-announce with a new path or title is the same declaration. When the lane sees a declaration that is not yet settled, it SHALL request a surface (see `composer-dock-surfacing`) with no time limit. A declaration is settled when it was closed or opened. The request applies whether the dock is collapsed or expanded at that moment, and also when the lane first sees the declaration on a later session bind. A surfaced Preview row carries the same Open action and status text as the lane row. The surface SHALL end when Open opens the preview. A failed probe SHALL keep the surfaced row, showing the status text.

The lane SHALL leave no trace when the canvas state holds no server. A dock that is not live (a frozen underlay) SHALL render no Preview lane.

#### Scenario: Declared server adds the lane
- **GIVEN** a bound session with an expanded dock
- **WHEN** the session's canvas state gains a server on port 4620 titled "KeyConnect admin mock"
- **THEN** a Preview lane SHALL render with "KeyConnect admin mock", `127.0.0.1:4620` and an Open action
- **AND** no element SHALL render in the slot above the dock for it

#### Scenario: Open probes only on activation
- **WHEN** the Preview lane renders for port 4620
- **THEN** no request to the port SHALL be made
- **AND** activating Open SHALL make exactly one probe and, when it is reachable, open the restricted preview

#### Scenario: Server not running
- **WHEN** the user activates Open and the probe is refused
- **THEN** the row SHALL show "Server not running" and no preview SHALL open

#### Scenario: New server surfaces on a collapsed dock
- **GIVEN** a collapsed dock
- **WHEN** a server on port 4620 is declared and its key is not closed
- **THEN** a surfaced Preview row SHALL render above the summary bar with Open and a close control
- **AND** a successful Open SHALL end the surface

#### Scenario: Failed probe keeps the surfaced row
- **GIVEN** a surfaced Preview row on a collapsed dock
- **WHEN** the user activates its Open and the probe is refused
- **THEN** the surfaced row SHALL stay and show "Server not running"

#### Scenario: Server declared while expanded surfaces on collapse
- **GIVEN** an expanded dock
- **WHEN** a server on port 4620 is declared and the user then collapses the dock
- **THEN** a surfaced Preview row SHALL render above the summary bar

#### Scenario: Re-announce does not resurface a closed row
- **GIVEN** the user closed the surfaced Preview row for a bridge-announced server on port 4620
- **WHEN** the bridge re-announces port 4620 with a new title
- **THEN** the Preview lane SHALL show the new title
- **AND** no surfaced row SHALL render

#### Scenario: Opened server does not surface again on reselect
- **GIVEN** the user opened the server from its surfaced Preview row
- **WHEN** the user selects another session and then this one again
- **THEN** no surfaced row SHALL render for that declaration

#### Scenario: Server declared on an unbound session surfaces on bind
- **GIVEN** session B is bound and its dock is collapsed
- **WHEN** session A declares a server, and the user then binds A with A's dock collapsed
- **THEN** A's dock SHALL show a surfaced Preview row

#### Scenario: Compact mode opens through the Preview sheet
- **GIVEN** a 375 px viewport with a collapsed dock and a declared server, and no surfaced row
- **WHEN** the user taps the summary bar, then the Preview chip
- **THEN** the Preview sheet SHALL show the title, the address and Open
- **AND** activating Open SHALL run the probe (three taps in total)

#### Scenario: No dock, no server affordance
- **GIVEN** a declared server and no live composer (or the editor in full-width mode)
- **WHEN** the layout settles
- **THEN** no server chip or overlay SHALL render anywhere

## MODIFIED Requirements

### Requirement: Lanes render only with content, in a fixed order

The dock SHALL render these lanes, each only when it has content, top to bottom: Processes, Changes, OpenSpec, Preview, Queue, Side thread, Context. The Changes lane has content when the session is a worktree session or has changed files. The Preview lane has content while the session's canvas state holds a declared server. The Side thread lane has content while the session has a side thread (hand-offs keep it) or while the user keeps an empty lane open after `/btw` or re-sync; an empty lane hides when the user collapses it. The YOLO footer SHALL be the dock's last line. Each lane SHALL be exposed as `role="group"` with an accessible name equal to its label.

#### Scenario: Lane order
- **WHEN** the bound session has running work, changed files, an attached change, a declared server, two follow-ups, a side thread and a `composer-context-group` contribution
- **THEN** the lanes SHALL render in the order Processes, Changes, OpenSpec, Preview, Queue, Side thread, Context

#### Scenario: Empty lane leaves no trace
- **WHEN** the bound session has no queued follow-ups
- **THEN** no Queue lane, label or container SHALL render

#### Scenario: No side thread leaves no trace
- **WHEN** the bound session has no side thread (never started, or cleared) and no empty lane is held open
- **THEN** no Side thread lane, label or container SHALL render

#### Scenario: Lane stays after a hand-off
- **WHEN** the user hands the thread off to the main agent
- **THEN** the Side thread lane SHALL stay, showing the thread with its sent exchanges marked

#### Scenario: Empty lane hides on collapse
- **WHEN** the user opens the lane with a bare `/btw` (or re-syncs) and collapses it without asking
- **THEN** the lane SHALL no longer render

### Requirement: Dock collapses to a one-line summary bar

When the dock has at least one lane with visible content, it SHALL offer a **Hide** control on its top edge, named "Hide session context". Activating Hide SHALL collapse the dock: the lane region (lane rows, or in compact mode the chips and any open sheet) SHALL be hidden, and one **summary bar** SHALL render in its place. The bar is a single button with `aria-expanded="false"` and `aria-controls` naming the hidden lane region. It shows each visible lane's plain-text summary on one line, and it contains no lane actions. The segments follow lane order, except the Preview lane's segment, which SHALL be pinned at the bar's end and never shrink. The other segments SHALL truncate at their end before it. The bar's accessible name SHALL list the summaries in the same order as they are shown. Separators SHALL appear only between two visible segments. A lane whose content renders nothing (a `hideWhenEmpty` lane) SHALL contribute nothing to the bar. A dock whose lanes all render nothing, or that has only the YOLO footer, SHALL show neither Hide nor a bar.

#### Scenario: Hide collapses the lanes
- **WHEN** the dock of a main-checkout session shows the Changes (`3 files changed +1 −0`), OpenSpec and Context lanes and the user activates Hide
- **THEN** the lane rows SHALL be hidden and one summary bar SHALL show each lane's plain-text summary (`3 files changed +1 −0`, the OpenSpec summary, `plugin context`) in that order
- **AND** the bar SHALL report `aria-expanded="false"` and its accessible name SHALL start with "Session context"

#### Scenario: Worktree branch stays in the bar
- **WHEN** a worktree session on branch `os/x` with 4 changed files totalling +120 −33 is collapsed
- **THEN** the bar's Changes segment SHALL read `os/x 4 files +120 −33`

#### Scenario: Empty plugin lane leaves no trace in the bar
- **WHEN** the Context lane's claims all render nothing and the dock is collapsed
- **THEN** the bar SHALL contain no Context segment and no stray separator

#### Scenario: Bar never wraps
- **WHEN** the dock is collapsed in a 375 px viewport and the lane summaries are wider than the bar
- **THEN** the bar SHALL stay one line high and be 44 px tall
- **AND** it SHALL truncate the end of the unpinned segments, never the pinned Preview segment

#### Scenario: Preview segment stays visible on a phone
- **WHEN** the dock is collapsed in a 375 px viewport with Processes, Changes, OpenSpec, Preview and Context summaries wider than the bar
- **THEN** the `1 preview server` segment SHALL be fully visible at the bar's end
- **AND** the other segments SHALL be truncated before it

#### Scenario: Preview-only bar has no stray separator
- **WHEN** the only lane with content is Preview and the dock is collapsed
- **THEN** the bar SHALL show `1 preview server` with no separator before it

#### Scenario: Footer-only dock has nothing to collapse
- **WHEN** YOLO is active and no lane has content
- **THEN** the dock SHALL render no Hide control and no summary bar

### Requirement: Dock replaces the composer strip in other capabilities

Where another capability names the composer strip's OpenSpec group, its Git group, or the session-actions strip, those SHALL mean the dock's OpenSpec lane, Changes lane and dock. The context strip or queue panel as parts of the composer stack SHALL mean the dock, and the status row SHALL mean the toolbar's working-status word. The `access-grant-yolo` composer strip SHALL mean the YOLO footer. A canvas server chip named by another capability SHALL mean the dock's Preview lane. Where no live dock renders (no live composer, the editor in full-width mode, a frozen underlay), a surfaced server chip SHALL have no visible affordance until a live dock renders again.

#### Scenario: Worktree actions location
- **WHEN** a worktree session is bound
- **THEN** the worktree actions that `worktree-lifecycle` places in the composer strip's Git group SHALL render in the Changes lane header

#### Scenario: Canvas chip tray anchor
- **WHEN** the canvas chip tray (the mobile tap-to-open chip) anchors above the live composer stack
- **THEN** it SHALL render in the chip slot directly above the dock, or directly above the composer card when no dock renders

#### Scenario: Server chip location
- **WHEN** `auto-canvas` surfaces the server chip for a declared server
- **THEN** it SHALL render as the dock's Preview lane, not in the chip slot

#### Scenario: Server chip without a live dock
- **GIVEN** a declared server and the editor in full-width mode
- **WHEN** the layout settles
- **THEN** no server affordance SHALL render
- **AND** returning to split mode SHALL show the Preview lane

### Requirement: Resting on the collapsed bar peeks the dock as an overlay

On devices matching `(hover: hover) and (pointer: fine)`, resting on the collapsed summary bar SHALL peek the dock. The dwell and speed values are the session actions menu hover strip's: at least 300 ms on the bar, with speed below 0.4 px/ms over the most recent 100 ms. Unlike the strip, the bar button itself arms: the bar is the hover zone the user asked for, and clicking it pins. Leaving the bar first cancels.

A peek SHALL show the lane region exactly as when expanded (rows, or chips and sheet in compact mode, with the same open lane), as an overlay that grows upward over the transcript. It SHALL NOT reflow the transcript, move the composer card, move focus, or refetch lane data.

The bar SHALL NOT arm:
- without fine hover;
- while a pointer button is pressed;
- while a dialog is open;
- while a dock menu opened by click or keyboard is open;
- while a surfaced row renders above it (see `composer-dock-surfacing`); clicking the bar still expands the dock;
- on a dock that is not live for its session (a frozen transition underlay).

A peek SHALL end when the dock binds to another session.

The overlay and the summary bar SHALL read as one joined surface:
- only the overlay's outer top corners are rounded;
- the dock's own top edge shows no border or rounded corner while peeking;
- the overlay's side edges align with the dock's, and the seam is a single hairline;
- no overlay shadow falls on the bar;
- the bar shows no hover fill while peeking.

The overlay SHALL stack above the chat pane's floating scroll controls, while the composer card keeps covering the dock's lower edge.

#### Scenario: Dwell peeks the dock
- **WHEN** the dock is collapsed and the pointer rests on the summary bar for 300 ms below the speed cutoff
- **THEN** the lane region SHALL render as an overlay above the bar
- **AND** the composer card's position and the transcript's scroll position SHALL be unchanged
- **AND** keyboard focus SHALL remain where it was

#### Scenario: No peek while a surfaced row shows
- **GIVEN** a collapsed dock showing one surfaced row above the bar
- **WHEN** the pointer rests on the summary bar for 300 ms below the speed cutoff
- **THEN** the dock SHALL NOT peek
- **AND** clicking the bar SHALL expand the dock

#### Scenario: Fast pass toward the composer does not peek
- **WHEN** the pointer crosses the summary bar toward the composer input at 1.5 px/ms without stopping
- **THEN** the dock SHALL NOT peek

#### Scenario: Compact peek shows chips and sheet
- **WHEN** the composer column is 480 px wide, the Changes lane was last open, and the collapsed bar is peeked
- **THEN** the overlay SHALL show the summary chips with the Changes sheet open below them

#### Scenario: Tall content scrolls inside the overlay
- **WHEN** the peeked lanes are taller than the chat pane space above the composer card
- **THEN** the overlay SHALL be no taller than that space and SHALL scroll internally

#### Scenario: Touch never peeks
- **WHEN** the device has no fine hover and the user taps the summary bar
- **THEN** the dock SHALL expand without a peek stage

#### Scenario: Peek overlay joins the bar as one surface
- **WHEN** the collapsed dock is peeked
- **THEN** the dock root SHALL show no top border and no top rounding
- **AND** the overlay SHALL carry the top rounding and an upward-only shadow
- **AND** the bar SHALL show no hover fill

#### Scenario: Peek overlay covers the chat scroll button
- **WHEN** the collapsed dock is peeked while the chat shows its scroll-to-bottom button behind the overlay
- **THEN** the overlay SHALL paint above that button
- **AND** the composer card SHALL still paint above the dock's lower edge

### Requirement: Dock announces counts, never ticking times

The dock SHALL announce changes in its lanes' counts, and each surfaced row's title once (see `composer-dock-surfacing`), through one polite live region that is a sibling of the lanes. Elapsed times, a surfaced row's remaining seconds, and other text that changes on a clock SHALL NOT be inside any live region.

#### Scenario: Count change announced
- **WHEN** a third background process starts
- **THEN** the dock's live region SHALL announce the new background count once

#### Scenario: Elapsed tick is silent
- **WHEN** a row's elapsed time advances from 59s to 1m 0s
- **THEN** no live region SHALL change its content

#### Scenario: Surfaced row countdown is silent
- **WHEN** a surfaced row's remaining time advances from 12s to 11s
- **THEN** no live region SHALL change its content

### Requirement: Dock renders above the composer card when it has content

When the chat view is bound to a session, the composer is shown, and at least one lane or the YOLO footer has content, a composer dock SHALL render directly above the composer card, as one surface inset from the card's sides and joined to its top edge. Otherwise no dock SHALL render. A read-only (archived) session view shows no composer and therefore no dock.

#### Scenario: Dock appears with content
- **WHEN** the bound session has one background process and nothing else
- **THEN** one dock SHALL render directly above the composer card, containing a Processes lane

#### Scenario: Dock and card read as one connected panel
- **WHEN** the dock renders above the composer card
- **THEN** the dock SHALL be inset from the card's sides, its bottom edge SHALL sit under the card's top edge with no visible gap between them, and no full-width divider line SHALL cross the dock

#### Scenario: Quiet session has no dock
- **WHEN** the bound session's folder has no OpenSpec directory, the session has no `gitWorktree`, and the session has no running work, changed files, declared server, queued follow-ups, plugin context or active YOLO
- **THEN** no dock SHALL render

#### Scenario: Declared server alone shows the dock
- **WHEN** the bound session's only dock content is a declared server
- **THEN** the dock SHALL render with the Preview lane

#### Scenario: Worktree session with no other content still shows the Changes lane
- **WHEN** the bound session has `gitWorktree` set and no other dock content
- **THEN** the dock SHALL render with the Changes lane carrying the worktree identity and worktree actions

#### Scenario: Read-only archived view has no dock
- **WHEN** an archived session is opened read-only while YOLO is active
- **THEN** no dock and no YOLO footer SHALL render in its content area
