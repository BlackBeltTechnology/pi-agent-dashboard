# composer-dock-surfacing Specification

## Purpose
Lets a composer-dock lane, or a plugin, briefly show a single row above the collapsed summary bar. The row draws attention to new session context without expanding the whole dock and without covering the transcript.

## Requirements

### Requirement: A surface shows one row above the collapsed summary bar

A **surface** is a request to show one row: an icon, a title, optional secondary text, at most one action, and a close control. Surfaced rows of the bound session SHALL render only while the dock is live, collapsed, and showing its summary bar. They render inside the dock's own surface, directly above the bar and in flow, and the dock grows upward by their height. They SHALL NOT overlap the transcript, its scrollbar, the editor pane or the composer. A transcript scrolled away from the bottom SHALL keep its scroll position while a row appears or disappears.

While the dock is expanded or peeked, no surfaced row SHALL render. A surface that becomes active during a peek SHALL render when the peek ends. A surface that is still active SHALL render again when the dock collapses.

#### Scenario: Surface on a collapsed dock
- **GIVEN** a collapsed dock showing the summary bar
- **WHEN** a surface becomes active for the bound session
- **THEN** one row SHALL render directly above the summary bar, inside the dock's border
- **AND** the row's bounding box SHALL NOT intersect the transcript's last rendered row or the chat scrollbar

#### Scenario: Expanded dock shows no surfaced row
- **GIVEN** an active surface
- **WHEN** the user expands the dock
- **THEN** no surfaced row SHALL render
- **AND** collapsing the dock again while the surface is active SHALL render the row again

#### Scenario: Surface arriving during a peek waits
- **GIVEN** a collapsed dock whose bar is peeked
- **WHEN** a surface becomes active
- **THEN** no surfaced row SHALL render while the peek shows
- **AND** the row SHALL render when the peek ends

#### Scenario: Scrolled-up transcript keeps its position
- **GIVEN** a transcript the user has scrolled up away from the bottom
- **WHEN** a surfaced row appears or disappears
- **THEN** the transcript's scroll position SHALL be unchanged

#### Scenario: Surface on another session stays hidden
- **GIVEN** an active surface for session A
- **WHEN** session B is bound
- **THEN** B's dock SHALL render no row for A's surface
- **AND** rebinding A while the surface is still active SHALL render the row again

### Requirement: Surfaces never create a dock and stay inert while hidden

A surface SHALL render only in a live dock that already shows a summary bar, which requires at least one lane with visible content. A surface SHALL stay active without rendering in each of these cases:
- the session's dock shows no bar;
- the dock does not render (no live composer, a read-only view);
- the dock is not live (a frozen overlay underlay);
- the chat pane is hidden (the editor in full-width mode).

A time limit SHALL count down only while its row is visible on screen.

#### Scenario: Quiet session gets no dock from a surface
- **GIVEN** a session with no lane content and no YOLO footer
- **WHEN** a plugin surface becomes active for it
- **THEN** no dock and no row SHALL render

#### Scenario: Surface appears once a bar exists
- **GIVEN** an active surface for a session whose dock shows no bar
- **WHEN** a lane gains content and the dock is collapsed
- **THEN** the surfaced row SHALL render above the bar

#### Scenario: Frozen underlay renders no surfaced row
- **GIVEN** an active surface and a route-backed overlay dialog open over a frozen copy of the session view
- **WHEN** the layout settles
- **THEN** the frozen copy's dock SHALL render no surfaced row

#### Scenario: Hidden chat pane pauses the time limit
- **GIVEN** a surfaced row with 10 seconds remaining
- **WHEN** the editor switches to full-width mode for 30 seconds and back
- **THEN** the row SHALL render again with 10 seconds remaining

### Requirement: Surfaces stack by arrival and reveal inline

Surfaced rows SHALL be ordered newest first. At most 2 rows SHALL render. When more surfaces are active, a "+N more" control SHALL render below the rows, where N is the number not shown.

Activating "+N more" SHALL reveal every active row in place without expanding the dock. The revealed state SHALL last until the dock expands or another session is bound, and surfaces arriving while it lasts SHALL also render.

Keys SHALL be scoped by source:
- a surface whose source and key match an active surface SHALL replace it in place;
- a key from one source SHALL never match or affect another source's surfaces.

Each source (a host lane, or one plugin) SHALL have at most one active surface per session. A new key from the same source SHALL end that source's previous surface.

#### Scenario: Two surfaces stack newest first
- **WHEN** a Preview surface becomes active and then a plugin surface becomes active
- **THEN** the plugin row SHALL render above the Preview row

#### Scenario: Third surface folds into +N more
- **GIVEN** two surfaced rows are shown
- **WHEN** a third surface from another source becomes active
- **THEN** the 2 newest rows SHALL render, followed by a "+1 more" control
- **AND** activating "+1 more" SHALL show all 3 rows with the dock still collapsed

