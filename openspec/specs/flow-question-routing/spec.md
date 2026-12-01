# flow-question-routing Specification

## Purpose
TBD - created by archiving change route-flow-asks-to-upper-slot. Update Purpose after archive.

## Requirements

### Requirement: `PromptAdapter.priority` orders adapter participation

The `PromptAdapter` interface in `packages/extension/src/prompt-bus.ts` SHALL accept an optional `priority?: number` field. Default value is 1000; lower numbers run first. `PromptBus.registerAdapter` SHALL maintain its internal adapter array in priority order via a stable sort; equal priorities preserve insertion order. The first adapter whose `onRequest` returns a non-null `PromptClaim` with a `component` wins dashboard rendering (existing first-match semantic in `PromptBus.request()`).

`DashboardDefaultAdapter.priority` SHALL be `9999` (last-resort fallback). Any plugin adapter with the default priority (1000) or lower beats the default adapter automatically; plugins do not need to know the default adapter's priority value beyond "less than 9999".

The field is OPTIONAL on the interface. Existing third-party `PromptAdapter` implementations that do not declare `priority` SHALL behave as if `priority: 1000`.

#### Scenario: Lower priority claims first

- **GIVEN** PromptBus has registered two adapters: `A` with `priority: 100` and `B` with `priority: 1000`, in that order
- **AND** both return non-null claims with `component` on `onRequest`
- **THEN** `B` SHALL NOT win the component slot

#### Scenario: Default adapter is last-resort

- **GIVEN** PromptBus has registered `DashboardDefaultAdapter` (priority 9999) and another adapter `X` (priority undefined)
- **WHEN** a prompt arrives that `X.onRequest` returns a non-null claim for
- **THEN** `X`'s claim SHALL win
- **AND** `DashboardDefaultAdapter`'s `generic-dialog` claim SHALL be ignored for that prompt

#### Scenario: Default-priority insertion order preserved

- **GIVEN** two adapters `M` and `N` are both registered with no `priority` (default 1000), `M` first
- **THEN** iteration order SHALL be `M, N` (stable sort preserves insertion order at equal priority)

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
