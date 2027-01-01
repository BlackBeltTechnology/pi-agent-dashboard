# page-server.ts — index

`getInitialWsUrl()` → WebSocket URL of the page's own origin (browser and Electron). Ignores and keeps a saved `pi-dashboard-last-server`. `serverAddress(wsUrl)` → `{host, port}`, default port by scheme (`wss:` 443, `ws:` 80). Replaces `server-switch.ts` (in-page switch removed). See change: open-remote-server-in-new-tab.