#### Scenario: Revealed rows fold back after expand
- **GIVEN** "+1 more" was activated and 3 rows are shown
- **WHEN** the user expands and then collapses the dock
- **THEN** the 2 newest rows and a "+1 more" control SHALL render

#### Scenario: Same key replaces in place
- **GIVEN** an active Preview surface with key `preview:4620`
- **WHEN** the Preview lane requests key `preview:4620` with a new title
- **THEN** exactly one row SHALL render for that key, carrying the new title

#### Scenario: Plugin cannot claim a host key
- **GIVEN** an active Preview surface with key `preview:4620`
- **WHEN** a plugin requests a surface with key `preview:4620`, then the user closes the plugin's row
- **THEN** the Preview row SHALL be unchanged and still render

### Requirement: Surfaced rows are closable and the close is remembered

Every surfaced row SHALL have a close control whose accessible name is "Dismiss <title>". Closing SHALL end the surface and SHALL NOT remove the lane's content or its summary-bar segment. Pressing Escape while focus is inside a surfaced row SHALL close that row and move focus to the summary bar. Activating a surfaced row anywhere outside its action and close controls SHALL do nothing; only the summary bar expands the dock.

What a close does depends on the source:
- **Host lane** (Preview): the close settles that declaration. A settled declaration SHALL NOT surface again for that session, also when it is re-announced. A new declaration surfaces normally (see `composer-dock`, "Preview lane shows the declared server").
- **Plugin**: the close SHALL mute every surface from that plugin for that session for 10 minutes. Requests made during the mute SHALL be refused. The plugin's `onDismiss` callback, when given, SHALL be called once.

Closes and mutes SHALL survive a session reselect and a page reload. They SHALL be discarded when the session no longer exists.

#### Scenario: Close is remembered across reselect
- **GIVEN** the user closed the surfaced Preview row for a declaration of port 4620
- **WHEN** the user selects another session and then this one again
- **THEN** no surfaced row SHALL render for that declaration
- **AND** the summary bar SHALL still show the Preview segment

#### Scenario: Re-announce after a reload stays closed
- **GIVEN** the user closed the surfaced Preview row for a bridge-announced server on port 4620 and reloaded the page
- **WHEN** the bridge re-announces port 4620 with the same path and title
- **THEN** the Preview lane SHALL render and no surfaced row SHALL render

#### Scenario: A new declaration surfaces again
- **GIVEN** the user closed the surfaced Preview row for a declaration of port 4620
- **WHEN** the agent calls `canvas()` for port 4620 again in a later turn
- **THEN** a surfaced Preview row SHALL render

#### Scenario: Closing a plugin row mutes that plugin
- **GIVEN** the user closed plugin P's surfaced row
- **WHEN** P requests another surface with a different key for the same session within 10 minutes
- **THEN** no row SHALL render for it and P's `onDismiss` SHALL have been called once
- **AND** a surface from plugin Q SHALL still render

#### Scenario: Escape closes and returns focus
- **GIVEN** focus is on a surfaced row's action
- **WHEN** the user presses Escape
- **THEN** the row SHALL close and focus SHALL move to the summary bar

#### Scenario: Row body does not expand the dock
- **WHEN** the user clicks a surfaced row's title text
- **THEN** the dock SHALL stay collapsed and the row SHALL stay shown

### Requirement: A surface may carry a clamped, pausable time limit the user can turn off

A surface MAY carry a time limit in milliseconds. The host SHALL clamp it to the range 5 000–60 000 ms. A surface without a time limit SHALL stay until it is closed or its source ends it.

A dashboard setting, "Auto-hide surfaced rows" (on by default), SHALL control time limits. While it is off, every time limit SHALL be ignored and rows stay until closed or ended.

While a time-limited row is visible and the setting is on:
- the row SHALL show the remaining whole seconds, outside any live region;
- the time limit SHALL pause while the pointer rests on the row or focus is inside it, and resume when both leave.

When the time limit runs out, the surface SHALL end, and the lane's content and summary-bar segment SHALL remain.

#### Scenario: Out-of-range time limit is clamped
- **WHEN** a surface requests a time limit of 1 000 ms
- **THEN** the row SHALL stay for at least 5 000 ms of visible time

#### Scenario: Hover pauses the time limit
- **GIVEN** a surfaced row with 3 seconds remaining
- **WHEN** the pointer rests on the row for 10 seconds
- **THEN** the row SHALL still render, showing 3 seconds remaining

#### Scenario: Turning auto-hide off keeps rows
- **GIVEN** "Auto-hide surfaced rows" is off
- **WHEN** a surface with a 5 000 ms time limit renders for 60 seconds
- **THEN** the row SHALL still render and SHALL show no remaining time

#### Scenario: Expiry folds back into the bar
- **WHEN** a Preview surface's time limit runs out
- **THEN** the row SHALL no longer render
- **AND** the summary bar SHALL still show the Preview segment

### Requirement: Surfaces never take focus and announce once per surface

Surfacing a row SHALL NOT move focus. The dock's polite live region SHALL announce a surface's title once, the first time its row renders. It SHALL NOT announce again when the row renders again after the dock was expanded and collapsed. It SHALL NOT announce on a same-key replacement whose title is unchanged.

