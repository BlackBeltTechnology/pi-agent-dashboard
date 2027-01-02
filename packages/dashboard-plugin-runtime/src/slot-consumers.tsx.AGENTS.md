

settings-fixes-r2: `SidebarFolderSectionSlot` / `SessionCardBadgeSlot` take optional `cardPart(pluginId)`; when it returns an id each plugin cell is wrapped in `<div data-card-part class="empty:hidden">`. See change: settings-fixes-r2.

`useSessionClaimsKey` (private) backs `useSlotHasClaimsForSession` + `useSlotHasVisibleClaimsForSession`: subscribes to claims version + session events; snapshot = string of matching claim positions, so caller re-renders only when the matching set changes. Missing session = `""`. See change: reduce-client-per-event-cost (D5).

`AppBarStatusSlot`: registry claims of `app-bar-status` in a plain fragment, no intents. See change: add-app-bar-status-slot.

`ComposerToolbarActionSlot`: `composer-toolbar-action` claims before send/stop, keyed by `composerKey`; per-claim bounded handle (inert after unmount), `keyDispatch` asks claims in slot order. See change: add-dictation-plugin.
