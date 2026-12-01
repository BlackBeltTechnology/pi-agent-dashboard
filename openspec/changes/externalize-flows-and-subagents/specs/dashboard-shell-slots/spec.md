# Spec Delta

## MODIFIED Requirements

### Requirement: Dashboard shell SHALL contain zero flow references

The dashboard shell source code SHALL NOT contain any reference to
pi-flows behaviour. This invariant SHALL be enforced by the
`plugin-core-boundary` literal gate (`npm run check:plugin-boundary`):
a string literal that starts with `flow:`, `flow_` or `flow-`, or that
contains `pi-flows`, in a non-test source file under:

- `packages/extension/src/`
- `packages/server/src/`
- `packages/shared/src/`
- `packages/client/src/`

SHALL fail the gate unless the occurrence is allowlisted in
`scripts/plugin-boundary-allowlist.json`. Comments SHALL be ignored.
The generated `packages/client/src/generated/plugin-registry.tsx`
SHALL be exempt.

No flow type allow-list SHALL exist: `FlowState`, `FlowAgentState`,
`FlowAgentStatus`, `FlowAgentCardConfig` and `NodeKind` are defined in
the flows plugin, not in `packages/shared/src/types.ts`.

#### Scenario: Lint catches new flow reference in shell

- **WHEN** any non-test file under
  `packages/{extension,shared,server,client}/src/` (excluding
  allowlisted occurrences) introduces a string literal starting with
  `flow:`, `flow_` or `flow-`, or containing `pi-flows`
- **THEN** the plugin boundary gate SHALL fail CI
- **AND** the failure message SHALL name the file, line, and the
  matching literal

#### Scenario: Lint allows shared FlowState type export

- **WHEN** `packages/shared/src/types.ts` is inspected
- **THEN** it SHALL NOT export `FlowState`
- **AND** no allow-list entry SHALL exist for flow types (the scenario
  title is kept for delta continuity)

#### Scenario: Plugin source is exempt

- **WHEN** the flows plugin's source (in `pi-flows`, or under
  `packages/flows-plugin/src/` before relocation) references flow
  types, channels and components
- **THEN** the plugin boundary gate SHALL NOT scan those files

#### Scenario: Generated plugin registry is exempt

- **WHEN** `packages/client/src/generated/plugin-registry.tsx` contains
  a literal naming the flows plugin
- **THEN** the gate SHALL report nothing for that file

### Requirement: Shell SHALL render all flow content via plugin slot claims

The shell SHALL NOT directly import or render any `Flow*` component.
All flow rendering SHALL go through slot consumers populated by the
flows plugin's claims. Specifically:

- The flow status part of `SessionFlowActions` (the running / completed flow badge and its abort control) rendered via the `session-card-flows` slot, inside the FLOWS subcard.
- The flow actions for a session with flows (Run, Open, and the Edit popover with Edit…, New flow…, Delete… and the edit-mode item) rendered via the `composer-context-group` slot as the FLOWS dock chip, and in the flow panel headers.
- The flowless authoring entry point (New flow… or the edit-mode item) rendered via the `session-card-action-bar` slot. On the desktop session card its output appears in the session actions menu's PLUGINS group.
- `FlowDashboard` and `FlowArchitect` rendered via
  `content-header-sticky` slot. `FlowDashboard` renders idle, running and
  completed flows.
- `FlowAgentDetail`, `FlowArchitectDetail`, `FlowYamlPreview`
  rendered via `content-view` slot, each with a distinct `route`.

The shell SHALL NOT pass flow-specific props to any slot consumer.
Slot consumers receive the standard prop contract for their slot
(`{ session, pluginContext }` or
`{ session, routeParams, onClose, pluginContext }` for content-view).

#### Scenario: Single content-header-sticky claim renders FlowArchitect

- **GIVEN** a session whose event stream has produced a non-null
  `architectState` inside the flows plugin's internal context
- **WHEN** the shell renders `<ContentHeaderStickySlot session={...}>`
- **THEN** `<FlowArchitect>` SHALL render exactly once via the slot
  contribution
- **AND** the rendering SHALL not require any flow-specific props from
  the shell

#### Scenario: FlowArchitect collapses across selection states

- **GIVEN** the user is viewing a session with both `architectState`
  and `flowState` set
- **WHEN** the user transitions through architect-detail, flow-detail,
  and default content views
- **THEN** `<FlowArchitect>` SHALL be rendered exactly once at any
  point in time
- **AND** dismissal callbacks SHALL be uniform across all selection
  states (handled by the plugin's internal UI-state context)

#### Scenario: FlowDashboard collapses across selection states

- **GIVEN** the user is viewing a session with `flowState` set
- **WHEN** the user transitions through flow-detail and default views
- **THEN** `<FlowDashboard>` SHALL be rendered exactly once at any
  point in time

#### Scenario: SessionFlowActions renders inside FLOWS subcard

- **GIVEN** a session with a running flow whose flow catalog lists at least one flow
- **WHEN** the desktop session card is rendered
- **THEN** the flow status SHALL render exactly once inside the FLOWS subcard via the `session-card-flows` slot
- **AND** the flow actions SHALL NOT render inside the FLOWS subcard
- **AND** they SHALL render in the FLOWS dock chip (`composer-context-group`) and the flow panel header
- **AND** the `session-card-action-bar` slot SHALL render no flows plugin item for that session
