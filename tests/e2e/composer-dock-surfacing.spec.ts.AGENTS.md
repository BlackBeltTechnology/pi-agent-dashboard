# composer-dock-surfacing.spec.ts

L3 Preview lane + surfaced rows. Synthetic bridge (`connectComposerBridge`) declares the server via `canvas_server_declare` (identity `port:<n>`). Extra plugin rows for "+N more" via opt-in `window.__piDockSurfaces.request(pluginId, input)` (init script sets `__piDockSurfaceTestHook`). Cases: #X13 full mode hides every server affordance, split restores the lane; #F11 375 px pinned Preview segment, 44 px bar; #F9 row in flow inside the dock, no transcript overlap, chrome unmoved; #F10 scrolled-up `scrollTop` kept; #F12 44×44 targets; #F13 375×320 composer inside pane, rows scroll.

See change: move-canvas-server-chip-to-dock-lane.
