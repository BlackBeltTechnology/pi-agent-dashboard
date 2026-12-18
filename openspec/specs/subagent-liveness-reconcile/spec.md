# subagent-liveness-reconcile Specification

## Purpose
Defines how the dashboard corrects a subagent it shows as queued or running when the owning session no longer runs it, using the session's answer to a stop and the session's registry snapshot. Covers the two session-to-dashboard frames that carry that information and the "ended, not tracked by its session" terminal presentation.

## Requirements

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

### Requirement: The registry snapshot SHALL carry the time it was taken

Each `subagent_registry_snapshot` SHALL carry `takenAt`, the time the registry was read. While the bridge is not connected, only the newest snapshot SHALL be kept, and it SHALL be sent once the bridge connects.

#### Scenario: Two reconnects while offline
- **GIVEN** session S's bridge initialized twice while the dashboard was unreachable
- **WHEN** the connection returns
- **THEN** the dashboard receives one snapshot, the newer one

### Requirement: A subagent its session does not run SHALL end as untracked

When a `subagent_stop_result` with `phase: "unknown"` (or `phase: "terminal"` without a `status`) arrives for agent A, or a `subagent_registry_snapshot` without A arrives and A is a background subagent, and A is `created` or `running` in that session, the dashboard SHALL make A terminal with the heal marker `untracked`. A registry snapshot SHALL NOT end a foreground subagent, because the producer's registry lists background runs only. Its dock row SHALL leave the Processes lane, any pending stop notice for A SHALL clear, and A's full-screen view SHALL say its session no longer tracks it.

#### Scenario: Ghost row cleared by Stop
- **GIVEN** the dock shows background subagent A as running and its row reads `Stopping…`
- **WHEN** `subagent_stop_result { agentId: A, phase: "unknown" }` arrives
- **THEN** A's row leaves the Processes lane and no `Stopping…` or `Still running` notice remains

#### Scenario: Ghost rows cleared by the snapshot
- **GIVEN** the dock shows background subagents A and B as running in session S
- **WHEN** S sends `subagent_registry_snapshot` listing only B as `running`
- **THEN** A leaves the Processes lane as untracked and B stays

#### Scenario: Ended without a known status
- **GIVEN** A is `running` in the dashboard
- **WHEN** `subagent_stop_result { agentId: A, phase: "terminal" }` arrives without a `status`
- **THEN** A ends as untracked and leaves the Processes lane

#### Scenario: Foreground ghost finalizes its chat row
- **GIVEN** foreground subagent A's `Agent` chat row is still running and A is `running` in the map
- **WHEN** `subagent_stop_result { agentId: A, phase: "unknown" }` arrives
- **THEN** A ends as untracked and its chat row stops spinning, marked with the same heal marker

#### Scenario: Foreground row is not ended by a snapshot
- **GIVEN** the dashboard shows foreground subagent B running in session S
- **WHEN** S sends a `subagent_registry_snapshot` that does not list B
- **THEN** B SHALL stay as it is

#### Scenario: Idle background run ends its row
- **GIVEN** the dock shows background subagent A as running
- **WHEN** a snapshot lists A as `idle`
- **THEN** A SHALL end with heal marker `idle` and leave the Processes lane

#### Scenario: Steered idle run comes back
- **GIVEN** A was ended with heal marker `idle`
- **WHEN** a live `subagent_started` for A arrives after a steer
- **THEN** A SHALL be running again and the marker SHALL be gone

### Requirement: Reconcile SHALL NOT change a subagent it does not own

A reconcile frame SHALL NOT change a subagent that is already terminal, a subagent of another session, or a subagent for which a live frame was forwarded after the snapshot's `takenAt` or the answer's `answeredAt`. A live `subagent_started` frame for A arriving after A was ended as untracked SHALL make A running again and drop the `untracked` marker in the subagent state.

#### Scenario: Already-terminal subagent untouched
- **GIVEN** subagent A is `completed` with a result
- **WHEN** a snapshot without A arrives
- **THEN** A stays `completed` with its result

#### Scenario: Snapshot flushed after a newer subagent started
- **GIVEN** a snapshot with no entries was taken at time T while the bridge was disconnected
- **AND** subagent D started at T+1 s and its frames reached the dashboard first
- **WHEN** the buffered snapshot arrives
- **THEN** D stays running

