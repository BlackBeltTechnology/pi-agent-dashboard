# split-state.ts — index

Per-session split state (`mode:"closed"|"split"|"full"`,`ratio`,`orientation`), localStorage key `pi-dashboard:split:<id>`. `clampRatio` [0.25,0.75]. `useSplitState` hook. `loadSplitState` migrates legacy `open` boolean (mode wins over open; open:true→split/false→closed) + clamps ratio; strip-on-write drops `open`. Best-effort read/write. See change: split-editor-workspace. See change: editor-layout-modes.

`useSplitState` loads the new session's state DURING render on a `sessionId` change (`loadedFor`), not in an effect: child effects (`SplitRouteSync`) run first, so an effect-time load overwrote the `/editor?file=` open on a fresh page load. Pinned by `editor-deep-link-session-load.test.tsx`.
