# composer-toolbar-actions Specification

## Purpose

TBD - created by archiving change add-dictation-plugin. Update Purpose after archive.

## Requirements

### Requirement: `composer-toolbar-action` slot
The chat composer SHALL expose a `composer-toolbar-action` slot in its toolbar row, directly before the action cluster (the send/stop button) and never folded into `＋`. Claims SHALL receive `{ pluginContext, composerKey, sessionId, sessionStatus, draft, composer, aboveComposer }` and SHALL declare an `ariaLabel`. Core SHALL contain no feature-specific (e.g. voice) logic.

#### Scenario: No claim — composer unchanged
- **WHEN** no enabled plugin claims `composer-toolbar-action`
- **THEN** the composer renders exactly as before, with no extra control in the toolbar row

#### Scenario: Claim renders before the action button
- **WHEN** a plugin claims `composer-toolbar-action`
- **THEN** its control renders in the composer toolbar row directly before the action cluster (the send/stop button)

#### Scenario: Claim without ariaLabel is rejected
- **WHEN** a manifest declares a `composer-toolbar-action` claim without `ariaLabel`
- **THEN** the manifest validator rejects the claim

### Requirement: Region above the composer
The slot SHALL give each claim a region on top of the composer stack (above the canvas chip tray and the composer dock when they show, else above the composer card), in the normal layout flow, for content that belongs to its control. An empty region SHALL take no space. Content SHALL NOT cover the composer or the chat, and SHALL be removed with its claim. The region SHALL be limited in height and scroll inside itself, so the composer stays usable on a phone with the keyboard open.

#### Scenario: Region in use
- **WHEN** a claim renders content into its region
- **THEN** it appears above the composer at full composer width and the text field and toolbar stay visible

#### Scenario: Dock is showing
- **WHEN** a claim renders into its region while the canvas chip tray and the dock show
- **THEN** the region is above the tray, the tray is directly above the dock, and the dock stays joined to the composer card

#### Scenario: Region empty
- **WHEN** no claim renders into its region
- **THEN** the composer's position and height equal those without the region

### Requirement: Bounded composer handle
The `composer` handle SHALL offer only these draft operations, and no arbitrary draft replacement:
- `insertAtCursor(text)`: inserts at the caret, at the last known caret when the textarea is not focused, or at the end when it never had one, separated by one space from adjacent text;
- `snapshot()` / `restore(snapshot)`: capture and restore draft and caret;
- `submit()`: submits as the send button would, honouring `Steer | Queue`.

#### Scenario: Insert at caret keeps typed text
- **WHEN** the draft is `refactor the auth|` with the caret at `|` and a claim calls `insertAtCursor("use the helper")`
- **THEN** the draft becomes `refactor the auth use the helper` with the caret after the insert

#### Scenario: Focus moved before insert
- **WHEN** the caret was after `auth`, focus moved to another control, and a claim calls `insertAtCursor`
- **THEN** the text is inserted after `auth`, not at the end

#### Scenario: Restore undoes a cancelled action
- **WHEN** a claim takes `snapshot()`, the draft changes, and the claim calls `restore(snapshot)`
- **THEN** the draft and caret equal the snapshot

#### Scenario: Submit honours the delivery control
- **WHEN** a claim calls `submit()` while the session is streaming and the delivery control is `Queue`
- **THEN** the draft is queued exactly as pressing the send button would queue it

### Requirement: Claims may handle composer keys first
The `composer` handle SHALL offer `onKey(handler)`. Each key pressed in the composer's text field SHALL go to the handler before the composer handles it, and a handler that returns true SHALL consume the key. Handlers of several claims SHALL be asked in slot order until one consumes it. A handler SHALL end with its claim.

#### Scenario: Consumed key
- **WHEN** a handler consumes `Esc` while the composer shows a recalled prompt
- **THEN** the draft and the recall state are unchanged and no agent turn is stopped

### Requirement: Composers without a session
The slot SHALL render in the session chat composer and in the folder page composer, which has no session yet. It SHALL NOT render in chats embedded by plugins. Each rendering composer SHALL pass a stable `composerKey` that differs between sessions and between folders.

#### Scenario: Two folder pages
- **WHEN** the user goes from folder A's page to folder B's page
- **THEN** claims receive different `composerKey` values and no `sessionId`

### Requirement: Toolbar actions are never displaced
A `composer-toolbar-action` control SHALL stay visible and operable whatever the draft, attachments or session state, and the send/stop button SHALL NOT replace it. In a narrow composer it SHALL stay in the toolbar row. Its target SHALL be at least 44×44 CSS px on the narrow layout and 24×24 otherwise.

#### Scenario: Visible while the agent works
- **WHEN** the session is streaming and the draft is empty
- **THEN** the toolbar action is visible next to the stop button

#### Scenario: Visible with text and attachments
- **WHEN** the draft has text and an image is attached
- **THEN** the toolbar action is visible

#### Scenario: Narrow pane keeps the action in the toolbar row
- **WHEN** the composer folds to its narrow layout
- **THEN** the toolbar action remains in the toolbar row, keeps its 44 px target, and is not moved into `＋`

### Requirement: Toolbar actions are isolated
Each claim SHALL render inside the plugin slot error boundary, and SHALL only receive the handle of the composer it is mounted in. The handle SHALL become inert when its composer unmounts or switches session.

#### Scenario: Crashing action does not break the composer
- **WHEN** a toolbar action throws during render
- **THEN** the boundary renders nothing for it and the composer keeps working

#### Scenario: Stale handle after session switch
- **WHEN** the composer switches to another session and a claim calls `insertAtCursor` on the old handle
- **THEN** the call is a no-op and returns `false`
