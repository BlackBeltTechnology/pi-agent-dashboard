# Spec Delta

## MODIFIED Requirements

### Requirement: Canvas chip tray sits in the chat column above the composer dock

The canvas chip tray SHALL hold only the mobile tap-to-open chip (for a pending file or URL target). A declared server SHALL NOT render in the tray; it renders as the composer dock's Preview lane (see `composer-dock`).

The tray SHALL render in a content-height slot inside the live session's chat column, directly above the composer dock (or directly above the composer card when no dock renders). The slot SHALL take no height while no chip exists. A chip appearing, changing or disappearing SHALL NOT move the header, toolbar, dock or composer. The transcript's viewport height MAY change by the chip's own height. A transcript the user has scrolled away from the bottom SHALL keep its scroll position while a chip appears or disappears.

The tray SHALL stay within the composer's horizontal extent (the dock's, or the composer card's when no dock renders). It SHALL NOT overlap the transcript, its scrollbar, the editor pane, the dock or the dock's Hide handle, and SHALL truncate long labels rather than widen. In the in-column slot the tray SHALL align to the slot's left edge (the dock's `mx-5` inset); the fixed fallback stays bottom-right. The slot's chips SHALL be reachable by assistive technology (the slot SHALL NOT be hidden from the accessibility tree). A frozen (overlay-underlay) session view SHALL NOT provide the slot.

When no live composer is mounted, or the chat pane is hidden because the editor is in full-width mode, the tray SHALL rest as a fixed overlay at the viewport's bottom-right inset with these properties:
- clear of the device safe-area inset;
- never wider than the viewport minus its inset;
- stacked below composer popovers, dialogs and toasts;
- only the chips receive pointer input; the tray's empty area lets pointer events through to the content beneath.

#### Scenario: Declared server never enters the tray
- **GIVEN** a desktop or mobile session view with a live composer
- **WHEN** the session's canvas state gains a server chip
- **THEN** no element SHALL render in the chip slot or in a fixed overlay for it
- **AND** the composer dock SHALL show a Preview lane for it

#### Scenario: Mobile tap-to-open chip floats too
- **GIVEN** a mobile viewport with a pending canvas file target
- **WHEN** the tap-to-open chip is shown
- **THEN** it appears in the slot above the composer without covering the transcript or shifting the header
- **AND** tapping it still opens the target in the foreground

#### Scenario: Chip appearing does not move the toolbar
- **GIVEN** a mobile session view with no canvas chip
- **WHEN** the tap-to-open chip appears
- **THEN** the header and toolbar bounding boxes are unchanged
- **AND** the chip is visible directly above the composer dock

#### Scenario: Tray follows a growing composer stack
- **GIVEN** a tap-to-open chip is shown above the composer stack
- **WHEN** the stack grows (multi-line draft or a queued follow-up row)
- **THEN** the chip's bottom edge stays above the stack's top edge

#### Scenario: Tray does not flash before it is positioned
- **GIVEN** a live composer stack is mounted
- **WHEN** a chip first appears
- **THEN** the tray is never visible at a position that overlaps the composer stack

#### Scenario: Tray stays above the soft keyboard
- **GIVEN** a mobile viewport with a chip shown
- **WHEN** the soft keyboard opens and shrinks the visual viewport
- **THEN** the chip stays visible above the composer stack

#### Scenario: Composer popover paints above the tray
- **GIVEN** a tap-to-open chip is shown
- **WHEN** the user opens the composer's model selector
- **THEN** the popover is painted above the chip

#### Scenario: Tray does not cover the transcript or scrollbar
- **GIVEN** a tap-to-open chip is shown and the chat is pinned to the bottom
- **WHEN** the layout settles
- **THEN** the tray's bounding box does not intersect the transcript's last rendered row nor the chat scrollbar
- **AND** the tray's horizontal extent lies within the composer's horizontal extent

