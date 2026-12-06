# Plugin UI Primitives

Plugins access dashboard-provided React primitives through a runtime registry.
The dashboard registers concrete implementations at startup; plugins look them
up by stable string keys via `useUiPrimitive(key)`.

This complements (does not replace) the slot system. Slots flow plugin → shell
("here's a component, place it in this slot"); the primitive registry flows
shell → plugin ("here's a building block, use it"). Together they let plugins
ship zero React for the dashboard's UI primitives.

## When to use what

| Need | Mechanism | Example |
|---|---|---|
| Plugin contributes a session-card badge / action / settings panel | **Slot claim** in plugin manifest | `flows-plugin` claims `session-card-flows` |
| Plugin uses dashboard's MarkdownContent / AgentCardShell / dialogs | **Primitive registry** via `useUiPrimitive(key)` | `flows-plugin`'s FlowAgentCard uses `useUiPrimitive(UI_PRIMITIVE_KEYS.agentCard)` |
| Plugin client renders a live session chat or elapsed badge | **Primitive registry** via `useUiPrimitive(UI_PRIMITIVE_KEYS.chatView)` / `.elapsedBadge` | `ui:chat-view`, `ui:elapsed-badge` |
| Plugin uses a host-stateful hook (`useIsMobile`, `useActionListMenu`) | **Primitive registry** via `useUiPrimitive(key)` (hook-typed key) | `ui:use-is-mobile`, `ui:use-action-list-menu` |
| Plugin uses a pure hook (useZoomPan, useMediaQuery) | **Direct import** from `pi-dashboard-client-utils` | Hooks with no host state |
| Plugin renders gate / breadcrumb / agent-metric decorators | **Primitive registry** via `ui:gate-slot`, `ui:breadcrumb-slot`, `ui:agent-metric-slot`, `ui:aggregate-gate-state` | Replaces direct import of extension-ui slot consumers |

## The registered primitives

27 keys. Mirror of `UI_PRIMITIVE_KEYS` in
`@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives` (`packages/shared/src/dashboard-plugin/ui-primitives.ts`). Test: list here === `Object.values(UI_PRIMITIVE_KEYS)`.

