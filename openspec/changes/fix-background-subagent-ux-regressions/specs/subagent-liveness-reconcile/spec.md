# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
