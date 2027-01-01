
Folder settings overlay passes `frame="window"` (no `opaqueBackdrop`), same window as Settings. See change: settings-fixes-r2. Wires `pipelineTrustStore.connect(onMessage, send)` eagerly (+ `clear()` when `ws === null`) and mounts lazy `PipelineTrustHost` as `pipelineTrustHost` beside `provisionPromptHost` in both returns. See change: dashboard-grant-pipeline-trust (task 4.1).

Mounts `NotificationStackHost` + every app-wide banner feed (`PackageRunBannerHost`, `<Toast>`, `SpawnErrorToastHost`, `RecoveryOfferHost`, `ToastSlot`) once, outside both shells (next to `PluginToastHost`). `renderNotificationControl` = the bell on the collapsed rail and in embed mode. A handled or overtaken `revealRequest` is cleared. See change: centralize-notification-center (D6, D10). See change: addons-queue-strip-and-result-banners.

Passes `useClientEnvironment` to `PluginContextProvider` (plugin host API 3.3.0). See change: add-electron-local-agent-browser.

Renders `SidebarSessionList` (not `SessionList`) with `archiveSessionList` + memoized `sidebarHeaderExtra`. Publishes `sessionStates` to `session-state-mirror` in a layout effect; passes its two hooks to `PluginContextProvider`. See change: reduce-client-per-event-cost (D3, D4).

Passes `sessionEnded` (`status === "ended"`) to `ChatView`. See change: keep-last-tool-call-open.

Module constant `APP_BAR_STATUS` (`<AppBarStatusSlot />`, the client's only mount) passed to `SidebarSessionList` as `appBarStatus`. See change: add-app-bar-status-slot.