| Key constant | String value | Contract type |
|---|---|---|
| `UI_PRIMITIVE_KEYS.agentCard` | `"ui:agent-card"` | `ComponentType<UiAgentCardProps>` |
| `UI_PRIMITIVE_KEYS.markdownContent` | `"ui:markdown-content"` | `ComponentType<UiMarkdownContentProps>` |
| `UI_PRIMITIVE_KEYS.confirmDialog` | `"ui:confirm-dialog"` | `ComponentType<UiConfirmDialogProps>` |
| `UI_PRIMITIVE_KEYS.dialog` | `"ui:dialog"` | `UiDialogComponent` (`Dialog` + static `Footer` / `Cancel` / `Action`) |
| `UI_PRIMITIVE_KEYS.dialogPortal` | `"ui:dialog-portal"` | `ComponentType<UiDialogPortalProps>` |
| `UI_PRIMITIVE_KEYS.searchableSelectDialog` | `"ui:searchable-select-dialog"` | `ComponentType<UiSearchableSelectDialogProps>` |
| `UI_PRIMITIVE_KEYS.zoomControls` | `"ui:zoom-controls"` | `ComponentType<UiZoomControlsProps>` |
| `UI_PRIMITIVE_KEYS.formatTokens` | `"ui:format-tokens"` | `(n: number) => string` |
| `UI_PRIMITIVE_KEYS.formatDuration` | `"ui:format-duration"` | `(ms: number) => string` |
| `UI_PRIMITIVE_KEYS.actionList` | `"ui:action-list"` | `ComponentType<UiActionListProps>` |
| `UI_PRIMITIVE_KEYS.statusPill` | `"ui:status-pill"` | `ComponentType<UiStatusPillProps>` |
| `UI_PRIMITIVE_KEYS.modelSelector` | `"ui:model-selector"` | `ComponentType<UiModelSelectorProps>` — model picker. provider filter. typeahead. emits `provider/id` label via `onSelect`. |
| `UI_PRIMITIVE_KEYS.thinkingLevelSelector` | `"ui:thinking-level-selector"` | `ComponentType<UiThinkingLevelSelectorProps>` — thinking-level picker. contract `{ current?, onSelect, supportedLevels? }`. |
| `UI_PRIMITIVE_KEYS.popover` | `"ui:popover"` | `ComponentType<UiPopoverProps>` — anchored floating panel `{ anchorEl, onDismiss, children, offset? }`. |
| `UI_PRIMITIVE_KEYS.toolCallStep` | `"ui:tool-call-step"` | `ComponentType<UiToolCallStepProps>` — rich tool-call card (chat parity). |
| `UI_PRIMITIVE_KEYS.thinkingBlock` | `"ui:thinking-block"` | `ComponentType<UiThinkingBlockProps>` — collapsible reasoning block. |
| `UI_PRIMITIVE_KEYS.logBlock` | `"ui:log-block"` | `ComponentType<UiLogBlockProps>` — monospace log panel. |
| `UI_PRIMITIVE_KEYS.oauthFlow` | `"ui:oauth-flow"` | `ComponentType<UiOAuthFlowViewProps>` — OAuth sign-in body `{ flow, onSendInput, onCancel }`. |
| `UI_PRIMITIVE_KEYS.pathPicker` | `"ui:path-picker"` | `ComponentType<UiPathPickerDialogProps>` — soft-only (`useUiPrimitiveOrNull`). |
| `UI_PRIMITIVE_KEYS.useIsMobile` | `"ui:use-is-mobile"` | `() => boolean` — host `MobileProvider` flag (viewport < 768px wide OR < 600px tall). |
| `UI_PRIMITIVE_KEYS.useActionListMenu` | `"ui:use-action-list-menu"` | `() => UiActionListMenuState \| undefined` — `{ open?, onActivate? }`; `undefined` outside a menu. |
| `UI_PRIMITIVE_KEYS.gateSlot` | `"ui:gate-slot"` | `ComponentType<UiGateSlotProps>` — `{ session, flowId }`. Gate banner. |
| `UI_PRIMITIVE_KEYS.breadcrumbSlot` | `"ui:breadcrumb-slot"` | `ComponentType<UiBreadcrumbSlotProps>` — `{ session }`. Breadcrumb step indicator. |
| `UI_PRIMITIVE_KEYS.agentMetricSlot` | `"ui:agent-metric-slot"` | `ComponentType<UiAgentMetricSlotProps>` — `{ session, agentId }`. Per-agent metric line. |
| `UI_PRIMITIVE_KEYS.aggregateGateState` | `"ui:aggregate-gate-state"` | `(decorators, flowId) => UiGateState` — most-restrictive-wins; `{ available, reason? }`. |

| `UI_PRIMITIVE_KEYS.chatView` | `"ui:chat-view"` | `ComponentType<UiChatViewProps>` — live chat of one session (transcript + composer), host-styled. Contract `{ sessionId: string; readOnly?: boolean; compact?: boolean }`. Self-providing: mounts the chat/session providers it needs, nested inside app's `UiPrimitiveProvider`. Registered in `packages/client/src/main.tsx`. |
| `UI_PRIMITIVE_KEYS.elapsedBadge` | `"ui:elapsed-badge"` | `ComponentType<UiElapsedBadgeProps>` — wraps host `ElapsedBadge`. Contract `{ startedAt?: number; duration?: number }`. `startedAt` = live ticking counter. `duration` (ms) = static display, wins over counter. |

Full prop types for each are in `packages/shared/src/dashboard-plugin/ui-primitives.ts`.

`ui:confirm-dialog` contract stays `{message, confirmLabel?, onConfirm, onCancel}`. Widening it (title, ReactNode body, `cancelLabel`, `destructive`) deferred to its own change. In-repo copies of `ConfirmDialog` not migrated yet.

`ui:chat-view` + `createHostPrimitiveRegistry()`:
- Subpath `@blackbelt-technology/pi-dashboard-web/chat-embed` exports `createHostPrimitiveRegistry()` + `EmbedProviders`. Sibling workspace apps stop copying `main.tsx`.
- Factory takes no dependencies.
- `EmbedProviders` provides no `ModelConfigContext`. Embedded `ui:model-selector` gets no favorites / refresh / provider-settings link. Caller's `models` list still renders (wrapper's no-context behaviour).
- Consumer: `packages/team-app` (no plugin manifest).

## Shell-bound registrations

Registration MAY be a wrapper.
Wrapper injects session-scoped, shell-owned props.
Injected props absent from public contract.
Wrapper adds NO required prop.
Wrapper re-times NO event.
Plugin passes contract props only.
Plugin cannot observe injected props.
Wrappers live in `packages/client/src/lib/plugins/shell-primitives.tsx`.
`main.tsx` registers them.

