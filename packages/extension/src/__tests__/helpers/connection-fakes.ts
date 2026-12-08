/**
 * Shared fakes for the ConnectionManager dropped-frame suites: `MockWebSocket`, the pinned control frame types,
 * and `mk`/`flush`. `cms` collects every manager `mk` creates so the caller's `afterEach` can disconnect them.
 *
 * See change: migrate-budget-assertions (B-ext-01, B-ext-02).
 */
import { ConnectionManager } from "../../connection.js";

export class MockWebSocket {
  public url: string;
  static instances: MockWebSocket[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }
  sent: string[] = [];
  failSend = false;
  send(d: string) {
    if (this.failSend) throw new Error("socket died");
    this.sent.push(d);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
}

export const CONTROL_TYPES = [
  "session_register",
  "session_unregister",
  "replay_complete",
  "commands_list",
  "models_list",
  "providers_list",
] as const;
export const isControl = (type: unknown) => (CONTROL_TYPES as readonly unknown[]).includes(type);

export const cms: ConnectionManager[] = [];
/** Connect (the socket stays CONNECTING, so everything buffers) and return the manager + its mock socket. */
export const mk = (opts: Record<string, unknown> = {}) => {
  const cm = new ConnectionManager({
    url: "ws://localhost:9999",
    WebSocketImpl: MockWebSocket as any,
    ...opts,
  });
  cm.connect();
  cms.push(cm);
  return { cm, ws: MockWebSocket.instances.at(-1) as MockWebSocket };
};
/** Open the socket (flushes the buffer) and return the parsed wire frames in order. */
export const flush = (ws: MockWebSocket) => {
  ws.open();
  return ws.sent.map((d) => JSON.parse(d) as { type?: string; n?: number });
};
