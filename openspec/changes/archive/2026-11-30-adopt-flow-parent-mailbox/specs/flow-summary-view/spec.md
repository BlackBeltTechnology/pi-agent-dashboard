# Spec Delta

## MODIFIED Requirements

### Requirement: Completed summary panel collapses to its header

The completed panel SHALL provide a whole-panel collapse control in its header, distinct from BOTH the per-agent row disclosure AND the summary-lines section collapse. Activating it SHALL hide the entire panel body (flow graph, Agent cards section, summary-lines section, and next-step suggestion), leaving only the header bar (flow name, status, step/duration meta, the toggle, and Dismiss). It SHALL default to collapsed (see `flow-panel-collapse-persistence`) and SHALL be reversible. Collapsing SHALL NOT dismiss the panel — the socket/summary remains mounted.

#### Scenario: Collapse shrinks the panel to its header
- **WHEN** the user activates the whole-panel collapse control
- **THEN** the flow graph, Agent cards section, summary-lines section, and next-step suggestion SHALL be hidden
- **AND** the header (flow name, meta, toggle, Dismiss) SHALL remain visible
- **AND** the summary SHALL NOT be dismissed

#### Scenario: Expand restores the body
- **WHEN** the user activates the control again on a collapsed panel
- **THEN** the full panel body SHALL render again

#### Scenario: Distinct from the footer section collapse
- **WHEN** the panel-level collapse is toggled
- **THEN** it SHALL operate independently of the existing summary-lines section collapse (the footer toggle that hides only the per-agent summary rows while keeping cards)

### Requirement: Completed panel uses the live panel layout
A completed flow SHALL render in the same flow panel component as an idle or running flow: header, flow graph, flow-YAML button, **Agent cards** section, then the summary-only sections. Graph and Agent cards content SHALL be identical for a flow state shown as running and as completed; only header controls and summary-only sections differ. The completed panel SHALL show the completed run, never another flow tab.

#### Scenario: Same graph and cards before and after completion
- **GIVEN** a flow with a fan-out step `review` of 3 items and a decision step `gate` that chose branch `fix`
- **AND** the panel is expanded and the Agent cards section is open
- **WHEN** the flow panel renders the flow while running and again after `flow_complete`
- **THEN** both renders SHALL show the same graph node and edge set
- **AND** both SHALL show `review` as one fan-out group card holding 3 item cards
- **AND** both SHALL show the chosen route `fix` and a "not taken" chip for each unchosen branch of `gate`

#### Scenario: Node click opens the Agent cards section after completion
- **GIVEN** an expanded completed flow panel whose Agent cards section is collapsed
- **WHEN** the user clicks the graph node for step `build`
- **THEN** the section SHALL open, `build` SHALL be selected, and its card SHALL scroll into view

#### Scenario: Running-only controls are absent after completion
- **WHEN** the panel renders a completed flow
- **THEN** it SHALL NOT show the Abort button or the flow tab bar
- **AND** it SHALL show the completion status, Dismiss, and the whole-panel collapse control

#### Scenario: Completed panel ignores a manually selected tab
- **GIVEN** two flows ran in the session and the user had manually selected the tab of flow `a`
- **WHEN** flow `b` completes and the panel shows its completed run
- **THEN** the graph and cards SHALL be those of flow `b`

#### Scenario: Pending question stays visible after completion
- **GIVEN** step `implement` asked a question that was answered while the flow ran
- **WHEN** the completed panel renders
- **THEN** no graph node SHALL render in the asking style
- **AND** `implement`'s card SHALL list the question in its history (see `flow-parent-questions`)

#### Scenario: Completed panel on mobile
- **WHEN** a completed flow is shown on a mobile viewport
- **THEN** the panel SHALL render the completed header with Dismiss and its sections
- **AND** it SHALL NOT render the running panel's "tap to expand" bar
