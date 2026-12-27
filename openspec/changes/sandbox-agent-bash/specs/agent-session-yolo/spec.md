# agent-session-yolo

## ADDED Requirements

### Requirement: One press removes the access gate for one session

Each session SHALL offer a YOLO button in its composer, away from the send and stop buttons. While session YOLO is on, that session's agent access gate SHALL raise no question and block nothing: `read`, `write` and `edit` calls that the gate would ask about SHALL run, including on sensitive paths, and `bash` SHALL run outside the sandbox. Guards that are not part of the gate, listed in the next requirement, SHALL still apply. Remembered denials SHALL NOT apply. Switching on SHALL take one press, without a duration, folder or confirmation, and SHALL be off in every new session. It SHALL affect no other session except sub-agents it started inside its own pi process, which SHALL follow their parent's current mode. A sub-agent with its own pi process is its own session and starts guarded, and so does one whose parent cannot be identified for certain. It SHALL save no folder grant and leave no one-time allowance.

#### Scenario: Shell and file tools run without questions

- **GIVEN** session YOLO is on
- **WHEN** the agent reads `~/.aws/credentials` with `read`, and runs a script that writes `/h/other/a.txt`
- **THEN** both SHALL run without a prompt

#### Scenario: Other sessions keep their gate

- **GIVEN** session YOLO is on in session A only
- **WHEN** the agent of session B reads outside its workspace
- **THEN** session B's operator SHALL be asked

#### Scenario: Nothing is left behind

- **WHEN** session YOLO is switched off
- **THEN** the next call outside the workspace SHALL be asked about, and no new folder grant SHALL exist

### Requirement: Session YOLO removes only the agent access gate

Session YOLO SHALL NOT answer the agent's own questions to the user, sudo password requests, project trust requests or chat gateway tool policy. It SHALL NOT change Host admission, login, network, pairing or file-viewer checks. The credential file guard, the path containment guard and a team session's own limits SHALL keep blocking what they block today. The button's description SHALL say that scripts can read and change any file the user can, including keys and passwords. In a session with a containment guard or team limits, it SHALL say that those limits stay.

#### Scenario: The agent's own question still appears

- **GIVEN** session YOLO is on
- **WHEN** the agent asks the user to choose between two designs
- **THEN** the question SHALL be shown and SHALL wait for an answer

#### Scenario: A gateway policy still applies

- **GIVEN** a chat-gateway session whose tool policy denies `bash`
- **WHEN** session YOLO is on and the agent calls `bash`
- **THEN** the call SHALL be denied

### Requirement: Remote devices may switch it, the agent may not

Switching session YOLO SHALL require an authenticated dashboard connection with the `operate` tier and ownership of the session. A connection from this computer that is neither a signed-in user nor a paired device SHALL also carry the dashboard's local proof, even where other controls accept it without. A remote device that meets them SHALL be able to switch it on and off without a further setting. Any connection that may control the session SHALL be able to switch it off. A lower-tier device SHALL see the state but not an active on-control. Chat gateway users and MCP clients SHALL NOT be able to switch it on. No agent tool SHALL switch it, and a sandboxed command SHALL NOT be able to switch it, also when commands may reach local servers.

#### Scenario: Switched on from a phone over the internet

- **GIVEN** a signed-in remote device with the `operate` tier
- **WHEN** its user presses YOLO in a session they own
- **THEN** session YOLO SHALL turn on and every connected device SHALL show it

#### Scenario: A lower tier is refused

- **GIVEN** a remote device with the `control` tier
- **WHEN** it sends the switch-on message
- **THEN** the server SHALL refuse it and the mode SHALL stay unchanged

#### Scenario: Another user's session

- **WHEN** an authenticated user sends the message for a session they do not own
- **THEN** the server SHALL refuse it

#### Scenario: A sandboxed script cannot switch it on

- **GIVEN** a sandboxed command that finds the dashboard's address
- **WHEN** it tries to switch session YOLO on
- **THEN** the mode SHALL stay off

### Requirement: It ends with the session or the pi process

Session YOLO SHALL last until it is switched off, the session is shut down or replaced, or the pi process restarts. It SHALL survive a browser reload, a dashboard server restart and an extension reload. It SHALL end when the session moves to another dashboard. It SHALL NOT be stored on disk. The bridge SHALL hold the mode, and the dashboard SHALL show only what the bridge has confirmed.

#### Scenario: A resumed session starts guarded

- **GIVEN** session YOLO was on when pi stopped
- **WHEN** the session is resumed
- **THEN** session YOLO SHALL be off

#### Scenario: A dashboard server restart

- **GIVEN** session YOLO is on
- **WHEN** the dashboard server restarts and the bridge reconnects
- **THEN** the session SHALL still show YOLO

#### Scenario: The switch is not confirmed

- **GIVEN** the bridge is disconnected
- **WHEN** the user presses YOLO
- **THEN** the button SHALL NOT show YOLO as on, and within 5 seconds the user SHALL be told that it did not change

### Requirement: Switching applies at once and says what it cannot undo

Switching on SHALL let the session's waiting calls run without saving a folder, SHALL close questions about commands that already ended without granting anything, and SHALL apply to the next tool call. A `bash` command already running in the sandbox SHALL stay in it. Switching off SHALL apply from the next tool call; commands started without the sandbox SHALL keep running, and the user SHALL be told when any still are.

#### Scenario: A waiting question is released

- **GIVEN** a file access card is waiting in the session
- **WHEN** the user switches session YOLO on
- **THEN** the waiting call SHALL run and the card SHALL show that YOLO answered it

#### Scenario: Switching off with a server still running

- **GIVEN** a command started under session YOLO is still running in the background
- **WHEN** the user switches session YOLO off
- **THEN** the user SHALL be told that it keeps its access until it stops

### Requirement: Session YOLO is unmistakable and recorded

While it is on, the composer button and the session header SHALL show YOLO in words, and the session's entry in the sidebar SHALL carry a marker with an accessible name. Every switch SHALL be logged with the session, the new state and the user or device that made it, and SHALL appear in the session's transcript.

#### Scenario: Another device sees who switched it on

- **WHEN** session YOLO is switched on from a paired phone
- **THEN** the transcript SHALL show the change and name that device
