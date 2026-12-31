# Design

## Context

- `getInitialWsUrl()` picks the WebSocket address at load: the saved last server, else the page's own origin. The API base follows it (`deriveApiBase(wsUrl) || VITE_API_URL`).
- The Electron local window ignores the saved server and opens a window per remote (`add-electron-server-windows`).
- Entries that refuse this network are not activatable. In a browser their pair action "Request access…" already opens the remote's own `/pair?request` page through `openExternalUrl`.
- `entry.best` is the best proven route and carries `scheme`, `host` and `port`. `routeBaseUrl(route)` builds the address, IPv6 included.
- An Electron window without the open-server-window capability (a server window) hands an opened external address to the system browser.

## Goals / Non-Goals

**Goals:**

- A saved `http` or `https` server opens from a browser.
- No page holds or sends a credential for another server because of the selector.
- Electron stays as it is.

**Non-Goals:**

- Removing the cross-origin API client (`VITE_API_URL`, per-origin bearer slots, rotation). It stays for builds with `VITE_API_URL`; a follow-up can decide on it.
- Pairing changes. The remote's own page handles it.
- Deleting the saved `pi-dashboard-last-server`.

## Decisions

### D1: Open the best route's own address in a new tab

`openExternalUrl(routeBaseUrl(entry.best))`, called directly in the click handler so a popup blocker accepts it. It opens without an opener.

- Alternative: repair the in-page switch (scheme and ticket). Rejected: it needs a credential for the remote on this origin and stops working under the enforcing CSP.
- Alternative: new tab only for `https`. Rejected: plain-HTTP remotes break under the same CSP, and two behaviours in one list are hard to explain.
- Alternative: navigate the same tab. Rejected: it drops the view the user is working in, and Electron keeps its window too.

Only the origin is opened: no path, session id, credential or identity in the address.

### D2: Current and other entries

The current entry only closes the menu; every other available entry opens a new tab. A page served by a remote lists no "Local" entry, because the seed is limited to loopback pages. The menu closes on activation; there is no progress state, because nothing is awaited.

### D3: The page connects to its own origin

`getInitialWsUrl()` returns the page's origin in every client. The saved value stays, so a revert restores the old behaviour. Without this a saved remote would keep pulling the page away with no way back in the UI.

### D4: E2E coverage of the cross-origin topology

F14 and AF1 to AF5 fake a saved last server to point the page at another origin. D3 removes that entry point from the default build.

- F5 is rewritten: the click opens a new tab at the remote's address, no socket goes to it, and nothing is persisted.
- F14 and AF1 to AF5 are removed. Their rules stay covered at L1:

  | removed | L1 test |
  |---|---|
  | F14 remote-server notice | E75 in `PluginsSection.test.tsx` |
  | AF1 legacy bearer discarded | AE57 in `device-auth-bearer.test.ts` |
  | AF2 two tabs rotating | AE62, AX7 (simulated tabs) |
  | AF3 rotated bearer kept | AE59, AE60 |
  | AF4 expired bearer | AE61, AE77 |
  | AF5 one bearer per server | AE55 |

- **What is lost:** the real-browser proof that two tabs rotating at once converge (AF2), for `VITE_API_URL` builds only.
- Alternative: a second harness build with `VITE_API_URL`. Rejected here: new infrastructure for a topology the product no longer offers.

### D5: Remove the switch, keep the stores' reset methods

Removed: `performServerSwitch`, `staging-socket.ts`, the `onSwitch` / `inFlightSwitchKey` / `inFlightSwitch` props and `clearInMemoryState` in `App.tsx`, with their tests. `server-switch.ts` becomes `page-server.ts`.

Kept: the reset methods of the single stores (sudo prompts, setup runs, replay buffers and others) with their unit tests. Found during implementation: scenarios in `session-replay-persistence`, `url-routing`, `client-environment-detection`, `cross-origin-client`, `user-action-delivery-verdict`, `plugin-runtime-client-loading` and `worktree-init-hook` say what must reset if the server changes under a page. They no longer occur, but they are not wrong. Retiring them with the methods is a separate change over about seven capabilities.

### D6: The current port follows the scheme

`App.tsx` reads the current port as `parseInt(u.port) || 8000`. A page on `https://<host>` has no explicit port, so the selector takes it for `<host>:8000` and does not mark its own entry as current. Selecting that entry would open the same server again. The fallback becomes 443 for `wss:` and 80 for `ws:`. This matters now because D1 sends users to exactly these pages.

## Seams under test

- `getInitialWsUrl()`: input is `window.location` and `localStorage`.
- `ServerSelector` in a DOM test with probed entries: activation → `window.open`.
- The dashboard in a real browser with a stubbed remote.

## Risks / Trade-offs

- [Working plain-HTTP in-page switches stop] → the entry opens the remote's own page. Called out in the changelog, with the possible second pairing.
- [A remote is reachable from the probe but its page shows "not paired"] → the remote's own page offers its request flow, which is where the credential belongs.
- [An installed PWA leaves its window] → the platform opens the address in the browser; accepted.
- [Overlap with `enforce-strict-csp-default`] → listed as related; its report-lane members and its "Cross-origin switch from a report-mode host" scenario must be revised by whichever lands second.
- Compatibility: works with older remotes, because only their page address is opened.
- Rollback: revert the commit. The saved last server is still there.