#### Scenario: Composer stays fully visible on a short pane with two chips
- **GIVEN** a 375×320 viewport with the tap-to-open chip shown and a declared server
- **WHEN** the layout settles
- **THEN** only the tap-to-open chip renders in the tray and the server renders as the dock's Preview lane
- **AND** the composer card's bounding box lies within the chat pane's bounding box
- **AND** the transcript MAY shrink to its minimum bound to make room

#### Scenario: Tray stays inside the chat column with the editor open
- **GIVEN** a session with the editor pane open beside the chat and a tap-to-open chip shown
- **WHEN** the layout settles
- **THEN** the tray's bounding box lies within the chat column and does not intersect the editor pane

#### Scenario: Long server path truncates instead of overflowing
- **GIVEN** a declared server whose path makes its address longer than the dock width
- **WHEN** the layout settles
- **THEN** no server chip renders in the tray
- **AND** the address truncates inside the dock's Preview lane row, no wider than the dock

#### Scenario: Chip stays reachable in full-editor mode
- **GIVEN** a tap-to-open chip is shown and the editor is in full-width mode (chat pane hidden)
- **WHEN** the layout settles
- **THEN** the chip is visible as the fixed bottom-right overlay
- **AND** returning to split mode places it in the slot above the dock again
- **AND** a declared server renders no overlay in either mode

#### Scenario: A frozen underlay never anchors the tray
- **GIVEN** a tap-to-open chip is shown for a session
- **WHEN** a route-backed overlay dialog is open over a frozen copy of that session view
- **THEN** the tray is not placed in the frozen copy's composer column
- **AND** the dialog paints above the tray

#### Scenario: Chip aligns to the dock inset
- **GIVEN** a tap-to-open chip in the in-column slot above the dock
- **THEN** the chip's left edge SHALL equal the slot's left edge (the dock's left inset)
- **AND** the chip SHALL NOT be right-aligned

#### Scenario: Tray clears the dock's Hide handle
- **GIVEN** a tap-to-open chip is shown above a dock that offers a Hide handle
- **WHEN** the layout settles
- **THEN** the tray's bounding box does not intersect the Hide handle's bounding box

#### Scenario: Slot chips are reachable by role
- **GIVEN** a tap-to-open chip is shown in the slot
- **WHEN** the accessibility tree is read
- **THEN** the chip's button is exposed by role and name, not hidden

#### Scenario: Fallback overlay stacks below toasts
- **GIVEN** a chip is shown in the no-live-composer fallback overlay
- **WHEN** a toast is shown
- **THEN** the toast is painted above the tray

#### Scenario: Empty tray area does not block clicks
- **GIVEN** a chip is shown in the no-live-composer fallback overlay
- **WHEN** the user clicks content beneath the tray's empty area
- **THEN** the click reaches that content

#### Scenario: Newest message stays readable above the chip on mobile
- **GIVEN** a mobile viewport with a chip shown and the chat pinned to the bottom
- **WHEN** the layout settles
- **THEN** the last message's bottom edge is above the tray's top edge

#### Scenario: Long label truncates instead of widening
- **GIVEN** a tap-to-open chip whose title plus path or URL is longer than the dock width
- **WHEN** the chip renders
- **THEN** the label is truncated and the chip is no wider than the dock

#### Scenario: Chip appearing does not yank a scrolled-up transcript
- **GIVEN** a transcript the user has scrolled up away from the bottom
- **WHEN** a tap-to-open chip appears or disappears
- **THEN** the transcript's scroll position is unchanged

## REMOVED Requirements

### Requirement: Server chip label is capped and the in-column tray aligns to the dock inset

**Reason**: The server chip no longer renders in the tray or in the fixed fallback overlay. It is the composer dock's Preview lane.

**Migration**: The tray's left alignment to the dock inset carries over to the MODIFIED tray requirement, for the tap-to-open chip. The label cap (32ch), the `127.0.0.1:<port><path>` address rules (root path omitted, host never truncates) and the accessible name with the probe hint carry over to the Preview lane row in `composer-dock` ("Preview lane shows the declared server"). No fallback location remains when no live dock renders. That is a deliberate non-goal.
