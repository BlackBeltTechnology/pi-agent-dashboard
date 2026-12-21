## Why

The Electron embedded browser (`@electron`, change `add-electron-local-agent-browser`) runs in its own `persist:` partition. It starts with no logins. A Chrome profile directory cannot be reused (profile lock, Chromium version skew, per-browser cookie encryption keys: macOS "Chrome Safe Storage" vs the app's key, Windows app-bound encryption). Today the user signs in again inside the embedded browser (`browser_await_human`). For sites already signed in in the user's real Chrome, that is friction.

This is the documented phase 2 of `add-electron-local-agent-browser` (proposal "Not in this change"). STUB: planning not started; scope below is the intent only.

## What Changes

- **Opt-in, per-site cookie import** from the user's real Chrome into the embedded partition: read via the extension relay (`Network.getAllCookies` on a real-Chrome relay instance), filter to the sites the user picks, write with `session.cookies.set` into the embedded partition.
- **Audited.** Every import is an audit entry (site, cookie count, never values) on the browser audit trail.
- **Explicit consent per import.** No background or automatic sync; no import from the agent side without the user confirming.
- **Not in scope:** passwords, local storage, IndexedDB, continuous sync, import into the dedicated Chrome profile.

## Capabilities

### New Capabilities
- `embedded-browser-cookie-import`: per-site, consented, audited cookie copy from a real-Chrome relay instance into the embedded browser partition.

### Modified Capabilities
- `electron-embedded-browser`: partition accepts imported cookies.
- `browser-plugin-settings`: import action in the embedded browser settings.

## Dependencies

- blocked_by `add-electron-local-agent-browser` (the embedded browser and its partition).

## Impact

- `packages/electron/src/lib/embedded-browser/`, `packages/browser-plugin/src/{server,client}`, `docs/`.
- Security: moves session credentials between browsers. Needs threat model (cookie scope, `HttpOnly`/`Secure`/`SameSite` preservation, partition reset clears imports).
- Rollback: feature off; partition reset removes imported cookies.

## Discipline Skills

- `security-hardening`: session credentials cross a browser boundary; consent, scoping, no values in logs/audit.
- `doubt-driven-review`: relay-based cookie read vs alternatives before the approach stands.
- `observability-instrumentation`: import audit entries and log tags.
