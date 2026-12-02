// @vitest-environment node
/**
 * Moved from the core server suite (same assertions, subagents-specific blocks only): these assert the REAL
 * subagents store / delivery / replay-carry policies, which core suites no longer register (they use the
 * fixture plugin). Core keeps the generic remainder. See change: externalize-flows-and-subagents (task 5.2).
 */
/**
 * Bounded critical-frame delivery for pending prompts — test-plan scenarios
 * E1–E6, X6, P1 for change: fix-pending-prompt-lost-on-replay.
 *
 * The pending-prompt replay runs in the replay-completion callback of
 * `sendEventBatches`, i.e. exactly when a full replay has most likely pushed
 * the socket past MAX_WS_BUFFER. These tests drive the REAL gateway over a
 * `DrainingFakeWs` whose `bufferedAmount` is pinned to the scenario value, so
 * the frame-class decision (transcript shed vs blocking exemption) is observed
 * on the wire and in the split drop counters.
 *
 * Saturation model: a delta subscribe with no new events replays exactly one
 * terminator `event_replay` frame (transcript) before the pending-prompt leg,
 * so every scenario runs a CONTROL subscribe first and asserts on the DELTA —
 * the prompt legs themselves must add zero transcript drops.
 *
 * See change: fix-pending-prompt-lost-on-replay (design D1/D2/D3).
 */

import { EventEmitter } from "node:events";
import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserGateway } from "../../../../server/src/pairing/browser-gateway.js";
import { createBrowserGateway, deferKeyOfEvent, frameClassOf } from "../../../../server/src/pairing/browser-gateway.js";
import { createMemoryEventStore } from "../../../../server/src/persistence/memory-event-store.js";
import { createPluginPolicyRegistry, resetPluginPolicyRegistry } from "../../../../server/src/plugin-policy-registry.js";
import { createMemorySessionManager } from "../../../../server/src/session/memory-session-manager.js";
import type { DrainingWs } from "../../../../server/src/__tests__/helpers/draining-ws.js";
import { createDrainingWs } from "../../../../server/src/__tests__/helpers/draining-ws.js";
import {
  buildLoadGatewayEx,
  flushAsync,
  makeStubPiGateway,
  makeUntruncatedEventStore,
  seedReplayEvents,
  seedSessions,
} from "../../../../server/src/__tests__/helpers/load-fixtures.js";
// Aliased: this file already owns a StateWs-typed `asWs` for its own fixtures.
import { attachCapturedWs, buildDebtGateway, asWs as debtAsWs, TEST_MAX_WS_BUFFER } from "../../../../server/src/__tests__/helpers/status-debt-fixtures.js";
import { createSubagentsPolicyRegistry } from "../../test-support/server-policy-slice.js";

const MAX_WS_BUFFER = 4 * 1024 * 1024; // gateway default
const MB = 1024 * 1024;

interface Rig {
  gateway: BrowserGateway;
  ws: DrainingWs;
  sessionId: string;
}

/**
 * A real gateway + one subscribed draining socket. The store holds a single
 * event (seq 1), so `subscribe { lastSeq: 1 }` is an empty delta: one
 * terminator frame, then the pending-prompt + notify replays.
 */
function setupRig(): Rig {
  const seed = seedSessions({ focusedCwd: "/repo/a", idleCwds: [] });
  const store = createMemoryEventStore(() => false);
  seedReplayEvents(store, seed.focusedSessionId, 1, 16);
  const { gateway } = buildLoadGatewayEx(seed.manager, { eventStore: store });
  const ws = createDrainingWs({ drainRateBytesPerMs: 1 });
  gateway.wss.emit("connection", ws, {});
  ws.drainFully(); // clear the on-connect bootstrap frames
  return { gateway, ws, sessionId: seed.focusedSessionId };
}

