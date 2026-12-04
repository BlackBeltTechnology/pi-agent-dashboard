## ADDED Requirements

### Requirement: The sudo prompt shows the command and a bounded Remember for

The sudo modal SHALL be titled "pi needs your password for sudo", SHALL show each command in flight in full under "pi wants to run", a password field, and a "Remember for" select. Its options SHALL be "Just this time", "15 minutes" and "1 hour", plus the configured `cacheMinutes` window when it is none of these, preselected. No option SHALL exceed 60 minutes; a stored value above 60 SHALL preselect "1 hour". When `cacheMinutes` is 0 only "Just this time" SHALL be offered.

#### Scenario: Default follows the configured window

- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 5
- **WHEN** the sudo modal opens
- **THEN** "Remember for" SHALL offer Just this time, 5 minutes, 15 minutes and 1 hour with "5 minutes" selected

#### Scenario: Ask every time is respected

- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 0
- **WHEN** the sudo modal opens
- **THEN** "Remember for" SHALL offer only "Just this time"

#### Scenario: Stored window above one hour

- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 90
- **WHEN** the sudo modal opens
- **THEN** "Remember for" SHALL offer Just this time, 15 minutes and 1 hour with "1 hour" selected

### Requirement: The Remember for choice shows its end time

A chosen window SHALL show the note "Ends at <time>. Ask again after that."; "Just this time" SHALL show "pi asks every time." A rejected password SHALL mark the field invalid with "That password didn't work." and SHALL cache nothing.

#### Scenario: Remember for one hour

- **WHEN** the operator picks "1 hour" at 3:42 PM and runs the command
- **THEN** the note SHALL have read "Ends at 4:42 PM. Ask again after that." and pi SHALL ask again for sudo after 4:42 PM

#### Scenario: Just this time

- **WHEN** the operator picks "Just this time"
- **THEN** the note SHALL read "pi asks every time." and the password SHALL NOT be cached

#### Scenario: Wrong password

- **WHEN** the entered password is rejected
- **THEN** the field SHALL be marked invalid with "That password didn't work." and nothing SHALL be cached

### Requirement: Secrets shows how long sudo is remembered

Security & access ▸ Secrets SHALL have a "Sudo" section with a "Remember sudo for" select writing `cacheMinutes` through the Save bar. Its options SHALL be "Ask every time" (0), "15 minutes" and "1 hour", plus the stored value when it is none of these (default "5 minutes"). No option SHALL exceed 60 minutes; a stored value above 60 SHALL show "1 hour" and the notice "Stored value above the 60-minute limit; 60 is used." With a window chosen the row note SHALL read "Next prompt after <window>."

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

#### Scenario: Stored value above the limit

- **GIVEN** config stores `sudoCredentialPrompt.cacheMinutes: 90`
- **WHEN** Secrets is opened
- **THEN** "Remember sudo for" SHALL read "1 hour" with the notice "Stored value above the 60-minute limit; 60 is used."

## MODIFIED Requirements

### Requirement: In-memory per-session password cache
The bridge SHALL cache the operator-entered password in memory only, per session, for the window chosen in the modal's "Remember for" (default `sudoCredentialPrompt.cacheMinutes`, default 5, configurable, 0 disables; never more than 60 minutes; "Just this time" stores nothing) from entry, and SHALL answer a gated helper request from a fresh entry without a modal. It SHALL clear the cache on session end or restart, server-connection loss, explicit forget, expiry, disable, or a rejected password.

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
- **THEN** no disk file, log line, transcript, JSONL or message to the LLM contains it, and `cacheMinutes=0` or "Just this time" stores nothing

#### Scenario: Gate precedes the cache
- **WHEN** a helper request fails the in-flight or single-pending gate while the cache is fresh
- **THEN** it is refused and the cached password is not returned

#### Scenario: Chosen window is capped
- **WHEN** an answer carries a remember window longer than 60 minutes
- **THEN** the bridge SHALL cache for at most 60 minutes

#### Scenario: Disabled caching wins over an answer
- **GIVEN** `sudoCredentialPrompt.cacheMinutes` is 0
- **WHEN** an answer carries any remember window
- **THEN** the bridge SHALL cache nothing