`ui:model-selector` → `ModelSelectorPrimitive`.
Contract: `{ current?, models?, onSelect, placeholder? }`.
`placeholder?: string` optional, new.
Three-prop call sites unchanged.
Injects `favorites`, `onToggleFavorite`, `onRefresh` from `ModelConfigContext`.
Plugin surface gets favorite stars.
Plugin surface refreshes model list on dropdown open.
No plugin wiring.
Favorites now `ModelSelector` default. Caller passes neither `favorites` nor `onToggleFavorite` → component reads both from `useModelConfigOptional()`. Caller passes either prop → caller owns both (explicit props win). No resolvable toggle → no per-row ★ buttons, no `★ Favs` filter, persisted favs-only ignored. Core Settings pickers (Sessions Default Model, Model Proxy add-model + alias target) gain working favorites, no call-site edits. `ModelSelectorPrimitive` unchanged — injection now redundant, harmless. `App.tsx` always provides `modelConfig`; only `models`/`setModel`/`refreshModels` session-gated; `favorites`/`toggleFavorite` GLOBAL. See change: model-picker-everywhere-favorites.
Caller's `models` list still renders.

`ui:thinking-level-selector` → `ThinkingLevelSelectorPrimitive`.
Wraps shell `ThinkingLevelSelector` verbatim.
Per-model filtering shared: `max` opt-in.
`FALLBACK_LEVELS` when `supportedLevels` absent/empty.
`supportedLevels` caller-supplied.
Primitive derives nothing — caller owns model→levels lookup.

## Direct `useUiPrimitive` is allowed

Trusted plugin client code MAY call `useUiPrimitive` / `useUiPrimitiveOrNull` directly. Trusted = build-time bundled, or operator-trusted runtime client (`auth.trustedPlugins`, see [`runtime-plugin-clients.md`](runtime-plugin-clients.md)).

- Reverses the old rules "primitives consumed by IntentRenderer, not plugin code" and "plugin `useUiPrimitive` DEPRECATED". Both removed from spec `plugin-ui-primitive-registry`.
- Reason: runtime plugin cannot reach a host component any other way without bundling it. Bundling = second singleton.
- Primitives need no import-map entry. Same for build-time + runtime plugins. Reached through `@blackbelt-technology/dashboard-plugin-runtime` (import-mapped root).
- Do NOT bundle host singletons (`escape-stack`, `LayerPortal`, client-utils `Dialog`). Use `ui:dialog` / `ui:dialog-portal`. SDK preset singleton guard fails the build.
- Provider-context distribution: self-providing primitives (`ui:chat-view`) mount their own providers inside the app registry.

### Intent path unchanged

- Intents (`plugin_intents` JSON trees) remain the path for UI originated by bridge or server code. `IntentRenderer` renders them via the same registry. See [`plugin-intent-protocol.md`](plugin-intent-protocol.md).
- Plugin MAY use BOTH paths for one slot. Old per-claim exclusivity rule ("emits intents → no React claims for same slot") removed.
- `one-active` slots prefer the intent from the same plugin. `many` slots render both.
- No migration. No shipped plugin relied on the prohibition.

See change: decouple-plugins-from-core.

## How a plugin consumes a primitive

```tsx
import { useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";

export function FlowAgentDetail({ agent }: { agent: FlowAgentState }) {
  const MarkdownContent = useUiPrimitive(UI_PRIMITIVE_KEYS.markdownContent);
  return <MarkdownContent content={agent.summary} />;
}
```

The hook MUST be called at the top level of the component (Rules of Hooks
apply normally). The returned value is the registered impl with the correct
TypeScript type — no casting needed.

## Strict vs soft

Two hooks:

- `useUiPrimitive(key)` — **strict**. Throws a clear error if the key is not
  registered. Use this by default. A missing registration is almost always a
  bug; throwing surfaces it immediately. Per-claim error boundaries (see
  `slot-error-boundary.tsx`) catch the throw and isolate the failing claim.
- `useUiPrimitiveOrNull(key)` — **soft**. Returns `null` for a missing key.
  Use only when the plugin has a meaningful fallback. Both hooks throw if
  called outside `<UiPrimitiveProvider>` (provider missing is always a bug).

## Hooks are direct imports — Rules of Hooks

