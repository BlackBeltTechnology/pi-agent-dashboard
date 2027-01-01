# dictation-control Specification

## Purpose

TBD - created by archiving change add-dictation-plugin. Update Purpose after archive.

## Requirements

### Requirement: Mic control in the composer
The plugin SHALL provide a mic control through the `composer-toolbar-action` slot. Clicking it, or pressing the shortcut (default `Ctrl+M`, configurable) while the composer is focused, SHALL start a dictation, and again SHALL stop it. Only one dictation per page SHALL record at a time; an earlier one may still be finishing.

#### Scenario: Start and stop by shortcut
- **WHEN** the user presses the shortcut twice in the focused composer, speaking in between
- **THEN** dictation starts, then stops and delivers its text

#### Scenario: Agent is working
- **WHEN** the session is streaming
- **THEN** dictation is available and does not affect the running turn

### Requirement: Recording state is honest
The control SHALL show distinct states: unavailable (with reason), starting, recording (with an input level), finishing, and failed. It SHALL show recording only while audio is captured. Speech captured before the engine is ready SHALL be recognised. State changes SHALL be announced to assistive technology, and colour SHALL NOT be the only signal.

#### Scenario: Engine connects late
- **WHEN** the microphone is open and the engine becomes ready 2 seconds later
- **THEN** the control shows recording from the moment the microphone opened
- **AND** words spoken in those 2 seconds appear in the text

#### Scenario: No sound
- **WHEN** the input stays silent for 5 seconds after recording starts
- **THEN** the control says that no sound is arriving and names the input device

### Requirement: Live text is separate from the draft
While recording, recognised text SHALL appear in a strip above the composer, with unfinished words visually distinct. The draft SHALL NOT change until the dictation stops.

#### Scenario: Typing during dictation
- **WHEN** the user types into the draft while recording
- **THEN** the typed text is kept and the dictated text is inserted at the caret on stop

### Requirement: Stopping inserts once and never sends
On stop, the final text SHALL be inserted into the draft at the caret in one step. Dictation SHALL NOT submit the draft.

#### Scenario: Text inserted for review
- **WHEN** the user stops after dictating "run the failing tests again"
- **THEN** that text is in the draft and nothing was sent to the session

#### Scenario: Silence only
- **WHEN** nothing was recognised
- **THEN** the draft is unchanged and the control says nothing was heard

### Requirement: Cancel
`Esc` while starting, recording or finishing, with focus in the composer, the mic control or the live text, SHALL cancel the dictation, discard its audio and text, and leave the draft unchanged. A visible Cancel control SHALL do the same from anywhere. That `Esc` SHALL NOT also stop the agent's turn.

#### Scenario: Cancel while the agent works
- **WHEN** the user presses `Esc` while recording and the agent is streaming
- **THEN** the dictation is discarded and the agent's turn continues

#### Scenario: Cancel by keyboard from the mic control
- **WHEN** focus is on the mic control and the user presses `Esc` while recording
- **THEN** the dictation is discarded

### Requirement: Finished text is not lost
If the composer that started the dictation is gone or shows another session or folder when the text is ready, the text SHALL NOT go into any other draft. Recording SHALL stop, what was recorded SHALL still be recognised, and the text SHALL be kept in that page and offered (Insert, Copy, Discard) when the original composer is shown again in the same page session.

#### Scenario: Session switched while recording
- **WHEN** the user switches from session A to B while recording
- **THEN** the microphone is released, the recorded part is recognised, and A's composer offers its text

#### Scenario: Session switched while finishing
- **WHEN** the user switches from session A to B before the text is ready
- **THEN** B's draft is unchanged and A's composer offers the text when reopened

#### Scenario: Page hidden while recording
- **WHEN** the page is hidden, for example by locking the phone, while recording
- **THEN** recording stops and the recorded part is recognised and inserted, at the latest when the page is shown again

### Requirement: Dictation length limit
A dictation SHALL end after 10 minutes as if the user had stopped it, with a visible warning during the last 30 seconds.

#### Scenario: Limit reached
- **WHEN** a dictation reaches 10 minutes
- **THEN** recording stops and the recognised text is inserted

### Requirement: Dictation settings
Settings SHALL offer the engine with its own fields and readiness, the main language, further languages when the engine can mix them, a fallback engine, the shortcut, hint words, and whether the folder name and git branch are added as hints. Hints SHALL be limited to 100 distinct terms of at most 64 characters without control characters, and SHALL NOT include draft or conversation text.

#### Scenario: Hints reach the engine
- **WHEN** "Vitest" is a hint and the engine accepts hints
- **THEN** the engine receives "Vitest" at the start of the next dictation
