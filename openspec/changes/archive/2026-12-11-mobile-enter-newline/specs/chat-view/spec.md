# Spec Delta

## MODIFIED Requirements

### Requirement: One morphing send/stop action button
The composer SHALL render a single action button whose glyph and behaviour derive from session state, replacing the previous four-button cluster. The only additional control in the action cluster is the mid-turn send affordance described below.
- WHEN idle with a non-empty draft, or with an empty draft and at least one pending image, it SHALL render a send affordance (enabled).
- WHEN idle with an empty draft and no pending image, it SHALL render the send affordance disabled.
- WHEN the session is working (`streaming` or `retrying`), it SHALL render a stop affordance. A first activation SHALL request abort and a second activation SHALL escalate to force-stop, preserving the existing `idle → aborting → killing` escalation semantics.

While working, the `stop-after-turn` affordance SHALL render immediately before the stop affordance, and the two SHALL form one labelled group (`Stop options`), not separate controls elsewhere in the composer. When the composer is narrow, the `after turn` label MAY collapse to an icon, which SHALL keep its accessible name. Every icon-only state SHALL carry an `aria-label`. The action cluster SHALL render at the trailing end of the composer's toolbar row (see "Composer card has an input row and one toolbar row"), SHALL be at least 44×44 CSS px, and SHALL paint its send and stop states from theme tokens rather than fixed palette colours. The force-stop state SHALL differ from the stop state by glyph as well as colour.

On every device, while the session is working, the action button shows the stop affordance in its first (abort) state, and the draft is sendable (non-empty text, or a pending image where image-only sending is allowed), the composer SHALL additionally render a mid-turn send affordance immediately after the stop affordance, at the toolbar's trailing end, at least 44×44 CSS px, visibly separated from the stop affordance by extra spacing and distinguished from it by glyph and accessible name; both affordances keep their filled style. Like the action button, it SHALL NOT be clipped at a narrow width; the model chip truncates first. Activating it SHALL send the draft with the delivery the Steer/Queue control selects (steer by default). It SHALL NOT render while the draft is not sendable, once Stop has been activated in the current turn (aborting, force-stop/killing, or an abort already requested), or when the action button is not a stop affordance (no abort handler, or the idle-pending state). Pressing Return keeps its own behaviour per capability `composer-enter-key`.

#### Scenario: Send disabled while empty
- **WHEN** the draft is empty, no image is pending and the session is idle
- **THEN** the action button SHALL render a disabled send affordance

#### Scenario: Send enabled with text
- **WHEN** the draft is non-empty and the session is idle
- **THEN** the action button SHALL render an enabled send affordance
- **AND** activating it SHALL send the draft

#### Scenario: Send enabled with an image only
- **WHEN** the draft is empty, one image is pending and the session is idle
- **THEN** the action button SHALL render an enabled send affordance
- **AND** activating it SHALL send the image with empty text
- **AND** the optimistic pending-prompt bubble SHALL show the image and SHALL NOT render an empty text row

#### Scenario: Morph to stop while working
- **WHEN** the session status is `streaming`
- **THEN** the action button SHALL render a stop affordance
- **AND** a first activation SHALL request abort
- **AND** a second activation SHALL escalate to force-stop

#### Scenario: Stop-after-turn joins the stop control
- **WHEN** the session status is `streaming`
- **THEN** a stop-after-turn control SHALL render immediately before the stop affordance, in one group named `Stop options`
- **AND** activating it SHALL request stop-after-turn, not an abort

#### Scenario: Action button sits at the toolbar's trailing end
- **WHEN** the composer renders at any width
- **THEN** the action cluster SHALL end the toolbar row, the action button being its last control except while the mid-turn send affordance renders after it
- **AND** no action control SHALL render in the input row

#### Scenario: Force-stop is not colour-only
- **WHEN** the stop state escalates to force-stop
- **THEN** the action button's glyph SHALL change as well as its colour

#### Scenario: Touch device can steer while working
- **GIVEN** a coarse-pointer device and the session status is `streaming`
- **WHEN** the draft reads `Also add the AGENTS.md row` and the Steer/Queue control is `Steer`
- **THEN** a send affordance SHALL render immediately after the stop affordance
- **AND** activating it SHALL send the draft with `delivery: "steer"` and clear the draft
- **AND** the stop affordance SHALL remain and keep its abort behaviour

