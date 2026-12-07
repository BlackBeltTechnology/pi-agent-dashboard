## MODIFIED Requirements

### Requirement: Subagent rows open the subagent only when it is loaded

A roster row SHALL enable Open only when exactly one subagent in session state is selected: with an `agentId`, that subagent, provided no other subagent carries the row's `bg-` id; without one, the single subagent carrying the row's `bg-` id as background id, else a state key equal to the id. Otherwise Open SHALL be disabled, titled "Not loaded in this view". A row MAY instead state a disabled reason, even for a selected agent; Open SHALL then be disabled with that reason as its title (a queued composer-dock row: "Waiting for a slot"). Open SHALL navigate in the same tab to the selected agent's path-encoded page.

#### Scenario: Loaded agent opens
- **GIVEN** `bg-3817a3` resolves through its background id to subagent `c6cbe8a9-…`
- **WHEN** its row renders
- **THEN** Open SHALL link to `/session/<sessionId>/subagent/c6cbe8a9-…`

#### Scenario: Agent missing from state
- **GIVEN** a `subagents:run` entry for `bg-f30fa1` with `agentId` `f9944afd-…` that is not in session state
- **WHEN** its card renders
- **THEN** the row SHALL show its type, task, stats and outcome
- **AND** Open SHALL be disabled with the title "Not loaded in this view"

#### Scenario: Missing explicit agent id does not fall back
- **GIVEN** a row with `bg-a1` and `agentId` X, X is not in state, and subagent Y has background id `bg-a1`
- **WHEN** the row renders
- **THEN** Open SHALL be disabled

#### Scenario: Ambiguous background id does not open
- **GIVEN** two subagents in state both carry background id `bg-99`
- **WHEN** a row for `bg-99` without `agentId` renders
- **THEN** Open SHALL be disabled

#### Scenario: Same type never resolves another agent
- **GIVEN** two `general-purpose` subagents in state and a result row titled `general-purpose` for an unresolved `bg-99`
- **WHEN** the row renders
- **THEN** Open SHALL be disabled

#### Scenario: Conflicting aliases do not open
- **GIVEN** a row with `bg-a1` and `agentId` X, and a different subagent Y in state has background id `bg-a1`
- **WHEN** the row renders
- **THEN** Open SHALL be disabled

#### Scenario: Stated disabled reason
- **GIVEN** a queued background subagent Explore that is in session state, in the composer dock
- **WHEN** its roster row renders
- **THEN** Open SHALL be disabled although the agent resolves, titled "Waiting for a slot", with the accessible name "Open subagent Explore: Waiting for a slot"
- **AND** chat-card rows without a stated reason SHALL still read "Not loaded in this view"
