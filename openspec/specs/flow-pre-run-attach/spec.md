# flow-pre-run-attach Specification

## Purpose
Lets a user attach any available flow to a session's flow slot before it runs, so the flow's graph and node cards can be inspected in a stale, empty state and then come alive in place when that flow starts.

## Requirements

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

### Requirement: Starting the attached flow updates the opened panel in place

When the attached flow starts, the already-opened panel SHALL become that flow's live panel without being torn down and rebuilt: panel collapse state, graph selection, and open dialogs SHALL be preserved, and cards SHALL begin reflecting live run progress. The attachment SHALL then be consumed; after the run completes, the slot SHALL follow normal completed-flow behavior.

#### Scenario: Attached flow starts
- **GIVEN** flow `test:capabilities` is attached and a graph node is selected
- **WHEN** `test:capabilities` starts in the session
- **THEN** the same panel SHALL switch to live mode with the node still selected, and the header SHALL show run progress and **Abort**

#### Scenario: Attached flow completes
- **GIVEN** an attached flow that was started and is now complete
- **WHEN** the slot renders
- **THEN** it SHALL show the completed-flow summary, not the not-started panel

### Requirement: A different flow starting replaces the attached flow

When any flow other than the attached one starts in the session, the attachment SHALL be dropped and the slot SHALL be replaced by the running flow's live panel. No transient panel state (graph/card selection, open dialogs, tab selection) SHALL carry over from the attached panel; the per-session persisted collapse preference continues to apply.

#### Scenario: Other flow starts
- **GIVEN** flow `A` is attached and not started
- **WHEN** flow `B` starts in the session
- **THEN** the slot SHALL show `B`'s live panel and the attachment of `A` SHALL be removed

#### Scenario: Attach while history is still loading
- **GIVEN** a session whose earlier, already-completed flow runs have not yet been replayed to the page
- **WHEN** the user attaches flow `A` and those completed runs then replay
- **THEN** the attachment of `A` SHALL remain and the slot SHALL keep showing `A`'s not-started panel

#### Scenario: Replay reveals a flow that is still running
- **GIVEN** flow `A` is attached while history is still loading
- **WHEN** replay reveals that flow `B` is currently running
- **THEN** the slot SHALL show `B`'s live panel and the attachment of `A` SHALL be removed

#### Scenario: Other flow finished while the page was closed
- **GIVEN** flow `A` was attached, then the page was closed, and flow `B` started after the attach
- **WHEN** the page is reopened and the session's events are replayed
- **THEN** the attachment of `A` SHALL be treated as removed and the slot SHALL follow `B`'s running or completed state

### Requirement: Live flow panel keeps the selected node across run progress

In the live (and not-started) flow panel, a selected graph node / card SHALL stay selected as run progress arrives. Selection SHALL clear only on Esc, on re-selecting the same node, when the displayed flow changes (tab switch or replacement), or when the selected node no longer exists in the displayed flow.

#### Scenario: Selection survives live updates
- **GIVEN** a running flow with node `beta` selected
- **WHEN** new run events arrive for any node
- **THEN** `beta` SHALL remain selected

#### Scenario: Re-attaching starts fresh
- **GIVEN** flow `A`'s panel had node `beta` selected and `A` then completed
- **WHEN** the user attaches `A` again
- **THEN** the not-started panel SHALL have no node selected and no dialog open

#### Scenario: Selection clears on flow change
- **GIVEN** node `beta` selected in flow `A`'s panel
- **WHEN** the displayed flow changes to `B`
- **THEN** no node SHALL be selected

### Requirement: Attachment persists per session on the device

The attachment SHALL be stored on the client per session id and SHALL survive page reloads on the same device. Attachments SHALL be isolated per session: attaching or detaching in one session SHALL NOT affect another session. Storage failure SHALL degrade to in-memory state without errors. An attachment made with the picker, or a Close, SHALL NOT be shared with other devices or browsers. An attachment made by the agent's `flow_open` SHALL be delivered to every connected browser, and each SHALL store its own copy; after that, each copy is independent (closing it on one device SHALL NOT close it on another).

#### Scenario: Attachment survives reload
- **GIVEN** flow `A` is attached in session S and not started
- **WHEN** the page reloads
- **THEN** session S's flow slot SHALL show `A`'s not-started panel again

#### Scenario: Sessions are isolated
- **WHEN** the user attaches a flow in session S1
- **THEN** session S2's flow slot SHALL be unaffected

#### Scenario: Tabs of the same browser stay in sync
- **GIVEN** two tabs of the same browser showing session S
- **WHEN** the user attaches or closes a flow in one tab
- **THEN** the other tab's flow slot SHALL reflect the change

#### Scenario: Storage unavailable
- **WHEN** client storage is unavailable
- **THEN** attaching SHALL still work for the current page lifetime without throwing

#### Scenario: Picker attachment stays on its device
- **GIVEN** a desktop and a phone both show session S
- **WHEN** the user attaches flow `A` with the picker on the desktop
- **THEN** the phone's flow slot SHALL be unchanged

