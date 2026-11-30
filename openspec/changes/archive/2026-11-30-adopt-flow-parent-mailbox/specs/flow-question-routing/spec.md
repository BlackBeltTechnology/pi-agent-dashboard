# Spec Delta

## MODIFIED Requirements

### Requirement: Chat suppresses widget-bar placed prompts

The dashboard chat view (`packages/client/src/components/ChatView.tsx`) SHALL NOT render an `<InteractiveUiCard>` for a message of role `interactiveUi` whose `params._promptBusComponent.type` resolves to a widget-bar placement via `isWidgetBarPrompt(componentType)` from the prompt-component registry. This applies to BOTH pending and resolved prompts.

The shell SHALL NOT pattern-match on specific component-type literals; it SHALL use only the placement-based generic primitive.

#### Scenario: Flow-question prompt suppressed from chat

- **GIVEN** a plugin registered prompt component type `example-widget` with `placement: "widget-bar"`
- **AND** a session whose chat stream contains an `interactiveUi` message whose `params._promptBusComponent.type === "example-widget"`
- **WHEN** the chat view renders
- **THEN** the `interactiveUi` message SHALL NOT produce an `<InteractiveUiCard>` in the rendered DOM

#### Scenario: Generic-dialog prompt still renders in chat

- **GIVEN** a session whose chat stream contains an `interactiveUi`
  message whose `params._promptBusComponent.type === "generic-dialog"`
  (registered with `placement: "inline"`)
- **WHEN** the chat view renders
- **THEN** the `interactiveUi` message SHALL render an
  `<InteractiveUiCard>` as before

#### Scenario: Suppression applies after the answer too

- **GIVEN** a widget-bar placed prompt that was answered (status =
  `"resolved"`)
- **WHEN** the user scrolls back through chat to where the prompt
  previously appeared
- **THEN** the chat SHALL NOT contain an `<InteractiveUiCard>` for
  that prompt

## ADDED Requirements

### Requirement: Flows-plugin ships a bridge entry

The flows-plugin manifest (`packages/flows-plugin/package.json`'s `pi-dashboard-plugin` block) SHALL declare a `"bridge"` field pointing at the plugin's pi-extension bridge entry. The bridge entry SHALL NOT register a prompt adapter.

#### Scenario: Manifest declares a bridge entry
- **WHEN** the manifest validator processes the flows-plugin `pi-dashboard-plugin` block
- **THEN** the validated manifest SHALL have a non-empty `bridge` field and the file SHALL exist when the loader resolves it

#### Scenario: Bridge registers through discovery
- **GIVEN** the dashboard server runs `discoverPlugins → registerAllPluginBridges` with the flows-plugin enabled
- **WHEN** a pi session starts
- **THEN** pi SHALL load the flows bridge as an extension

#### Scenario: No prompt adapter from the flows bridge
- **WHEN** the flows bridge activates
- **THEN** it SHALL NOT emit `prompt:register-adapter`

## REMOVED Requirements

### Requirement: Flows-plugin ships a bridge entry with `FlowQuestionAdapter`
**Reason**: pi-flows 0.11+ no longer sends flow questions through PromptBus; they go to the session model via the parent mailbox (`flow:question` / `flow:answer`).
**Migration**: Flow questions are shown on the asking step (see `flow-parent-questions`). The flows plugin bridge keeps its other contributions; it no longer registers a prompt adapter.

### Requirement: Client registers `flow-question` component type
**Reason**: No producer emits flow-question prompts any more.
**Migration**: None; the `flow-question` component type is gone. Plugins needing a widget-bar prompt register their own type.

### Requirement: FlowDashboard renders the head of the per-flow question queue
**Reason**: Flow questions are answered by the session model, not in the panel.
**Migration**: The asking step's card shows the question (see `flow-parent-questions`).

### Requirement: Cancellation clears the queue entry
**Reason**: The per-flow prompt queue is removed.
**Migration**: A cancelled question closes with `via: "cancel"` and stays in the step's history (see `flow-parent-questions`).

### Requirement: Producer attaches flow context to PromptBus requests
**Reason**: pi-flows no longer raises flow prompts on PromptBus; questions carry `stepId` and a context block on `flow:question`.
**Migration**: See `flow-parent-questions`.

### Requirement: Backward compatibility — degrade to chat when either side is unaware
**Reason**: The flow-specific adapter is removed, so there is nothing to degrade from.
**Migration**: A pre-0.11 pi-flows prompt is claimed by the default adapter and renders in chat.

### Requirement: Flow-question slot renders a transcript
**Reason**: The panel question slot is removed.
**Migration**: Closed questions are listed in the asking step's card history (see `flow-parent-questions`).
