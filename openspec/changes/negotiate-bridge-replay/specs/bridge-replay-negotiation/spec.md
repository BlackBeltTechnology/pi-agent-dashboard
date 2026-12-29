## ADDED Requirements

### Requirement: A skipped replay is not sent

When both sides support replay plans and the server already holds the exact branch a register names, the server SHALL answer with the plan `none`, and the bridge SHALL NOT send the branch.

#### Scenario: Transient reconnect of an idle session

- **GIVEN** a session unchanged since its last register, and a server that kept its store
- **WHEN** the bridge reconnects
- **THEN** no replayed event SHALL be sent
- **AND** browsers viewing the session SHALL NOT receive a transcript reset

### Requirement: Missing support falls back to a full replay

When the server has not announced support, or no plan arrives within the wait bound, the bridge SHALL replay the whole branch.

#### Scenario: New bridge, old server

- **WHEN** a bridge with replay-plan support connects to a server without it
- **THEN** the bridge SHALL replay the whole branch without waiting
