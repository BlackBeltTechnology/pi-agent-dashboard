# dictation-audio-source Specification

## Purpose

TBD - created by archiving change add-dictation-plugin. Update Purpose after archive.

## Requirements

### Requirement: Audio is captured on the client
Dictation audio SHALL be captured on the machine showing the dashboard, through a replaceable audio source. It SHALL NOT be sent to the dashboard server or written to disk. Engines SHALL receive the same format (mono, 16 kHz) from every source and SHALL NOT depend on which source is used.

#### Scenario: Remote server
- **GIVEN** the dashboard server runs on machine A and the browser on machine B
- **WHEN** the user dictates
- **THEN** machine B's microphone is used

#### Scenario: Second source
- **WHEN** another audio source is registered and available
- **THEN** every engine works with it unchanged

### Requirement: Browser microphone source
The browser source SHALL capture the microphone where the page is allowed to. It SHALL release the microphone on stop, cancel, failure, composer unmount and page hide.

#### Scenario: Microphone released
- **WHEN** a dictation ends for any reason
- **THEN** the browser's recording indicator goes off

#### Scenario: Device unplugged
- **WHEN** the input device disappears while recording
- **THEN** recording stops, what was captured is recognised, and the control says the device was lost

### Requirement: Unavailable microphone explains itself
When no audio source is available, the mic control SHALL stay visible, be marked disabled, and give the reason and what to do.

#### Scenario: Plain-http LAN page
- **WHEN** the page is not a secure context
- **THEN** the control explains that the browser needs HTTPS or localhost to use the microphone

#### Scenario: Electron app without its own recording
- **WHEN** the dashboard runs in an Electron app that does not offer recording
- **THEN** the control says that this app version cannot record, and does not point to a browser permission

#### Scenario: Permission denied
- **WHEN** the user or the system denies the microphone
- **THEN** the control says so and how to allow it, and no engine is contacted