/** One saturated (or not) delta subscribe; the pending-prompt replay runs in its completion callback. */
async function subscribeAt(rig: Rig, bufferedAmount: number): Promise<number> {
  const sentBefore = rig.ws.sent.length;
  rig.ws.bufferedAmount = bufferedAmount;
  rig.ws.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", sessionId: rig.sessionId, lastSeq: 1 })));
  await flushAsync(20);
  return sentBefore;
}

function promptFrame(msg: Record<string, unknown>): Record<string, unknown> {
  return {
    type: "prompt_request",
    promptId: msg.promptId,
    prompt: { type: "select", question: `q-${msg.promptId}`, options: ["a", "b"] },
    ...msg,
  };
}

function trackPrompts(gateway: BrowserGateway, sessionId: string, ids: string[]): void {
  for (const id of ids) gateway.trackPromptRequest(sessionId, promptFrame({ promptId: id, sessionId }));
}

const promptsIn = (ws: DrainingWs, from: number) =>
  ws.sent.slice(from).filter((r) => r.type === "prompt_request");

// ─────────────────────────────────────────────────────────────────────────
// Per-socket pending-state map (D2) — E3–E9, E11, P2, P3.
// See change: fix-connect-snapshot-frame-loss.
//
// A state frame is NEVER shed: over threshold it defers into a per-socket
// pending map (latest-wins per delivery key, byte-accounted, FIFO by first
// insertion) flushed by send-completion, by a 250 ms interval, and ahead of
// any transcript send.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Fake ws for state-delivery scenarios: `send(data, cb)` records the frame and
 * the callback (invoked on demand), `bufferedAmount` is caller-owned,
 * `terminate()` models the ws library (readyState → CLOSED) and is counted.
 */
function makeStateWs(opts: { bufferedAmount?: number; readyState?: number } = {}) {
  const ws = new EventEmitter() as EventEmitter & {
    readyState: number;
    OPEN: number;
    bufferedAmount: number;
    frames: string[];
    callbacks: Array<(err?: Error | null) => void>;
    terminateCount: number;
    send: (data: string, cb?: (err?: Error | null) => void) => void;
    terminate: () => void;
  };
  ws.readyState = opts.readyState ?? 1;
  ws.OPEN = 1;
  ws.bufferedAmount = opts.bufferedAmount ?? 0;
  ws.frames = [];
  ws.callbacks = [];
  ws.terminateCount = 0;
  ws.send = (data, cb) => {
    ws.frames.push(data);
    if (cb) ws.callbacks.push(cb);
  };
  ws.terminate = () => {
    ws.terminateCount++;
    ws.readyState = 3; // ws library: terminate() closes synchronously
  };
  return ws;
}

type StateWs = ReturnType<typeof makeStateWs>;

/** The fake satisfies the gateway's `WebSocket` surface at runtime; bridge the type. */
const asWs = (w: StateWs) => w as unknown as import("ws").WebSocket;

/** Gateway with an explicit MAX_WS_BUFFER + one connected state ws. */
function stateRig(maxWsBufferBytes: number, wsOpts: { bufferedAmount?: number; readyState?: number } = {}) {
  const gateway = createBrowserGateway(
    createMemorySessionManager(),
    createMemoryEventStore(() => false),
    makeStubPiGateway(),
    undefined, undefined, undefined, undefined, undefined, undefined, undefined,
    maxWsBufferBytes,
  );
  const ws = makeStateWs(wsOpts);
  gateway.wss.emit("connection", ws, {});
  const base = ws.frames.length; // skip the connect bootstrap frame(s)
  return { gateway, ws, base };
}

/** `openspec_update` for `cwd` whose serialized frame is exactly `bytes` UTF-8 bytes. */
function openspecSized(cwd: string, bytes: number, tag = "v"): ServerToBrowserMessage {
  for (let pad = 0; pad < bytes; pad++) {
    const msg = { type: "openspec_update", cwd, data: { initialized: true, changes: [{ name: `${tag}${"x".repeat(pad)}` }] } };
    if (Buffer.byteLength(JSON.stringify(msg)) === bytes) return msg as ServerToBrowserMessage;
  }
  throw new Error(`cannot hit ${bytes} bytes`);
}

