/**
 * Consolidated connection satellite tests (merged from 6 files).
 */
import { ConnectionManager, type DialPlan, type IdentityFailureReport } from "../connection.js";
import { type AutoStartDeps, autoStartServer } from "../server-auto-start.js";
import { connect, deferred, flush, MockWebSocket, reports } from "./helpers/connection-drop-report-harness.js";
import { mkdtempSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket as WsWebSocket, WebSocketServer } from "ws";

describe("connection-close-while-connecting", () => {
/**
 * Regression: tearing down a socket that is still CONNECTING must not crash pi.
 *
 * `ws` (the real library) emits an async 'error' event when `close()` is called
 * on a CONNECTING socket ("WebSocket was closed before the connection was
 * established"). `handleDisconnect` used to detach `onerror` before closing, so
 * that event had no listener and Node killed the whole pi process with exit 1.
 * Observed in the field: watchdog force-close fired on a reconnect dial that
 * was stuck in CONNECTING under host load.
 */

describe("ConnectionManager — teardown while CONNECTING", () => {
  let server: net.Server | null = null;
  const sockets: net.Socket[] = [];

  afterEach(async () => {
    for (const s of sockets) s.destroy();
    sockets.length = 0;
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
    server = null;
  });

  it("handleDisconnect on a CONNECTING real `ws` socket leaves an error listener attached", async () => {
    // Accepts TCP but never answers the HTTP upgrade → socket stays CONNECTING.
    server = net.createServer((s) => { sockets.push(s); });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", () => r()));
    const { port } = server.address() as net.AddressInfo;

    const created: WsWebSocket[] = [];
    class RecordingWs extends WsWebSocket {
      constructor(...args: ConstructorParameters<typeof WsWebSocket>) {
        super(...args);
        created.push(this);
      }
    }

    const cm = new ConnectionManager({ url: `ws://127.0.0.1:${port}`, WebSocketImpl: RecordingWs as any });
    cm.connect();
    await new Promise((r) => setTimeout(r, 50));
    const ws = created[0];
    expect(ws.readyState).toBe(WsWebSocket.CONNECTING);

    const escaped: unknown[] = [];
    const origEmit = ws.emit.bind(ws);
    ws.emit = ((event: string, ...rest: unknown[]) => {
      if (event === "error" && ws.listenerCount("error") === 0) escaped.push(rest[0]);
      return event === "error" && ws.listenerCount("error") === 0 ? false : origEmit(event, ...rest);
    }) as typeof ws.emit;

    (cm as any).handleDisconnect();
    await new Promise((r) => setTimeout(r, 50));

    expect(escaped).toEqual([]);
    cm.disconnect();
  });
});
});

