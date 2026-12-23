
Folder settings overlay passes `frame="window"` (no `opaqueBackdrop`), same window as Settings. See change: settings-fixes-r2. Wires `pipelineTrustStore.connect(onMessage, send)` eagerly (+ `clear()` when `ws === null`) and mounts lazy `PipelineTrustHost` as `pipelineTrustHost` beside `provisionPromptHost` in both returns. See change: dashboard-grant-pipeline-trust (task 4.1).

Mounts `NotificationStackHost` + `PackageRunBannerHost` once, outside both shells (next to `PluginToastHost`). See change: addons-queue-strip-and-result-banners.

Passes `useClientEnvironment` to `PluginContextProvider` (plugin host API 3.3.0). See change: add-electron-local-agent-browser.

Renders `SidebarSessionList` (not `SessionList`) with `archiveSessionList` + memoized `sidebarHeaderExtra`. Publishes `sessionStates` to `session-state-mirror` in a layout effect; passes its two hooks to `PluginContextProvider`. See change: reduce-client-per-event-cost (D3, D4).
Passes `usePluginSectionVisibility={useHostPluginSectionVisibility}`; `NO_CARD_SECTIONS` marks settings not yet received. See change: add-ticket-boardui.