/**
 * `openspec_update` whose serialized frame is exactly `units` UTF-16 code
 * units AND `bytes` UTF-8 bytes (non-ASCII padding: "é" = 1 unit / 2 bytes).
 */
function openspecSizedUnitsBytes(cwd: string, units: number, bytes: number): ServerToBrowserMessage {
  const build = (multibyte: number, ascii: number) =>
    ({ type: "openspec_update", cwd, data: { initialized: true, changes: [{ name: "é".repeat(multibyte) + "x".repeat(ascii) }] } });
  let total = -1;
  for (let t = 0; t <= 4 * bytes; t++) {
    if (JSON.stringify(build(0, t)).length === units) {
      total = t;
      break;
    }
  }
  if (total < 0) throw new Error(`cannot hit ${units} units`);
  const asciiBytes = Buffer.byteLength(JSON.stringify(build(0, total)));
  const multibyte = bytes - asciiBytes;
  const msg = build(multibyte, total - multibyte);
  if (JSON.stringify(msg).length !== units || Buffer.byteLength(JSON.stringify(msg)) !== bytes) {
    throw new Error(`fit failed: units=${units} bytes=${bytes}`);
  }
  return msg as ServerToBrowserMessage;
}

const gitHead = (cwd: string): ServerToBrowserMessage =>
  ({ type: "git_head_update", cwd, branch: "develop" }) as ServerToBrowserMessage;

/** `git_head_update` for `cwd` whose serialized frame is exactly `bytes` UTF-8 bytes. */
function gitHeadSized(cwd: string, bytes: number): ServerToBrowserMessage {
  for (let pad = 0; pad < bytes; pad++) {
    const msg = { type: "git_head_update", cwd, branch: "b".repeat(pad) };
    if (Buffer.byteLength(JSON.stringify(msg)) === bytes) return msg as ServerToBrowserMessage;
  }
  throw new Error(`cannot hit ${bytes} bytes`);
}

// ── Owner delivery policy (move-subagents-to-plugin D10) ─────────────────────
// The defer key + bounded copy of an owned event type come from the owning
// plugin's registered delivery policy; core names no plugin event type.
// See change: move-subagents-to-plugin (test-plan #E35, #E36).

const evFrame = (sessionId: string, eventType: string, data: Record<string, unknown>, seq = 1) =>
  ({ type: "event", sessionId, seq, event: { eventType, timestamp: 1, data } }) as unknown as ServerToBrowserMessage;

describe("owner delivery policy keys (E35)", () => {
  it("keys a real end and a heal distinctly, none without a string id, none with the plugin absent", () => {
    const registry = createSubagentsPolicyRegistry();
    const realEnd = deferKeyOfEvent(evFrame("S", "subagent_completed", { id: "A" }), registry);
    const heal = deferKeyOfEvent(evFrame("S", "subagent_completed", { id: "A", healedBy: "session_ended" }), registry);
    expect(realEnd).toBeDefined();
    expect(heal).toBeDefined();
    expect(realEnd).not.toBe(heal);
    expect(realEnd).toContain("S");
    expect(realEnd).toContain("A");
    expect(deferKeyOfEvent(evFrame("S", "subagent_completed", {}), registry)).toBeUndefined();
    expect(deferKeyOfEvent(evFrame("S", "subagent_completed", { id: 42 }), registry)).toBeUndefined();
    // A non-owned type never gets a key from the subagents policy.
    expect(deferKeyOfEvent(evFrame("S", "tool_execution_end", { id: "A" }), registry)).toBeUndefined();
    // Plugin absent: no owner, no policy, no key — shed like any transcript frame.
    const absent = createPluginPolicyRegistry();
    expect(deferKeyOfEvent(evFrame("S", "subagent_completed", { id: "A" }), absent)).toBeUndefined();
  });
});
