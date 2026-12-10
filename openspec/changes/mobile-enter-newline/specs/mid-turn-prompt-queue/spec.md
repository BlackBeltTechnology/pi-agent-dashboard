# Spec Delta

## MODIFIED Requirements

### Requirement: Command input handles Alt+Enter distinct from Enter
The `CommandInput` component SHALL listen for `AltGraph + Enter` AND `Alt + Enter` key combinations, treating both as the follow-up send gesture on every device. On a desktop (fine-pointer) device the existing unmodified `Enter` handler SHALL remain unchanged: it sends with the delivery the Steer/Queue control selects. On a touch (coarse-pointer) device (see capability `composer-enter-key`), an unmodified Enter SHALL insert a newline, and Cmd/Ctrl+Enter SHALL send with the delivery the Steer/Queue control selects. Shift+Enter SHALL continue to insert a newline (existing behavior, unchanged).

#### Scenario: Alt+Enter sends followUp
- **WHEN** the user presses Alt+Enter (or Option+Enter on macOS) in the command input with text
- **THEN** the `onSend` callback SHALL be invoked with `delivery: "followUp"`

#### Scenario: Shift+Enter inserts newline (unchanged)
- **WHEN** the user presses Shift+Enter in the command input
- **THEN** a newline character SHALL be inserted and the cursor SHALL advance to the next line
- **AND** no send action SHALL fire

#### Scenario: Unmodified Enter inserts a newline on a touch device
- **GIVEN** a coarse-pointer device
- **WHEN** the user presses Enter in the command input with text
- **THEN** a newline SHALL be inserted and `onSend` SHALL NOT be invoked

#### Scenario: Ctrl+Enter sends per the Steer/Queue control on a touch device
- **GIVEN** a coarse-pointer device and the Steer/Queue control is `Steer`
- **WHEN** the user presses Ctrl+Enter (or Cmd+Enter on macOS) with text
- **THEN** the `onSend` callback SHALL be invoked with `delivery: "steer"`

### Requirement: Client sends steer by default, followUp on modifier key

The command input SHALL send with the delivery the Steer/Queue control selects (default `delivery: "steer"`) when the user presses Enter on a desktop (fine-pointer) device, and `delivery: "followUp"` when the user presses Alt+Enter (or Option+Enter on macOS) on any device. On a touch (coarse-pointer) device an unmodified Enter inserts a newline (capability `composer-enter-key`), and Cmd/Ctrl+Enter or the Send button sends with the delivery the Steer/Queue control selects. The send button click SHALL send with the delivery the Steer/Queue control selects, which defaults to `delivery: "steer"`; this includes the Send button shown beside Stop while the agent works. This mirrors pi's TUI keyboard contract where Enter = steer and Alt+Enter = followUp.

The `PendingPrompt` in the client-side `SessionState` SHALL carry the `delivery` field so the optimistic chip can distinguish steering from follow-up visually.

#### Scenario: Enter sends steer
- **GIVEN** a fine-pointer device and the Steer/Queue control is `Steer`
- **WHEN** the user types text and presses Enter
- **THEN** the client SHALL send `send_prompt { delivery: "steer", text, ... }`

#### Scenario: Enter on a touch device does not send
- **GIVEN** a coarse-pointer device
- **WHEN** the user types text and presses Enter
- **THEN** a newline SHALL be inserted and no `send_prompt` SHALL be sent

#### Scenario: Alt+Enter sends followUp
- **WHEN** the user types text and presses Alt+Enter
- **THEN** the client SHALL send `send_prompt { delivery: "followUp", text, ... }`

#### Scenario: Send button defaults to steer
- **GIVEN** the Steer/Queue control is at its default `Steer`
- **WHEN** the user clicks the send button
- **THEN** the client SHALL send `send_prompt { delivery: "steer", text, ... }`

#### Scenario: Optimistic chip shows delivery label
- **WHEN** `pendingPrompt.delivery === "steer"` and the chip is visible
- **THEN** the chip SHALL display a label indicating "steering" (or equivalent visual distinction)
- **WHEN** `pendingPrompt.delivery === "followUp"` and the chip is visible
- **THEN** the chip SHALL display a label indicating "follow-up"