#### Scenario: Live frame revives an untracked subagent
- **GIVEN** background subagent A was ended as untracked
- **WHEN** a `subagent_started` frame for A arrives afterwards
- **THEN** A is running again, the `untracked` marker is gone and A is back in the Processes lane

#### Scenario: Foreground subagent kept alive by its tool updates
- **GIVEN** foreground subagent A's only recent frames are its `Agent` tool's progress updates, the last forwarded at T+1 s
- **WHEN** a snapshot taken at T without A arrives
- **THEN** A stays running

#### Scenario: Late stop answer after a newer frame
- **GIVEN** a stop answer `phase: "unknown"` for A with `answeredAt` T was deferred
- **AND** a `subagent_started` frame for A forwarded at T+1 s reached the dashboard first
- **WHEN** the deferred answer arrives
- **THEN** A stays running

### Requirement: A known final status from the session SHALL be applied

When a `subagent_stop_result` with `phase: "terminal"` and a `status`, or a snapshot entry with a terminal `status`, arrives for agent A that is `created` or `running`, the dashboard SHALL set A to that status. A real terminal frame for A arriving later SHALL still win: its status, result and timeline replace the healed state.

#### Scenario: Missed completion recovered from the snapshot
- **GIVEN** A's `subagent_completed` frame was lost and the dock shows A as running
- **WHEN** a snapshot lists A as `completed`
- **THEN** A is `completed` and its row leaves the lane

#### Scenario: Real terminal frame wins
- **GIVEN** A was set to `completed` from a snapshot
- **WHEN** A's real `subagent_completed` frame with its result arrives
- **THEN** A shows that result

### Requirement: Reconcile frames SHALL replay in stream order

`subagent_stop_result` and `subagent_registry_snapshot` SHALL be stored in the session's event stream like other forwarded events, so a reload or full replay applies them at the same point in the stream and reaches the same subagent states.

#### Scenario: Reload after a reconcile
- **GIVEN** A was ended as untracked by a snapshot
- **WHEN** the user reloads the dashboard
- **THEN** A is still terminal as untracked and is not in the Processes lane

#### Scenario: Subagent created after the snapshot
- **GIVEN** a snapshot with no entries is in the stream
- **WHEN** subagent D is created afterwards
- **THEN** D runs and is listed normally

### Requirement: A quiet live background agent triggers a reconcile

The bridge SHALL track when it last saw a frame for each background agent it knows is live and not asking (an asking agent is legitimately silent until answered). Lifecycle, entry, delta, question and answer frames SHALL all count. A question frame for a tracked agent SHALL trigger one registry refresh, so the question text (carried only by the snapshot) reaches the asking row. Each registry snapshot SHALL seed or reset that time for every live agent it lists, and SHALL drop the agents it does not list. While at least one tracked agent is live, the bridge SHALL check every 15 seconds. When some agent has had no frame and no snapshot listing for 30 seconds or more, the bridge SHALL query `subagents:list` once and publish the answer as a `subagent_registry_snapshot` with `kind: "quiet"`. These quiet-row queries are capped by the 30-second check; the question-frame refresh and the spawn link query (see "A background spawn links its bg- id at once") are event-triggered and SHALL NOT count against that cap.

#### Scenario: Lost end frame heals without reload
- **GIVEN** background agent A shows running, but its producer already finished it and the end frame was lost
- **WHEN** 30 seconds pass with no frame for A
- **THEN** a quiet snapshot SHALL list A as completed, and A SHALL leave the running state

#### Scenario: Streaming agent is not quiet
- **GIVEN** A streams deltas every few seconds
- **THEN** no quiet-row query SHALL be sent for A

#### Scenario: Long silent run is not polled continuously
- **GIVEN** A runs a single tool call for 5 minutes with no frames, and every answer lists A as `running`
- **THEN** at most one quiet-row `subagents:list` query per 30 seconds SHALL be sent for the session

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

### Requirement: A background spawn links its bg- id at once

When the bridge sees a background `subagents:created` frame for an agent not yet linked to a `bg-` id, it SHALL query `subagents:list` once, after that frame has been forwarded, and publish the answer as a `kind: "quiet"` registry snapshot, so the client row carries the `bg-` id before any question or quiet period. At most once per agent, decided when the created frame arrives; never for a foreground frame. This query is outside the quiet-poll budget.