`useMobile`, `useZoomPan`, and `useMediaQuery` cannot go through the registry.
A hook returned from `useUiPrimitive(key)` would be called dynamically;
React's hook stack would mis-sequence. Host-stateful hooks reach plugins ONLY via primitives. Direct import of
`useMobile`, `ActionListMenuContext`, `LayerPortal`, `escape-stack` from a
bundle creates a second singleton. SDK singleton guard refuses it at build.

- `useIsMobile()` → `useUiPrimitive(UI_PRIMITIVE_KEYS.useIsMobile)`.
- `useActionListMenu()` → `useUiPrimitive(UI_PRIMITIVE_KEYS.useActionListMenu)`.
- Pure hooks stay direct: `useZoomPan` from `pi-dashboard-client-utils/useZoomPan`.

```tsx
import { useZoomPan } from "@blackbelt-technology/pi-dashboard-client-utils/useZoomPan";
```

Plugins that need hooks keep `pi-dashboard-client-utils` as a runtime
dependency. The `package.json#deps-rationale` field documents why.

## Tests

When a plugin test renders a component that calls `useUiPrimitive(key)`, the
test SHALL wrap the rendered tree in a provider populated with the impls the
component looks up:

```tsx
import { render } from "@testing-library/react";
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";

it("renders agent summary as markdown", () => {
  const { getByTestId } = render(
    withUiPrimitiveProvider(
      { [UI_PRIMITIVE_KEYS.markdownContent]: ({ content }) => <pre data-testid="md">{content}</pre> },
      <FlowAgentDetail agent={fakeAgent} />,
    ),
  );
  expect(getByTestId("md").textContent).toBe(fakeAgent.summary);
});
```

Keys NOT supplied in `partialImpls` remain unregistered — strict-hook lookups
throw, soft-hook lookups return null. This matches production behavior on
missing registrations.

## Adding a new primitive

When a future plugin needs a primitive that isn't yet registered:

1. **Add the key + contract type** to
   `packages/shared/src/dashboard-plugin/ui-primitives.ts`:
   - Append a new entry to `UI_PRIMITIVE_KEYS` (e.g. `tasksPopoverShell: "ui:tasks-popover-shell"`).
   - Define the contract interface (e.g. `UiTasksPopoverShellProps`).
   - Add the entry to `UiPrimitiveMap`.

2. **Register the implementation** in `packages/client/src/main.tsx`:
   - Import the concrete component (from client-utils, the dashboard's
     own `components/`, or wherever it lives).
   - Add `registerUiPrimitive(primitiveRegistry, UI_PRIMITIVE_KEYS.tasksPopoverShell, TasksPopoverShell);`.

3. **Update the lint allow-list** in
   `packages/shared/src/__tests__/no-primitive-direct-import.test.ts`
   if the symbol's name should be flagged when imported directly. The
   lint covers all registered primitives; new keys SHALL be
   added to `FORBIDDEN_PRIMITIVES` so the registry pattern is enforced.

4. **Document the new key** in this file's table.

5. **Update CHANGELOG**: the registry contract grows. Adding optional
   props to an existing contract is non-breaking. Renaming or removing
   props is breaking and requires a deprecation cycle — register both
   the old and new keys for one minor release with a deprecation
   warning, then remove.

## Reading another plugin's config — `usePluginConfigOf`

`usePluginConfigOf<T>(pluginId)` — reactive read of ANY plugin's config by id, not just the current plugin.
Lives in `packages/dashboard-plugin-runtime/src/plugin-context.tsx`. Exported from runtime barrel.
Built on `useSyncExternalStore` over module-level plugin-config store. No `PluginContextProvider`/`CurrentPluginLayer` needed. Never throws, unlike strict `usePluginConfig<T>()`.
Snapshot falls back to frozen module-level `EMPTY_CONFIG` for never-set id — fresh `{}` would loop `useSyncExternalStore`.
Consumer: `packages/automation-plugin/src/client/AutomationSettings.tsx` reads roles `models` catalogue reactively. `getPluginConfig(id)` stays for one-shot non-reactive reads.
See change: model-picker-everywhere-favorites.

## Related changes

- `decouple-plugins-from-core` — direct `useUiPrimitive` allowed; `ui:chat-view`, `ui:elapsed-badge`.
- `add-plugin-ui-primitive-registry` — this proposal.
- `dashboard-plugin-architecture` — the slot system the registry complements.
- `dashboard-shell-slots` — slot taxonomy.
- `dashboard-plugin-loader` — plugin discovery + provider wiring.
