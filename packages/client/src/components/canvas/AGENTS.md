# DOX — packages/client/src/components/canvas

Files in this directory. One row per source file. See change: fold-oversized-agents-directories.

| File | Purpose |
|------|---------|
| `CanvasDriver.tsx` | Auto-canvas driver. Consumes a session's `CanvasState`; viewport-gated open via `useSplitWorkspace`… → see `CanvasDriver.tsx.AGENTS.md` Server chip no longer rendered (dock Preview lane); tray = mobile tap-to-open chip only. See change: move-canvas-server-chip-to-dock-lane. |
| `server-chip-label.ts` | Declared-server label helpers: `serverChipLabel(chip)` → `{title (fallback "Preview dev server"), host 127.0.0.1:<port>, path ("" for root/absent), fullName}`; `serverDeclarationId(chip)` → `declarationId` ?? `port:<n>`. Used by `PreviewLane`. See change: move-canvas-server-chip-to-dock-lane. |
| `useOpenCanvasTarget.ts` | Shared canvas-target opener: `open(target,{opener,background,bump})` (file→`openInSplit`, `.html`→`openStaticTarget`, non-loopback url→`openUrlTarget`; loopback url never opened) + `openServer(port,path)` (probe→restricted preset opener `agent`) + `serverStatus`. Used by `CanvasDriver`, `CanvasServerChip`, `CanvasToolRenderer`. See change: improve-canvas-html-and-url-ux. `useOpenServer(split|null)` extracted: `openServer` resolves `true` when the preview opened (Preview lane settles on it). Server chip retired → used by `CanvasDriver`, `PreviewLane`, `CanvasToolRenderer`. See change: move-canvas-server-chip-to-dock-lane. |
