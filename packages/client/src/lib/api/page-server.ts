/**
 * The dashboard server this page talks to: the one that served it.
 *
 * Another server is opened on its own origin in a new tab, never by pointing this page at it (#1445).
 * See change: open-remote-server-in-new-tab.
 */

/**
 * WebSocket URL of the page's own origin. A `pi-dashboard-last-server` value that an earlier version
 * saved in localStorage is ignored and left in place, so a revert restores the old behaviour.
 */
export function getInitialWsUrl(): string {
  const { protocol, host } = window.location;
  return `${protocol === "https:" ? "wss:" : "ws:"}//${host}/ws`;
}

/** Host and port of a WebSocket URL; `URL` blanks a default port, so it is put back. */
export function serverAddress(wsUrl: string): { host: string; port: number } {
  const url = new URL(wsUrl);
  return { host: url.hostname, port: Number(url.port) || (url.protocol === "wss:" ? 443 : 80) };
}
