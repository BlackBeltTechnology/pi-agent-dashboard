## MODIFIED Requirements

### Requirement: Background subagent rows SHALL keep the subagent row content

In the composer dock, a background subagent row SHALL show the name, the task, an icon for its state, Stop (when live and stoppable) and Open, plus one latest line. While waiting, it SHALL show `pending` or its queue position and keep Open disabled, as today. Once started, it SHALL show the elapsed time of the current run, or the duration once finished. The state icon SHALL be: tray while running, a question mark when asking, a tick when finished, a stop mark when stopped, a red mark when failed. The latest line SHALL be the live tail while running, the question while asking, the first result line when finished, and the error line when failed. The row SHALL NOT show `type · N steps`, a run badge or a `bg-` id, and SHALL show no further message stream or timeline lines. Open SHALL show no new-window icon. Foreground subagent rows keep `type · N steps`. Rows inside chat cards (`AgentControl` results, `subagents:run`, `subagents:mail`) follow `agent-control-rendering` and `subagent-chat-entries` instead.

#### Scenario: Running background row
- **WHEN** background subagent docs-writer has run for 3 minutes and is streaming text
- **THEN** its row SHALL show `docs-writer`, its task, the tray icon, the elapsed time, Stop and Open
- **AND** one latest line with the streamed text
- **AND** no `docs-writer · N steps`

#### Scenario: Asking background row
- **WHEN** background subagent audit asks "Include tests/fixtures in scope?"
- **THEN** its row SHALL show the question icon, "asking" and the question as its latest line

#### Scenario: Open watches the background run
- **WHEN** the user activates Open on a background subagent row
- **THEN** the full-screen subagent view for that subagent SHALL open, showing its live timeline

#### Scenario: Chat card rows are not dock rows
- **WHEN** a `subagents:run` card renders a finished agent
- **THEN** its row MAY show the `bg-` id, the run number and the whole outcome
