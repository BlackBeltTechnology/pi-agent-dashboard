# path-anchor-grants

## MODIFIED Requirements

### Requirement: An agent path-gate verdict may create a grant bound to the gated path and its confirmation

A path-anchor grant SHALL be creatable from an operator's confirmed always-allow answer to an agent path-gate prompt. Such a request SHALL be accepted only when all of the following hold: it arrives over the connection of the pi session whose call was gated; it names the confirmation prompt that session raised for that path; the dashboard observed that confirmation prompt being raised for the same session and path; that confirmation has not already been used for a grant, has not expired, and was not cancelled or withdrawn; and the subject the request names is the subject that confirmation named. A replay of the same confirmation SHALL NOT extend its lifetime. If the subject derived at grant time differs from the subject the confirmation named (the directory was created, renamed or retargeted in between), the request SHALL be refused. The dashboard cannot observe how a confirmation was answered (an answer given in the terminal UI never reaches it); that the operator confirmed is the session's assertion. The dashboard SHALL derive the subject itself from the gated path, realpath'd at grant time. It SHALL be one of two directories: the path's containing directory (or the path, when it is a directory), or the project folder the dashboard itself determines for that path under the rules of `agent-path-confinement`. The project folder SHALL be used only when the confirmation named exactly that folder; when it cannot be determined, the request SHALL be refused and nothing wider or narrower SHALL be saved. It SHALL NOT be possible to name any other ancestor or directory through this request. The forbidden-subject rules SHALL apply unchanged. The grant SHALL be project-scoped, SHALL record the gated session as its origin, and SHALL be distinguishable in the Access surface as agent-prompted.

This binding guards against cross-session, misrouted, replayed and path-substituted requests. Like the denial-identifier binding, it SHALL NOT be claimed to establish operator presence against a local process running as the same user.

#### Scenario: Grant subject is derived from the gated path

- **WHEN** a session's confirmed always-allow for a gated read of `/w/other/docs/a.md` is recorded
- **THEN** the stored subject SHALL be the real path of `/w/other/docs`

#### Scenario: A confirmed project folder is recorded

- **GIVEN** `/w/other` is the root of the innermost Git checkout containing `/w/other/docs/a.md`, and the confirmation named `/w/other`
- **WHEN** the grant request for that path is processed
- **THEN** the stored subject SHALL be `/w/other`

#### Scenario: Another ancestor is refused

- **GIVEN** the same checkout and a confirmation that named `/w`
- **WHEN** a grant request names that confirmation
- **THEN** it SHALL be refused and no grant SHALL be recorded

#### Scenario: A request from another session is refused

- **WHEN** an agent path-gate grant request names a session other than the one bound to the connection it arrives on, or arrives on no session connection
- **THEN** it SHALL be refused and no grant SHALL be recorded

#### Scenario: A request without an observed confirmation is refused

- **WHEN** an agent path-gate grant request names a confirmation the dashboard never saw raised for that session and path
- **THEN** it SHALL be refused and no grant SHALL be recorded

#### Scenario: A cancelled confirmation cannot be redeemed

- **GIVEN** a confirmation withdrawn because the gate timed out
- **WHEN** a grant request names it
- **THEN** it SHALL be refused and no grant SHALL be recorded

#### Scenario: A subject that changed after confirmation is refused

- **GIVEN** a confirmation that named `/w/other/docs`
- **WHEN** `/w/other/docs` is replaced by a symlink to `/w/secret` before the grant request is processed
- **THEN** the request SHALL be refused and no grant SHALL be recorded

#### Scenario: A confirmation is single use

- **GIVEN** a confirmation already used to record a grant
- **WHEN** a second grant request names the same confirmation
- **THEN** it SHALL be refused and no further grant SHALL be recorded

#### Scenario: A path differing from the confirmed path is refused

- **GIVEN** a confirmation raised for `/w/other/docs/a.md`
- **WHEN** a grant request names that confirmation with the path `/w/secret/a.md`
- **THEN** it SHALL be refused and no grant SHALL be recorded

#### Scenario: Forbidden subject is refused

- **WHEN** an agent path-gate grant request carries a path whose containing directory is the user's home directory
- **THEN** it SHALL be refused and no grant SHALL be recorded

#### Scenario: Access surface labels the origin

- **WHEN** an agent path-gate grant is listed in Settings ▸ Access
- **THEN** it SHALL be shown as originating from an agent prompt, with the session that requested it

#### Scenario: Revocation applies to the agent gate

- **GIVEN** an agent path-gate grant `/w/other/docs`
- **WHEN** it is revoked
- **THEN** it SHALL stop admitting `/w/other/docs` for both dashboard file routes and the agent path gate