describe("connection-dial-plan", () => {
/**
 * Per-dial plan, server verification before `open`, quarantine and the single
 * report slot (test-plan F1-F6).
 *
 * See change: loopback-credential-proof (tasks 5.1-5.7).
 */

type UpgradeRes = { headers: Record<string, string | string[] | undefined> };

class FakeWs {
  public url: string;
  public opts?: { headers?: Record<string, string>; createConnection?: () => unknown };
  static instances: FakeWs[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: string[] = [];
  terminated = false;
  private handlers = new Map<string, Array<(...a: unknown[]) => void>>();
  constructor(
    url: string,
    opts?: { headers?: Record<string, string>; createConnection?: () => unknown },
  ) {
    this.url = url;
    this.opts = opts;
    FakeWs.instances.push(this);
  }
  on(ev: string, fn: (...a: unknown[]) => void) {
    this.handlers.set(ev, [...(this.handlers.get(ev) ?? []), fn]);
  }
  emit(ev: string, ...a: unknown[]) {
    for (const fn of this.handlers.get(ev) ?? []) fn(...a);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.readyState = 3;
  }
  terminate() {
    this.terminated = true;
    this.readyState = 3;
  }
  /** Server answered the upgrade: fires `upgrade`, then `open` unless terminated. */
  respond(headers: UpgradeRes["headers"] = {}) {
    this.emit("upgrade", { headers });
    if (!this.terminated) {
      this.readyState = 1;
      this.onopen?.();
    }
  }
}

const verifyGood: DialPlan["verifyUpgrade"] = () => ({ ok: true });
const verifyBad: DialPlan["verifyUpgrade"] = () => ({ ok: false, cause: "server-proof-missing" });

beforeEach(() => {
  FakeWs.instances = [];
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function mk(over: Partial<ConstructorParameters<typeof ConnectionManager>[0]> = {}) {
  const reports: IdentityFailureReport[] = [];
  const cm = new ConnectionManager({
    url: "ws://127.0.0.1:9999",
    WebSocketImpl: FakeWs as never,
    watchdogTimeout: 0,
    getSessionId: () => "sess-1",
    onIdentityFailure: (r) => reports.push(r),
    ...over,
  });
  return { cm, reports };
}

const flush = async () => {
  await vi.advanceTimersByTimeAsync(0);
};

describe("F1 quarantine schedule", () => {
  it("5, 30, 60, 120, 240, 300, 300 s; a verified open resets to the normal backoff", async () => {
    let verify: DialPlan["verifyUpgrade"] = verifyBad;
    const { cm } = mk({ planDial: async () => ({ verifyUpgrade: (r) => verify!(r) }) });
    cm.connect();
    await flush();
    const delays: number[] = [];
    for (let i = 0; i < 7; i++) {
      const before = FakeWs.instances.length;
      FakeWs.instances[before - 1].respond();
      // The next dial must NOT happen before the quarantine delay…
      const expected = [5, 30, 60, 120, 240, 300, 300][i] * 1000;
      await vi.advanceTimersByTimeAsync(expected - 1);
      expect(FakeWs.instances.length).toBe(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(FakeWs.instances.length).toBe(before + 1);
      delays.push(expected / 1000);
    }
    expect(delays).toEqual([5, 30, 60, 120, 240, 300, 300]);

    // verified open → quarantine lifts
    verify = verifyGood;
    FakeWs.instances.at(-1)!.respond();
    expect(cm.isConnected).toBe(true);
    // transient drop uses the NORMAL backoff (1 s initial), not quarantine
    const n = FakeWs.instances.length;
    FakeWs.instances.at(-1)!.close();
    FakeWs.instances.at(-1)!.onclose?.();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(FakeWs.instances.length).toBe(n + 1);
  });
});

describe("F2 no frame before verification", () => {
  it("writes 0 frames on a failed dial and all buffered frames, in order, on the verified one", async () => {
    let verify: DialPlan["verifyUpgrade"] = verifyBad;
    const { cm } = mk({ planDial: async () => ({ verifyUpgrade: (r) => verify!(r) }) });
    cm.send({ type: "session_register", sessionId: "sess-1" });
    for (let i = 0; i < 3; i++) cm.send({ type: "event_forward", n: i });
    cm.connect();
    await flush();
    FakeWs.instances[0].respond();
    expect(FakeWs.instances[0].sent).toHaveLength(0);
    verify = verifyGood;
    await vi.advanceTimersByTimeAsync(5_000);
    FakeWs.instances[1].respond();
    const types = FakeWs.instances[1].sent.map((s) => JSON.parse(s));
    // The earlier failure is reported only AFTER the buffered frames, over the verified socket.
    expect(types.map((t) => t.type)).toEqual([
      "session_register",
      "event_forward",
      "event_forward",
      "event_forward",
      "bridge_diagnostic",
    ]);
    expect(types.slice(1, 4).map((t) => t.n)).toEqual([0, 1, 2]);
  });
});

describe("F4 the report slot follows the endpoint, not the connection", () => {
  it("keeps the newest 20, sends none elsewhere, sends them on a verified open at the marked endpoint", async () => {
    const marked = "ws://127.0.0.1:9999";
    const other = "ws://127.0.0.1:8888";
    const verifyFor: Record<string, DialPlan["verifyUpgrade"]> = { [marked]: verifyBad };
    const planDial = async (base: string): Promise<DialPlan> => ({ verifyUpgrade: verifyFor[base] });
    const diagnostics: unknown[] = [];
    const { cm, reports } = mk({ planDial, credentialsFor: () => ({ planDial }) });
    cm.connect();
    await flush();
    for (let i = 0; i < 25; i++) {
      FakeWs.instances.at(-1)!.respond();
      await vi.advanceTimersByTimeAsync(300_000);
    }
    expect(reports).toHaveLength(25);

    // A re-target to ANOTHER endpoint that opens: nothing is flushed there.
    const moved = await cm.retargetTo(other, { trigger: "test" });
    expect(moved).toBe(true);
    await flush();
    const atOther = FakeWs.instances.at(-1)!;
    expect(atOther.url).toBe(other);
    atOther.respond();
    for (const m of atOther.sent.map((x) => JSON.parse(x))) diagnostics.push(m);
    expect(diagnostics.filter((m) => (m as { type: string }).type === "bridge_diagnostic")).toHaveLength(0);

    // Back at the marked endpoint with a verifying server: the newest 20 arrive, once.
    verifyFor[marked] = verifyGood;
    atOther.close();
    atOther.onclose?.();
    await cm.retargetTo(marked, { trigger: "test" });
    await vi.advanceTimersByTimeAsync(300_000);
    const atMarked = FakeWs.instances.at(-1)!;
    expect(atMarked.url).toBe(marked);
    atMarked.respond();
    const sent = atMarked.sent.map((x) => JSON.parse(x)).filter((m) => m.type === "bridge_diagnostic");
    expect(sent).toHaveLength(20);
    expect(sent.every((m) => m.event === "server_proof_failed" && m.sessionId === "sess-1")).toBe(true);
    // the slot is now empty: a further reconnect sends none
    atMarked.close();
    atMarked.onclose?.();
    await vi.advanceTimersByTimeAsync(5_000);
    const again = FakeWs.instances.at(-1)!;
    again.respond();
    expect(again.sent.filter((x) => JSON.parse(x).type === "bridge_diagnostic")).toHaveLength(0);
  });
});

describe("an identity report never travels over another endpoint's verified open", () => {
  it("a failure recorded at A is not flushed after a verified open at B", async () => {
    const A = "ws://127.0.0.1:9999";
    const B = "ws://127.0.0.1:8888";
    const verifyFor: Record<string, DialPlan["verifyUpgrade"]> = { [A]: verifyBad, [B]: verifyGood };
    const planDial = async (base: string): Promise<DialPlan> => ({ verifyUpgrade: verifyFor[base] });
    const { cm, reports } = mk({ planDial, credentialsFor: () => ({ planDial }) });
    cm.connect();
    await flush();
    FakeWs.instances.at(-1)!.respond(); // identity failure at A
    expect(reports).toHaveLength(1);
    await cm.retargetTo(B, { trigger: "test" });
    await vi.advanceTimersByTimeAsync(300_000);
    const atB = FakeWs.instances.at(-1)!;
    expect(atB.url).toBe(B);
    atB.respond(); // verified open at B
    expect(atB.sent.filter((s) => JSON.parse(s).type === "bridge_diagnostic")).toHaveLength(0);
  });
});

describe("a marked dial that opens without ever emitting upgrade is refused", () => {
  it("never flushes buffered frames to an unverified peer", async () => {
    const { cm, reports } = mk({ planDial: async () => ({ verifyUpgrade: verifyGood }) });
    cm.send({ type: "session_register", sessionId: "sess-1" });
    cm.connect();
    await flush();
    const ws = FakeWs.instances[0];
    ws.readyState = 1;
    ws.onopen?.(); // `open` with no preceding `upgrade`
    expect(ws.sent).toHaveLength(0);
    expect(reports.map((r) => r.cause)).toEqual(["server-proof-missing"]);
    expect(cm.isConnected).toBe(false);
  });
});

describe("F5 pre-connect failure is transient", () => {
  it("a connector rejection uses the normal backoff, with no identity report", async () => {
    const { cm, reports } = mk({
      planDial: async () => {
        throw new Error("connect ECONNREFUSED");
      },
    });
    cm.connect();
    await flush();
    expect(FakeWs.instances).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(reports).toHaveLength(0);
    // retried on the NORMAL (1 s, then 2 s) backoff — well under the 5 s quarantine floor
    await vi.advanceTimersByTimeAsync(2_000);
    expect(reports).toHaveLength(0);
  });
});

describe("F6 per-dial plan", () => {
  it("is invoked on every attempt with the base endpoint (distinct nonces; re-target uses the new URL)", async () => {
    const calls: string[] = [];
    let n = 0;
    const { cm } = mk({
      planDial: async (base) => {
        calls.push(base);
        return { headers: { "X-Pi-Local-Proof": `nonce-${n++}` } };
      },
      credentialsFor: () => ({
        planDial: async (base) => {
          calls.push(base);
          return { headers: { "X-Pi-Local-Proof": `nonce-${n++}` } };
        },
      }),
    });
    cm.connect();
    await flush();
    FakeWs.instances[0].respond();
    FakeWs.instances[0].close();
    FakeWs.instances[0].onclose?.();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(FakeWs.instances).toHaveLength(2);
    const proofs = FakeWs.instances.map((w) => w.opts?.headers?.["X-Pi-Local-Proof"]);
    expect(new Set(proofs).size).toBe(2);
    expect(calls.every((c) => c === "ws://127.0.0.1:9999")).toBe(true);
  });
});

describe("a superseded dial never opens an orphaned, unverified socket", () => {
  it("a re-target while planDial is pending discards the old plan and disposes it", async () => {
    const marked = "ws://127.0.0.1:9999";
    const other = "ws://127.0.0.1:8888";
    const released: Array<() => void> = [];
    const disposed: string[] = [];
    const planDial = (base: string): Promise<DialPlan> =>
      new Promise((resolve) => {
        released.push(() => resolve({ verifyUpgrade: verifyGood, dispose: () => disposed.push(base) }));
      });
    const { cm } = mk({ planDial, credentialsFor: () => ({ planDial }) });
    cm.connect(); // dial #1 (marked) waits on its plan
    await flush();
    expect(await cm.retargetTo(other, { trigger: "test" })).toBe(true); // dial #2
    await flush();
    released[0](); // the OLD plan finally resolves
    await flush();
    expect(FakeWs.instances).toHaveLength(0); // ...and opened nothing
    expect(disposed).toEqual([marked]);
    released[1]();
    await flush();
    expect(FakeWs.instances.map((w) => w.url)).toEqual([other]);
  });

  it("disconnect() during planDial opens nothing", async () => {
    let release: () => void = () => {};
    const disposed: boolean[] = [];
    const { cm } = mk({
      planDial: () =>
        new Promise((resolve) => {
          release = () => resolve({ dispose: () => disposed.push(true) });
        }),
    });
    cm.connect();
    await flush();
    cm.disconnect();
    release();
    await flush();
    expect(FakeWs.instances).toHaveLength(0);
    expect(disposed).toEqual([true]);
  });
});

describe("fail closed", () => {
  it("a WebSocket without an upgrade event cannot verify → identity failure, no open", async () => {
    class NoEvents extends FakeWs {
      // biome-ignore lint/suspicious/noExplicitAny: simulate an impl without `on`
      on = undefined as any;
    }
    const { cm, reports } = mk({
      WebSocketImpl: NoEvents as never,
      planDial: async () => ({ verifyUpgrade: verifyGood }),
    });
    cm.connect();
    await flush();
    expect(cm.isConnected).toBe(false);
    expect(reports.map((r) => r.cause)).toEqual(["server-proof-missing"]);
  });
});

// ── F3: a REAL ws server that talks before proving anything ───────────────
describe("F3 nothing dispatched from an unverified peer", () => {
  let server: http.Server;
  let wss: WebSocketServer;
  afterEach(async () => {
    vi.useRealTimers();
    wss?.close();
    await new Promise<void>((r) => server?.close(() => r()));
  });

  it("onMessage is never called, onopen never fires, and the socket is terminated", async () => {
    vi.useRealTimers();
    server = http.createServer();
    wss = new WebSocketServer({ server });
    wss.on("connection", (ws) => ws.send(JSON.stringify({ type: "session_ack" })));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const port = (server.address() as AddressInfo).port;

    const onMessage = vi.fn();
    const onOpen = vi.fn();
    const reports: IdentityFailureReport[] = [];
    const { ConnectionManager: CM } = await import("../connection.js");
    const cm = new CM({
      url: `ws://127.0.0.1:${port}`,
      watchdogTimeout: 0,
      onMessage,
      onOpen,
      onIdentityFailure: (r) => reports.push(r),
      planDial: async () => ({ verifyUpgrade: verifyBad }),
    });
    cm.connect();
    await new Promise((r) => setTimeout(r, 400));
    cm.disconnect();
    expect(onMessage).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
    expect(reports).toHaveLength(1);
    expect(cm.isConnected).toBe(false);
  });
});
});

describe("connection-inbound-drop-report", () => {
/**
 * Bridge-side reporting of inbound messages the bridge threw away.
 *
 * The drop sites' only prior record was a `console.error` written to
 * `/dev/null` whenever `keeperLog.capturePiOutput` is false (the default).
 *
 * Harness glue copied from `connection-inbound-pump.test.ts`.
 * See change: fix-spawn-correlation-ttl-coupling (test-plan E33, X5, X6, D6).
 */

describe("inbound drop reporting", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reports an overflow drop, routed by the bridge's OWN session id", async () => {
    const gate = deferred();
    const { cm, ws } = connect({
      maxInboundQueue: 1,
      onMessage: async (data: any) => {
        if (data.type === "park") await gate.promise;
      },
    });
    ws.simulateMessage({ type: "park" });
    await flush();
    ws.simulateMessage({ type: "send_prompt", id: "q0" });
    ws.simulateMessage({ type: "send_prompt", id: "over" });

    const sent = reports(ws);
    expect(sent).toHaveLength(1);
    expect(sent[0].sessionId).toBe("S_self");
    expect(sent[0].dropClass).toBe("queue_overflow");
    expect(sent[0].messageType).toBe("send_prompt");
    gate.resolve();
    await flush(30);
    cm.disconnect();
  });

  // E33 — 100 drops in one window yield at most 10 reports, and the suppression
  // count rides the next report the bound permits.
  it("bounds reports at 10 per session per 60s window and conveys suppression", async () => {
    const gate = deferred();
    const { cm, ws } = connect({
      maxInboundQueue: 1,
      onMessage: async (data: any) => {
        if (data.type === "park") await gate.promise;
      },
    });
    ws.simulateMessage({ type: "park" });
    await flush();
    ws.simulateMessage({ type: "send_prompt", id: "q0" });
    for (let i = 0; i < 100; i++) ws.simulateMessage({ type: "send_prompt", id: `over${i}` });

    expect(reports(ws)).toHaveLength(10);
    expect(reports(ws).every((r) => r.suppressed === undefined)).toBe(true);

    // Next window: the first report carries what the bound elided.
    vi.advanceTimersByTime(60_001);
    ws.simulateMessage({ type: "send_prompt", id: "after" });
    const after = reports(ws);
    expect(after).toHaveLength(11);
    expect(after[10].suppressed).toBe(90);

    gate.resolve();
    await flush(30);
    cm.disconnect();
  });

  // X5 — socket down at drop time: nothing sent, nothing queued for reconnect.
  it("sends nothing and buffers nothing when the socket is down", () => {
    const { cm, ws } = connect();
    ws.readyState = 3;
    cm.reportInboundDrop({ dropClass: "session_mismatch", droppedSessionId: "S_other" });
    expect(reports(ws)).toHaveLength(0);

    // Reconnecting must not flush a report that describes a past moment.
    const ws2 = MockWebSocket.instances[MockWebSocket.instances.length - 1]!;
    ws2.readyState = 1;
    ws2.simulateOpen();
    expect(reports(ws2)).toHaveLength(0);
    cm.disconnect();
  });

  // X6 — the socket closes between the liveness check and the send.
  it("does not buffer a report whose send throws mid-call", () => {
    const { cm, ws } = connect();
    ws.throwOnSend = true;
    expect(() =>
      cm.reportInboundDrop({ dropClass: "session_mismatch", droppedSessionId: "S_other" }),
    ).not.toThrow();
    ws.throwOnSend = false;
    // Nothing was retained to be flushed later.
    cm.send({ type: "heartbeat" });
    expect(reports(ws)).toHaveLength(0);
    cm.disconnect();
  });

  it("skips reporting before the bridge knows its own session id", () => {
    const { cm, ws } = connect({ getSessionId: () => undefined });
    cm.reportInboundDrop({ dropClass: "session_mismatch", droppedSessionId: "S_other" });
    expect(reports(ws)).toHaveLength(0);
    cm.disconnect();
  });

  // A ConnectionManager outlives a `new`/`fork`/`resume` session change, so the
  // rate-limit state must not carry across: the previous session's exhausted
  // budget would suppress the NEW session's reports, and its `suppressed` count
  // would ride a report naming a different session.
  it("resets the report budget when the routing session changes", () => {
    let sessionId = "S_first";
    const { cm, ws } = connect({ getSessionId: () => sessionId });

    for (let i = 0; i < 20; i++) {
      cm.reportInboundDrop({ dropClass: "session_mismatch", droppedSessionId: "x" });
    }
    expect(reports(ws)).toHaveLength(10);

    sessionId = "S_second";
    cm.reportInboundDrop({ dropClass: "session_mismatch", droppedSessionId: "y" });

    const after = reports(ws);
    expect(after).toHaveLength(11);
    expect(after[10].sessionId).toBe("S_second");
    // The first session's suppressed count must NOT ride the new session.
    expect(after[10].suppressed).toBeUndefined();
    cm.disconnect();
  });

  it("carries the dropped session id as payload, never as the routing field", () => {
    const { cm, ws } = connect();
    cm.reportInboundDrop({
      dropClass: "session_mismatch",
      messageType: "send_prompt",
      droppedSessionId: "S_other",
    });
    const [report] = reports(ws);
    expect(report.sessionId).toBe("S_self");
    expect(report.droppedSessionId).toBe("S_other");
    cm.disconnect();
  });
});
});

describe("connection-outbound-filter", () => {
/**
 * `outboundFilter`: rewritten frames are what gets serialized AND buffered, so
 * no plaintext value sits in the send buffer; a throwing filter fails closed for
 * forwarded events and open for everything else.
 * See change: add-credential-vault (D5.3).
 */

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: string[] = [];
  url: string;
  constructor(url: string) { this.url = url; MockWebSocket.instances.push(this); }
  send(d: string) { this.sent.push(d); }
  close() { this.readyState = 3; this.onclose?.(); }
  open() { this.readyState = 1; this.onopen?.(); }
}

const mk = (outboundFilter: (m: unknown) => unknown[]) => {
  const cm = new ConnectionManager({ url: "ws://localhost:9999", WebSocketImpl: MockWebSocket as never, outboundFilter });
  cm.connect();
  return { cm, ws: MockWebSocket.instances.at(-1) as MockWebSocket };
};
const ev = { type: "event_forward", sessionId: "s", event: { eventType: "x", timestamp: 1, data: { t: "SECRET" } } };

beforeEach(() => { MockWebSocket.instances = []; vi.useFakeTimers(); });

describe("outboundFilter", () => {
  it("sends the filtered frames in order, and buffers the filtered form while disconnected", () => {
    const { cm, ws } = mk((m) => [{ ...(m as object), t: 1 }, { type: "extra" }]);
    cm.send(ev); // not open yet: buffered after filtering
    ws.open();
    const wire = ws.sent.map((s) => JSON.parse(s).type);
    expect(wire).toContain("extra");
    cm.send({ type: "ping" });
    expect(ws.sent.slice(-2).map((s) => JSON.parse(s).type)).toEqual(["ping", "extra"]);
  });

  it("sendIfOpen applies the filter too", () => {
    const { cm, ws } = mk((m) => [m, { type: "tail" }]);
    ws.open();
    expect(cm.sendIfOpen({ type: "a" })).toBe(true);
    expect(ws.sent.slice(-2).map((s) => JSON.parse(s).type)).toEqual(["a", "tail"]);
  });

  it("fails closed for a forwarded event and open for anything else when the filter throws", () => {
    const { cm, ws } = mk(() => { throw new Error("boom"); });
    ws.open();
    const before = ws.sent.length;
    cm.send(ev);
    expect(ws.sent.length).toBe(before);
    cm.send({ type: "session_heartbeat" });
    expect(JSON.parse(ws.sent.at(-1) as string).type).toBe("session_heartbeat");
  });
});
});

