# Test Plan — open-remote-server-in-new-tab

Sources: the `server-selector`, `server-identity-routes` and `connection-status-banner` deltas, and design D1 to D6.

| id | requirement | level | disposition | input | trigger | expected observable |
|----|-------------|-------|-------------|-------|---------|---------------------|
| E1 | D1 best route's address | L1 | automated | browser, available entries with best route: `https` 443, `http` 8000, IPv6 `http` 8000 | activate each | `window.open` called once with exactly `<scheme>://<host>[:<port>]`, no path or query, no opener |
| E2 | D1 no switch | L1 | automated | as E1, `WebSocket` stubbed, a saved last server | activate | no socket to the target; saved value unchanged; menu closed |
| E3 | D2 current and unavailable entries | L1 | automated | current entry; entries unreachable, denied, checking | click and Enter | `window.open` not called; the current entry closes the menu |
| E4 | D2 "Local" entry from a remote's page | L1 | automated | page on a remote, available loopback entry | activate | `http://localhost:8000` opens |
| E5 | D3 initial address | L1 | automated | saved remote; page `http://localhost:8000` and `https://imac.example.ts.net`; with and without the Electron capability | `getInitialWsUrl()` | the page's own origin; saved value unchanged |
| E6 | D6 current port | L1 | automated | page `https://imac.example.ts.net` with its own `https` 443 entry; page `http://host` | open the menu | that entry is current |
| X1 | Electron unchanged | L1 | automated | existing `ServerSelector.electron.test.tsx` | run | passes without edits to its expectations |
| F1 | D1 in a real browser (rewrites F5) | L3 | automated | harness, stubbed `http` remote on a second address | click the entry | a new page opens at the remote's address with `window.opener === null`; the first page opens no socket to it and stays connected |
| M1 | issue #1445 end to end | — | manual-only | machine B in `pair` mode behind `tailscale serve`; machine A on `http://localhost:8000` with B saved as `https` 443 | pick B, pair on B's page, reload | B's dashboard opens and stays usable; A's tab is untouched. Needs two machines and a real certificate |
