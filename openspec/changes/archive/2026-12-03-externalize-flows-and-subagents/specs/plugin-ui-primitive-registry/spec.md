# Spec Delta

## MODIFIED Requirements

### Requirement: Plugin tarballs do not transitively depend on client-utils for primitive components

The flows and subagents plugins SHALL reach every host UI component and every host-stateful module through the UI primitive registry. A host-stateful module is one that owns a React context or singleton the host also holds (`useMobile`, `ActionListMenuContext`, `LayerPortal`, `escape-stack`). Their package `dependencies` SHALL NOT contain `@blackbelt-technology/pi-dashboard-client-utils` unless they import a stateless helper from it directly (for example `useZoomPan`, `currentSentence`, `agent-card-utils`). Neither published tarball SHALL pull the markdown stack (`react-markdown`, `remark-*`, `rehype-*`, `katex`, `react-syntax-highlighter`, `mermaid`) or `@mdi/*` as transitive deps for its primitive needs.

#### Scenario: flows-plugin package.json drops primitive-host dep

- **WHEN** reading the flows plugin's `package.json#dependencies`
- **THEN** the object SHALL NOT contain `@blackbelt-technology/pi-dashboard-client-utils` UNLESS the plugin still imports a stateless helper directly
- **AND** if the dep is retained, its presence SHALL be documented in the package.json with a comment naming the helper(s) that justify it

#### Scenario: pnpm pack confirms tarball is lean

- **WHEN** packing the flows or subagents plugin
- **THEN** the inspected tarball SHALL NOT contain references to `react-markdown`, `mermaid`, or `react-syntax-highlighter` in the plugin's own source
- **AND** the dependency list at the top of the tarball metadata SHALL exclude these packages

#### Scenario: SDK build refuses a bundled host-stateful module

- **WHEN** the flows or subagents plugin is built with the SDK preset and a module imports `useMobile` or `ActionListMenuContext` from `client-utils`
- **THEN** the build SHALL fail and name the module

## ADDED Requirements

### Requirement: Host layout and menu state are primitives

The UI primitive registry SHALL provide `"ui:use-is-mobile"`, a hook returning the host's mobile-layout flag, and `"ui:use-action-list-menu"`, a hook returning the enclosing host action-list menu state (`{ open, onActivate? }`, or `undefined` outside a menu). The dashboard SHALL register both at startup from its own `client-utils` instances, so a runtime-delivered plugin reads the host's provider.

#### Scenario: Runtime plugin reads the host mobile flag
- **GIVEN** a runtime-delivered plugin calls the `"ui:use-is-mobile"` hook inside its claim
- **WHEN** the host runs in a phone viewport
- **THEN** the hook SHALL return `true`

#### Scenario: Runtime plugin reads the host menu state
- **GIVEN** a runtime-delivered plugin renders `"ui:action-list"` and calls `"ui:use-action-list-menu"` inside a claim
- **WHEN** the host renders that claim inside an open session-card action menu
- **THEN** the hook SHALL report the menu open, the action list SHALL render in menu mode, and activating an item SHALL close the host menu

### Requirement: Extension-UI slot components are primitives

The UI primitive registry SHALL provide `"ui:gate-slot"`, `"ui:breadcrumb-slot"` and `"ui:agent-metric-slot"` (the extension-UI slot components) and `"ui:aggregate-gate-state"` (the gate aggregation helper). The dashboard SHALL register them at startup.

#### Scenario: Runtime plugin renders the host gate slot
- **WHEN** a runtime-delivered plugin renders `"ui:gate-slot"`
- **THEN** the rendered element SHALL come from the host's component, with no copy in the plugin bundle
