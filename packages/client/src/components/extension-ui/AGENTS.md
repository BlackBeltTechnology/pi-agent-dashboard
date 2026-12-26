# DOX — packages/client/src/components/extension-ui

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `AgentMetricSlot.tsx` | Re-export shim. Forwards `@blackbelt-technology/pi-dashboard-client-utils/extension-ui/AgentMetricSlot`. Symbol migrated in change `complete-flows-plugin-migration` (Layer 0). |
| `BreadcrumbSlot.tsx` | Re-export shim. Forwards `@blackbelt-technology/pi-dashboard-client-utils/extension-ui/BreadcrumbSlot`. Symbol migrated in change `complete-flows-plugin-migration` (Layer 0). |
| `decorator-utils.ts` | Re-export shim. Forwards `@blackbelt-technology/pi-dashboard-client-utils/extension-ui/decorator-utils`. Exports `decoratorsOfKind` helper. Symbol migrated in change `complete-flows-plugin-migration` (Layer 0). |
| `FooterSegmentSlot.tsx` | Phase-2 `footer-segment` slot. Renders `kind: "footer-segment"` decorators as inline pills in `SessionHeader`. Exports `FooterSegmentSlot`. Uses `decoratorsOfKind`; one private `FooterSegment` component per segment so `useMdiIconByKey` runs per segment (a hook cannot run inside `.map`). See change: harden-ios-safari-memory-and-ws-diagnostics. |
| `GateSlot.tsx` | Re-export shim. Forwards `@blackbelt-technology/pi-dashboard-client-utils/extension-ui/GateSlot`. Symbol migrated in change `complete-flows-plugin-migration` (Layer 0). |
| `GenericExtensionDialog.tsx` | Phase-1 modal renderer for Extension UI System. Renders `ExtensionUiModule` whose `view.kind` is `"table" \| "grid" \| "form"`. Exports `GenericExtensionDialog`. Mount dispatches `ui_management { action: "list" }` for table/grid. Actions gate `confirm` behind `Confirm` dialog. IO-via-dispatcher, no direct WebSocket. Helpers: `getDeep`, `getRowKey`, `formatCell`, `withRowParams`. Module-header + action icons resolve via `useMdiIconByKey` (lazy full set). See change: harden-ios-safari-memory-and-ws-diagnostics. |
| `ToastSlot.tsx` | Phase-2 `toast` slot. Feeds `kind: "toast"` decorators of all sessions into `notificationStack`; renders no DOM. Mounted once in `App` beside `NotificationStackHost`. Key = session, descriptor, level, text (a changed text is a new toast), also passed as `recordKey`. Shows the 5 newest. Auto-dismiss via `payload.durationMs` (default 5000, 0 = sticky). See change: centralize-notification-center (D2, D10). |
