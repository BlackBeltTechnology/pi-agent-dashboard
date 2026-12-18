# Spec Delta

## MODIFIED Requirements

### Requirement: Every question carries a stored context snapshot and brief

When a question is first observed, the server SHALL take a best-effort context
snapshot: the last assistant message text of the session before the question (at
most 8 KB), at most 5 most recent tool calls (name and a one-line summary), and
the workflow-run metadata if the prompt carries it. Missing parts SHALL be
recorded as absent with a reason (`none` — never produced, or `evicted` — no
longer retained); the snapshot SHALL NOT be completed retroactively. Values
matching known secret patterns SHALL be redacted before storage or generation.

The brief SHALL be the ask's context message when that message is at least the
configured minimum length (default 240 characters). Otherwise, unless auto-brief
is disabled, the server SHALL generate a brief with the brief model ref from
the question, options, context message and snapshot, and store it. A generated
brief SHALL be understandable without the chat log and SHALL state what the agent
was working on, what led to the question, and — for prompt types with options —
what each option leads to. When the snapshot has no assistant text, a generated
brief SHALL be labelled as based on limited context.

`briefStatus` SHALL be one of `provided` (context message used), `pending`,
`ready`, `failed`, `unavailable` (the brief model ref is absent or does not
resolve, or generation is disabled). The brief model ref SHALL be the optional
`briefModelRef` config override when set, else the alias provider's default ref
for purpose `brief` (`@fast` with the roles plugin enabled); core code SHALL name
no role, and with neither an override nor a provider there SHALL be no ref. Generation SHALL be asynchronous, SHALL NOT delay listing or answering,
SHALL run at most once per question automatically (a failure is recorded and not
retried, also across a server restart), and concurrent generations SHALL be
capped. The snapshot, brief and status SHALL be stored durably with the question
and survive a dashboard server restart for as long as the session is present in the
persisted session store and not recorded as ended; they SHALL be deleted when the question leaves the registry or its
session ends, and SHALL NOT be deleted merely because the bridge has not yet
reconnected.

#### Scenario: Short context triggers generation

- **GIVEN** a question "Resume or hand back?" with no context message
- **WHEN** the server observes it
- **THEN** it SHALL generate a brief with `@fast`, store it, and set `briefStatus: ready`
- **AND** later reads SHALL return the stored brief without regenerating

#### Scenario: Sufficient skill-provided context

- **GIVEN** a question whose context message has at least the minimum length
- **THEN** that message SHALL be the brief, `briefStatus` SHALL be `provided` and no model call SHALL be made

#### Scenario: Generation fails and stays failed across restart

- **WHEN** generation fails or times out and the server later restarts while the question is pending
- **THEN** `briefStatus` SHALL be `failed`, the question SHALL stay answerable with its snapshot, and no automatic model call SHALL be made again

#### Scenario: Role does not resolve

- **WHEN** the `@fast` role has no binding
- **THEN** `briefStatus` SHALL be `unavailable` and no model call SHALL be made

#### Scenario: No preceding assistant text

- **WHEN** a question arrives before any assistant text in the session
- **THEN** it SHALL be listed immediately and the snapshot SHALL record the assistant message as absent with reason `none`

#### Scenario: Restart keeps snapshot and brief

- **GIVEN** a pending question with a stored snapshot and generated brief in a headless session that survives a server restart
- **WHEN** the bridge re-sends the prompt after reconnect
- **THEN** the stored snapshot and brief SHALL be reused and no model call SHALL be made

#### Scenario: Override ref wins over the provider default

- **GIVEN** config sets `briefModelRef: "@planning"`
- **WHEN** the server generates a brief
- **THEN** it SHALL use `@planning`, not the provider's `brief` default

#### Scenario: No alias provider and no override

- **GIVEN** the roles plugin is disabled and `briefModelRef` is absent
- **WHEN** a question with no context message is observed
- **THEN** `briefStatus` SHALL be `unavailable` and no model call SHALL be made
