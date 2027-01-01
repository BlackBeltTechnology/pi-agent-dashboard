# bridge-register.ts — index

Shared bridge registration: `findBundledExtension(baseDir)` + `registerBridgeExtension(path)`; non-destructive cleanup, AppImage guard. Used by server startup and Electron wizard. `registerBridgeExtension` always drops other same-identity entries (even when target already registered), puts the target FIRST (pi: first package wins a tool name; pi-flows ships its own `ask_user`), other entries keep order, skips write when unchanged, writes durably (fsync + rename) (E15). See change: electron-runtime-overlay-updates. `{strict: true}` rethrows write failures.

## plugin-bridge-files (fix-plugin-bridge-entry-loss)

Stale cleanup keeps existing FILE entries (plugin bridges = `…/bridge/index.ts`) besides dirs with `package.json`. Before: every bridge entry dropped on each registration (#1362). Writes via `updatePiSettingsSync`; unreadable settings.json = untouched + error log (`strict` throws). See change: preserve-settings-file-identity.