#### Scenario: Spawn snapshot carries the bg- id
- **GIVEN** the producer registers background agent A as `bg-1` before emitting its created frame
- **WHEN** the bridge sees A's background `subagents:created` frame
- **THEN** it SHALL publish one quiet snapshot listing A with id `bg-1`
- **AND** the client row for A SHALL carry background id `bg-1`

#### Scenario: Created frame reaches the dashboard first
- **WHEN** the bridge publishes A's spawn snapshot
- **THEN** the dashboard SHALL have received A's `subagent_created` before that snapshot

#### Scenario: Once per agent
- **WHEN** A's created frame is seen again, or A's started frames follow, or the answer did not list A
- **THEN** no further `subagents:list` query SHALL be sent for A's link

#### Scenario: Untouched rows
- **GIVEN** background agent B is running and not listed in A's spawn snapshot
- **WHEN** the snapshot is applied
- **THEN** B SHALL stay running

#### Scenario: Bridge-ready retry does not swallow the spawn link
- **GIVEN** the bridge-ready registry query got no answer, so the first lifecycle frame triggers an init retry
- **WHEN** the first background `subagents:created` for A arrives and the retry publishes an init snapshot listing A during that frame
- **THEN** one further quiet snapshot listing A with its `bg-` id SHALL be published after A's created frame has been forwarded

#### Scenario: Spawn while offline shares the registry slot
- **GIVEN** the bridge is not connected and an init snapshot is waiting to be sent
- **WHEN** a background spawn publishes its link snapshot
- **THEN** only the newest registry snapshot SHALL be kept and sent on connect, as for every registry snapshot

#### Scenario: Foreground spawn
- **WHEN** a `subagents:created` frame without `details.background: true` arrives
- **THEN** no `subagents:list` query SHALL be sent

### Requirement: A snapshot listing a terminal background row running SHALL revive it

When a registry snapshot lists background agent A as `running` while A's row is `completed` or `failed`, and the snapshot's `takenAt` is not earlier than the time of A's latest frame (including its terminal frame), the dashboard SHALL set A back to `running`, drop the previous result, record `takenAt` as A's latest frame time and as the start shown for the run, and apply the entry's question. A foreground row SHALL NOT be revived.

#### Scenario: Lost started of a steered run
- **GIVEN** A's row is completed at time 200, and the `subagent_started` of A's next run was lost
- **WHEN** a snapshot taken at time 500 lists A as `running`
- **THEN** A SHALL show running with no result

#### Scenario: Snapshot older than the end
- **GIVEN** A's row is completed at time 200
- **WHEN** a snapshot taken at time 150 lists A as `running`
- **THEN** A SHALL stay completed

#### Scenario: Revived row keeps the question and ignores an older idle snapshot
- **GIVEN** A's row is completed at time 200
- **WHEN** a snapshot taken at 500 lists A as `running` with question `q1`, then a snapshot taken at 400 lists A as `idle`
- **THEN** A SHALL show asking `q1`, running since 500

### Requirement: The session reports its running background subagents as background work
When the background-work probe fires, the subagents plugin bridge SHALL add one entry of its own kind counting the background subagents running now, including those waiting on a question and excluding finished ones. It SHALL add nothing when none run, signal a change when the count changes, add to the list without replacing it, and never throw. Core reads only the count.

#### Scenario: Two background subagents running
- **GIVEN** the session runs two background subagents and nothing else
- **WHEN** the background-work probe fires
- **THEN** the subagents bridge SHALL add one entry with count 2

#### Scenario: Background subagent finished
- **GIVEN** the session's only background subagent has ended, and the bridge still remembers it for reconcile
- **WHEN** the background-work probe fires
- **THEN** the subagents bridge SHALL add no entry

#### Scenario: Background subagent waiting on a question
- **GIVEN** the session's only background subagent is waiting on a question
- **WHEN** the background-work probe fires
- **THEN** the subagents bridge SHALL add one entry with count 1

#### Scenario: Flow entry is kept
- **GIVEN** the flows bridge has already added a `flow` entry to the probe's list
- **WHEN** the subagents bridge answers with one running subagent
- **THEN** both entries SHALL be in the list