#### Scenario: Agent attachment reaches every device
- **GIVEN** a desktop and a phone both show session S
- **WHEN** the agent in S calls `flow_open` for flow `A`
- **THEN** both SHALL show `A`'s not-started panel
- **AND** closing it on the phone SHALL leave the desktop's attachment in place

### Requirement: Open flow action lives in the dock chip and the flow panel header

An **Open flow…** action SHALL be offered in the FLOWS dock chip (see `flows-dock-chip`) and in the flow panel header whenever the session's flow catalog lists at least one flow. Activating it SHALL open a searchable picker listing every flow in the catalog (project-local and package-provided alike), each with its name and description. Choosing a flow SHALL put it in the flow panel as not started. The action SHALL be disabled, with the reason "A flow is running", while any flow in that session is running. The session actions menu SHALL NOT offer Open flow….

#### Scenario: Open action visible with flows available
- **WHEN** a session's catalog contains at least one flow and no flow is running
- **THEN** the dock chip SHALL show an enabled **Open flow…** action

#### Scenario: Picker lists all available flows
- **GIVEN** a session whose catalog contains a project flow `test:capabilities` and a package flow
- **WHEN** the user activates **Open flow…**
- **THEN** the picker SHALL list both flows by name with their descriptions

#### Scenario: Open action disabled while a flow runs
- **WHEN** a flow in the session is running
- **THEN** every **Open flow…** action SHALL be disabled and SHALL indicate that a flow is running

#### Scenario: Open action hidden with no flows
- **WHEN** the session's catalog is empty
- **THEN** no **Open flow…** action SHALL be shown anywhere

#### Scenario: Not in the session actions menu
- **WHEN** the user opens the session actions menu of a session with flows
- **THEN** it SHALL NOT contain **Open flow…**

### Requirement: Slot priority and Close over a finished run

The session flow slot SHALL resolve what to render in this order: (1) a running flow; (2) an attached, not-started flow; (3) a completed-flow summary; (4) nothing. A running flow SHALL always take the slot. Activating **Close** on an attached not-started flow SHALL remove the attachment and SHALL dismiss (persistently, by `runId`) the finished run the slot would otherwise fall back to.

#### Scenario: Attached flow overrides a completed summary
- **GIVEN** a session showing a completed-flow summary
- **WHEN** the user attaches a flow
- **THEN** the slot SHALL show the attached not-started panel instead of the summary

#### Scenario: Close over a finished run empties the slot
- **GIVEN** an attached flow shown over an undismissed finished run with a `runId`
- **WHEN** the user activates **Close**
- **THEN** the attachment SHALL be removed, the finished run SHALL be dismissed with its `runId`, and the flow slot SHALL render nothing

#### Scenario: Close stays effective after replay
- **GIVEN** the user closed an attached flow over finished run `r1`
- **WHEN** the session is replayed
- **THEN** the flow slot SHALL render nothing

#### Scenario: Detach with nothing else to show
- **WHEN** the user activates **Close** on an attached flow and no running or completed flow exists
- **THEN** the flow slot SHALL render nothing and no dismiss SHALL be sent

### Requirement: Path-opened flows render read-only

An attachment created from a definition path that is not a catalog flow SHALL be view-only. Its panel SHALL render the graph, YAML viewer and pending node cards, SHALL offer **Close**, and SHALL NOT offer **Run**, the autonomous-mode toggle, or the Edit… menu. It SHALL carry a "view only - not registered" label, and its display name SHALL be the definition path relative to the session working directory.

#### Scenario: Path-opened flow is view-only
- **GIVEN** the agent opened `packages/engine/flows/invoicebot/process` by path and it is not a catalog flow
- **WHEN** the flow slot renders
- **THEN** it SHALL show the graph, pending node cards, the "view only - not registered" label and **Close**
- **AND** it SHALL NOT show **Run**, the autonomous toggle or Edit…

### Requirement: View-only attachments ignore catalog membership

A view-only attachment SHALL NOT show the "no longer available" state because it is absent from the session's flow catalog. It SHALL be replaced or consumed by a starting flow like any other attachment.

#### Scenario: Not in the catalog is not "no longer available"
- **GIVEN** a view-only attachment and a non-empty session catalog that does not contain it
- **WHEN** the flow slot renders
- **THEN** it SHALL show the view-only panel

#### Scenario: A flow starting replaces a view-only attachment
- **GIVEN** a view-only attachment in session S
- **WHEN** any flow starts in S
- **THEN** the slot SHALL show the running flow's live panel and the view-only attachment SHALL be removed

### Requirement: A view-only definition that is no longer served says how to recover

When a view-only attachment's definition can no longer be fetched (for example after a server restart dropped the admitted path), the slot SHALL show the definition-load error, **Close**, and a hint that the agent can open the flow again.

#### Scenario: Definition no longer readable
- **GIVEN** a view-only attachment stored on the device
- **WHEN** the server no longer serves its definition file
- **THEN** the slot SHALL show the flow name, a definition-load error with a hint to ask the agent to open it again, and **Close**
