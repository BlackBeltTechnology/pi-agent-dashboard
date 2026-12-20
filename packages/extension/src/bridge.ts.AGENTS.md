# bridge.ts — index

Main bridge extension entry (default export). Connects to dashboard server, forwards pi events via… → see… → see `bridge.ts.AGENTS.md` `onReconnect` computes `liveTailOpen` once, passes it to `sendStateSync({liveTailOpen})` and the replay. See change: fix-large-session-resume-replay.

Builds `inst.btw` (side-thread controller: registry model + `loadStreamSimple`, `pi.appendEntry`, follow-up delivery), passes `btw` to the command handler (step 8b), adds `btwCapabilities` to `syncBc`, sends `btw_state` after `replay_complete` on reconnect. See change: add-btw-side-thread.

R4: installs `installMockupServedListener(pi.events, …)` beside `installBaseReservationListener`; `canvas_server_declare_result` is consumed in `onMessage` (before `handleInboundMessage`); link reset on socket close, listener disposed on shutdown. See change: enable-remote-preview-origins-by-default.

Heartbeat: builds `inst.heartbeat = createHeartbeat(...)` (heartbeat.ts); reconnect-heal beat = `inst.heartbeat.build()`; subscribes `dashboard:background-work-changed` (immediate beat, disposed on shutdown); `abort()` clears settling; `createTerminalReload` gets `getBusyState` (streaming/compacting/settling/probe). See change: fix-reload-during-run.