#### Scenario: Focus stays in the composer
- **GIVEN** focus is in the composer editor
- **WHEN** a surface becomes active and its row renders
- **THEN** focus SHALL remain in the composer editor
- **AND** the live region SHALL announce the row's title once

#### Scenario: Collapse after expand does not re-announce
- **GIVEN** a surface whose title was announced
- **WHEN** the user expands and then collapses the dock
- **THEN** the row SHALL render again and the live region SHALL NOT announce it again

### Requirement: Surfaced rows fit the pane and the phone

On a 375 px viewport, a surfaced row SHALL span the dock's width, and its action and close controls SHALL be at least 44×44 CSS px and fully visible. The title SHALL truncate before the controls shrink. The full title SHALL be available as the row's tooltip.

The "+N more" control SHALL be at least 44×44 CSS px on a 375 px viewport.

When the rows, the bar and the composer card do not fit the chat pane, the transcript SHALL shrink to its minimum bound first. The surfaced rows SHALL then scroll inside the dock and may shrink until hidden. The collapsed dock's bound stays the summary bar plus the YOLO footer. The composer card SHALL stay fully inside the chat pane, and the summary bar SHALL stay fully visible.

#### Scenario: Phone targets
- **WHEN** a surfaced row renders at a 375 px viewport
- **THEN** its action and close controls SHALL each be at least 44×44 CSS px and fully visible

#### Scenario: Short pane keeps the composer visible
- **GIVEN** a 375×320 viewport and a collapsed dock
- **WHEN** three surfaces are active and "+2 more" was activated
- **THEN** the composer card's bounding box SHALL lie within the chat pane's bounding box
- **AND** the summary bar SHALL be fully visible, with the surfaced rows scrolling inside the dock

### Requirement: Plugins surface rows through the public runtime

The public plugin runtime SHALL let a plugin client request a surface for an explicitly named session id. The request carries:
- `sessionId`, which SHALL name a session in the dashboard's session list;
- `key`, at most 64 characters of `[A-Za-z0-9:._-]`;
- a title;
- optional secondary text;
- an optional icon given as MDI path data, as tool-renderer and folder-settings icons are;
- an optional single action (a label and a callback);
- an optional `onDismiss` callback;
- an optional time limit.

The request SHALL return a function that ends the surface. The plugin is the surface's source. It SHALL be identified by the plugin identity of the calling contribution; a call without a plugin identity is a no-op.

A request SHALL be refused, doing nothing and returning a no-op end function, when:
- its session or key is invalid;
- the plugin is muted for that session;
- the plugin's last accepted new surface for that session was less than 30 seconds ago. A same-key replacement (an update of the plugin's current row) is not limited, and a refused request does not restart the window.

Plugin input is untrusted:
- The host SHALL render plugin text as plain text, never as markup.
- It SHALL cap the title at 80 characters, the secondary text at 120 and the action label at 24, each with an ellipsis.
- An icon that is not valid path data SHALL be replaced by a generic icon.
- An action or `onDismiss` callback that throws SHALL leave the dock working.

Outside a host that provides dock surfacing (a test harness), the request SHALL do nothing and return a no-op end function.

#### Scenario: Plugin surface with an action
- **WHEN** a plugin requests a surface for the bound session titled "Subagent review finished" with the action "View"
- **THEN** a row SHALL render with that title and a "View" button
- **AND** activating "View" SHALL call the plugin's callback once

#### Scenario: Surface targets the named session only
- **GIVEN** session B is bound
- **WHEN** a plugin requests a surface for session A
- **THEN** B's dock SHALL render no row for it, and A's collapsed dock SHALL render it when A is bound

#### Scenario: Rate limit per plugin and session
- **GIVEN** plugin P surfaced a row for session A 10 seconds ago
- **WHEN** P requests a surface with a different key for session A
- **THEN** the request SHALL be refused and the existing row SHALL stay unchanged

#### Scenario: Same-key update is not rate-limited
- **GIVEN** plugin P surfaced a row with key `run-1` for session A 5 seconds ago
- **WHEN** P requests key `run-1` again with a new title
- **THEN** the row SHALL show the new title

#### Scenario: Invalid key is refused
- **WHEN** a plugin requests a surface with a 500-character key
- **THEN** no row SHALL render and nothing SHALL be stored

#### Scenario: Plugin text is not markup
- **WHEN** a plugin requests a surface titled `<img src=x onerror=alert(1)>`
- **THEN** the row SHALL show that text literally and no element SHALL be created from it

#### Scenario: Long action label is capped
- **WHEN** a plugin requests an action label of 60 characters at a 375 px viewport
- **THEN** the label SHALL show at most 24 characters with an ellipsis and the close control SHALL stay fully visible

#### Scenario: End function removes the row
- **GIVEN** an active plugin surface
- **WHEN** the plugin calls the returned end function
- **THEN** the row SHALL no longer render