#### Scenario: No extra Send without a draft
- **GIVEN** any device and the session status is `streaming`
- **WHEN** the draft is empty and no image is pending
- **THEN** no mid-turn send affordance SHALL render

#### Scenario: No extra Send once Stop escalates
- **GIVEN** the session status is `streaming` with a non-empty draft
- **WHEN** the user has activated Stop once (aborting) or the stop affordance shows force-stop
- **THEN** no mid-turn send affordance SHALL render

#### Scenario: Desktop shows the same Send and keeps Return
- **GIVEN** a fine-pointer device and the session status is `streaming`
- **WHEN** the draft is non-empty
- **THEN** a send affordance SHALL render immediately after the stop affordance
- **AND** clicking it SHALL send the draft with the selected delivery
- **AND** pressing Return SHALL still send with the selected delivery, as before

### Requirement: Delivery mode is a visible Steer/Queue control
The composer SHALL render a delivery control with two states, `Steer` and `Queue`, defaulting to `Steer`. The control SHALL be a chip that shows the current state and opens a menu offering both states, each with a one-line description and its key. Below a 420 px composer container, the delivery states SHALL be offered inside the `＋` menu instead of a chip. The control SHALL map to the existing keyboard contract: the send gesture delivers per the selected state (`Steer` = steer, `Queue` = follow-up) and `Alt+Enter` delivers as follow-up regardless. The send gesture is `Enter` on a desktop (fine-pointer) device, and Cmd/Ctrl+Enter or a Send button on a touch (coarse-pointer) device, where `Enter` inserts a newline (capability `composer-enter-key`). Selecting a state and using the send gesture SHALL produce the same `delivery` value the keyboard contract produces; a Send button click SHALL produce the same value.

#### Scenario: Queue selected routes Enter to follow-up
- **GIVEN** a fine-pointer device
- **WHEN** the delivery control is set to `Queue`
- **AND** the user presses `Enter` on a non-empty draft
- **THEN** the composer SHALL send with `delivery = "followUp"`

#### Scenario: Steer selected routes Enter to steer
- **GIVEN** a fine-pointer device
- **WHEN** the delivery control is set to `Steer`
- **AND** the user presses `Enter` on a non-empty draft
- **THEN** the composer SHALL send with `delivery = "steer"`

#### Scenario: Queue selected routes the touch Send to follow-up
- **GIVEN** a coarse-pointer device
- **WHEN** the delivery control is set to `Queue`
- **AND** the user activates the Send button on a non-empty draft
- **THEN** the composer SHALL send with `delivery = "followUp"`

#### Scenario: Delivery menu describes both states
- **WHEN** the user opens the delivery chip
- **THEN** the menu SHALL offer `Steer` and `Queue` as radio items, the current one checked, each with its description and key

#### Scenario: Delivery folds into the add menu when narrow
- **WHEN** the composer container is 375 px wide
- **THEN** no delivery chip SHALL render in the toolbar row
- **AND** the `＋` menu SHALL offer `Steer` and `Queue` as radio items

### Requirement: Footer hint line revealed on focus
The composer SHALL render a footer hint line listing the key affordances (`⏎` send, `⇧⏎` newline, `/` commands, `@` files, `!` shell). On a touch (coarse-pointer) device the two Return entries (`⏎` send, `⇧⏎` newline) SHALL be replaced by `⏎` newline plus the Send glyph with "send", per capability `composer-enter-key`. The footer SHALL be hidden while the composer is unfocused and empty, and SHALL appear on focus or first keystroke, so the resting composer height stays within ~15% of the pre-redesign height. Footer text SHALL meet WCAG-AA contrast against its background.

#### Scenario: Footer hidden at rest
- **WHEN** the composer is unfocused and the draft is empty
- **THEN** the footer hint line SHALL NOT be visible

#### Scenario: Footer revealed on focus
- **WHEN** the composer receives focus
- **THEN** the footer hint line SHALL become visible

#### Scenario: Footer on a touch device
- **GIVEN** a coarse-pointer device
- **WHEN** the composer receives focus
- **THEN** the footer SHALL show `⏎` newline and the Send glyph with "send", and SHALL NOT show `⏎` send
