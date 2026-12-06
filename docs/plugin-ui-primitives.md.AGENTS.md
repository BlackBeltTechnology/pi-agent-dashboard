# plugin-ui-primitives.md — index

Plugins access dashboard React primitives via runtime registry. `useUiPrimitive(key)` lookup. Keys `UI_PRIMITIVE_KEYS`. Shell → plugin flow, complements slot system. Documents `ui:thinking-level-selector`. Documents `UiModelSelectorProps.placeholder?`. Documents shell-bound wrapper registrations (`lib/plugins/shell-primitives.tsx`). See change: upgrade-model-selector-primitives.

Also: direct `useUiPrimitive` allowed for trusted plugin client code; `ui:chat-view` + `ui:elapsed-badge`; chat-embed `createHostPrimitiveRegistry`; intent path unchanged, both paths per slot allowed. See change: decouple-plugins-from-core.

See change: externalize-flows-and-subagents. Adds full key table (27), `ui:use-is-mobile`, `ui:use-action-list-menu`, `ui:gate-slot`, `ui:breadcrumb-slot`, `ui:agent-metric-slot`, `ui:aggregate-gate-state`, `ui:dialog`, `ui:popover`, `ui:oauth-flow`, `ui:path-picker`. Singleton guard remedy = hooks/primitives.