describe("connection-register-rejected", () => {
/**
 * A contention refusal is terminal on the bridge side.
 *
 * test-plan #X8: the bridge receives `register_rejected` for `S`, its reconnect
 * logic runs, and there is NO reconnect + re-register for `S`; the reason is
 * surfaced rather than swallowed.
 *
 * Without this the refused duplicate loops forever on exponential backoff while
 * its pi keeps writing into the incumbent's transcript.
 *
 * See change: fix-duplicate-bridge-registration (D2).
 */


class MockWebSocket {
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

  simulateMessage(data: string) {
    this.onmessage?.({ data });
  }
}

describe("terminal registration refusal (X8)", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  function connected(opts: Record<string, unknown> = {}) {
    const cm = new ConnectionManager({
      url: "ws://localhost:9999",
      WebSocketImpl: MockWebSocket as any,
      ...opts,
    });
    cm.connect();
    MockWebSocket.instances[0].simulateOpen();
    return cm;
  }

  it("does not reconnect after a register_rejected frame", () => {
    const cm = connected();
    expect(MockWebSocket.instances).toHaveLength(1);

    MockWebSocket.instances[0].simulateMessage(
      JSON.stringify({
        type: "register_rejected",
        sessionId: "S",
        reason: "another live bridge already serves this session id",
      }),
    );
    // The server closes right behind the frame.
    MockWebSocket.instances[0].simulateClose();

    // Drive well past any backoff the reconnect loop could have scheduled.
    vi.advanceTimersByTime(120_000);

    expect(MockWebSocket.instances).toHaveLength(1);
    cm.disconnect();
  });

  it("surfaces the session id and reason instead of failing silently", () => {
    const seen: Array<{ sessionId: string; reason: string }> = [];
    const cm = connected({
      onRegisterRejected: (sessionId: string, reason: string) => seen.push({ sessionId, reason }),
    });

    MockWebSocket.instances[0].simulateMessage(
      JSON.stringify({ type: "register_rejected", sessionId: "S", reason: "duplicate" }),
    );

    expect(seen).toEqual([{ sessionId: "S", reason: "duplicate" }]);
    cm.disconnect();
  });

  it("does not route the rejection through the ordinary message handler", () => {
    const messages: unknown[] = [];
    const cm = connected({ onMessage: (d: unknown) => messages.push(d) });

    MockWebSocket.instances[0].simulateMessage(
      JSON.stringify({ type: "register_rejected", sessionId: "S", reason: "duplicate" }),
    );
    vi.advanceTimersByTime(1000);

    expect(messages).toEqual([]);
    cm.disconnect();
  });

  it("an ordinary close still reconnects (the refusal is what is terminal)", () => {
    const cm = connected();
    MockWebSocket.instances[0].simulateClose();
    vi.advanceTimersByTime(120_000);

    expect(MockWebSocket.instances.length).toBeGreaterThan(1);
    cm.disconnect();
  });
});

/**
 * An origin-refused id change on a socket that already owns a session is answered with the detail-free,
 * NON-terminal `provisional_rejected` (not `register_rejected`, which tears the connection down). The bridge
 * must keep the connection and its session. See change: harden-bridge-session-claim (D1, task 1.5).
 */
describe("a provisional_rejected outside a move is not terminal", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("keeps the connection, does not reconnect and does not surface a rejection", () => {
    const rejected: unknown[] = [];
    const cm = new ConnectionManager({
      url: "ws://localhost:9999",
      WebSocketImpl: MockWebSocket as any,
      onRegisterRejected: (...a: unknown[]) => rejected.push(a),
    });
    cm.connect();
    MockWebSocket.instances[0].simulateOpen();

    MockWebSocket.instances[0].simulateMessage(JSON.stringify({ type: "provisional_rejected" }));
    vi.advanceTimersByTime(2_000);

    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0].readyState).toBe(1);
    expect(rejected).toEqual([]);
    cm.disconnect();
  });
});

