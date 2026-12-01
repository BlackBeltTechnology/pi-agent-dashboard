# Spec Delta

## MODIFIED Requirements

### Requirement: Only the agents the call names are shown

When the call names agents (`ids` or `id`), the renderer SHALL show only those agents. A `wait` or `list` without ids SHALL cover every agent the result reports. While a `wait` blocks, the renderer SHALL show the agents it waits for with their live latest line from session state. Agent ids in the result MAY be the producer's `bg-` ids; they SHALL resolve to rows through the background id the client keeps. While a `wait` blocks, its progress names agents by id only; an id that does not resolve SHALL take its state, type and task from the producer's progress line for that id (`<id>: <status> (<type> — <task>) …`), and an id with no such line, or whose line carries a status word the client does not know, SHALL render as running. A progress row SHALL NOT render as stopped, completed or failed unless its session state or progress line says so; an id the progress line lists as queued SHALL be counted, not shown. Outside a blocking wait (including a wait that ended without final details), an id that does not resolve SHALL render a minimal row titled with that id.

#### Scenario: Other running agents are not listed
- **GIVEN** agents Audit, DocScribe and Explore are background agents of the session
- **WHEN** `AgentControl wait` names only Audit and DocScribe
- **THEN** no row for Explore SHALL render in that result

#### Scenario: Blocking wait shows a running agent as running
- **GIVEN** background agent `spike` was spawned as `bg-cd0b64` and is running
- **WHEN** `AgentControl wait` on `bg-cd0b64` is still blocking
- **THEN** its row SHALL show `spike` in the running state
- **AND** it SHALL NOT show `stopped`

#### Scenario: Unresolved progress id reads the progress line
- **GIVEN** the client cannot resolve `bg-cd0b64` to a session subagent
- **WHEN** the blocking wait's text has the line `bg-cd0b64: running (spike — Tool spike) turn 4`
- **THEN** the row SHALL be titled `spike`, show task `Tool spike`, and be in the running state

#### Scenario: Ended wait without final details
- **GIVEN** a wait whose call was aborted while blocking, so it keeps only its progress ids
- **WHEN** an id in that progress does not resolve
- **THEN** its row SHALL be the minimal row, not a running row

#### Scenario: Unresolved progress id without a line
- **WHEN** a blocking wait's progress names `bg-zz` and its text has no line for it
- **THEN** the row SHALL render titled `bg-zz` in the running state
