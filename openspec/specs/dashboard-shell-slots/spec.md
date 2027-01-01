# dashboard-shell-slots Specification

## Purpose

This capability covers the **slot taxonomy** for the dashboard — a frozen, named list of UI regions where contributions land. First-party plugins fill slots with React components (rich, trusted); third-party extensions fill descriptor-renderable slots with serialized data (sandboxed, declarative). Both adapters target the same slot contract, so the shell is contribution-agnostic.

The requirements below are layered: the design-level (contract) requirements come from change `dashboard-plugin-architecture`, and the implementation-level (runtime) requirements come from change `add-dashboard-shell-slots-runtime`. The full slot taxonomy table and motivating design notes live in `openspec/changes/dashboard-plugin-architecture/design.md` §"Slot taxonomy".

## Requirements

### Requirement: Slot consumer per-claim error boundary

Each contribution rendered by a slot consumer SHALL be wrapped in its own error boundary. If one contribution throws during render, the boundary SHALL catch the error, log it to the console with the offending plugin id and slot id, render nothing for that specific contribution, and SHALL NOT prevent sibling contributions for the same slot from rendering.

The error boundary scope SHALL be **per-claim**, not per-slot. A slot rendering N contributions has N boundaries.

#### Scenario: One plugin throws, others continue rendering

- **WHEN** three plugins (A, B, C) each register a `session-card-badge` claim and B's component throws on first render
- **THEN** A's badge SHALL render, B's badge SHALL render nothing, C's badge SHALL render, and the console SHALL contain a single error mentioning plugin id "B" and slot id "session-card-badge".

#### Scenario: Slot with one throwing plugin still renders empty container

- **WHEN** the only plugin registered for `session-card-badge` throws on render
- **THEN** the slot consumer SHALL render no badge for that session and SHALL NOT propagate the error to its parent component (the session card SHALL still render).

#### Scenario: Subsequent renders of recovered claim succeed

- **WHEN** plugin B's component throws on the first render of session X but renders successfully on session Y
- **THEN** session X's row SHALL show no B badge, session Y's row SHALL show the B badge, and the error log SHALL identify only the failing render.

### Requirement: Slot consumer reads registry via plugin context provider

The dashboard SHALL wrap its React tree in a single `<PluginContextProvider>` that exposes the slot registry to all descendant slot consumer components. Slot consumers SHALL NOT import the registry directly; they SHALL read it from context.

This enables tests to render slot consumers with a mocked registry without modifying any production code.

#### Scenario: Slot consumer reads from context

- **WHEN** a slot consumer renders inside `<PluginContextProvider value={mockRegistry}>`
- **THEN** the consumer SHALL render contributions from `mockRegistry`, not from the production registry.

#### Scenario: Slot consumer outside provider throws helpful error

- **WHEN** a slot consumer is rendered outside any `<PluginContextProvider>`
- **THEN** the consumer SHALL throw an error reading "Slot consumer must be rendered inside <PluginContextProvider>".

### Requirement: Per-plugin context layer scopes hooks to a plugin id

When a slot consumer renders a contribution, it SHALL wrap the contribution component in a nested context layer that records the contributing plugin's id. Hooks `usePluginConfig<T>()` and the contribution's `logger` SHALL read the nearest plugin id from this context, not from an explicit argument.

A plugin SHALL NOT be able to read another plugin's config via these hooks.

#### Scenario: Hook reads from nearest plugin context layer

- **WHEN** plugin A's contribution calls `usePluginConfig<T>()`
- **THEN** the hook SHALL return `plugins.A.*` from the dashboard config, not any other plugin's namespace.

#### Scenario: Hook called outside any plugin context throws

- **WHEN** a non-plugin component (e.g. a core dashboard component) calls `usePluginConfig<T>()`
- **THEN** the hook SHALL throw an error reading "usePluginConfig must be called from a plugin slot contribution".

#### Scenario: Logger namespace matches surrounding plugin id

- **WHEN** plugin B's contribution calls `pluginContext.logger.info("ready")`
- **THEN** the log line SHALL be prefixed with `[plugin:B]`, regardless of the calling component's file path.

### Requirement: Demo plugin exists as runtime fixture

The repository SHALL contain a private workspace package `packages/demo-plugin/` whose sole purpose is to exercise the runtime end-to-end in tests. The demo plugin SHALL claim at least `settings-section` (rendering a small React form persisting two fields) and `tool-renderer` (registering a synthetic `toolName: "DashboardDemo"`).

The demo plugin's `package.json` SHALL declare `"private": true`. The build pipeline SHALL exclude the demo plugin from production bundles whenever the manifest declares `"fixture": true` and `process.env.NODE_ENV === "production"`.

#### Scenario: Demo plugin loads in dev and test

- **WHEN** the dashboard runs in dev mode or under vitest
- **THEN** `/api/health.plugins[]` SHALL include `{ id: "demo", enabled: true, loaded: true, claims: 2 }`.

#### Scenario: Demo plugin excluded from production bundle

- **WHEN** `npm run build` produces a production client bundle and the demo plugin's manifest declares `"fixture": true`
- **THEN** the bundle SHALL NOT contain any code from `@blackbelt-technology/demo-plugin/client` (asserted by a build artifact scan in the test suite).

#### Scenario: Demo plugin tool renderer takes precedence

- **WHEN** a session emits a `tool_call` with `toolName: "DashboardDemo"`
- **THEN** the chat view SHALL render the demo plugin's component instead of `GenericToolRenderer`.

### Requirement: Slot taxonomy is a frozen, named list

The dashboard SHALL expose a fixed set of named slots, defined as a TypeScript union in `@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-types.ts`. Each slot SHALL have a stable string id and a typed payload contract. Slot ids SHALL NOT be renamed or removed within a major version.

The slot taxonomy SHALL include at minimum:

```ts
type SlotId =
  // first-party React-targeted slots
  | "sidebar-folder-section"
  | "session-card-badge"
  | "session-card-action-bar"
  | "session-card-flows"
  | "session-card-memory"
  | "workspace-action-bar"
  | "composer-context-group"
  | "content-view"
  | "content-header-sticky"
  | "content-inline-footer"
  | "app-bar-status"
  | "anchored-popover"
  | "command-route"
  | "settings-section"
  | "tool-renderer"
  // descriptor-renderable slots (shared with extension-ui-system)
  | "management-modal"
  | "footer-segment"
  | "agent-metric"
  | "breadcrumb"
  | "gate"
  | "toast"
  | "rjsf-form";
```

Each slot id SHALL be associated with a payload type and a `multiplicity` (`one` | `many` | `one-active`).

#### Scenario: Slot id is referenced via type import

- **WHEN** a plugin or shell component declares a claim on a slot
- **THEN** the slot id SHALL be passed as a typed `SlotId` value, not as a free string, so renames produce TypeScript errors.

#### Scenario: Adding a new slot is a minor version bump

- **WHEN** a new slot id is added to the union
- **THEN** the change SHALL be a minor (non-breaking) version of `pi-dashboard-shared`, since existing plugins that don't reference the new slot are unaffected.

#### Scenario: Removing a slot is a major version bump

- **WHEN** a slot id is removed
- **THEN** the change SHALL be a major version, and plugins claiming that slot fail to load with an explicit error.

### Requirement: Each slot accepts a payload tier

Every slot SHALL declare which payload tiers it accepts: `react-only`, `descriptor-only`, or `react-or-descriptor`. The shell's slot consumer for each slot SHALL accept the declared tiers and reject others at registration time.

#### Scenario: React-only slot rejects descriptor

- **WHEN** an `extension-ui-system` descriptor targets `content-inline-footer` (React-only)
- **THEN** the slot consumer SHALL log a warning, ignore the descriptor, and not render anything for it.

#### Scenario: Descriptor-only slot rejects React component

- **WHEN** a first-party plugin attempts to register a React component for `toast` (descriptor-only)
- **THEN** the plugin loader SHALL fail validation at startup with an error naming the offending plugin and slot.

#### Scenario: React-or-descriptor slot accepts both

- **WHEN** a first-party plugin and a third-party extension both target `session-card-badge` for the same session
- **THEN** both contributions SHALL render, ordered by `priority` then plugin id.

### Requirement: Slot multiplicity governs rendering

Each slot SHALL declare its multiplicity:

- `one` — exactly one contribution allowed; collision at registration is a fatal load-time error.
- `many` — any number of contributions; all render, ordered by `priority` then alphabetical plugin id.
- `one-active` — many contributions register; only one is "active" at a time, selected by route or interaction.

#### Scenario: Many-multiplicity slot renders all contributions

- **WHEN** three plugins register for `session-card-badge`
- **THEN** all three badges SHALL render in priority order.

#### Scenario: One-active multiplicity routes to a single contribution

- **WHEN** the user navigates to `/specs` and one plugin registers `command-route` for that path
- **THEN** that plugin's `content-view` component SHALL render, replacing `ChatView`.

#### Scenario: Collision on `command-route` is a load error

- **WHEN** two plugins both register `command-route` for `/openspec`
- **THEN** the loader SHALL report an explicit collision error naming both plugins and abort startup.

### Requirement: Slot consumer components iterate the registry

