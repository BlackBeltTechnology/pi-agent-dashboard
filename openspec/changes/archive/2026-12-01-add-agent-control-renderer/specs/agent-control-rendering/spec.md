## ADDED Requirements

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
