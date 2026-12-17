# canvas-chip-tray-overlay.spec.ts — index

L3 canvas chip tray in the composer-column slot (`composer-stack-anchor`): no chrome moves, transcript/scrollbar/Hide handle never covered, pinned re-pin (D6), editor-pane + `full`-mode fixed fallback, mobile, long label/path, two chips at 375×320. See change: fix-chat-transcript-layout.

See change: move-canvas-server-chip-to-dock-lane — tray now holds only the mobile tap-to-open chip; scenarios drive `canvas-write-md` at 1200×590 (mobile tier by height). Retired: #S37, #F13, #X3, #F2, #F10, #F14 and the expiry half of #F9 (server-chip specific; covered by unit tests / `composer-dock-surfacing.spec.ts`).
