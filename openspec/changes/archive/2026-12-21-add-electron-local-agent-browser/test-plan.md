## Machines
- A: this Mac (dashboard server + local Electron).
- B: home iMac (Electron connected remotely to A's server).

## Scenarios
1. A local: `browser_connect` (no target) -> embedded view docked; snapshot/click/type/screenshot via agent-browser.
2. A local: `window.open` link -> new tab, no native window.
3. A local: Pop out -> state kept (no reload), agent still works; close window -> docks back.
4. A local: Open in system browser -> same URL opens; confirm no login carries over.
5. A local: open DevTools on the view while agent drives.
6. A local: hidden/background mode -> frames keep flowing (viewer count > 0).
7. B remote: `browser_connect` default -> server's browser, screencast in pane.
8. B remote: `browser_connect {target:"@electron"}` -> iMac hosts the view via operator link; consent prompt shown; latency measured.
9. B remote: Pop out on iMac; agent commands continue.
10. Negative: `file:` / `javascript:` URL disables system-browser button; `window.piDashboard` undefined in page.
11. Log in once in embedded partition (`browser_await_human`), restart app -> session persists; partition reset clears it.