For each slot, the dashboard shell SHALL provide a single consumer component (e.g. `<SidebarFolderSectionSlot folder={f} />`, `<SessionCardBadgeSlot session={s} />`, `<ContentViewSlot session={s} route={r} />`). The consumer SHALL:

1. Read the slot registry produced by the plugin loader.
2. Filter contributions applicable to the current props (e.g. session-scoped contributions to the current session).
3. Render each contribution in priority order with a typed `SlotProps` payload.

The consumer SHALL not assume any specific plugin exists. If no contributions are registered for the slot, the consumer SHALL render nothing (no fallback content, no placeholder).

#### Scenario: Empty slot renders nothing

- **WHEN** no plugin claims `sidebar-folder-section` and the openspec plugin is disabled
- **THEN** the folder header in the session list SHALL render no extra content; the session list itself remains visible.

#### Scenario: Session-scoped contribution

- **WHEN** a plugin's `session-card-badge` claim has a `predicate(session)` returning true only for sessions in `/Users/me/repo`
- **THEN** the badge SHALL render only on those sessions; other sessions render no badge from that plugin.

### Requirement: Slot context props are typed per-slot

The shell SHALL pass typed props to every slot contribution component. Each slot id SHALL have a corresponding `SlotProps<SlotId>` type. Plugins SHALL receive only the props for the slot they claim.

#### Scenario: Session-card-badge receives session

- **WHEN** the shell renders a `session-card-badge` claim
- **THEN** the component SHALL receive `{ session: DashboardSession; pluginContext: PluginContext }`.

#### Scenario: Content-view receives session and route params

- **WHEN** the shell routes to a `command-route` claim
- **THEN** the contribution SHALL receive `{ session: DashboardSession; routeParams: Record<string, string>; onClose: () => void; pluginContext: PluginContext }`.

#### Scenario: Anchored-popover receives anchor element

- **WHEN** the shell shows an `anchored-popover` claim triggered by a button
- **THEN** the contribution SHALL receive `{ anchorEl: HTMLElement; onDismiss: () => void; pluginContext: PluginContext }`.

### Requirement: Plugin priority orders contributions deterministically

When multiple plugins claim the same `many`-multiplicity slot, render order SHALL be:

1. By `priority` ascending (lower is first).
2. Tie-break by plugin `id` alphabetical ascending.

Default priority SHALL be `1000`. First-party plugins use `100`. The dashboard SHALL log a warning at startup if any priority is `< 0` or `> 10000`.

#### Scenario: First-party plugin renders before third-party

- **WHEN** `openspec-plugin` (priority 100) and a hypothetical third-party extension (priority 1000) both contribute `session-card-badge`
- **THEN** the OpenSpec badge SHALL render first.

#### Scenario: Tie-break by id

- **WHEN** two plugins both have priority 100 and claim `sidebar-folder-section`
- **THEN** the plugin whose `id` sorts first alphabetically SHALL render first.

### Requirement: settings-section slot hosts plugin-owned settings UI

The `settings-section` slot SHALL render contributions on the owning plugin's settings page inside `SettingsPanel` (`/settings/plugins/<pluginId>`). Refs-registry claims are ordered by the slot registry's existing comparator: ascending `priority` (default 1000), tie-broken by `pluginId` lexicographic order. The slot accepts both React components (first-party plugins) and JSON-Schema-bearing descriptors (third-party extensions) per the slot's `react-or-descriptor` tier, and the consumer SHALL read BOTH the refs registry and the intent store, filtered to the owning plugin id. Because intent nodes carry no `priority`, the comparator SHALL govern claims only: claims render first in comparator order, then intents in store order. The consumer SHALL additionally apply the enabled set to intents, which the registry's claim-side filter does not cover.

Each `settings-section` contribution SHALL receive `pluginContext` (React variant) or `formValue` + `onChange` (descriptor variant). React contributions persist via `pluginContext.updatePluginConfig({...})`; descriptor contributions persist via the dashboard's standard form-submit handler.

The host SHALL render the plugin's identity, status, enable toggle, and error/requirement state around every contribution. A contribution SHALL NOT be responsible for, and SHALL NOT be able to suppress, that chrome. A contribution SHALL NOT render viewport-fixed elements (such as a `position: fixed` save bar); committing edits is the Save Bar's responsibility.

The host chrome SHALL follow these presentation rules:

- A "← Plugins" back link SHALL render above the chrome card (12 px semibold `--text-secondary`, `ui-contract.md` tap-target: 44 px tall below `sm`, 32 px from `sm`), keeping `data-testid="plugin-page-back-to-index"`; there SHALL be no back link at the bottom of the page.
- The chrome card SHALL show the display name as the page title (`text-lg`), the plugin id at 11 px or larger in `--text-secondary`, and the enable control as a `role="switch"` with the visible label "Enabled" (keeping `data-testid="plugin-page-toggle-<id>"`).
- A status pill SHALL render only when the plugin is not healthy, with the words "Off", "Not loaded", "Needs setup", "Failed to load" or "Status unknown"; a healthy, enabled, loaded plugin with all requirements met SHALL show no status pill.
- Dependency metadata ("Needs …" / "Used by …") SHALL render when the plugin declares any; slot claims SHALL render only when the Developer "Show plugin internals" preference is on, inside a collapsed "Plugin internals" disclosure.
- Error, missing-requirement, restart-required, disabled and not-found banners SHALL use the severity callout recipe (`--severity-*` tokens); no chrome text SHALL be painted with an `--accent-<hue>` fill token, a Tailwind palette class, or `--text-muted`, and no chrome text SHALL be smaller than 11 px.
- The contribution body SHALL be wrapped by the host in a container (`data-testid="plugin-page-body-<id>"`) that spaces its direct children uniformly.
- A plugin load error is diagnostic output: the chrome SHALL show a one-sentence "This plugin failed to load." notice and keep the full error text in the existing copyable error block (an explicit exception to the plugin-body rule that raw errors sit only behind "Copy details").
- The compact chrome variant for promoted plugins (see `dashboard-plugin-loader`) keeps its title, lede and provenance layout and SHALL follow the same switch, pill-word, slot-claim, token, text-size and back-link rules.

#### Scenario: Plugin section appears on its own page under host chrome

- **WHEN** the user opens `/settings/plugins/flows` and the Flows plugin claims `settings-section` with `component: "FlowsSettings"`
- **THEN** the page SHALL render a "← Plugins" back link, then host chrome (display name, id, "Enabled" switch, dependency metadata), followed by `FlowsSettings`
- **AND** no core settings page SHALL render `FlowsSettings`

#### Scenario: Healthy plugin shows no status pill

- **WHEN** `/settings/plugins/flows` renders for an enabled, loaded plugin with no missing requirement
- **THEN** the chrome SHALL show no status pill

#### Scenario: Unhealthy plugin states its problem in words

- **WHEN** the apple-tools plugin is enabled and loaded but a required file is missing
- **THEN** the chrome SHALL show a "Needs setup" pill and a warning callout naming the missing file

#### Scenario: Body children are evenly spaced

- **WHEN** a plugin body renders two top-level blocks
- **THEN** the computed vertical gap between them SHALL equal the host spacing step, without either block setting its own margin

#### Scenario: Slot claims hidden by default

- **WHEN** the Developer "Show plugin internals" preference is off
- **THEN** the chrome SHALL NOT show the plugin's slot claim names

#### Scenario: Third-party extension contributes descriptor settings

- **WHEN** an extension pushes `{ kind: "settings-section", namespace: "judo", schema: {...JSON Schema...} }` via the `extension-ui-system` probe
- **THEN** the owning plugin's settings page SHALL render the schema using the simple `UiField` form (Phase 1 of `extension-ui-system`) or RJSF (Phase 4 once shipped), beneath the host chrome
- **AND** the descriptor SHALL reach the page through the intent store keyed by the contributing plugin id, not through a tab-parameterized consumer

#### Scenario: Reactive update on config change

- **WHEN** a plugin's `updatePluginConfig({...})` succeeds
- **THEN** the server SHALL broadcast `plugin_config_update { id, config }`, and any subscribed `usePluginConfig<T>()` consumers in *any* plugin or section SHALL re-render with the new value within one frame

#### Scenario: Plugin that contributes no settings gets no page

A plugin CONTRIBUTES SETTINGS when it registers a `settings-section` refs claim
OR has a `settings-section` intent in the store. Navigation membership, the
activation-index affordance, and route eligibility SHALL all use that one
predicate — a claims-only test would strand an intent-only contribution.

- **WHEN** a plugin has neither a `settings-section` claim nor a `settings-section` intent
- **THEN** the settings navigation rail SHALL render no child entry for that plugin and SHALL NOT log a warning
- **AND** the plugin's row in the activation index SHALL render a non-clickable settings affordance that does not navigate
- **AND** a directly typed `/settings/plugins/<id>` URL for that plugin SHALL fall back to the activation index

#### Scenario: Multiple claims from one plugin render in registry order

- **WHEN** plugin `flows` registers two `settings-section` claims with different priorities
- **THEN** its settings page SHALL render both beneath a single host chrome header, ordered by ascending `priority` per the registry comparator

#### Scenario: Claims precede intents when a plugin contributes both