describe("origin refusal is terminal and surfaced (BE20)", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("does not reconnect and hands the reason to the hook", () => {
    const seen: Array<{ sessionId: string; reason: string }> = [];
    const cm = new ConnectionManager({
      url: "ws://localhost:9999",
      WebSocketImpl: MockWebSocket as any,
      onRegisterRejected: (sessionId: string, reason: string) => seen.push({ sessionId, reason }),
    });
    cm.connect();
    MockWebSocket.instances[0].simulateOpen();
    const reason = "session id belongs to another origin; archive or remove the session record to re-register it from here";
    MockWebSocket.instances[0].simulateMessage(JSON.stringify({ type: "register_rejected", sessionId: "S", reason }));
    MockWebSocket.instances[0].simulateClose();
    vi.advanceTimersByTime(120_000);
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(seen).toEqual([{ sessionId: "S", reason }]);
    cm.disconnect();
  });
});
});

describe("connection-suppress-auto-start", () => {
/**
 * Tests for the auto-start suppression window driven by `server_restarting`.
 * See change: fix-restart-bridge-auto-start-race.
 */

describe("ConnectionManager.pauseAutoStart", () => {
  let cm: ConnectionManager;

  beforeEach(() => {
    cm = new ConnectionManager({
      url: "ws://localhost:9999",
      WebSocketImpl: class FakeWS { constructor() { /* never connects */ } onopen?: any; onmessage?: any; onclose?: any; onerror?: any; close() { /* no-op */ } },
      watchdogTimeout: 0,
    });
  });

  it("returns false when no pause has been issued", () => {
    expect(cm.shouldSuppressAutoStart()).toBe(false);
  });

  it("returns true within the requested window", () => {
    cm.pauseAutoStart(5000);
    expect(cm.shouldSuppressAutoStart()).toBe(true);
  });

  it("returns false after the window expires", async () => {
    vi.useFakeTimers();
    cm.pauseAutoStart(100);
    expect(cm.shouldSuppressAutoStart()).toBe(true);
    vi.advanceTimersByTime(150);
    expect(cm.shouldSuppressAutoStart()).toBe(false);
    vi.useRealTimers();
  });

  it("ignores non-positive durations", () => {
    cm.pauseAutoStart(0);
    expect(cm.shouldSuppressAutoStart()).toBe(false);
    cm.pauseAutoStart(-1000);
    expect(cm.shouldSuppressAutoStart()).toBe(false);
  });

  it("only extends the window — overlapping pauses don't shrink it", () => {
    vi.useFakeTimers();
    cm.pauseAutoStart(10_000);
    cm.pauseAutoStart(100); // shorter — must not shrink
    vi.advanceTimersByTime(500);
    expect(cm.shouldSuppressAutoStart()).toBe(true);
    vi.useRealTimers();
  });
});

describe("autoStartServer respects shouldSuppressAutoStart", () => {
  function makeDeps(overrides: Partial<AutoStartDeps> = {}): AutoStartDeps {
    return {
      discoverDashboard: vi.fn().mockResolvedValue([]),
      isDashboardRunning: vi.fn().mockResolvedValue({ running: false }),
      launchServer: vi.fn().mockResolvedValue({ success: true, message: "ok" }),
      resolveServerNode: async () => ({ resolved: true, nodeBinary: "/fake/node26/bin/node", version: "v26.0.0", step: "path", range: ">=26.0.0 <27", trail: [] }),
      notify: vi.fn(),
      resolveCliPath: () => join(tmpdir(), "host-install", "packages", "server", "src", "cli.ts"),
      // Isolate the single-flight lock from the shared `~/.pi/dashboard`
      // path so parallel vitest workers cannot contend on one real lockfile.
      // See change: fix-worktree-server-autostart-leak.
      lockDir: mkdtempSync(join(tmpdir(), "auto-start-lock-")),
      lossPollIntervalMs: 5,
      ...overrides,
    };
  }

  const baseConfig = { piPort: 9999, port: 8000, autoStart: true };

  it("skips launchServer while suppression is active", async () => {
    const deps = makeDeps({ shouldSuppressAutoStart: () => true });
    const result = await autoStartServer(baseConfig, deps);
    expect(deps.launchServer).not.toHaveBeenCalled();
    expect(result.server).toBeUndefined();
  });

  it("still runs discovery + health check when suppressed", async () => {
    const deps = makeDeps({
      shouldSuppressAutoStart: () => true,
      isDashboardRunning: vi.fn().mockResolvedValue({ running: true }),
    });
    const result = await autoStartServer(baseConfig, deps);
    // Health check found the orchestrator-spawned server — return it.
    expect(result.server).toEqual({ host: "localhost", port: 8000, piPort: 9999 });
    expect(deps.launchServer).not.toHaveBeenCalled();
  });

  it("calls launchServer normally when not suppressed", async () => {
    const deps = makeDeps({ shouldSuppressAutoStart: () => false });
    await autoStartServer(baseConfig, deps);
    expect(deps.launchServer).toHaveBeenCalledTimes(1);
  });

  it("calls launchServer when no predicate is provided (back-compat)", async () => {
    const deps = makeDeps(); // no shouldSuppressAutoStart
    await autoStartServer(baseConfig, deps);
    expect(deps.launchServer).toHaveBeenCalledTimes(1);
  });
});
});
