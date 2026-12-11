# composer-enter-key Specification

## Purpose
Defines what the Return key does in the dashboard's chat composers (the main session composer and the `/btw` side-thread composer): when it sends, when it inserts a newline, and when it picks an autocomplete item, by input device.

## Requirements

### Requirement: Return mode follows the input device
A chat composer SHALL treat an unmodified Return as **send** on a device whose primary pointer is fine (desktop), and as **newline** on a device whose primary pointer is coarse (touch). The rule is fixed: there SHALL be no user setting that changes it. It SHALL apply to the main composer and the side-thread composer alike.

#### Scenario: Touch device: Return inserts a newline
- **GIVEN** a device whose primary pointer is coarse
- **WHEN** the user types `Run the client tests` and presses Return in the main composer
- **THEN** a newline SHALL be inserted after the text
- **AND** nothing SHALL be sent

#### Scenario: Desktop: Return sends as today
- **GIVEN** a device whose primary pointer is fine
- **WHEN** the user types text and presses Return
- **THEN** the draft SHALL be sent with the delivery the Steer/Queue control selects

#### Scenario: Narrow desktop window still sends
- **GIVEN** a fine-pointer device with the chat pane narrower than 420 px
- **WHEN** the user presses Return with text
- **THEN** the draft SHALL be sent

#### Scenario: Side-thread composer follows the same rule
- **GIVEN** a coarse-pointer device
- **WHEN** the user presses Return in the side-thread composer
- **THEN** a newline SHALL be inserted and no side-thread question SHALL be sent

### Requirement: Cmd/Ctrl+Enter always sends
In a chat composer, Cmd+Enter (macOS) or Ctrl+Enter SHALL send the draft on every device with the delivery the Steer/Queue control selects, so a hardware keyboard on a touch device can send without the button. While the autocomplete list is open, Cmd/Ctrl+Enter SHALL pick the highlighted item, as an unmodified Return does.

#### Scenario: Ctrl+Enter sends on a touch device
- **GIVEN** a coarse-pointer device
- **WHEN** the user presses Ctrl+Enter with a non-empty draft
- **THEN** the draft SHALL be sent

### Requirement: Shift+Enter and Alt+Enter keep their meaning
Shift+Enter SHALL always insert a newline and SHALL NOT send or pick, also when the browser delivers it as a line-break input. Alt+Enter SHALL keep its current behaviour on every device (follow-up in the main composer; a plain question in the side-thread composer).

#### Scenario: Shift+Enter never sends
- **WHEN** the user presses Shift+Enter on any device
- **THEN** a newline SHALL be inserted and nothing SHALL be sent

#### Scenario: Shift+Enter with the list open
- **GIVEN** the `/command` list is open
- **WHEN** the user presses Shift+Enter
- **THEN** a newline SHALL be inserted and no item SHALL be picked

### Requirement: Return during text composition never sends
A Return keydown that belongs to an in-progress text composition (reported as composing or with key code 229) SHALL NOT send the draft and SHALL NOT pick an autocomplete item. What follows is decided by the resulting input: a composition commit inserts text only; a line-break input that arrives after the composition has ended is handled per the Return mode and the autocomplete rule, while one that arrives during the composition is left to the browser.

#### Scenario: CJK candidate confirmation on desktop
- **GIVEN** a fine-pointer device
- **WHEN** the user presses Return to confirm an IME candidate while composing
- **THEN** the composition SHALL be committed and nothing SHALL be sent

#### Scenario: Android keyboard mid-word on a touch device
- **GIVEN** a coarse-pointer device
- **WHEN** the keyboard reports Return with key code 229 while a word is composing
- **THEN** a newline SHALL be inserted and nothing SHALL be sent

### Requirement: Return picks the open autocomplete item on every device
While the `/command` or `@file` list is open, Return SHALL pick the highlighted item on every device. This SHALL also hold when the keyboard reports Return only as a line-break input (key code 229, delivered as `insertLineBreak`, `insertParagraph` or an `insertText` of `"\n"`): the line break SHALL be suppressed and the item picked. The existing exception stays: a complete side-thread command (`/btw`, `/btw:new`, …) is not completed; Return on it then follows the Return mode (sends on a fine pointer, inserts a newline on a coarse pointer, where Cmd/Ctrl+Enter sends).

#### Scenario: Touch device picks a command on Return
- **GIVEN** a coarse-pointer device
- **WHEN** the user types `/rel` and presses Return while the list highlights `/reload`
- **THEN** the draft SHALL become `/reload ` and no newline SHALL be inserted

#### Scenario: Line-break input with the list open
- **GIVEN** the `@file` list is open
- **WHEN** the keyboard delivers Return only as a line-break input
- **THEN** the highlighted file SHALL be inserted and no newline SHALL be inserted

### Requirement: Composer tells the user what Return does
The composer's focus-revealed hint line SHALL describe the active Return mode: `⏎ send · ⇧⏎ newline` on desktop, and `⏎ newline` plus the Send glyph with "send" on a touch device. The main composer and the side-thread composer textareas SHALL each expose a matching soft-keyboard hint (`send` on desktop, `enter` on touch). The side-thread composer has no hint line; only its keyboard hint applies.

#### Scenario: Touch hint
- **GIVEN** a coarse-pointer device
- **WHEN** the composer has focus
- **THEN** the hint line SHALL show `⏎ newline` and the Send glyph with "send"
- **AND** the textarea's keyboard hint SHALL be `enter`

#### Scenario: Desktop hint unchanged
- **GIVEN** a fine-pointer device
- **WHEN** the composer has focus
- **THEN** the hint line SHALL show `⏎ send · ⇧⏎ newline`
- **AND** the textarea's keyboard hint SHALL be `send`
