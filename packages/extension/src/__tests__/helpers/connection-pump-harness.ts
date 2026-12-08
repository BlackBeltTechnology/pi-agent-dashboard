/**
 * Harness for the serialized inbound-pump suites: `MockWebSocket`, `flush`, `deferred`, and `connect` (a
 * ConnectionManager wired to the mock socket, already open). Shared by `connection-inbound-pump.test.ts` and its
 * budget sibling; harness glue originally copied from `connection.test.ts`.
 *
 * See change: migrate-budget-assertions (B-ext-03).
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

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }
  send(data: string) {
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
  simulateClose() {
    this.readyState = 3;
    this.onclose?.();
  }
  simulateMessage(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

/** Drain pending microtasks so the async pump can make progress. */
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

/** ConnectionManager wired to the mock socket, already open. */
export function connect(opts: Partial<ConnectionManagerOptions> = {}) {
  const cm = new ConnectionManager({
    url: "ws://localhost:9999",
    WebSocketImpl: MockWebSocket as any,
    watchdogTimeout: 0,
    ...opts,
  });
  cm.connect();
  const ws = MockWebSocket.instances[MockWebSocket.instances.length - 1];
  ws.simulateOpen();
  return { cm, ws };
}
