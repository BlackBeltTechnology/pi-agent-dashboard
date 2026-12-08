/**
 * Harness for the inbound drop-report suites: `MockWebSocket` (with `throwOnSend`), `flush`, `deferred`, `connect`
 * (open socket, `getSessionId` defaulting to "S_self") and `reports` (the `inbound_drop_report` frames sent). Shared
 * by `connection-inbound-drop-report.test.ts` and its budget sibling.
 *
 * See change: migrate-budget-assertions (M-ext-01).
 */
import { ConnectionManager, type ConnectionManagerOptions } from "../../connection.js";

export class MockWebSocket {
  public url: string;
  static instances: MockWebSocket[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sentMessages: string[] = [];
  /** Set to make `send` throw, simulating a socket that died mid-call. */
  throwOnSend = false;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }
  send(data: string) {
    if (this.throwOnSend) throw new Error("socket closed");
    this.sentMessages.push(data);
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  simulateOpen() {
    this.readyState = 1;
    this.onopen?.();
  }
  simulateMessage(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

export async function flush(times = 10): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

export function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

export function connect(opts: Partial<ConnectionManagerOptions> = {}) {
  const cm = new ConnectionManager({
    url: "ws://localhost:9999",
    WebSocketImpl: MockWebSocket as any,
    watchdogTimeout: 0,
    getSessionId: () => "S_self",
    ...opts,
  });
  cm.connect();
  const ws = MockWebSocket.instances[MockWebSocket.instances.length - 1]!;
  ws.simulateOpen();
  return { cm, ws };
}

export function reports(ws: MockWebSocket): any[] {
  return ws.sentMessages
    .map((m) => JSON.parse(m))
    .filter((m) => m.type === "inbound_drop_report");
}
