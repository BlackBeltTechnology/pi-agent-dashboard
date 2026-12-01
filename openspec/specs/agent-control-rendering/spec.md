# agent-control-rendering Specification

## Purpose
TBD - created by archiving change background-subagent-ux. Update Purpose after archive.

## Requirements

### Requirement: AgentControl results render as background agent rows

The subagents plugin SHALL claim the `tool-renderer` slot for `AgentControl`. It SHALL render the tool call as a header line (`AgentControl`, the action, its scope and the elapsed time) followed by one background agent row per agent the call concerns, built from the tool's `details`. When `details` carries no agent list (the `messages` action, an unknown action or an older producer), the result text SHALL render as plain preformatted text instead. A background agent SHALL never render as the full Agent card.

#### Scenario: wait returns an asking and a finished agent
- **WHEN** an `AgentControl` `wait` on ids [Audit, DocScribe] completes with Audit asking and DocScribe finished
- **THEN** the result SHALL show exactly two rows
- **AND** Audit's row SHALL show the question icon and its question
- **AND** DocScribe's row SHALL show the tick and its result line

#### Scenario: Unknown details shape falls back
- **WHEN** an `AgentControl` result's `details` has no agent list
- **THEN** the result text SHALL render as plain text

### Requirement: Only the agents the call names are shown

When the call names agents (`ids` or `id`), the renderer SHALL show only those agents. A `wait` or `list` without ids SHALL cover every agent the result reports. While a `wait` blocks, the renderer SHALL show the agents it waits for with their live latest line from session state. Agent ids in the result MAY be the producer's `bg-` ids; they SHALL resolve to rows through the background id the client keeps. An id that does not resolve SHALL render a minimal row titled with that id.

#### Scenario: Other running agents are not listed
- **GIVEN** agents Audit, DocScribe and Explore are background agents of the session
- **WHEN** `AgentControl wait` names only Audit and DocScribe
- **THEN** no row for Explore SHALL render in that result

### Requirement: Rows are ordered and running rows are capped

Rows SHALL be ordered: asking, finished in this result, running with the most recent frame first, older finished. Queued agents (not started yet) SHALL NOT render as rows; the header summary SHALL count them (for example `2 queued`). Asking and finished rows SHALL keep their latest line. Running rows SHALL render on one line each. With more than 5 running agents, the result SHALL show the first 5 and a "N more running" line with Show all, which reveals the rest in place. Asking agents SHALL never be hidden by the cap. With more than 3 agents the header SHALL add a summary of counts per state.

#### Scenario: 22 running agents
- **WHEN** a `wait` without ids returns 1 asking, 1 finished and 22 running agents
- **THEN** the result SHALL show the asking row, the finished row, 5 running rows and "17 more running · Show all"
- **AND** the header SHALL read "1 asking · 1 done · 22 running"

#### Scenario: Queued agents are only counted
- **WHEN** a `wait` without ids returns 2 running and 2 queued agents
- **THEN** the result SHALL show 2 rows
- **AND** the header SHALL include "2 queued"

### Requirement: Stop all running asks first

When 2 or more listed agents are running, the header SHALL offer "Stop all running". Activating it SHALL first show an inline confirmation naming the count ("Stop N running?") with Stop all and Cancel. Only Stop all SHALL request a stop for each running listed agent through the existing per-subagent stop.

#### Scenario: Cancel stops nothing
- **WHEN** the user activates Stop all running and then Cancel
- **THEN** no stop request SHALL be sent

### Requirement: Collapsed AgentControl rows name the action

The chat tool summary SHALL describe an `AgentControl` call as `<Verb>[ <target>][ · <qualifier>]`: target is `id`, the `ids` list, "all" for `ids:"all"`, "every live child" for a wait without ids, "<n> replies", or omitted (`list`); an unknown action uses its raw name. Qualifier: "until <until or any>" for wait, "follow-up" or "steer now" for steer. Burst chips and single-member burst headers SHALL use `mdiRobotOutline`. The summary SHALL not depend on the subagents plugin.

#### Scenario: Collapsed wait row
- **WHEN** a collapsed row has args `{action:"wait", ids:["bg-12f7db"], until:"all"}`
- **THEN** its label SHALL read "Wait bg-12f7db · until all"

#### Scenario: Collapsed wait without ids or until
- **WHEN** a collapsed row has args `{action:"wait"}`
- **THEN** its label SHALL read "Wait every live child · until any"

#### Scenario: Batch reply
- **WHEN** a collapsed row has args `{action:"reply", replies:[{…},{…}]}`
- **THEN** its label SHALL read "Reply 2 replies"
