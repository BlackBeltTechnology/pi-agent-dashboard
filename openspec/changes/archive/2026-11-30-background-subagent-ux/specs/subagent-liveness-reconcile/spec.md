## MODIFIED Requirements

### Requirement: The session SHALL publish its subagent registry when its bridge initializes

When the dashboard bridge of a session initializes (session start, extension reload, bridge takeover) and at least one producer activation answers the `subagents:list` query (its result is still unset after the emit when none answers), the session SHALL send one `subagent_registry_snapshot` frame listing every background subagent the producer reports, each entry with `agentId`, the producer's `bg-` id, `status` (`queued`, `running`, `idle`, `completed`, `failed` or `stopped`) and, when the agent waits for an answer, `asking` (question id and question text, parsed from the producer's ask line without its reply hint), and marked `background: true` and with `kind: "init"` (the delivery slot key stays `scope: "registry"`). The client SHALL keep the `bg-` id and the question on the row; an ask line that does not fully parse SHALL still mark the row as asking. `idle` is the producer's status for a background run that ended and stays alive for continuation; the dashboard SHALL end a running row listed as `idle` with the revivable heal marker `idle`, which a later live `subagent_started` clears as it clears `untracked`. An empty list SHALL still be sent: it means the session runs no background subagents. When no activation answers, no snapshot SHALL be sent.

#### Scenario: Snapshot after a reload
- **GIVEN** session S's extensions reloaded and its new producer activation tracks no background subagents
- **WHEN** S's bridge initializes
- **THEN** S sends `subagent_registry_snapshot` with no entries

#### Scenario: Transport reconnect sends no new snapshot
- **GIVEN** session S's bridge already initialized and sent its snapshot
- **WHEN** S's connection to the dashboard drops and reconnects
- **THEN** S sends no new snapshot

#### Scenario: Snapshot while subagents run
- **GIVEN** session S runs background subagent A and foreground subagent B, and background subagent C completed earlier in this process
- **WHEN** S's extensions reload while the activation keeps those records
- **THEN** the snapshot lists A `running` and C `completed`, and does not list B

#### Scenario: No producer answers
- **WHEN** session S's bridge initializes and no producer activation is loaded
- **THEN** S sends no `subagent_registry_snapshot`

## ADDED Requirements

### Requirement: A quiet live background agent triggers a reconcile

The bridge SHALL track when it last saw a frame for each background agent it knows is live and not asking (an asking agent is legitimately silent until answered). Lifecycle, entry, delta, question and answer frames SHALL all count. A question frame for a tracked agent SHALL trigger one registry refresh, so the question text (carried only by the snapshot) reaches the asking row. Each registry snapshot SHALL seed or reset that time for every live agent it lists, and SHALL drop the agents it does not list. While at least one tracked agent is live, the bridge SHALL check every 15 seconds. When some agent has had no frame and no snapshot listing for 30 seconds or more, the bridge SHALL query `subagents:list` once and publish the answer as a `subagent_registry_snapshot` with `kind: "quiet"`.

#### Scenario: Lost end frame heals without reload
- **GIVEN** background agent A shows running, but its producer already finished it and the end frame was lost
- **WHEN** 30 seconds pass with no frame for A
- **THEN** a quiet snapshot SHALL list A as completed, and A SHALL leave the running state

#### Scenario: Streaming agent is not quiet
- **GIVEN** A streams deltas every few seconds
- **THEN** no quiet-row query SHALL be sent for A

#### Scenario: Long silent run is not polled continuously
- **GIVEN** A runs a single tool call for 5 minutes with no frames, and every answer lists A as `running`
- **THEN** at most one `subagents:list` query per 30 seconds SHALL be sent for the session

#### Scenario: No live agents, no polling
- **WHEN** no background agent is tracked live in a session
- **THEN** no quiet-row query SHALL be sent

### Requirement: A quiet snapshot never ends a row by absence

A snapshot with `kind: "quiet"` SHALL apply only the statuses it lists (completed, failed, stopped, or the idle heal) to rows that are live, as the bridge-ready snapshot does for listed agents. It SHALL NOT end, mark untracked or otherwise change a row that it does not list. An empty quiet snapshot SHALL change nothing.

#### Scenario: Empty answer during a producer reload
- **GIVEN** background agents A and B are running
- **WHEN** a quiet snapshot with no entries arrives
- **THEN** A and B SHALL stay running

### Requirement: The quiet-row timer does not multiply

The bridge SHALL keep at most one quiet-row timer per event bus (a subagent's in-process child session has its own bus and SHALL NOT stop the parent's timer). A re-initialized bridge entry on the same bus (extension reload) SHALL stop the previous timer before starting its own, and the bus handlers of a superseded bridge instance SHALL no longer update quiet tracking or query the registry. The timer SHALL NOT keep the process alive. Each quiet reconcile SHALL log one debug line with the session id, the quiet agent count and whether a producer answered.

#### Scenario: Extension reload
- **GIVEN** the bridge entry initialized and started its timer
- **WHEN** the extension reloads and the bridge entry initializes again
- **THEN** exactly one quiet-row timer SHALL be running

### Requirement: A failed steer of a live agent triggers a reconcile

When the bridge observes `subagents:steer` with `result` `not_alive` or `not_started` for an agent it tracks as live, it SHALL run one quiet reconcile.

#### Scenario: Steering a ghost
- **GIVEN** A shows running, but its producer no longer runs it
- **WHEN** `subagents:steer {agentId: A, result: "not_alive"}` is observed
- **THEN** a quiet snapshot SHALL be published
