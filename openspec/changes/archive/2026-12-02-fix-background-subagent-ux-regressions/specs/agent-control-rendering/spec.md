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

### Requirement: Rows are ordered and running rows are capped

Rows SHALL be ordered by group: asking, finished in this result, running, older finished. The group comes from the agent's session state and whether this result lists the agent as finished. Within a group, rows SHALL keep the order the result lists the agents (spawn order for a wait, list or cancel of all agents; otherwise the order of the call's `ids` or `replies`). A row SHALL move only when its group changes: a state change, or the final result listing the agent as finished. A frame, entry, delta or elapsed-time tick that leaves the state unchanged SHALL NOT move a row. Queued agents (not started yet) SHALL NOT render as rows; the header summary SHALL count them (for example `2 queued`). Asking and finished rows SHALL keep their latest line. Running rows SHALL render on one line each. With more than 5 running agents, the result SHALL show the first 5 and a "N more running" line with Show all, which reveals the rest in place. Asking agents SHALL never be hidden by the cap. With more than 3 agents the header SHALL add a summary of counts per state.

#### Scenario: 22 running agents
- **WHEN** a `wait` without ids returns 1 asking, 1 finished and 22 running agents
- **THEN** the result SHALL show the asking row, the finished row, 5 running rows and "17 more running · Show all"
- **AND** the header SHALL read "1 asking · 1 done · 22 running"

#### Scenario: Queued agents are only counted
- **WHEN** a `wait` without ids returns 2 running and 2 queued agents
- **THEN** the result SHALL show 2 rows
- **AND** the header SHALL include "2 queued"

#### Scenario: Parallel agents streaming do not swap
- **GIVEN** a blocking `wait` lists running agents R1 then R2
- **WHEN** R2 and R1 alternately receive frames milliseconds apart
- **THEN** the rows SHALL stay R1 above R2 on every render

#### Scenario: A state change moves the row, and moves it back
- **GIVEN** running agents R1 then R2 are listed
- **WHEN** R2 starts asking
- **THEN** R2's row SHALL move above R1
- **WHEN** R2 is answered and resumes running with a newer frame than R1
- **THEN** R2's row SHALL return below R1

#### Scenario: Agent finishes during a blocking wait
- **GIVEN** a blocking `wait` lists running agents R1 then R2
- **WHEN** R1's end frame arrives before the wait returns
- **THEN** R1's row SHALL move to the older-finished group, below R2
- **WHEN** the final result lists R1 as finished
- **THEN** R1's row SHALL move to the finished-in-this-result group, above R2
