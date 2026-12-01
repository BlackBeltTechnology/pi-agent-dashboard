# Spec Delta

## MODIFIED Requirements

### Requirement: Attached flow renders in the flow slot as a not-started panel

Picking a flow in the Open picker, or the session's agent calling `flow_open` (see `flow-open-tool`), SHALL attach it to that session's flow slot. The slot SHALL render the same flow panel used for a running flow — header, full DAG graph with its expand dialog, the flow YAML viewer, and the node card grid — built from the flow's definition file, with every node card in the pending state and no run data (no tokens, cost, duration, tool activity, outputs, model, or questions/answers from any earlier run of that flow). The card set and graph topology (nodes and edges) SHALL match what the same flow shows at the moment a real run starts; the not-started panel SHALL NOT draw any node or edge the live panel would not. The header SHALL indicate the flow is not started, SHALL NOT offer Abort, and its expanded form SHALL offer **Run** and **Close** (the mobile collapsed bar SHALL read as not started; controls appear when expanded), except for a view-only attachment (see "Path-opened flows render read-only"). The header SHALL NOT offer an autonomous-mode toggle. The not-started panel SHALL NOT switch to the completed-flow summary and SHALL NOT show tabs for other flows.

#### Scenario: Attached flow shows graph and pending cards
- **GIVEN** the user attaches flow `test:capabilities`
- **WHEN** the flow slot renders
- **THEN** it SHALL show the flow's DAG graph and one pending card per card-bearing step, and the header SHALL read as not started

#### Scenario: Not-started header controls
- **WHEN** an attached flow is rendered and not started
- **THEN** the header SHALL show **Run** and **Close**, SHALL NOT show **Abort**, SHALL NOT show an autonomous-mode toggle, and SHALL NOT show the completed-flow summary

#### Scenario: Run from the not-started panel
- **WHEN** the user activates **Run** on the not-started panel
- **THEN** the flow launch dialog for that flow SHALL open, and submitting it SHALL start that flow in the session as a run attached to it (`notifyParent: true`), so its steps can ask questions and `parent: required` flows start
- **AND** **Run** SHALL NOT be activatable again until the panel leaves the not-started state or the start is rejected

#### Scenario: Start is rejected
- **GIVEN** the user submitted **Run** on the not-started panel
- **WHEN** the flow engine rejects the start (for example the flow is unknown or another flow is running)
- **THEN** the panel SHALL stay not started, SHALL show the rejection reason, and **Run** SHALL be activatable again

#### Scenario: Flow starts elsewhere while the Run dialog is open
- **GIVEN** the Run dialog is open on the not-started panel
- **WHEN** any flow starts in the session
- **THEN** the Run dialog SHALL close

#### Scenario: No earlier-run questions in the not-started panel
- **GIVEN** flow `A` ran earlier in the session and asked questions that were answered or cancelled
- **WHEN** `A` is attached and not started
- **THEN** the panel SHALL NOT show any of those questions or answers

#### Scenario: A pending question stays answerable
- **GIVEN** an earlier run of flow `A` in the session ended while a question was open (closed as `cancel`)
- **WHEN** `A`'s not-started panel is shown
- **THEN** the not-started panel SHALL NOT show that question or an **Ask session** button for it

#### Scenario: Attached flow no longer available
- **GIVEN** catalog flow `A` is attached (not view-only)
- **WHEN** the session's available-flows list no longer contains `A`
- **THEN** the flow slot SHALL show `A`'s name, a "no longer available" message, and **Close**

#### Scenario: Topology matches a real start
- **GIVEN** a flow whose definition declares routing keys the flow engine does not emit at start
- **WHEN** the flow is attached and later started
- **THEN** the not-started graph and the live graph at start SHALL have the same nodes and edges

#### Scenario: Autonomous toggle before the run
- **GIVEN** the session saw an autonomous-mode value from an older pi-flows
- **WHEN** an attached flow is rendered and not started
- **THEN** the header SHALL NOT show an autonomous-mode toggle

#### Scenario: Autonomous mode never observed
- **WHEN** an attached flow is rendered and the session has no autonomous-mode information
- **THEN** the header SHALL NOT show an autonomous-mode toggle

#### Scenario: Definition loading
- **WHEN** the attached flow's definition is still being fetched
- **THEN** the flow slot SHALL show the flow name, a loading indicator, and **Close**

#### Scenario: Definition cannot be loaded
- **WHEN** the attached flow's definition file cannot be fetched or parsed, or a step lacks a node type
- **THEN** the flow slot SHALL show the flow name, an error message, and **Close**, and SHALL NOT show a graph or cards

#### Scenario: Agent attaches a flow
- **GIVEN** the user attached flow `A` with the picker in session S
- **WHEN** the agent in S calls `flow_open` for catalog flow `B`
- **THEN** S's flow slot SHALL show `B`'s not-started panel and `A` SHALL no longer be attached
