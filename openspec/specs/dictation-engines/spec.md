# dictation-engines Specification

## Purpose

TBD - created by archiving change add-dictation-plugin. Update Purpose after archive.

## Requirements

### Requirement: Engines are interchangeable
Every speech engine SHALL be used through one contract covering its description, readiness, preparation, audio input, live text, final text, errors and cancellation. The mic control, the settings page and the plugin's HTTP routes SHALL NOT contain behaviour specific to a named engine. Adding an engine SHALL need only its own code and its registration.

#### Scenario: New engine appears without UI changes
- **WHEN** a test engine is added to the registry
- **THEN** it is listed in settings with its own fields and can complete a dictation
- **AND** no mic control, settings page or route code changed

#### Scenario: Every engine passes the same checks
- **WHEN** the conformance suite runs
- **THEN** it runs against every registered engine and covers partial text, final text, replaced text, finish, cancel, and an error during speech

#### Scenario: Cancel stops everything
- **WHEN** a dictation is cancelled in any engine state
- **THEN** the engine releases its connection or worker task and emits no further text

### Requirement: Engine description is shown to the user
Each engine SHALL state whether audio is processed on the device or by a cloud service, which languages it supports, whether it can mix languages in one dictation, and whether it accepts hint words. Settings SHALL show this before the user selects the engine.

#### Scenario: Cloud engine is labelled
- **WHEN** the user views the Soniox engine in settings
- **THEN** it states that audio and hint words are sent to Soniox

#### Scenario: Mixed languages
- **WHEN** the engine can mix languages and the user chose Hungarian and also English
- **THEN** the engine is given both, Hungarian first

#### Scenario: Unsupported language
- **WHEN** the selected language is not supported by the selected engine
- **THEN** the mic control is unavailable with that reason and a link to settings

### Requirement: Engine selection
The plugin configuration SHALL hold a default engine and language. A device SHALL be able to override both for itself only.

#### Scenario: Phone differs from laptop
- **GIVEN** the default engine is `tinyasr`
- **WHEN** the user selects `soniox` as the override on a phone
- **THEN** dictation on the phone uses `soniox` and every other device still uses `tinyasr`

#### Scenario: Overridden engine no longer exists
- **WHEN** a device override names an engine that is not registered
- **THEN** the default engine is used and the override is cleared

### Requirement: Fallback never silently sends audio to a cloud service
There SHALL be no automatic engine switch unless the user configured a fallback engine. A switch from an on-device engine to a cloud engine SHALL ask for confirmation every time. Any switch SHALL be visible. Audio already recorded in the dictation SHALL be given to the fallback engine.

#### Scenario: Cloud fails, on-device fallback configured
- **GIVEN** the engine is `soniox` and the fallback is `tinyasr`
- **WHEN** the connection fails during speech and cannot be restored
- **THEN** `tinyasr` processes the dictation from its beginning and the control shows the switch

#### Scenario: On-device fails, cloud fallback configured
- **GIVEN** the engine is `tinyasr` and the fallback is `soniox`
- **WHEN** `tinyasr` fails
- **THEN** no audio leaves the device until the user confirms

#### Scenario: Fallback not ready
- **WHEN** the engine fails and the configured fallback has no key or is not installed
- **THEN** the user gets the same choices as without a fallback, and the reason is shown

#### Scenario: User declines the cloud
- **WHEN** the user declines the switch to a cloud engine or does not answer
- **THEN** no audio is sent, the recording stays available for the other choices, and it is dropped when the page closes

#### Scenario: No fallback configured
- **WHEN** the engine fails and no fallback is configured
- **THEN** the user can retry with the recorded audio, insert the text recognised so far, or discard

### Requirement: Soniox engine
The Soniox engine SHALL stream audio from the client directly to Soniox using a short-lived key passed while opening the connection. Provisional text SHALL be shown as live text only. When the user stops, the engine SHALL send all recorded audio, request finalization and then wait at most 5 seconds for it. Control markers in the provider's output SHALL NOT appear in any text.

#### Scenario: Dashboard server is on another machine
- **WHEN** the client uses a remote dashboard server and dictates with Soniox
- **THEN** no audio is sent to the dashboard server

#### Scenario: Stopped before everything was sent
- **WHEN** the user stops while 30 seconds of recorded audio are still unsent after a late connection
- **THEN** all 30 seconds are sent and recognised before the text is delivered

#### Scenario: Finalization times out
- **WHEN** finalization does not complete within 5 seconds after the last audio was sent
- **THEN** the recognised text, including the last live text, is inserted and a notice says that the last words may be missing

#### Scenario: Connection lost once
- **WHEN** the connection drops during speech and a second connection succeeds within 10 seconds
- **THEN** the full text is recognised without the user doing anything

#### Scenario: Connection cannot be restored
- **WHEN** the connection drops and the second connection is not open after 10 seconds
- **THEN** the dictation counts as failed and the fallback rules apply

#### Scenario: Key refused after connecting
- **WHEN** the connection opens and the provider then reports an authentication error
- **THEN** the control shows that the key was refused, not that the network failed

### Requirement: tinyasr engine
The tinyasr engine SHALL recognise speech on the client device without sending audio anywhere. It SHALL work in a page without cross-origin isolation and in a non-secure page that receives audio from an audio source. Recognition SHALL NOT block the page.

#### Scenario: No audio leaves the device
- **WHEN** `tinyasr` is ready on the device, the page is open, and the dashboard server becomes unreachable before a dictation
- **THEN** the text is recognised and inserted, and no network request was made for it

#### Scenario: Device too slow
- **WHEN** recognition falls more than 5 seconds behind the speech
- **THEN** the control says so and no audio is discarded

#### Scenario: Idle engine frees memory
- **WHEN** 5 minutes pass without a dictation
- **THEN** the engine's worker is ended, and the next dictation starts it again