- **WHEN** plugin `flows` registers a `settings-section` claim AND broadcasts a `settings-section` intent
- **THEN** the page SHALL render the claim first and the intent after it
- **AND** the absence of a priority on the intent SHALL NOT be treated as priority 1000 for interleaving

#### Scenario: Disabled plugin's intent does not render

- **WHEN** plugin `flows` is disabled and a `settings-section` intent for `flows` is still present in the intent store
- **THEN** `/settings/plugins/flows` SHALL NOT render that intent
- **AND** the page SHALL show the disabled notice instead

### Requirement: tool-renderer slot maps a tool name to a React renderer

The `tool-renderer` slot SHALL accept React-only contributions. Each claim SHALL declare a `toolName: string` (the value of `tool_call.toolName` to render) and a `component` (an exported React component implementing the existing `ToolRenderer` signature). When the dashboard chat renders a tool call whose `toolName` matches a registered claim, the slot consumer SHALL use the registered component instead of the built-in `GenericToolRenderer`.

Multiple plugins MAY register `tool-renderer` claims for distinct tool names. Two claims for the same tool name are a load-time error (collision rule for `one`-multiplicity per tool name).

#### Scenario: Plugin's tool-renderer takes precedence over generic renderer

- **WHEN** a plugin claims `tool-renderer` with `toolName: "Agent"` and a session emits a `tool_call` with that tool name
- **THEN** the dashboard SHALL render the tool call using the plugin's component, not `GenericToolRenderer`.

#### Scenario: Two plugins claim the same tool name

- **WHEN** plugin A and plugin B both claim `tool-renderer` for `toolName: "Agent"`
- **THEN** the loader SHALL report a fatal collision error naming both plugins and the conflicting tool name, and abort startup.

#### Scenario: Tool with no claim falls through to generic renderer

- **WHEN** a tool call's `toolName` matches no registered claim
- **THEN** the dashboard SHALL render it with `GenericToolRenderer` (existing behavior preserved).

#### Scenario: Plugin component crashes during render

- **WHEN** a plugin's tool-renderer component throws on first render
- **THEN** the slot consumer's error boundary SHALL catch it, fall back to `GenericToolRenderer` for that specific tool call, and log the error.

### Requirement: Slot contributions degrade to no-op when payload is invalid

A plugin contribution that throws during render SHALL NOT crash the shell. The slot consumer SHALL catch the error, log it (including plugin id and slot id), render nothing for that contribution, and continue rendering other contributions in the same slot.

#### Scenario: Plugin component throws

- **WHEN** a plugin's `session-card-badge` component throws on render
- **THEN** the slot consumer SHALL catch the error, log to console with plugin id and slot id, render no badge for that plugin, and other plugins' badges SHALL still render.

#### Scenario: Invalid descriptor for descriptor-renderable slot

- **WHEN** a third-party extension emits a descriptor with a missing required field for `breadcrumb`
- **THEN** the slot consumer SHALL skip the descriptor with a warning and continue.

### Requirement: Slot consumers SHALL NOT mask sibling fallbacks via JSX-`??` chains

Slot consumer components MUST NOT be placed directly as the left operand of a `??` (nullish-coalescing) operator in a JSX route fallback chain. The `??` operator evaluates the JSX **element**, which is always a truthy object, regardless of whether the consumer renders `null` once mounted. Placing `<XxxSlot/>` directly before `??` therefore makes any subsequent fallback unreachable when the slot has zero claims — the slot wrapper silently masks the sibling.

When wiring a slot consumer into a fallback chain, the JSX element MUST be gated on a registry claim count (or equivalent runtime check) **before** construction:

```tsx
// CORRECT
(claimCount > 0 ? <ContentViewSlot session={s} routeParams={p} onClose={c} /> : null)
  ?? sessionDetail
  ?? <LandingPage … />

// INCORRECT — masks sessionDetail and LandingPage when no plugin claims the slot
<ContentViewSlot session={s} routeParams={p} onClose={c} />
  ?? sessionDetail
  ?? <LandingPage … />
```

The convention is enforced by a repository-level lint test (`packages/client/src/__tests__/no-jsx-slot-nullish-fallback.test.ts`) that scans the dashboard shell entry points for the anti-pattern. The lint test SHALL fail with the offending file:line when the gating expression does not contain `getClaims(` or `.length [><=]` within a tight lookback window.

This requirement applies to every slot consumer exported by `@blackbelt-technology/pi-dashboard-plugin-runtime` whose contribution can render `null` when no plugins claim it (i.e. `ContentViewSlot`, `SidebarFolderSectionSlot`, `SessionCardBadgeSlot`, `SessionCardActionBarSlot`, `ContentHeaderStickySlot`, `ContentInlineFooterSlot`, `AnchoredPopoverSlot`, `CommandRouteSlot`, `SettingsSectionSlot`, `ToolRendererSlot`, and any future slot consumer).

#### Scenario: Lint fails on a `<XxxSlot/> ?? fallback` direct sequence

- **WHEN** `packages/client/src/App.tsx` contains the line `<ContentViewSlot session={s} /> ?? sessionDetail`
- **THEN** the lint test `no-jsx-slot-nullish-fallback.test.ts` SHALL fail with an error message referencing `App.tsx:<line>` and the offending snippet

#### Scenario: Lint fails on the production bug shape (ternary-wrapped, no claim gate)

- **WHEN** `App.tsx` contains the ternary-wrapped shape `(selectedId && selectedSession ? <ContentViewSlot … /> : null) ?? sessionDetail` with no claim-count check in the ternary condition
- **THEN** the lint test SHALL fail and identify the line where the JSX is constructed

#### Scenario: Lint passes when the JSX is gated on a registry claim count

- **WHEN** `App.tsx` contains `(selectedId && selectedSession && _pluginRegistry.getClaims("content-view").length > 0 ? <ContentViewSlot … /> : null) ?? sessionDetail`
- **THEN** the lint test SHALL pass — the `getClaims(` token within the lookback window proves the JSX construction is correctly gated

#### Scenario: Lint ignores sibling-mounted slot consumers

- **WHEN** `App.tsx` contains a slot consumer mounted as a sibling, e.g. `<ContentHeaderStickySlot session={s} />` followed on later lines by unrelated JSX containing `??` operators
- **THEN** the lint test SHALL NOT flag the slot — the inter-token character class between the slot's `/>` and the next `??` rejects `<`, `{`, `;`, etc. that necessarily appear when crossing into a sibling subtree

#### Scenario: Behavior test pins the fix semantics

- **WHEN** the regression test `content-view-slot-fallback.test.tsx` renders the gated expression with `claimCount = 0` and a fallback element
- **THEN** the test SHALL render only the fallback element

- **WHEN** the same test renders the gated expression with `claimCount = 1` and an active slot
- **THEN** the test SHALL render only the slot element (the fallback SHALL NOT render)

### Requirement: Slot taxonomy SHALL classify each slot id by predicate input shape

The shared package `@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-types.js` SHALL export a public type `SlotPredicateInput<S extends SlotId>` that maps every `SlotId` to the input shape its registered predicates receive at runtime. The mapping SHALL reflect the actual filter helpers in the plugin runtime:

| Slot category | Slot ids | `SlotPredicateInput<S>` |
|---|---|---|
| Session-scoped | `session-card-badge`, `session-card-action-bar`, `session-card-flows`, `session-card-memory`, `workspace-action-bar`, `content-view`, `content-header-sticky`, `content-inline-footer`, `composer-context-group`, `composer-dock-process-group`, `command-route`, `shell-overlay-route` | `DashboardSession \| null \| undefined` |
| Folder-scoped | `sidebar-folder-section`, `worktree-card-section` | `FolderDescriptor` |
| Predicate-irrelevant | every other `SlotId` (`settings-section`, `tool-renderer`, `anchored-popover`, all descriptor-only slots) | `never` |

The classification SHALL be expressed as a single conditional type. The file SHALL include a compile-time exhaustiveness assertion (analogous to the existing `_AssertAllSlotsCovered` pattern for `SlotPropsMap`) that fails type-checking if any `SlotId` is left unclassified.

The `never` value for predicate-irrelevant slots is documentation-only: under the bivariant method-shorthand contract used by `ClaimEntry`, predicates can still be registered against `never`-input slots without a type error, but the registered function is never invoked at runtime because filter helpers only target session- and folder-scoped slots. Plugins SHOULD NOT rely on `never`-typed slots rejecting predicates at compile time.

#### Scenario: Session-scoped slot maps to DashboardSession input

- **WHEN** type-checking `SlotPredicateInput<"session-card-badge">`
- **THEN** the resolved type SHALL be `DashboardSession | null | undefined`.

#### Scenario: New session-card-flows slot is session-scoped

- **WHEN** type-checking `SlotPredicateInput<"session-card-flows">`
- **THEN** the resolved type SHALL be `DashboardSession | null | undefined`.

#### Scenario: Composer dock process group is session-scoped

- **WHEN** type-checking `SlotPredicateInput<"composer-dock-process-group">`
- **THEN** the resolved type SHALL be `DashboardSession | null | undefined`.

#### Scenario: Folder-scoped slot maps to FolderDescriptor input

- **WHEN** type-checking `SlotPredicateInput<"sidebar-folder-section">`
- **THEN** the resolved type SHALL be `FolderDescriptor`.

