# Proposal

## Why

GitHub issue #1445: in a browser, picking a saved HTTPS server in the server selector always fails with "Couldn't reach `<host>`: Staging socket error".

The in-page switch has two independent faults:

1. `ServerSelector` passes only host and port. `App.tsx` takes `ws:` / `wss:` from the page, so an `http` page dials `ws://<host>:443` and the remote answers 400.
2. The staging socket carries no credential. A remote in `pair` trust mode answers 403.

Repairing both would keep a page of one origin holding a credential for another. It would also break again under `enforce-strict-csp-default`, whose policy refuses cross-origin requests from the page.

The Electron app already opens one window per server. The browser gets the same model: one tab per server, on that server's own origin, with that origin's own pairing.

## What Changes

- **BREAKING (behaviour)**: in a browser, selecting a remote server opens its own address in a new tab. The current tab stays connected to its own server. This applies to `http` and `https` remotes.
- **BREAKING (behaviour)**: the page always connects to the server that served it. A saved `pi-dashboard-last-server` is ignored, not deleted.
- The transactional in-page switch is removed: staging socket, state swap, "Switching…" progress for browser switches and the last-server write.
- A page on a default port (`https://<host>`) recognises its own server in the selector. Today it assumes port 8000.
- Electron behaviour does not change.
- Users whose in-page switch works today get a new tab, and may have to pair once on the remote's own address.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-selector`: the browser opens a new tab instead of switching in-page; no last-used server is persisted or restored.
- `server-identity-routes`: the address a browser opens is the best proven route; wording no longer names the in-page switch.
- `connection-status-banner`: the staging-switch scenario is removed.

## Impact

- Client: `components/connectivity/ServerSelector.tsx`, `ConnectionStatusBanner.tsx`, `App.tsx`, `main.tsx`, `lib/api/server-switch.ts`, `lib/api/staging-socket.ts` and their tests.
- E2E: `known-server-stale-name.spec.ts` (F5) and `runtime-plugin-remote-and-paired.spec.ts` (F14, AF1 to AF5), see design D4.
- Docs: `docs/architecture.md` (server selection and transactional switching).
- No server, protocol, dependency or stored-data change.
- `enforce-strict-csp-default` plans test members and a scenario on the in-page switch, and its design names a requirement renamed here; it needs an update once this lands.

## Discipline Skills

- `security-hardening`: the change decides where credentials live and opens addresses from saved and discovered data.
- `doubt-driven-review`: it removes a shipped behaviour and its coverage.
- `review-code`: before the commit.
