# pi-settings-sync-write.ts — index

NODE-ONLY sync read-modify-write of pi `settings.json` for startup writers: `updatePiSettingsSync(path, mutate)` → `written`/`unchanged`/`unreadable`. pi's lock dir (`.lock`, stale 10 s, waits 2 s then warns + continues), keeps symlink + mode, no `proper-lockfile` import (Electron main bundle). See change: preserve-settings-file-identity.
