# Spec Delta

## ADDED Requirements

### Requirement: Session row exposes one session actions menu with four entry points

The desktop session card SHALL expose a single session actions menu. The same menu, with the same items, SHALL open from each of these entry points:
- **Trigger:** a button (`session-actions-trigger-<sessionId>`, `aria-haspopup="menu"`, `aria-expanded` reflecting open state) drawn as vertical dots. Its placement and behaviour:
  - **Position:** last in the row's title line, after Archive and Exit.
  - **Visibility:** shown while the pointer is over the row, while keyboard focus is inside the row, while its menu is open, and always on devices without hover. Showing it SHALL NOT change the row's height.
  - **Hit area:** at least 24×24 CSS px. It SHALL NOT overlap any other control on the row.
  - **Activation:** what a click on the trigger does depends on the menu's state:
    - closed: it SHALL open the menu as a click-opened menu;
    - open from the trigger, right-click or keyboard: it SHALL close the menu;
    - opened by the hover strip: it SHALL NOT close the menu. Instead it SHALL convert it to a click-opened menu, which then stays open when the pointer leaves, with focus handled as for a trigger click-open. A further click closes it.
  - **Glyph:** SHALL differ from the folder actions menu's trigger and from every other menu trigger rendered on the card.
  - **Tab order:** the trigger SHALL be reachable with Tab and SHALL come after Archive and Exit.
- **Hover strip:** a hover-intent zone along the card's right edge (see "Hover strip opens the menu only on deliberate dwell").
- **Right-click:** a `contextmenu` event on the card, which SHALL open the menu at the pointer and suppress the browser context menu. This SHALL NOT happen when:
  - the event target is a link or a text input (including the inline rename input);
  - the user has a non-empty text selection inside the card;
  - the card is being dragged.

  In those cases the browser's native menu SHALL appear.
- **Keyboard:** Shift+F10 or the ContextMenu key while keyboard focus is on an element inside the card that is not a text input. The card root itself does not need to be focusable.

Activating any entry point, and activating any item inside the menu, SHALL NOT select, navigate to, or start a drag of the card. Click, `contextmenu` and `keydown` events that originate inside the open menu SHALL NOT reach the card's own handlers, so they neither re-open nor move the menu. The mobile session card SHALL NOT render this menu.

#### Scenario: Trigger appears with the row controls

- **WHEN** the pointer moves over the row of `s1`, or keyboard focus enters it
- **THEN** `session-actions-trigger-s1` SHALL be visible at the end of the title line
- **AND** the row's height SHALL NOT change

#### Scenario: Trigger opens the menu

- **WHEN** the user clicks `session-actions-trigger-s1`
- **THEN** the session actions menu for `s1` SHALL open
- **AND** the trigger SHALL report `aria-expanded="true"`
- **AND** session `s1` SHALL NOT become selected as a result of the click

#### Scenario: Trigger is reachable on touch devices

- **WHEN** the device does not match `(hover: hover) and (pointer: fine)` and desktop session card `s1` renders
- **THEN** `session-actions-trigger-s1` SHALL be visible
- **AND** tapping it SHALL open the session actions menu for `s1`

#### Scenario: Trigger hit area meets the minimum target size

- **WHEN** desktop session card `s1` renders
- **THEN** the trigger's clickable area SHALL be at least 24×24 CSS px
- **AND** it SHALL NOT overlap the Exit ✕ button, the Archive button, or any other control on the card
- **AND** clicking anywhere inside that 24×24 area, SHALL toggle the menu
- **AND** this SHALL hold for a minimal card (title, status and model rows only), for a card with an attached change, dirty and PR pills, and for a card with a PROCESS row

#### Scenario: Clicking the trigger pins a hover-opened menu

- **WHEN** the session actions menu of `s1` was opened by the hover strip and the user clicks `session-actions-trigger-s1`
- **THEN** the menu SHALL stay open
- **AND** `aria-expanded` SHALL remain `"true"`
- **AND** moving the pointer outside the card, gap and menu for longer than the hover close grace period SHALL NOT close it
- **WHEN** the user clicks `session-actions-trigger-s1` again
- **THEN** the menu SHALL close

#### Scenario: Resting on the trigger does not auto-open the menu

- **WHEN** the pointer rests on `session-actions-trigger-s1` for 500 ms below the hover speed cutoff without clicking
- **THEN** the hover strip SHALL NOT open the menu
- **AND** a click on the trigger SHALL then open it

#### Scenario: Right-click opens the same menu at the pointer

- **WHEN** the user right-clicks a non-link area of session card `s1` at viewport point (150, 440)
- **THEN** the browser context menu SHALL NOT appear
- **AND** the session actions menu for `s1` SHALL open with its top-left corner at (150, 440), clamped to stay inside the viewport
- **AND** its items SHALL be identical to those shown when it is opened from the trigger

#### Scenario: Right-click on a link keeps the native menu

- **WHEN** the user right-clicks the PR link on session card `s1`
- **THEN** the browser's native context menu SHALL appear
- **AND** no session actions menu SHALL open

#### Scenario: Keyboard opens the menu from inside the card

- **WHEN** keyboard focus is on the Archive button of session card `s1` and the user presses Shift+F10
- **THEN** the session actions menu for `s1` SHALL open and focus its first enabled item

#### Scenario: Mobile card has no session actions menu

- **WHEN** the session list renders in the mobile layout
- **THEN** no `session-actions-trigger-*` SHALL render and right-clicking a card SHALL NOT open a session actions menu

## MODIFIED Requirements

### Requirement: Card status that can be clicked stays on the card and is mirrored in the menu

The selected desktop row SHALL keep these clickable status elements, each with its current click behaviour:
- the OpenSpec lifecycle segments and the attached change link;
- the archived / missing / main-checkout artifact letters and badges;
- the remediation control of a disabled OpenSpec line;
- the branch link, the commit action and the PR link.

The menu SHALL also offer each of their actions. The remediation control is the exception, because it is a property of the disabled state rather than a session action.

The lifecycle artifact row in the `OPENSPEC` group SHALL mirror the row's lifecycle segments: the same five segments, the same done / current / skipped / pending state, and the same per-segment action (read artifact, open tasks, archive). A segment that is inert on the card SHALL render in the menu as non-interactive status. It SHALL NOT be focusable and SHALL NOT be a `menuitem`, matching the card's rule that inert segments are not focusable.

#### Scenario: Lifecycle segment works on both surfaces

- **WHEN** the user clicks the Design segment on the selected row of a session attached to `add-auth`
- **THEN** the Design artifact of `add-auth` SHALL open
- **AND WHEN** the user instead activates the Design item in that session's menu
- **THEN** the same artifact SHALL open and the menu SHALL close

#### Scenario: Skipped artifact is inert in the menu

- **WHEN** the attached change skipped its specs artifact
- **THEN** the Specs segment in the menu's artifact row SHALL NOT be focusable and SHALL NOT have `role="menuitem"`

## REMOVED Requirements

### Requirement: Desktop session card exposes one session actions menu with four entry points
**Reason**: The trigger moves from the card edge into the title line and appears with the other row controls.
**Migration**: See "Session row exposes one session actions menu with four entry points". Items, right-click, hover strip and keyboard entry are unchanged.
