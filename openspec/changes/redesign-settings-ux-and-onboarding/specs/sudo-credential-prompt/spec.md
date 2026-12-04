## ADDED Requirements

### Requirement: The sudo prompt shows the command and a bounded Remember for

The sudo modal SHALL be titled "pi needs your password for sudo", SHALL show each command in flight in full under "pi wants to run", a password field and a "Remember for" select. Its options SHALL be "Don't remember", "5 minutes", "15 minutes" and "1 hour", plus the configured `cacheMinutes` window (already clamped 0–60 on parse) when it is none of these, preselected. Options longer than `cacheMinutes` SHALL be hidden. When `cacheMinutes` is 0 only "Don't remember" SHALL be offered.

#### Scenario: Default follows the configured window

- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 5
- **WHEN** the sudo modal opens
- **THEN** "Remember for" SHALL offer only "Don't remember" and "5 minutes", with "5 minutes" selected

#### Scenario: Longer choices are hidden

- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 15
- **WHEN** the sudo modal opens
- **THEN** "Remember for" SHALL offer "Don't remember", "5 minutes" and "15 minutes", with "15 minutes" selected, and SHALL NOT offer "1 hour"

#### Scenario: Ask every time is respected

- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 0
- **WHEN** the sudo modal opens
- **THEN** "Remember for" SHALL offer only "Don't remember"

### Requirement: The Remember for choice shows its end time

A chosen window SHALL show the note "Ends at <time>. Ask again after that."; "Don't remember" SHALL show "pi asks every time." A rejected password SHALL mark the field invalid with "That password didn't work." and SHALL cache nothing.

#### Scenario: Remember for one hour

- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 60
- **WHEN** the operator picks "1 hour" at 3:42 PM and runs the command
- **THEN** the note SHALL have read "Ends at 4:42 PM. Ask again after that." and pi SHALL ask again for sudo after 4:42 PM

#### Scenario: Don't remember

- **WHEN** the operator picks "Don't remember"
- **THEN** the note SHALL read "pi asks every time." and the password SHALL NOT be cached

#### Scenario: Wrong password

- **WHEN** the entered password is rejected
- **THEN** the field SHALL be marked invalid with "That password didn't work." and nothing SHALL be cached

### Requirement: Secrets shows how long sudo is remembered

Security & access › Secrets SHALL have a "Sudo" section with a "Remember sudo for" select writing `cacheMinutes` through the Save bar. Its options SHALL be "Ask every time" (0), "5 minutes" (the default), "15 minutes", "30 minutes" and "1 hour", plus the stored value when it is none of these. No option SHALL exceed 60 minutes (`cacheMinutes` is already clamped 0–60 on parse). With a window chosen the row note SHALL read "Next prompt after <window>."

#### Scenario: Ask every time

- **WHEN** the operator picks "Ask every time" and saves
- **THEN** `sudoCredentialPrompt.cacheMinutes` SHALL be 0, no sudo password SHALL be cached and the row SHALL show no note

#### Scenario: Default value is shown as is

- **GIVEN** no `sudoCredentialPrompt` block in config
- **WHEN** Secrets is opened
- **THEN** "Remember sudo for" SHALL read "5 minutes" with the note "Next prompt after 5 minutes."

#### Scenario: No window beyond one hour

- **WHEN** the select is opened
- **THEN** it SHALL offer no option longer than 1 hour

### Requirement: The sudo answer carries its remember window

This is a protocol change: the `sudo_credential_response` message (browser → server → bridge) SHALL carry an optional per-answer remember window in minutes, set from the modal's "Remember for". The server relay and the bridge SHALL each clamp it to 0–min(`cacheMinutes`, 60); a missing window SHALL mean the configured `cacheMinutes`. `cacheMinutes` 0 SHALL still disable caching whatever the answer carries.

#### Scenario: Answer carries the chosen window

- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 60
- **WHEN** the operator picks "15 minutes" and submits the password
- **THEN** the `sudo_credential_response` relayed to the bridge SHALL carry a remember window of 15 and the bridge SHALL cache for 15 minutes

#### Scenario: Answer without a window uses the configured one

- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 5
- **WHEN** a `sudo_credential_response` without a remember window reaches the bridge
- **THEN** the bridge SHALL cache for 5 minutes

#### Scenario: Window above the limit is clamped

- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 60
- **WHEN** a `sudo_credential_response` carries a remember window of 90
- **THEN** the server relay and the bridge SHALL clamp it to 60 and the bridge SHALL cache for at most 60 minutes

#### Scenario: Window above cacheMinutes is clamped

- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 15
- **WHEN** a `sudo_credential_response` carries a remember window of 60
- **THEN** the server relay and the bridge SHALL clamp it to 15 and the bridge SHALL cache for at most 15 minutes

## MODIFIED Requirements

### Requirement: In-memory per-session password cache
The bridge SHALL cache the entered password in memory only, per session, for the window chosen in the modal's "Remember for" (default `sudoCredentialPrompt.cacheMinutes`, default 5, 0 disables; never more than min(`cacheMinutes`, 60) minutes; "Don't remember" stores nothing) from entry, and SHALL answer a gated helper request from a fresh entry with no modal. It SHALL clear the cache on session end or restart, server-connection loss, explicit forget, expiry, disable or a rejected password.

#### Scenario: Reuse within the window skips the modal
- **WHEN** a second sudo in the same session runs 2 minutes after a successful entry with the default window
- **THEN** the helper is answered from the cache and no modal appears

#### Scenario: Expiry prompts again
- **WHEN** a sudo runs after the chosen window has elapsed
- **THEN** a modal is shown and the expired password is zeroed

#### Scenario: Clearing events drop the cache
- **WHEN** the session shuts down, the server connection is lost, or the operator sends `sudo_credential_forget`
- **THEN** the cache is zeroed and the next sudo prompts

#### Scenario: Entry on the final allowed invocation is not cached
- **WHEN** the operator enters a password on the third helper invocation for the same sudo pid, counting cache hits (e.g. stale cached password rejected = invocation 1, entry A = 2, entry B = 3)
- **THEN** that entry is not cached, whatever "Remember for" says, so a wrong final entry cannot trigger an extra failed authentication on the next sudo

#### Scenario: Rejected password is dropped
- **WHEN** sudo re-invokes the helper for the same sudo pid after receiving a cached password
- **THEN** the cache is cleared and the operator is prompted

#### Scenario: Cache is never persisted
- **WHEN** the cache holds a canary password
- **THEN** no disk file, log line, transcript, JSONL or message to the LLM contains it, and `cacheMinutes=0` or "Don't remember" stores nothing

#### Scenario: Gate precedes the cache
- **WHEN** a helper request fails the in-flight or single-pending gate while the cache is fresh
- **THEN** it is refused and the cached password is not returned

#### Scenario: Chosen window is capped
- **WHEN** an answer carries a remember window longer than `cacheMinutes` or 60 minutes
- **THEN** the bridge SHALL cache for at most min(`cacheMinutes`, 60) minutes

#### Scenario: Disabled caching wins over an answer
- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 0
- **WHEN** an answer carries any remember window
- **THEN** the bridge SHALL cache nothing