#### Scenario: Predicate-irrelevant slot maps to `never`

- **WHEN** type-checking `SlotPredicateInput<"settings-section">`
- **THEN** the resolved type SHALL be `never`.
- **AND** registering a predicate on such a slot SHALL compile (method bivariance) but the predicate SHALL NOT be invoked at runtime.

#### Scenario: Adding a new slot id without classification is a compile error

- **WHEN** a new entry is added to the `SlotId` union but is not assigned a classification in `SlotPredicateInput`
- **THEN** the compile-time exhaustiveness assertion in `slot-types.ts` SHALL fail with a TypeScript error pointing at the unclassified slot.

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

- **WHEN** files under `packages/flows-plugin/src/` reference flow
  types, channels and components
- **THEN** the plugin boundary gate SHALL NOT scan those files

#### Scenario: Generated plugin registry is exempt

- **WHEN** `packages/client/src/generated/plugin-registry.tsx` contains
  a literal naming the flows plugin
- **THEN** the gate SHALL report nothing for that file

### Requirement: Shell SHALL render all flow content via plugin slot claims

The shell SHALL NOT directly import or render any `Flow*` component.
All flow rendering SHALL go through slot consumers populated by
`flows-plugin` claims. Specifically:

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
  `architectState` inside `flows-plugin`'s internal context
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

### Requirement: New plugin slot `session-card-flows` is reserved and consumed by FLOWS subcard

A new dashboard plugin slot identifier `session-card-flows` SHALL be added to `SLOT_DEFINITIONS` in `packages/shared/src/dashboard-plugin/slot-types.ts`. Multiplicity SHALL be `many`. Payload tier SHALL be `react-only` (matching `session-card-action-bar` and `session-card-memory`). The slot SHALL render its claims inside the FLOWS subcard. When no plugin claims the slot, the subcard renders nothing.

A matching consumer component `SessionCardFlowsSlot({ session })` SHALL be exported from `packages/dashboard-plugin-runtime/src/slot-consumers.tsx`. The consumer SHALL render both legacy refs claims (filtered via `forSessionRendered`) and intent-store contributions (via `useSlotIntents("session-card-flows", session.id)`), each wrapped in a per-claim `SlotErrorBoundary` + `CurrentPluginLayer`.

The slot SHALL be classified as session-scoped: `SlotPredicateInput<"session-card-flows">` SHALL resolve to `DashboardSession | null | undefined`. The compile-time exhaustiveness assertion (`_AssertAllSlotsPredicateClassified`) SHALL cover the new slot id without modification beyond the union extension.

#### Scenario: Slot definition exists

- **WHEN** the slot registry is initialized
- **THEN** `SLOT_DEFINITIONS` SHALL contain an entry with `id: "session-card-flows"` and `multiplicity: "many"`

#### Scenario: Slot consumer is exported from the runtime

- **WHEN** a consumer imports from `@blackbelt-technology/dashboard-plugin-runtime`
- **THEN** the named export `SessionCardFlowsSlot` SHALL be present and accept a `{ session: DashboardSession }` prop

#### Scenario: Plugin contribution renders inside FLOWS subcard

- **WHEN** a plugin registers a `session-card-flows` claim that returns a non-empty React node for a session
- **AND** a desktop session card is rendered for that session
- **THEN** the rendered DOM SHALL contain a `FLOWS` titled subcard
- **AND** the plugin's contribution SHALL appear inside that subcard's body

#### Scenario: Predicate input is session-scoped

- **WHEN** type-checking `SlotPredicateInput<"session-card-flows">`
- **THEN** the resolved type SHALL be `DashboardSession | null | undefined`

### Requirement: Chat tool-call dispatch consults `tool-renderer` slot before built-in registry

The dashboard chat surface (`ToolCallStep`) SHALL consult the plugin slot registry for `tool-renderer` claims matching the current `toolName` before falling through to the built-in `getToolRenderer(toolName)` Map.

The resolution chain SHALL be, in order:

1. Plugin `tool-renderer` claim for `toolName` whose `shouldRender` evaluates truthy (or whose `shouldRender` is undefined) → render the plugin's component.
2. Built-in renderer in `packages/client/src/components/tool-renderers/registry.ts` Map.
3. `GenericToolRenderer` as final fallback.

Resolution SHALL be one-shot per lookup. A lookup SHALL run on first render and again whenever the slot-claims version changes (a claim added or the enabled set changed), so a late-registered plugin claim replaces the lower-tier renderer. If the resolved renderer throws during render, the existing per-tool ErrorBoundary catches it; dispatch SHALL NOT attempt to fall through to a lower tier.

When a plugin claim's `shouldRender` function THROWS, dispatch SHALL treat the result as `false` (fail closed), log a console warning naming the offending plugin id and `toolName`, and continue down the chain.

When the slot registry context is unavailable (e.g. test or storybook contexts without a `SlotRegistryProvider`), `useSlotRegistryOrNull()` SHALL return null and dispatch SHALL fall through cleanly to the built-in registry.

#### Scenario: Plugin claim wins over built-in for same toolName

- **WHEN** a plugin contributes a `tool-renderer` claim with `toolName: "bash"` AND a chat surface renders a `bash` tool call
- **THEN** the plugin's component renders
- **AND** the built-in `BashToolRenderer` does NOT render

#### Scenario: No plugin claim → built-in wins

- **WHEN** no plugin claims `tool-renderer` for `toolName: "read"` AND a chat surface renders a `read` tool call
- **THEN** the built-in `ReadToolRenderer` renders

#### Scenario: Unknown tool with no plugin claim → Generic

- **WHEN** a chat surface renders a `ctx_execute` tool call AND no plugin claims it AND no built-in entry exists
- **THEN** `GenericToolRenderer` renders

#### Scenario: `shouldRender` returns false → fall through

- **WHEN** a plugin contributes a `tool-renderer` claim for `toolName: "ctx_execute"` AND its `shouldRender` returns false
- **THEN** the plugin's component does NOT render
- **AND** dispatch falls through to the built-in registry (then to `GenericToolRenderer` if no built-in match)

#### Scenario: `shouldRender` throws → fail closed

- **WHEN** a plugin contributes a `tool-renderer` claim AND its `shouldRender` function throws on invocation
- **THEN** dispatch treats the claim as if `shouldRender` returned false
- **AND** falls through to the next tier
- **AND** logs a console warning identifying the plugin id and `toolName`

#### Scenario: Plugin renderer throws → ErrorBoundary catches; no fall-through

- **WHEN** the resolved plugin renderer throws during render
- **THEN** the existing per-tool ErrorBoundary catches the error and renders an error state
- **AND** the dispatch does NOT fall through to the built-in renderer (failure is visible, not silently swapped)

#### Scenario: Slot registry not initialized → fall through to built-in

- **WHEN** `useSlotRegistryOrNull()` returns null because no `SlotRegistryProvider` is mounted (test / storybook context)
- **THEN** dispatch skips the plugin lookup entirely and uses `getToolRenderer(toolName)`

#### Scenario: Late claim re-resolves the row

- **WHEN** a `quota_check` tool call rendered with `GenericToolRenderer` AND a plugin claim for `toolName: "quota_check"` is added afterwards and the slot-claims version is bumped
- **THEN** the row SHALL re-run the lookup and render the plugin's component

#### Scenario: Unchanged claims version does not re-resolve

- **WHEN** the row re-renders for a result update and the slot-claims version is unchanged
- **THEN** dispatch SHALL reuse the previous lookup result

### Requirement: Tool-renderer slot prop contract expanded with optional payload fields

The `tool-renderer` slot prop contract SHALL include all of the following:

- **Required** (unchanged): `toolName: string`, `toolInput: Record<string, unknown>`, `sessionId: string`.
- **Optional** (added by this change): `status?: "running" | "complete" | "error" | "elided"`, `result?: string`, `toolDetails?: Record<string, unknown>`, `images?: ChatImage[]`, `context?: ToolContext`.
- **Optional** (added by `add-agent-control-renderer`): `startedAt?: number`, the row's start time (epoch ms) as the reducer recorded it at `tool_execution_start`; absent when unknown.
- **Optional on `context`** (added by `decouple-plugins-from-core`): `send?: (message) => void`, the same sender the built-in renderers receive in `ToolContext`, so a plugin renderer (the moved `Agent` renderer) can send steer or resync messages. Absent when the shell has no sender.

Existing plugin claims that consume only the required core SHALL continue to work without changes. Plugin renderers MAY consume the optional fields to mirror the built-in renderer payload.

The slot SHALL NOT rename `toolInput` to `args` (the built-in renderers' field name); both naming forms continue to coexist (plugin slot uses `toolInput`, built-in renderers use `args`) to preserve backward compatibility of existing plugin claims (`demo-plugin`).

#### Scenario: Existing plugin claim continues to render after expansion

- **WHEN** a plugin that consumes only `toolName`, `toolInput`, and `sessionId` (the pre-expansion contract) is loaded
- **THEN** the plugin's renderer mounts and renders without TypeScript errors or runtime errors

#### Scenario: Plugin renderer consuming `result` and `status`

- **WHEN** a plugin renderer reads `result` to populate an output panel AND `status` to drive a loading spinner
- **THEN** the renderer receives both props from `ToolCallStep`'s mount call
- **AND** the values match what the built-in renderers receive for the same tool call

#### Scenario: Plugin renderer sends through the context

- **WHEN** the subagents plugin's `Agent` renderer reads `context.send` while mounted by `ToolCallStep` in a connected session
- **THEN** `context.send` SHALL be defined and SHALL be the function built-in renderers receive for that session
- **AND** a plugin renderer that never reads `send` SHALL compile and render unchanged

#### Scenario: Plugin renderer reads the row start time
- **WHEN** `ToolCallStep` mounts a plugin renderer for a row whose `startedAt` is set
- **THEN** the renderer SHALL receive the same `startedAt` value
- **AND** a renderer that never reads `startedAt` SHALL compile and render unchanged

### Requirement: `composer-panel` slot renders adjacent to the chat composer input

The chat composer (`CommandInput`) SHALL expose a `composer-panel` slot rendered directly below
the input field. Slot components SHALL receive a **read-only** composer context
`{ draft: string, language?: string }` (the current input draft) via the standard slot-props
mechanism, and MAY dispatch actions through the existing plugin action-dispatch (e.g. an
apply-text action). The slot SHALL NOT grant a mutable draft setter. Core SHALL render whatever
claims the slot and SHALL contain no feature-specific (e.g. grammar) logic. With no claim, nothing
extra renders and the composer behaves exactly as before.

#### Scenario: A plugin claim renders below the composer and receives the draft

- **WHEN** a plugin claims `{ slot: "composer-panel", component: "X" }` AND the user has typed a
  draft
- **THEN** component `X` SHALL render below the composer input
- **AND** it SHALL receive `{ draft, language? }` reflecting the current input value

#### Scenario: No claim → composer unchanged

- **WHEN** no plugin claims `composer-panel`
- **THEN** the composer SHALL render no extra panel and its typing/send behaviour SHALL be
  unchanged from before the slot existed

#### Scenario: Slot component owns its own debounce

- **WHEN** the draft changes on every keystroke
- **THEN** core SHALL pass the updated draft to the slot component without itself debouncing
- **AND** any throttling/side-effect (e.g. a network check) SHALL be the slot component's
  responsibility (no added keystroke-path latency in core)

### Requirement: `composer-context-group` slot renders inside the composer context strip

The dashboard SHALL expose a `composer-context-group` slot (multiplicity `many`, payload tier `react-only`, claim `{ component }`) whose contributions render inside the composer dock's Context lane (the successor of the composer context strip, see `composer-dock`), before the Status group, ordered by priority then plugin id. Slot components SHALL receive `{ session, pluginContext }` context props. Contributions SHALL NOT be disabled or dimmed while the session is streaming.

The runtime SHALL export a `ComposerContextGroup` primitive taking `{ label, children, testId? }`. It SHALL render the same group container the dock uses for its own context groups:
- one container with `role="group"` and an accessible name equal to `label`;
- the label as a leading segment, and the children inside the container.

By default the primitive SHALL render the **read-only** appearance (dashed outline, no fill, no group-level hover affordance), which marks the group as status rather than actions. Interactive children SHALL keep their own affordances. When `testId` is given, the container SHALL carry it and the label SHALL carry `<testId>-label`, as before. The primitive's API SHALL stay unchanged, so existing claimants need no code change. The label SHALL never be separated from the start of its content when the Context lane wraps, and long read-only content SHALL wrap inside its container rather than overflow the dock.

Claims MAY carry a `shouldRender` predicate that receives the session, as for other session-scoped slots. A contribution that renders nothing SHALL leave no container or label behind. With no claim, the Context lane SHALL render no extra group.

#### Scenario: Claim renders between Git and Status with session props

- **WHEN** a plugin claims `{ slot: "composer-context-group", component: "X" }` and the chat view is bound to a session
- **THEN** `X` SHALL render in the dock's Context lane: after the Changes lane that holds the Git group, and before the Status group
- **AND** `X` SHALL receive the bound session in its context props

#### Scenario: Primitive renders the shared group container

- **WHEN** a contribution renders `ComposerContextGroup` with label `Quota`
- **THEN** the output SHALL be one element with `role="group"` and accessible name `Quota`
- **AND** it SHALL use the read-only group appearance

#### Scenario: Existing test ids survive

- **WHEN** a contribution renders `ComposerContextGroup` with `testId = "quota-context-group"`
- **THEN** the container SHALL carry `quota-context-group` and the label SHALL carry `quota-context-group-label`

#### Scenario: Group primitive keeps label and content together when the strip wraps

- **WHEN** a contribution renders `ComposerContextGroup` with label `Quota` and the Context lane (the strip's successor) is narrow enough to force wrapping
- **THEN** the `QUOTA` label SHALL land on the same line as the start of its content, never orphaned at the end of the previous line
- **AND** no part of the group SHALL overflow the dock horizontally

#### Scenario: Streaming does not gate the contribution

- **WHEN** the bound session has `status = "streaming"`
- **THEN** the contribution SHALL render at full opacity and its interactive children SHALL remain enabled

#### Scenario: Empty contribution leaves no trace

- **WHEN** the claimed component returns nothing
- **THEN** no container or label SHALL render for that claim

#### Scenario: Contribution shows even when no host group does

- **WHEN** a plugin claims `composer-context-group` and the bound session has no OpenSpec directory, no worktree, no changed files, no running work and no `session-card-badge` claim
- **THEN** the dock SHALL still render and its Context lane SHALL show the contribution

#### Scenario: No claim leaves the strip unchanged

- **WHEN** no plugin claims `composer-context-group`
- **THEN** no extra group container or label SHALL render in the Context lane

### Requirement: `custom-entry-renderer` slot

The system SHALL expose a `custom-entry-renderer` slot allowing a plugin to own the rendering
of a chat custom entry, keyed by the entry's `customType`. The slot SHALL accept many
contributions, SHALL accept React payloads only, and SHALL take no predicate input (gating is
via `shouldRender` only), matching the `tool-renderer` slot's classification.

`ClaimEntry` SHALL carry an optional `customType: string` field alongside the existing keyed
fields (`toolName`, `command`, `path`), and the registry SHALL expose a `forCustomType` filter
mirroring `forToolName`.

#### Scenario: Claim declares a customType

- **WHEN** a plugin manifest declares a claim with `slot: "custom-entry-renderer"`
- **THEN** the claim SHALL require a non-empty `customType` string and a `component`
- **AND** a claim missing either SHALL be rejected with a manifest validation error naming the
  plugin and the claim index

#### Scenario: Claim matches by exact customType

- **GIVEN** a plugin claims `custom-entry-renderer` for `customType` `"om.reflections.recorded"`
- **WHEN** the chat renders a custom row whose `customType` is `"om.reflections.recorded"`
- **THEN** the plugin's component SHALL render that row
- **AND** a row whose `customType` is `"om.reflections"` or `"om.reflections.recorded.v2"` SHALL
  NOT match that claim

#### Scenario: One plugin declares the same customType twice

- **WHEN** a single plugin manifest declares two `custom-entry-renderer` claims with the same
  `customType`
- **THEN** manifest validation SHALL reject the manifest with an error naming the plugin and the
  duplicated `customType`, exactly as it already rejects duplicate `(tool-renderer, toolName)`
  and `(command-route, command)` pairs

#### Scenario: Two plugins claim the same customType

- **WHEN** plugin A and plugin B both claim `custom-entry-renderer` for the same `customType`
- **THEN** the loader SHALL report a fatal collision error naming both plugins and the
  conflicting `customType`, and abort startup
- **AND** the system SHALL NOT silently pick a winner by priority or plugin id, because the
  priority ordering governs render order of many-multiplicity contributions, not keyed ownership

#### Scenario: shouldRender gates the claim fail-closed

- **GIVEN** a `custom-entry-renderer` claim declaring a `shouldRender` gate
- **WHEN** the gate returns false, or throws
- **THEN** the claim SHALL NOT render
- **AND** resolution SHALL continue to the generic fallback

### Requirement: `login-provider` slot

The slot taxonomy SHALL include a slot id `login-provider`. A plugin claiming `login-provider` SHALL
supply exactly one client **component** (a `component` name); no `startLogin` or other function is
carried through the manifest. The core SHALL mount that component in a start phase and on its
pre-auth `/callback` route to complete the flow. The manifest validator SHALL accept a
`login-provider` claim and SHALL require its `component` to be a non-empty string.

The core SHALL honor a `login-provider` claim ONLY from the bundled resolver id or a plugin listed in
the **current** `identity.trustedResolverPlugins` allowlist, and only while that resolver is active.
Manifest priority SHALL NOT select the login provider (the redirect-to-IdP and code-exchange path is
a trust boundary, not an ordering concern). When no trusted, active plugin claims `login-provider`,
the slot SHALL contribute nothing and the core SHALL render no login gate. The mount that renders the
callback component before the authed shell SHALL apply the enabled-plugin filter itself, so a
disabled or untrusted plugin contributes nothing even pre-shell.

The slot SHALL be optional. It SHALL NOT be a requirement for a deployment whose browser frontend is
the user's own application (design.md D20): such a frontend signs in through its own independent
server plugin, and the dashboard's `auth_required` banner is not its entry point.

#### Scenario: Validator accepts a well-formed login-provider claim
- **WHEN** a manifest declares a `login-provider` claim with a non-empty `component`
- **THEN** the validator accepts it as a known slot

#### Scenario: Validator rejects a login-provider claim without a component
- **WHEN** a manifest declares a `login-provider` claim with no `component`
- **THEN** the validator throws a manifest validation error naming the plugin and slot

#### Scenario: The claim transports only a component
- **WHEN** a manifest declares a `login-provider` claim
- **THEN** only a `component` name is transported, and no `startLogin` or other function is carried through the manifest

#### Scenario: Disabled plugin contributes no login provider
- **WHEN** the only plugin claiming `login-provider` is disabled in config
- **THEN** the slot contributes nothing and the core renders no login gate

#### Scenario: Only a trusted resolver's login-provider is honored
- **WHEN** an enabled plugin NOT in the current `identity.trustedResolverPlugins` allowlist claims `login-provider`, even at higher manifest priority than the trusted resolver
- **THEN** the core ignores the untrusted claim and mounts only the trusted resolver's login provider

#### Scenario: An independent frontend needs no login-provider
- **WHEN** the deployment's browser frontend is an independent application and no plugin claims `login-provider`
- **THEN** the slot contributes nothing, the core renders no login gate, and the independent frontend's own login is unaffected

### Requirement: `editor-pane-tab` slot

The slot taxonomy SHALL include the slot id `editor-pane-tab`, with multiplicity `many`, React-only payload, and predicate input `never`. Each claim SHALL carry a body component name and a `pathPrefix`, and MAY carry a label component name. The body props SHALL carry the tab path, the session, an `isActive` flag, a close callback and the plugin context. The label props SHALL carry the tab path, the session and the plugin context. Both fields SHALL survive manifest normalization and registry generation unchanged. Adding the slot SHALL be a minor version of `pi-dashboard-shared`. Plugins that do not reference it SHALL be unaffected.

#### Scenario: Validator accepts a well-formed claim
- **WHEN** a manifest declares an `editor-pane-tab` claim with a non-empty component and `pathPrefix: "browser"`
- **THEN** the validator SHALL accept it as a known slot

#### Scenario: Validator rejects a claim without a prefix
- **WHEN** a manifest declares an `editor-pane-tab` claim with no `pathPrefix`
- **THEN** the validator SHALL throw a manifest validation error naming the plugin and the slot

#### Scenario: Claim fields reach the runtime registry
- **WHEN** a plugin's `editor-pane-tab` claim declares `pathPrefix` and a label component and the registry is generated
- **THEN** the runtime claim entry SHALL expose the same `pathPrefix` and label component

#### Scenario: Claim field edits change the registry hash
- **WHEN** a plugin changes only its `editor-pane-tab` claim's `pathPrefix` or label component
- **THEN** the plugin registry hash SHALL change

#### Scenario: Missing label export fails generation
- **WHEN** a claim names a label component that the plugin's client entry does not export
- **THEN** registry generation SHALL fail with an error naming the plugin and the missing export

#### Scenario: Predicate classification
- **WHEN** type-checking `SlotPredicateInput<"editor-pane-tab">`
- **THEN** the resolved type SHALL be `never`

### Requirement: Content-view gate re-evaluates on slot-claims changes

The shell's decision to render the `content-view` slot instead of the chat SHALL be re-evaluated whenever a plugin signals a slot-claims change, without requiring any session event.

#### Scenario: Plugin predicate flips on an idle session
- **WHEN** the selected session is idle, a plugin's `content-view` predicate becomes true, and the plugin signals a slot-claims change
- **THEN** the plugin's content view SHALL replace the chat without any other state change

### Requirement: Folder-scoped slot consumers re-evaluate on slot-claims invalidation
The `sidebar-folder-section` and `worktree-card-section` slot consumers SHALL subscribe to the slot-claims invalidation version. They SHALL re-evaluate their claims' predicates whenever the version is bumped, even when no other prop or state of the consumer or its parent has changed.

#### Scenario: Bump alone reveals a gated folder entry
- **GIVEN** a `sidebar-folder-section` claim whose predicate returned `false` for folder `billing` and now returns `true`
- **WHEN** the slot-claims version is bumped and nothing else changes
- **THEN** the claim's entry renders for `billing`

### Requirement: `resource-page-section` slot

The slot taxonomy SHALL include `resource-page-section` (multiplicity `many`, react-only). It SHALL render plugin sections on the resource pages (Skills, Agents, Extensions, Prompts, Themes) of both the folder settings and the global settings. Props SHALL be `{ resourceType, scope: "folder" | "global", cwd?, pluginContext }`, where `scope` names the surface (the folder settings or the global settings), independent of any scope filter shown on that surface, and `cwd` is present exactly when `scope` is `"folder"`. A claim MAY declare a `resourceType`. Such a claim SHALL render only on that resource type's page, and a claim without one SHALL render on every resource page. Sections SHALL render above the resource grid, ordered by plugin priority, each inside the per-claim error boundary. A section that renders nothing SHALL leave no chrome behind. The slot is predicate-irrelevant: `SlotPredicateInput<"resource-page-section">` SHALL be `never`.

#### Scenario: Skill-scoped claim
- **WHEN** an enabled plugin claims `{ slot: "resource-page-section", resourceType: "skill" }`
- **THEN** its section SHALL render on the Folder Skills and Global Skills pages and SHALL NOT render on the Agents page

#### Scenario: Folder props carry cwd
- **WHEN** the section renders on the Skills page of folder `/repo`
- **THEN** it SHALL receive `scope: "folder"` and `cwd: "/repo"`

#### Scenario: Global props omit cwd
- **WHEN** the section renders on the global Skills settings page
- **THEN** it SHALL receive `scope: "global"` and no `cwd`

#### Scenario: Predicate input is never
- **WHEN** type-checking `SlotPredicateInput<"resource-page-section">`
- **THEN** the resolved type SHALL be `never`, and the slot-taxonomy exhaustiveness assertion SHALL pass

#### Scenario: Throwing section is isolated
- **WHEN** a `resource-page-section` component throws during render
- **THEN** the resource grid and other sections SHALL still render

### Requirement: `shell-headless` slot hosts always-mounted zero-UI plugin claims

A dashboard plugin slot id `shell-headless` SHALL be added to `SLOT_DEFINITIONS` in
`packages/shared/src/dashboard-plugin/slot-types.ts` with multiplicity `many` and payload tier
`react-only`. It SHALL NOT be classified as session- or folder-scoped, so its predicate input
resolves to `never`. Predicates registered on it are never invoked, and the manifest validator SHALL
reject a `shell-headless` claim that declares `predicate` or `shouldRender`. Its props entry in `SlotPropsMap` SHALL be empty.

A consumer `ShellHeadlessSlot()` SHALL be exported from
`packages/dashboard-plugin-runtime/src/slot-consumers.tsx`. It SHALL subscribe to slot-claims
invalidation (`useSlotClaimsVersion`) and render every active registry claim on `shell-headless`
through the standard per-claim wrapping (`SlotErrorBoundary` + `Suspense` + `CurrentPluginLayer`),
without adding a wrapper element. Intent-store contributions are not rendered on this slot.

The shell SHALL mount `ShellHeadlessSlot` exactly once in `packages/client/src/App.tsx`, inside
the shared provider wrapper (`apiProvider`) within `PluginContextProvider`, so that it is mounted for the app's lifetime regardless of layout
(desktop, mobile, focus mode), selected session, open overlay, or session count. Claims on this
slot are intended for plugin-wide side effects (e.g. message subscriptions) and SHOULD render
`null`.

#### Scenario: Slot definition exists

- **WHEN** the slot registry is initialized
- **THEN** `SLOT_DEFINITIONS` SHALL contain an entry with `id: "shell-headless"`,
  `multiplicity: "many"`, and payload tier `react-only`

#### Scenario: Shell mounts the slot exactly once

- **WHEN** static analysis scans `packages/client/src/App.tsx`
- **THEN** it SHALL contain exactly one `<ShellHeadlessSlot` JSX mount, located inside
  `PluginContextProvider`

#### Scenario: Headless claim is mounted with zero sessions

- **WHEN** the app renders with zero sessions and no selection
- **AND** an enabled plugin claims `shell-headless`
- **THEN** the claim component SHALL be mounted

#### Scenario: Headless claim is mounted in the mobile layout

- **WHEN** the app renders in the mobile layout
- **AND** an enabled plugin claims `shell-headless`
- **THEN** the claim component SHALL be mounted

#### Scenario: A throwing headless claim does not take down the shell

- **WHEN** a `shell-headless` claim component throws during render
- **THEN** its `SlotErrorBoundary` SHALL contain the error
- **AND** the rest of the shell and other `shell-headless` claims SHALL keep rendering

#### Scenario: Disabled plugin's headless claim is not mounted

- **WHEN** a plugin that claims `shell-headless` is disabled
- **THEN** its claim component SHALL NOT be mounted

#### Scenario: Validator rejects a gated headless claim

- **WHEN** a plugin manifest declares a `shell-headless` claim with a `shouldRender` or
  `predicate`
- **THEN** manifest validation SHALL fail with an error naming the plugin and the slot

#### Scenario: Enabling a plugin at runtime mounts its headless claim

- **WHEN** a plugin that claims `shell-headless` is enabled while the app is running
- **THEN** its claim component SHALL be mounted without a page reload

### Requirement: `editor-pane-file-handler` slot
The slot taxonomy SHALL include the slot id `editor-pane-file-handler`, with multiplicity `many`, a React-only payload, and predicate input `never`.

**Claim fields.**

| Field | Required | Rule |
|---|---|---|
| body component | yes | — |
| `id` | yes | lower-case slug, unique within the plugin |
| `extensions` | yes | non-empty; lower-case extensions with a leading dot; no wildcards; no text-backed or frozen-deny-listed extension |
| `mode` | yes | `preview` or `edit` |
| `label` | yes | at most 40 characters |
| keep-alive limit | no | 1 to 3 |
| size limit | no | not above the core handler ceiling |
| first-overwrite notice | no | at most 300 characters |
| validator flag | no | declares that saves require the plugin's registered content validator |
| copy suffix | required for edit mode | lower-case slug |
| sibling extensions | no; edit mode only | lower-case extensions with a leading dot, same rules as `extensions`, none of them also listed in `extensions` |

A claimed extension SHALL be rejected when the shared file-kind classifier treats it as text-backed: editable, or a recognised kind rendered by the text, markdown, Mermaid, AsciiDoc or HTML viewer (for example `.md`, `.markdown`, `.csv`, `.adoc`, `.mmd`, `.puml`, `.txt`, `.json`, `.ts`, `.html`). A claimed extension SHALL also be rejected when it is on the frozen deny list of secrets, executable scripts and plain-text formats that the classifier does not know (for example `.pem`, `.key`, `.ps1`, `.bat`, `.patch`, `.jsonl`, `.ipynb`, `.lock`, `.kt`); the list is fixed so the claimable set does not shift when the classifier learns a new kind. Other extensions the classifier does not recognise SHALL be claimable. Extensions SHALL be a single segment (`.tar.gz` is rejected). Ordering among claims SHALL use the plugin priority rule of this capability. A duplicate claim id within one plugin SHALL fail registry generation naming the plugin.

**Registry.** All claim fields SHALL survive manifest normalization and registry generation unchanged, and SHALL contribute to the registry hash.

**Versioning.** Adding the slot SHALL be a minor version of `pi-dashboard-shared`; plugins that do not reference it SHALL be unaffected.

#### Scenario: Validator accepts a well-formed claim
- **WHEN** a manifest declares an `editor-pane-file-handler` claim with a component, `id: "word"`, `extensions: [".docx"]`, `mode: "edit"`, a copy suffix and a label
- **THEN** the validator SHALL accept it

#### Scenario: Validator rejects a text extension
- **WHEN** a claim lists `.md` in `extensions`
- **THEN** the validator SHALL throw a manifest validation error naming the plugin, the slot and the extension

#### Scenario: Validator rejects other text-backed extensions
- **WHEN** a claim lists `.markdown` or `.json`
- **THEN** the validator SHALL throw a manifest validation error naming the extension

#### Scenario: Validator rejects a frozen-deny-list extension
- **WHEN** a claim lists `.kt`, `.pem` or `.ps1` in `extensions`
- **THEN** the validator SHALL throw a manifest validation error naming the plugin, the slot and the extension

#### Scenario: Unrecognised binary extension is claimable
- **WHEN** a claim lists `.drawio` or `.psd`
- **THEN** the validator SHALL accept it

#### Scenario: Edit claim without a copy suffix
- **WHEN** an `edit` claim omits the copy suffix
- **THEN** the validator SHALL throw a manifest validation error

#### Scenario: Validator rejects a malformed extension
- **WHEN** a claim lists `docx` or `.*`
- **THEN** the validator SHALL throw a manifest validation error

#### Scenario: Duplicate claim id
- **WHEN** one plugin declares two `editor-pane-file-handler` claims with `id: "word"`
- **THEN** registry generation SHALL fail naming the plugin and the id

#### Scenario: Claim field edits change the registry hash
- **WHEN** a plugin changes only a claim's `extensions` or size limit
- **THEN** the plugin registry hash SHALL change

#### Scenario: Predicate classification
- **WHEN** type-checking `SlotPredicateInput<"editor-pane-file-handler">`
- **THEN** the resolved type SHALL be `never`

#### Scenario: Validator accepts sibling extensions on an edit claim
- **WHEN** an `edit` claim lists `extensions: [".jpg"]` and sibling extensions `[".psd"]`
- **THEN** the validator SHALL accept it and the sibling extensions SHALL survive registry generation and contribute to the registry hash

#### Scenario: Sibling extensions on a preview claim rejected
- **WHEN** a `preview` claim declares sibling extensions
- **THEN** the validator SHALL throw a manifest validation error naming the plugin and the claim

#### Scenario: Text-backed sibling extension rejected
- **WHEN** an `edit` claim lists `.md` among its sibling extensions
- **THEN** the validator SHALL throw a manifest validation error naming the extension

#### Scenario: Sibling extension overlapping the claim's extensions rejected
- **WHEN** an `edit` claim lists `.psd` both in `extensions` and among its sibling extensions
- **THEN** the validator SHALL throw a manifest validation error naming the extension

### Requirement: `composer-dock-process-group` slot

The dashboard SHALL expose a session-scoped `composer-dock-process-group` slot (multiplicity `many`, payload tier `react-only`, claim `{ component }`) whose contributions render as groups inside the composer dock's Processes lane, before the core Commands and Background groups, ordered by priority then plugin id. Slot components SHALL receive `{ session, pluginContext, mode, reportSummary }`, where `mode` is `"summary"` or `"rows"`.

#### Scenario: Claim renders in the Processes lane
- **WHEN** a plugin claims `{ slot: "composer-dock-process-group", component: "Subagents" }` and the bound session has running subagents
- **THEN** `Subagents` SHALL render inside the expanded Processes lane, before the Commands and Background groups
- **AND** it SHALL receive the bound session and its plugin context

#### Scenario: Declared like every other slot
- **WHEN** the slot registry, the slot props map and the manifest validator are inspected
- **THEN** `composer-dock-process-group` SHALL be declared in all three, and a manifest claiming it SHALL validate

### Requirement: Process group contributions report a summary

In `"summary"` mode a `composer-dock-process-group` component SHALL render nothing and report `reportSummary({ count, noun })`, or `reportSummary(null)` when nothing runs. In `"rows"` mode it SHALL render its rows. The dock SHALL sum reported counts into the lane header and compact chip, render the lane for a positive count, and drop a summary when its component unmounts.

#### Scenario: Summary mode renders no DOM
- **WHEN** the dock mounts a contribution in `"summary"` mode while the Processes lane is collapsed
- **THEN** the contribution SHALL add no element to the document and SHALL still report its count

#### Scenario: Reported count reaches the header
- **WHEN** a contribution reports `{ count: 3, noun: "subagents" }` and the session has no other running work
- **THEN** the Processes lane SHALL render and its header SHALL name 3 subagents

#### Scenario: Null summary hides the group from the header
- **WHEN** the contribution reports `null`
- **THEN** the Processes lane header SHALL NOT name that contribution's noun

#### Scenario: Unmount drops the summary
- **WHEN** the contributing plugin is disabled while its summary reports 3
- **THEN** the Processes lane header SHALL stop counting those 3 rows

### Requirement: Process group rows use the dock row primitive

The runtime SHALL export a `ComposerDockRow` primitive taking `{ icon, title, detail?, meta?, startedAt?, actions?, onTitleActivate?, titleLabel? }` that renders one Processes-lane row with the dock's spacing and truncation, and renders the elapsed time since `startedAt` itself. The primitive SHALL give every action a target of at least 24×24 CSS px (44×44 at phone width) without help from the contribution. Contributions SHALL render their rows with it, except that a contribution MAY render its own row grammar when that row gives every action (links, buttons and `role=button` elements) the same minimum target sizes and keeps its elapsed time out of live regions. A row's elapsed time SHALL NOT be inside a live region. When `onTitleActivate` is given, the title SHALL render as a button named by `titleLabel` (falling back to `title`) that keeps the title's truncation and target size; without it the title SHALL render exactly as before.

#### Scenario: Plugin row matches core rows
- **WHEN** a contribution renders a row through `ComposerDockRow` beside a core background-process row
- **THEN** both rows SHALL share the same height, icon size, truncation and action target sizes

#### Scenario: Phone-width plugin row targets
- **WHEN** a contribution passes a 16 px icon button as a row action and the dock renders at a 375 px viewport
- **THEN** that action's target SHALL measure at least 44×44 CSS px

#### Scenario: Own-grammar row keeps the target floor
- **WHEN** a contribution renders a row in its own grammar (not `ComposerDockRow`) with a link, a button and a `role=button` element as actions, at a 375 px viewport
- **THEN** each of those actions SHALL measure at least 44×44 CSS px, and at least 24×24 CSS px on a wide screen
- **AND** its elapsed time SHALL NOT be inside a live region
- **AND** it is not required to match `ComposerDockRow`'s height, icon size or truncation

#### Scenario: Plugin elapsed time is silent
- **WHEN** a contributed row's elapsed time advances
- **THEN** no live region SHALL change its content

#### Scenario: Activatable title
- **WHEN** a row is rendered with `title = "App.tsx"`, `titleLabel = "Open packages/client/src/App.tsx in editor"` and `onTitleActivate`
- **THEN** the title SHALL be a button with that accessible name, activating it SHALL call `onTitleActivate` once, and it SHALL truncate like a plain title

#### Scenario: Plain title unchanged
- **WHEN** a row is rendered without `onTitleActivate`
- **THEN** its title SHALL NOT be interactive

### Requirement: `folder-settings-page` slot

The slot taxonomy SHALL include `folder-settings-page`: a React-payload slot with at most one claim per plugin, predicate-irrelevant (`SlotPredicateInput` = `never`, as for `settings-section`). The host renders the page frame through `FolderSettingsPageProvider`, exported from `./host`. A claim SHALL declare `label` and `component`, and MAY declare `description`, `icon` (mdi path) and `badgeComponent`. `component` and `badgeComponent` SHALL receive `{ cwd }`. The manifest validator SHALL accept `description`, `icon` and `badgeComponent` on this slot. Like every claim error, an invalid claim rejects the plugin's manifest. A component that throws renders nothing, through the per-claim error boundary.

#### Scenario: Slot defined
- **WHEN** type-checking `SLOT_DEFINITIONS` and `SlotPropsMap`
- **THEN** `folder-settings-page` exists with a React payload, `SlotPredicateInput` `never` and props `{ cwd: string }`

#### Scenario: Second claim from one plugin
- **WHEN** one manifest declares two `folder-settings-page` claims
- **THEN** the manifest validator reports the second claim and the plugin is not loaded

#### Scenario: Claim without label
- **WHEN** a manifest declares a `folder-settings-page` claim without `label`
- **THEN** the manifest validator reports the claim and the plugin is not loaded

#### Scenario: Component receives the folder
- **GIVEN** the kb plugin claims `folder-settings-page`
- **WHEN** Folder settings for `/Users/robson/Project/pi-agent-dashboard` opens it
- **THEN** the component renders with `cwd === "/Users/robson/Project/pi-agent-dashboard"`

### Requirement: Plugins can raise a host toast

The plugin runtime SHALL export `useShellToast()`. It returns a function that accepts `{ text, variant?, action?: { label, onClick }, noAutoDismiss? }` and shows that message in a plugin toast tray. The host SHALL mount the tray in both the desktop and the mobile layout and supply the implementation through `PluginContextProvider`. Without a host it SHALL be a no-op that never throws. The App-level toast tray SHALL be unchanged.

#### Scenario: Toast with an action on desktop
- **WHEN** a plugin calls the function with `{ text: "Started \"KB: resolve 36 stale rows\"", variant: "success", noAutoDismiss: true, action: { label: "Open", onClick } }` in the desktop layout
- **THEN** the message is visible with an Open button (`toast-action`), and activating Open calls `onClick` and closes the toast

#### Scenario: No host
- **WHEN** `useShellToast()` is called under a `PluginContextProvider` that supplies no toast
- **THEN** calling the returned function does nothing and throws nothing

### Requirement: `app-bar-status` slot hosts machine-wide plugin status

`SLOT_DEFINITIONS` SHALL contain `app-bar-status` with multiplicity `many` and payload tier `react-only`. It SHALL be classified predicate-irrelevant (`SlotPredicateInput` resolves to `never`). Its `SlotPropsMap` entry SHALL be `{ pluginContext }` with no session. The manifest validator SHALL reject an `app-bar-status` claim that declares `predicate` or `shouldRender`. Contributions SHALL be ordered by plugin priority, then plugin id.

#### Scenario: Slot definition exists
- **WHEN** the slot registry is initialized
- **THEN** `SLOT_DEFINITIONS` SHALL contain `app-bar-status` with multiplicity `many` and payload tier `react-only`

#### Scenario: Predicate input is never
- **WHEN** type-checking `SlotPredicateInput<"app-bar-status">`
- **THEN** the resolved type SHALL be `never`

#### Scenario: Gate on the claim is rejected
- **WHEN** a plugin manifest declares `{ "slot": "app-bar-status", "component": "X", "shouldRender": "isActive" }`
- **THEN** manifest validation SHALL fail with an error naming the claim index, the slot and `shouldRender`

#### Scenario: Props carry no session
- **WHEN** an `app-bar-status` contribution renders
- **THEN** it SHALL NOT receive a `session` prop, and the plugin context hooks SHALL resolve to its own plugin

### Requirement: `app-bar-status` is mounted once at shell level

The client source SHALL declare exactly one mount of the slot, shown in the sidebar app bar, and at most one instance SHALL be visible at a time. The session-list preview in Settings SHALL NOT mount it. The mount SHALL render the same contributions regardless of the selected session or the session count.

#### Scenario: Single mount
- **WHEN** static analysis scans the client source
- **THEN** exactly one `<AppBarStatusSlot` JSX mount SHALL exist, and its output SHALL render inside the sidebar app bar

#### Scenario: Settings preview shows no chips
- **GIVEN** a plugin contributes a chip
- **WHEN** the session-card preview in Settings renders its example session list
- **THEN** the preview SHALL contain no `app-bar-status` contribution

#### Scenario: Independent of sessions
- **GIVEN** a plugin claims `app-bar-status` with a component rendering one chip, and the desktop sidebar is expanded
- **WHEN** the dashboard shows 0, 1 or 12 sessions, with or without a selected session
- **THEN** exactly one visible instance of that chip SHALL render

### Requirement: `AppBarStatusSlot` renders registry claims

The runtime SHALL export an `AppBarStatusSlot` consumer from its host entry. It SHALL subscribe to slot-claims invalidation and render every active `app-bar-status` registry claim, not IntentStore contributions, with the standard per-claim wrapping (error boundary, Suspense, plugin context layer). A contribution that renders nothing SHALL leave no element, gap or divider behind.

#### Scenario: Empty contribution leaves no trace
- **WHEN** every `app-bar-status` contribution renders `null`
- **THEN** row 1 of the app bar SHALL contain no element from the slot

#### Scenario: Failing contribution is contained
- **WHEN** one `app-bar-status` contribution throws during render
- **THEN** the other contributions and the rest of the app bar SHALL keep rendering

### Requirement: App-bar chip primitive matches the header icon-button recipe

The runtime SHALL export an `AppBarChip` button primitive with the sidebar header's icon-button recipe (28 px square, 18 px glyph). It takes `label`, `icon`, optional `tone` (`neutral` | `active` | `attention` | `off`), `count` and `testId`, plus native button and ARIA props, and forwards its ref. `label` SHALL be its accessible name and tooltip. The tone dot and count SHALL be hidden from assistive technology; their meaning SHALL be in `label`.

#### Scenario: Recipe and accessible name
- **WHEN** a contribution renders `AppBarChip` with label `OBS: recording` and tone `active`
- **THEN** the button SHALL be 28 × 28 px with an 18 px glyph, its accessible name SHALL be `OBS: recording`, and a status dot SHALL be visible

#### Scenario: Menu trigger props pass through
- **WHEN** a contribution renders `AppBarChip` with a ref, `aria-haspopup="menu"` and `aria-expanded=true`
- **THEN** the ref SHALL point at the button, the button SHALL carry both attributes, and it SHALL show the header recipe's open-state fill

### Requirement: Every `session-card-badge` claim is reviewed as per-session

The repository SHALL keep a checked-in list of `{ pluginId, component, reason }` rows, one per in-repo `session-card-badge` claim, where `reason` says why the badge is per-session. A test SHALL fail when a manifest claim has no row (naming the plugin and component, and pointing to `app-bar-status` for machine-wide state) and when a row matches no claim.

#### Scenario: New card badge without a review row
- **WHEN** a plugin adds a `session-card-badge` claim and no list row names it
- **THEN** the test SHALL fail naming that plugin and component and pointing to `app-bar-status`

#### Scenario: Stale row
- **WHEN** a list row names a plugin and component with no `session-card-badge` claim
- **THEN** the test SHALL fail naming the row

#### Scenario: Reviewed claims pass
- **WHEN** the goal, automation and agent-teams badges each have a row and no other claim exists
- **THEN** the test SHALL pass

## Related Capabilities

- `dashboard-plugin-loader` — sibling capability defining how plugins (the React-side adapter) discover, register, and bind contributions into the slots defined here.
- `extension-ui-system` — sibling capability defining the *third-party* descriptor protocol (the data-side adapter into the same slot contract). Some slot ids in this taxonomy reuse descriptor kinds defined there (`agent-metric`, `breadcrumb`, `management-modal`, `footer-segment`, `gate`, `toast`, `rjsf-form`, `settings-section`); see `dashboard-plugin-architecture/design.md` §"Cross-reference with `extension-ui-system`".
- `agent-tool-rendering` — current implementation of tool renderers (today a hardcoded registry); the `tool-renderer` slot defined in this capability replaces that registry once `extract-subagents-as-plugin` ships.
- `app-decomposition` — historical decomposition of `App.tsx`; this capability completes the decomposition by moving feature-specific conditional rendering out of the shell entirely.
