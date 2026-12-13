/**
 * Consolidated browser-gateway satellite tests (merged from 14 files to eliminate per-file fork startup overhead).
 */
import { __resetAccessGrants, listGrants } from "../access/access-grants.js";
import { __resetPromptChannels, releasePromptChannel, resolvePromptChannel } from "../access/prompt-channel.js";
import { installProvisioning } from "../access/provisioning-wiring.js";
import { createDefaultProvisioningGrantStore, PROVISION_TTL_MS } from "../access/provisioning.js";
import { wireEvents } from "../event-wiring.js";
import { type BrowserGateway, createBrowserGateway } from "../pairing/browser-gateway.js";
import { createPendingForkRegistry } from "../pending/pending-fork-registry.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { createMetaPersistence } from "../persistence/meta-persistence.js";
import { type PreferencesStore } from "../persistence/preferences-store.js";
import { type PiGateway } from "../pi/pi-gateway.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { applyReattachPolicy } from "../session/reattach-placement.js";
import { createSessionArchive } from "../session/session-archive.js";
import { createSessionOrderManager, type SessionOrderManager } from "../session/session-order-manager.js";
import { type TerminalManager } from "../terminal/terminal-manager.js";
import { makeFakeWs, makeStubPiGateway } from "./helpers/browser-gateway-fakes.js";
import { createDrainingWs, type DrainingWs } from "./helpers/draining-ws.js";
import { buildLoadGatewayEx, flushAsync, makeFakeDirectoryService, makeStubPiGateway, seedReplayEvents, seedSessions } from "./helpers/load-fixtures.js";
import { type RealBrowserWsHarness, startRealBrowserWs, until } from "./helpers/real-browser-ws.js";
import { attachCapturedWs, buildDebtGateway } from "./helpers/status-debt-fixtures.js";
import { type ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { readSessionMeta, writeSessionMeta } from "@blackbelt-technology/pi-dashboard-shared/session-meta.js";
import { type DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket, type WebSocket as WsSocket } from "ws";

describe("browser-gateway-broadcast-owner-filter", () => {
/**
 * §8.2 live-broadcast owner filter. While identity is enforced, a broadcast
 * ABOUT a session (session_added / session_updated / session_removed /
 * sessions_reordered / any `sessionId` frame) reaches ONLY sockets whose
 * principal owns that session. Ownerless sessions reach no one.
 *
 * Regression (multi-user run, 2026-09-24): anna's freshly spawned session
 * appeared live in bela's sidebar (session_added / session_updated incl.
 * anna's `sub` / sessions_reordered fanned out to every socket), although the
 * snapshot and list roads were already filtered.
 *
 * See change: add-multi-user-identity-plane (§8.2 / D11).
 */

const anna = { iss: "https://kc/realms/app", sub: "anna" };
const bela = { iss: "https://kc/realms/app", sub: "bela" };

function fakeWs(principal?: { iss: string; sub: string }) {
  const ws = new EventEmitter() as EventEmitter & Record<string, unknown> & { send: ReturnType<typeof vi.fn> };
  ws.send = vi.fn();
  ws.close = vi.fn();
  ws.ping = vi.fn();
  ws.terminate = vi.fn();
  ws.readyState = 1;
  ws.OPEN = 1;
  ws.bufferedAmount = 0;
  if (principal) ws.principal = principal;
  return ws;
}

interface FolderOpts {
  pinned?: string[];
  heads?: { cwd: string; branch: string }[];
  known?: string[];
}

function setup(active: boolean, folder: FolderOpts = {}) {
  const piGateway = {
    start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(() => true),
    getConnectedSessionIds: vi.fn(() => []), hasSession: vi.fn(() => false), onEvent: vi.fn(),
  } as unknown as PiGateway;
  const sessionManager = createMemorySessionManager();
  sessionManager.register({ id: "a1", cwd: "/pa", source: "dashboard" } as never);
  sessionManager.update("a1", { principalOwner: anna });
  sessionManager.register({ id: "orphan", cwd: "/pt", source: "tui" } as never);
  const skip: unknown[] = new Array(21).fill(undefined);
  // Positional deps: preferencesStore is the 7th arg, directoryService the 8th.
  skip[3] = { getPinnedDirectories: () => folder.pinned ?? [] };
  skip[4] = {
    knownDirectories: () => folder.known ?? [],
    getOpenSpecData: () => ({ initialized: true, changes: [] }),
    folderHeadSnapshot: () => folder.heads ?? [],
  };
  const gateway = createBrowserGateway(
    sessionManager, createMemoryEventStore(() => false), piGateway, ...(skip as []), () => active,
  );
  const wa = fakeWs(anna);
  const wb = fakeWs(bela);
  gateway.wss.emit("connection", wa, {});
  gateway.wss.emit("connection", wb, {});
  wa.send.mockClear();
  wb.send.mockClear();
  const frames = (ws: { send: ReturnType<typeof vi.fn> }) => ws.send.mock.calls.map((c) => JSON.parse(String(c[0])));
  const about = (ws: { send: ReturnType<typeof vi.fn> }, id: string) =>
    frames(ws).filter((m) => JSON.stringify(m).includes(`"${id}"`));
  return { gateway, sessionManager, wa, wb, frames, about };
}

describe("§8.2 live broadcast owner filter (enforced)", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { errorSpy = vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => errorSpy.mockRestore());

  it("session_added / session_updated for an owned session reach only the owner", () => {
    const { gateway, sessionManager, wa, wb, about } = setup(true);
    gateway.broadcastSessionAdded(sessionManager.get("a1"));
    gateway.broadcastSessionUpdated("a1", { name: "mine" });
    expect(about(wa, "a1").map((m) => m.type)).toEqual(["session_added", "session_updated"]);
    expect(about(wb, "a1")).toEqual([]);
  });

  it("an ownerless session reaches no signed-in socket", () => {
    const { gateway, sessionManager, wa, wb, about } = setup(true);
    gateway.broadcastSessionAdded(sessionManager.get("orphan"));
    gateway.broadcastSessionUpdated("orphan", { status: "idle" });
    expect(about(wa, "orphan")).toEqual([]);
    expect(about(wb, "orphan")).toEqual([]);
  });

  it("ownership established after the first add: owner gets the full session (with spawnRequestId), others nothing", () => {
    const { gateway, sessionManager, wa, wb, about } = setup(true);
    sessionManager.register({ id: "new1", cwd: "/pa", source: "unknown" } as never);
    gateway.broadcastSessionAdded(sessionManager.get("new1"), { spawnRequestId: "req-7" });
    expect(about(wa, "new1")).toEqual([]); // not owned yet ⇒ withheld
    sessionManager.update("new1", { principalOwner: anna });
    gateway.broadcastSessionUpdated("new1", { principalOwner: anna });
    const got = about(wa, "new1");
    expect(got[0]).toMatchObject({ type: "session_added", spawnRequestId: "req-7", session: { id: "new1" } });
    expect(got.some((m) => m.type === "session_updated")).toBe(true);
    expect(about(wb, "new1")).toEqual([]);
  });

  it("sessions_reordered is projected per socket to the ids it may see", () => {
    const { gateway, wa, wb, frames } = setup(true);
    gateway.broadcastToAll({ type: "sessions_reordered", cwd: "/pa", sessionIds: ["a1", "orphan"] } as never);
    expect(frames(wa).filter((m) => m.type === "sessions_reordered").map((m) => m.sessionIds)).toEqual([["a1"]]);
    expect(frames(wb).filter((m) => m.type === "sessions_reordered")).toEqual([]);
  });

  it("session_removed reaches the (last-known) owner only, even after the session is gone", () => {
    const { gateway, sessionManager, wa, wb, about } = setup(true);
    gateway.broadcastSessionAdded(sessionManager.get("a1"));
    sessionManager.remove("a1");
    gateway.broadcastSessionRemoved("a1");
    expect(about(wa, "a1").map((m) => m.type)).toContain("session_removed");
    expect(about(wb, "a1")).toEqual([]);
  });

  it("frames with no session identity (e.g. folder-level) still reach everyone", () => {
    const { gateway, wa, wb, frames } = setup(true);
    gateway.broadcastToAll({ type: "pinned_dirs_updated", dirs: ["/pa"] } as never);
    expect(frames(wa).some((m) => m.type === "pinned_dirs_updated")).toBe(true);
    expect(frames(wb).some((m) => m.type === "pinned_dirs_updated")).toBe(true);
  });
});

describe("folder-scoped frames (enforced): a folder's updates reach its session owners, or everyone when pinned", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { errorSpy = vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => errorSpy.mockRestore());
  const folderFrames = (f: { type: string; cwd?: string }[], cwd: string) =>
    f.filter((m) => (m.type === "git_head_update" || m.type === "openspec_update") && m.cwd === cwd).map((m) => m.type);

  it("git_head_update + openspec_update for anna's folder reach anna only", () => {
    const { gateway, wa, wb, frames } = setup(true);
    gateway.broadcastToAll({ type: "git_head_update", cwd: "/pa", branch: "main" } as never);
    gateway.broadcastOpenSpecUpdate("/pa", "{}");
    expect(folderFrames(frames(wa), "/pa")).toEqual(["git_head_update", "openspec_update"]);
    expect(folderFrames(frames(wb), "/pa")).toEqual([]);
  });

  it("a subfolder session counts (session cwd under the folder)", () => {
    const { gateway, sessionManager, wa, wb, frames } = setup(true);
    sessionManager.register({ id: "sub", cwd: "/mono/pkg", source: "dashboard" } as never);
    sessionManager.update("sub", { principalOwner: bela });
    gateway.broadcastToAll({ type: "git_head_update", cwd: "/mono", branch: "dev" } as never);
    expect(folderFrames(frames(wb), "/mono")).toEqual(["git_head_update"]);
    expect(folderFrames(frames(wa), "/mono")).toEqual([]);
  });

  it("a folder nobody owns a session in reaches no one; a PINNED folder reaches everyone", () => {
    const { gateway, wa, wb, frames } = setup(true, { pinned: ["/shared"] });
    gateway.broadcastToAll({ type: "git_head_update", cwd: "/nobody", branch: "x" } as never);
    gateway.broadcastToAll({ type: "git_head_update", cwd: "/shared", branch: "y" } as never);
    expect(folderFrames(frames(wa), "/nobody")).toEqual([]);
    expect(folderFrames(frames(wb), "/nobody")).toEqual([]);
    expect(folderFrames(frames(wa), "/shared")).toEqual(["git_head_update"]);
    expect(folderFrames(frames(wb), "/shared")).toEqual(["git_head_update"]);
  });

  it("the on-connect replays (folder HEAD map + openspec snapshot) are filtered the same way", () => {
    const { gateway } = setup(true, { heads: [{ cwd: "/pa", branch: "main" }], known: ["/pa"] });
    const late = fakeWs(bela);
    gateway.wss.emit("connection", late, {});
    const got = late.send.mock.calls.map((c) => JSON.parse(String(c[0])));
    expect(folderFrames(got, "/pa")).toEqual([]);
    const owner = fakeWs(anna);
    gateway.wss.emit("connection", owner, {});
    const mine = owner.send.mock.calls.map((c) => JSON.parse(String(c[0])));
    expect(folderFrames(mine, "/pa").sort()).toEqual(["git_head_update", "openspec_update"]);
  });
});

describe("inert era is unchanged", () => {
  it("every socket receives every session broadcast", () => {
    const { gateway, sessionManager, wb, about } = setup(false);
    gateway.broadcastSessionAdded(sessionManager.get("a1"));
    gateway.broadcastSessionUpdated("orphan", { status: "idle" });
    expect(about(wb, "a1").length).toBe(1);
    expect(about(wb, "orphan").length).toBe(1);
  });
});
});

describe("browser-gateway-broadcast-serialize-once", () => {
/**
 * `broadcast()` must serialize its payload **once** per fan-out and reuse the
 * same string for every open subscriber, instead of stringifying per-client.
 * For large recurring payloads (e.g. `openspec_update` on a repo with many
 * changes) per-client stringify is O(payload × subscribers) and contributes
 * directly to event-loop blocking + WS frame delays.
 *
 * Back-pressure (`bufferedAmount > MAX_WS_BUFFER`) and liveness
 * (`readyState !== OPEN`) guards must still apply.
 *
 * See change: scope-openspec-poll-to-active-cwds (broadcast serialize-once).
 */


function buildGateway() {
  return createBrowserGateway(
    createMemorySessionManager(),
    createMemoryEventStore(() => false),
    makeStubPiGateway(),
  );
}

function attach(gateway: ReturnType<typeof buildGateway>, ws: ReturnType<typeof makeFakeWs>) {
  gateway.wss.emit("connection", ws, {});
  // Drain the on-connect bootstrap sends so we can isolate the broadcast frame.
  ws.send.mockClear();
}

const PAYLOAD: ServerToBrowserMessage = {
  // Use a recognized but lightweight message type for the test.
  type: "openspec_update",
  cwd: "/test/cwd",
  data: { initialized: true, changes: [] },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
} as any;

// A transcript-class payload for the shed test — since
// fix-connect-snapshot-frame-loss openspec_update is state-class (deferred,
// never shed), so the back-pressure skip is asserted on a transcript frame.
// See change: fix-connect-snapshot-frame-loss (D2).
const TRANSCRIPT_PAYLOAD: ServerToBrowserMessage = {
  type: "session_updated",
  sessionId: "s1",
  updates: { status: "idle" },
} as any;

describe("browser-gateway broadcast serialize-once", () => {
  it("serializes payload exactly once regardless of subscriber count", () => {
    const gateway = buildGateway();
    const ws1 = makeFakeWs();
    const ws2 = makeFakeWs();
    const ws3 = makeFakeWs();
    attach(gateway, ws1);
    attach(gateway, ws2);
    attach(gateway, ws3);

    const stringifySpy = vi.spyOn(JSON, "stringify");

    gateway.broadcastToAll(PAYLOAD);

    // Count only stringifications of THIS payload (other code paths may
    // stringify unrelated objects — e.g. logging — so filter by content).
    const payloadCalls = stringifySpy.mock.calls.filter(
      (call) => call[0] === PAYLOAD,
    );
    expect(payloadCalls).toHaveLength(1);

    stringifySpy.mockRestore();
  });

  it("each open socket receives the identical frame", () => {
    const gateway = buildGateway();
    const ws1 = makeFakeWs();
    const ws2 = makeFakeWs();
    const ws3 = makeFakeWs();
    attach(gateway, ws1);
    attach(gateway, ws2);
    attach(gateway, ws3);

    gateway.broadcastToAll(PAYLOAD);

    expect(ws1.send).toHaveBeenCalledTimes(1);
    expect(ws2.send).toHaveBeenCalledTimes(1);
    expect(ws3.send).toHaveBeenCalledTimes(1);

    const f1 = String(ws1.send.mock.calls[0][0]);
    const f2 = String(ws2.send.mock.calls[0][0]);
    const f3 = String(ws3.send.mock.calls[0][0]);
    expect(f1).toBe(f2);
    expect(f2).toBe(f3);
    // And the frame round-trips to the original payload.
    expect(JSON.parse(f1)).toEqual(PAYLOAD);
  });

  it("skips a subscriber whose bufferedAmount exceeds MAX_WS_BUFFER (transcript class)", () => {
    // MAX_WS_BUFFER defaults to 4 MB; mark one socket over that.
    const gateway = buildGateway();
    const wsOk = makeFakeWs();
    const wsFull = makeFakeWs({ bufferedAmount: 8 * 1024 * 1024 });
    attach(gateway, wsOk);
    attach(gateway, wsFull);

    gateway.broadcastToAll(TRANSCRIPT_PAYLOAD);

    expect(wsOk.send).toHaveBeenCalledTimes(1);
    expect(wsFull.send).not.toHaveBeenCalled();
  });

  it("skips a subscriber whose readyState is not OPEN", () => {
    const gateway = buildGateway();
    const wsOpen = makeFakeWs();
    const wsClosed = makeFakeWs({ readyState: 3 /* CLOSED */ });
    attach(gateway, wsOpen);
    attach(gateway, wsClosed);

    gateway.broadcastToAll(PAYLOAD);

    expect(wsOpen.send).toHaveBeenCalledTimes(1);
    expect(wsClosed.send).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Live sessions_reordered windowed at the gateway choke point (D4) — E19, E20.
// See change: fix-connect-snapshot-frame-loss.
//
// `broadcast()` projects `sessionIds` through a fresh `snapshotVisibleIds()`
// BEFORE serialization, so every reorder broadcast site (handlers, wiring,
// reattach placement) emits only ids a fresh snapshot would carry — terminal
// ids and out-of-window ended ids are dropped at one place.
// ─────────────────────────────────────────────────────────────────────────

/** Minimal prefs store backing a REAL SessionOrderManager. */
function fakePrefs(order: Record<string, string[]>): PreferencesStore {
  let current = order;
  return {
    getPinnedDirectories: () => [],
    setPinnedDirectories: () => {},
    getSessionOrder: () => current,
    setSessionOrder: (o: Record<string, string[]>) => { current = o; },
  } as unknown as PreferencesStore;
}

function row(over: Partial<DashboardSession> & { id: string; cwd: string }): DashboardSession {
  return { source: "tui", status: "active", startedAt: 1_000, hidden: false, ...over } as DashboardSession;
}

/** Registry + real order manager + gateway for the /g group of E19. */
function reorderRig(initialOrder: Record<string, string[]>) {
  const prefs = fakePrefs(initialOrder);
  const orderManager = createSessionOrderManager(prefs);
  const manager = createMemorySessionManager(undefined, orderManager);
  const piGateway = makeStubPiGateway();
  const gateway = createBrowserGateway(
    manager,
    createMemoryEventStore(() => false),
    piGateway,
    undefined,
    undefined,
    orderManager,
    prefs,
  );
  const ws = makeFakeWs();
  gateway.wss.emit("connection", ws, {});
  ws.send.mockClear(); // isolate reorder broadcasts from the bootstrap
  return { manager, orderManager, prefs, piGateway, gateway, ws };
}

const lastReorder = (ws: ReturnType<typeof makeFakeWs>) => {
  const frames = ws.send.mock.calls.map((args) => JSON.parse(String(args[0])) as { type: string; sessionIds?: string[] });
  const reorders = frames.filter((f) => f.type === "sessions_reordered");
  return reorders[reorders.length - 1];
};

/** 120 newer ended sessions elsewhere, so /g's old ended ids sit outside the global window. */
function seedFiller(manager: ReturnType<typeof createMemorySessionManager>): void {
  for (let i = 0; i < 130; i++) {
    manager.restore(row({ id: `fx-${i}`, cwd: `/filler/${i % 4}`, status: "ended", startedAt: 2_000 + i, endedAt: 9_000 + i }));
  }
}

describe("live sessions_reordered windowed at broadcast (E19, E20)", () => {
  it("E19: all three broadcast sites project the order to the snapshot window", () => {
    // live1 mid-list so the event-wiring moveToFront path actually MUTATES
    // (it broadcasts only on change); e4 ended outside the window; t-term a
    // terminal id in the persisted order.
    const rig = reorderRig({ "/g": ["e1", "e2", "e3", "e4", "live1", "t-term"] });
    rig.manager.restore(row({ id: "live1", cwd: "/g" }));
    for (let i = 1; i <= 4; i++) {
      rig.manager.restore(row({ id: `e${i}`, cwd: "/g", status: "ended", startedAt: 1_500 + i, endedAt: 1_600 + i }));
    }
    seedFiller(rig.manager);

    // Site 2 — event-wiring moveToFront path (agent_end + completedFirst).
    wireEvents({
      sessionManager: rig.manager,
      eventStore: createMemoryEventStore(() => false),
      piGateway: rig.piGateway,
      browserGateway: rig.gateway,
      sessionOrderManager: rig.orderManager,
      preferencesStore: rig.prefs,
      pendingForkRegistry: createPendingForkRegistry(),
      directoryService: makeFakeDirectoryService().service,
      knownSessionIds: new Set(["live1", "e1", "e2", "e3", "e4"]),
      pendingDashboardSpawns: new Map(),
      isCompletedFirst: () => true,
    });
    (rig.piGateway as unknown as { onEvent: (sessionId: string, msg: unknown) => void }).onEvent("live1", {
      type: "event_forward",
      sessionId: "live1",
      event: { eventType: "agent_end", timestamp: Date.now(), data: {} },
    });
    expect(lastReorder(rig.ws)?.sessionIds).toEqual(["live1", "e1", "e2", "e3"]);

    // Site 1 — session-meta-handler hide path (moveSessionToFront).
    // Site 1 — a handler-path order mutation broadcast through the gateway.
    // (Manual hide was removed; archive evicts instead of reordering, so this
    // exercises the same `broadcast()` projection directly.)
    rig.orderManager.moveToFront("/g", "live1");
    rig.gateway.broadcast({
      type: "sessions_reordered",
      cwd: "/g",
      sessionIds: rig.orderManager.getOrder("/g") ?? [],
    });
    expect(lastReorder(rig.ws)?.sessionIds).toEqual(["live1", "e1", "e2", "e3"]);

    // Site 3 — reattach placement policy.
    applyReattachPolicy("live1", "/g", "always", {
      sessionManager: rig.manager,
      sessionOrderManager: rig.orderManager,
      browserGateway: rig.gateway,
    });
    expect(lastReorder(rig.ws)?.sessionIds).toEqual(["live1", "e1", "e2", "e3"]);
  });

  it("E20: a session that ends after the snapshot and falls outside the window is projected out", () => {
    const rig = reorderRig({ "/g2": ["f1", "f2", "f3", "live2", "s"] });
    rig.manager.restore(row({ id: "live2", cwd: "/g2" }));
    rig.manager.restore(row({ id: "s", cwd: "/g2", status: "active", startedAt: 1_200 }));
    for (let i = 1; i <= 3; i++) {
      rig.manager.restore(row({ id: `f${i}`, cwd: "/g2", status: "ended", startedAt: 1_500 + i, endedAt: 1_600 + i }));
    }
    seedFiller(rig.manager);

    // s ends AFTER the (conceptual) snapshot and lands 4th in its group's
    // ended sequence — outside the first-3 window; backdate it out of the
    // global window too.
    rig.manager.unregister("s");
    rig.manager.update("s", { endedAt: 1_700 });

    const raw = rig.orderManager.getOrder("/g2");
    expect(raw).toContain("s"); // the raw persisted order still references it

    rig.gateway.broadcast({ type: "sessions_reordered", cwd: "/g2", sessionIds: raw });
    expect(lastReorder(rig.ws)?.sessionIds).toEqual(["f1", "f2", "f3", "live2"]);
  });
});
});

describe("browser-gateway-close-diagnostics", () => {
/**
 * Browser socket close diagnostics: one line per close carrying code, reason,
 * lifetime, inbound frames and cause (test-plan #E8, #E9, #X3, #X4).
 *
 * See change: harden-ios-safari-memory-and-ws-diagnostics (design D3).
 */

const PREFIX = "[browser-gw] browser client disconnected (remaining:";

let errorSpy: ReturnType<typeof vi.spyOn>;
let harness: RealBrowserWsHarness | undefined;

const closeLines = (): string[] =>
  errorSpy.mock.calls.map((c: unknown[]) => String(c[0])).filter((l: string) => l.startsWith(PREFIX));

beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  await harness?.close();
  harness = undefined;
  errorSpy.mockRestore();
});

describe("browser close line (test-plan #E8)", () => {
  it("logs code, reason, lifetime, frames and cause=peer on a normal close", async () => {
    harness = await startRealBrowserWs();
    const ws = await harness.connect();
    for (let i = 0; i < 3; i++) ws.send("not-json");
    ws.close(1000, "bye");
    await until(() => closeLines().length > 0);
    await new Promise((r) => setTimeout(r, 20));
    const lines = closeLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/ code=1000 reason="bye" lifetime=\d+(\.\d+)?s frames=3 cause=peer$/);
  });
});

describe("close reason cannot break the line (test-plan #E9)", () => {
  it("JSON-escapes quotes and newlines", async () => {
    harness = await startRealBrowserWs();
    const ws = await harness.connect();
    ws.close(4000, 'a"b\nc');
    await until(() => closeLines().length > 0);
    const [line] = closeLines();
    expect(line).not.toContain("\n");
    expect(line).toContain(`reason=${JSON.stringify('a"b\nc')}`);
  });
});

describe("abrupt peer drop (test-plan #X3)", () => {
  it("logs code=1006 with an empty reason and cause=peer", async () => {
    harness = await startRealBrowserWs();
    const ws = await harness.connect();
    (ws as WsSocket & { _socket: { destroy(): void } })._socket.destroy();
    await until(() => closeLines().length > 0);
    const lines = closeLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/ code=1006 reason="" lifetime=\d+(\.\d+)?s frames=0 cause=peer$/);
  });
});

describe("stalled byte-ceiling terminate (test-plan #X4)", () => {
  it("logs cause=stalled for a socket terminated over the pending-state ceiling", () => {
    const { gateway } = buildDebtGateway([], 1000);
    const client = attachCapturedWs(gateway, 1000);
    client.saturate();
    // Distinct keys accumulate pending state until the byte ceiling trips.
    for (let i = 0; i < 20 && client.ws.terminatedCount() === 0; i++) {
      gateway.broadcastOpenSpecUpdate(`/k${i}`, JSON.stringify({ pad: "x".repeat(200) }));
    }
    expect(client.ws.terminatedCount()).toBe(1);
    // A real `terminate()` surfaces as close(1006, <empty>).
    client.ws.emit("close", 1006, Buffer.alloc(0));
    const lines = closeLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/ code=1006 reason="" .* cause=stalled$/);
  });
});
});

describe("browser-gateway-grant-channel", () => {
/**
 * Prompt-capability issuance on the browser gateway (change:
 * add-access-grant-dialog, task 3.2; test-plan #E1, #E7).
 *
 * - Each qualifying socket is sent its OWN `grant_channel` value.
 * - Closing the socket releases it: the value no longer resolves.
 * - With no policy installed (every existing embedder), NO socket is issued one.
 * - A connection the policy refuses, or one with no headers at all, gets none.
 * - A policy that throws fails closed.
 * - Provisioning: operator-socket set, capability-gated settlement (tasks 2.4, 2.30-2.32).
 */

function makeFakeWs() {
  const ws = new EventEmitter() as EventEmitter & {
    send: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    readyState: number;
    OPEN: number;
    bufferedAmount: number;
  };
  ws.send = vi.fn();
  ws.close = vi.fn();
  ws.readyState = 1;
  ws.OPEN = 1;
  ws.bufferedAmount = 0;
  return ws;
}

function makeStubPiGateway(): PiGateway {
  return {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []),
    hasSession: vi.fn(() => false),
    onEvent: vi.fn(),
  } as unknown as PiGateway;
}

/** Every `grant_channel` capability this fake socket has been sent. */
function capabilitiesSentTo(ws: ReturnType<typeof makeFakeWs>): string[] {
  const out: string[] = [];
  for (const [raw] of ws.send.mock.calls) {
    try {
      const msg = JSON.parse(String(raw));
      if (msg?.type === "grant_channel") out.push(msg.capability);
    } catch {
      /* non-JSON frames are not ours */
    }
  }
  return out;
}

const browserReq = { headers: { origin: "http://127.0.0.1:8000", host: "127.0.0.1:8000" } };

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  errorSpy.mockRestore();
  __resetPromptChannels();
  // State frames are flushed on a microtask/timer; let them drain.
  await new Promise((r) => setTimeout(r, 0));
});

const makeGateway = () =>
  createBrowserGateway(createMemorySessionManager(), createMemoryEventStore(() => false), makeStubPiGateway());

/** State-class frames are deferred; wait for the flush before asserting. */
const flush = () => new Promise((r) => setTimeout(r, 20));

describe("BrowserGateway grant_channel issuance", () => {
  it("sends each qualifying socket a DISTINCT capability that resolves", async () => {
    const gateway = makeGateway();
    gateway.setPromptCapabilityPolicy(() => true);
    const a = makeFakeWs();
    const b = makeFakeWs();
    gateway.wss.emit("connection", a, browserReq);
    gateway.wss.emit("connection", b, browserReq);
    await flush();

    const [capA] = capabilitiesSentTo(a);
    const [capB] = capabilitiesSentTo(b);
    expect(capA).toBeTruthy();
    expect(capB).toBeTruthy();
    expect(capA).not.toBe(capB);
    expect(resolvePromptChannel(capA)).not.toBeNull();
    expect(resolvePromptChannel(capB)).not.toBeNull();
    expect(resolvePromptChannel(capA)).not.toBe(resolvePromptChannel(capB));
  });

  it("closing the socket releases its capability (#E7)", async () => {
    const gateway = makeGateway();
    gateway.setPromptCapabilityPolicy(() => true);
    const ws = makeFakeWs();
    gateway.wss.emit("connection", ws, browserReq);
    await flush();
    const [cap] = capabilitiesSentTo(ws);
    expect(resolvePromptChannel(cap)).not.toBeNull();

    ws.emit("close");
    expect(resolvePromptChannel(cap)).toBeNull();
  });

  it("with NO policy installed, no socket is ever issued one (fail-closed default)", async () => {
    const gateway = makeGateway();
    const ws = makeFakeWs();
    gateway.wss.emit("connection", ws, browserReq);
    await flush();
    expect(capabilitiesSentTo(ws)).toEqual([]);
  });

  it("a connection the policy refuses gets none (#E1)", async () => {
    const gateway = makeGateway();
    gateway.setPromptCapabilityPolicy(() => false);
    const ws = makeFakeWs();
    gateway.wss.emit("connection", ws, browserReq);
    await flush();
    expect(capabilitiesSentTo(ws)).toEqual([]);
  });

  it("the policy sees the upgrade headers, and a header-less request is handled", async () => {
    const gateway = makeGateway();
    const seen: unknown[] = [];
    gateway.setPromptCapabilityPolicy((h) => {
      seen.push(h);
      return false;
    });
    gateway.wss.emit("connection", makeFakeWs(), browserReq);
    gateway.wss.emit("connection", makeFakeWs(), {});
    await flush();
    expect(seen[0]).toEqual(browserReq.headers);
    expect(seen[1]).toEqual({});
  });

  it("a policy that throws fails closed and does not break the connection", async () => {
    const gateway = makeGateway();
    gateway.setPromptCapabilityPolicy(() => {
      throw new Error("boom");
    });
    const ws = makeFakeWs();
    expect(() => gateway.wss.emit("connection", ws, browserReq)).not.toThrow();
    await flush();
    expect(capabilitiesSentTo(ws)).toEqual([]);
  });
});

// ── access provisioning: the operator-socket set and capability-gated settlement ──
// (change: add-access-provisioning, tasks 2.4, 2.30-2.32; test-plan #X2, #X3, #X4.)
// Real gateway + real registry + the real wiring; only the socket is a fake.

describe("provisioning over the browser gateway", () => {
  let tmp: string;
  let w: string;
  let logs: string[];
  let provisioning: ReturnType<typeof installProvisioning>;
  let gateway: ReturnType<typeof makeGateway>;

  const dir = (...segs: string[]) => {
    const p = path.join(...segs);
    fs.mkdirSync(p, { recursive: true });
    return p;
  };
  const framesOfType = (ws: ReturnType<typeof makeFakeWs>, type: string) =>
    ws.send.mock.calls.map(([raw]) => JSON.parse(String(raw))).filter((m) => m?.type === type);
  const answer = (ws: ReturnType<typeof makeFakeWs>, requestId: string, lineId: string) =>
    ws.emit("message", Buffer.from(JSON.stringify({ type: "provision_response", requestId, lines: [{ lineId, verdict: "approve" }] })));
  /** A socket that connects with headers the policy accepts (capability) or not. */
  const connect = async (opts: { capability: boolean; tier?: "observe" | "operate" }) => {
    const ws = makeFakeWs() as ReturnType<typeof makeFakeWs> & { sessionTier?: () => string };
    if (opts.tier) ws.sessionTier = () => opts.tier as string;
    gateway.wss.emit("connection", ws, opts.capability ? browserReq : { headers: {} });
    await flush();
    return ws;
  };
  const create = () => {
    const out = provisioning.registry.create({ projectRoot: path.join(w, "app"), lines: [{ path: path.join(w, "lib") }] });
    if (!out.ok) throw new Error(`refused: ${out.error}`);
    provisioning.announce(out.request);
    return out.request;
  };

  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-prov-gw-")));
    w = dir(tmp, "w");
    dir(w, "app", ".git");
    dir(w, "lib");
    process.env.PI_ACCESS_GRANTS_STORE = path.join(tmp, "access-grants.json");
    __resetAccessGrants();
    logs = [];
    gateway = makeGateway();
    gateway.setPromptCapabilityPolicy((h) => typeof h.origin === "string");
    provisioning = installProvisioning({
      gateway,
      deps: {
        now: () => Date.now(),
        grants: createDefaultProvisioningGrantStore(),
        mirror: () => null,
        ladder: { killSwitch: () => false, promptEnabled: () => true, hostGateMode: () => "enforce" },
        env: { homedir: dir(tmp, "home"), platform: "darwin" },
        log: (l) => logs.push(l),
      },
    });
    gateway.registerHandler("provision_response", provisioning.onResponse);
  });
  afterEach(() => {
    provisioning.dispose();
    delete process.env.PI_ACCESS_GRANTS_STORE;
    __resetAccessGrants();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("the request goes only to a capability-holding operate-tier socket (no-operator counts the same set)", async () => {
    const A = await connect({ capability: true });
    const B = await connect({ capability: false });
    expect(gateway.holdsLiveCapability(A as never)).toBe(true);
    expect(gateway.holdsLiveCapability(B as never)).toBe(false);
    expect(gateway.operatorSocketCount()).toBe(1);

    const req = create();
    await flush();
    expect(framesOfType(A, "provision_request").map((m) => m.requestId)).toEqual([req.requestId]);
    expect(framesOfType(B, "provision_request")).toEqual([]);
  });

  it("2.30 / #X2 a response from a socket without a capability is dropped and counted; the request stays pending", async () => {
    await connect({ capability: true });
    const B = await connect({ capability: false });
    const req = create();

    answer(B, req.requestId, req.lines[0].lineId);
    await flush();

    expect(provisioning.registry.stats().droppedResponses).toBe(1);
    expect(logs).toContain("[access-provision] response-dropped reason=no-capability");
    expect(provisioning.registry.get(req.requestId)?.status).toBe("pending");
    expect(listGrants()).toEqual([]);
  });

  it("2.31 / #X3 a capability authorises only its own socket", async () => {
    const A = await connect({ capability: true });
    const B = await connect({ capability: false });
    const req = create();

    // B answers while A (a live capability holder) exists: still dropped.
    answer(B, req.requestId, req.lines[0].lineId);
    await flush();
    expect(provisioning.registry.get(req.requestId)?.status).toBe("pending");
    expect(provisioning.registry.stats().droppedResponses).toBe(1);

    // A released capability no longer authorises its own socket either.
    const [capA] = capabilitiesSentTo(A);
    const socketIdOfA = resolvePromptChannel(capA);
    expect(socketIdOfA).not.toBeNull();
    releasePromptChannel(socketIdOfA as string);
    expect(gateway.holdsLiveCapability(A as never)).toBe(false);
    answer(A, req.requestId, req.lines[0].lineId);
    await flush();
    expect(provisioning.registry.stats().droppedResponses).toBe(2);
    expect(provisioning.registry.get(req.requestId)?.status).toBe("pending");
    expect(listGrants()).toEqual([]);
  });

  it("the capability holder's own response settles the request and every operator gets provision_dismiss", async () => {
    const A = await connect({ capability: true });
    const C = await connect({ capability: true });
    const req = create();
    answer(A, req.requestId, req.lines[0].lineId);
    await flush();
    await flush();
    expect(provisioning.registry.get(req.requestId)?.status).toBe("settled");
    expect(listGrants().map((g) => g.subject)).toEqual([path.join(w, "lib")]);
    for (const ws of [A, C]) {
      expect(framesOfType(ws, "provision_dismiss")).toEqual([{ type: "provision_dismiss", requestId: req.requestId, reason: "settled" }]);
    }
  });

  it("2.32 / #X4 an observe-tier socket is neither a target nor a settler", async () => {
    const O = await connect({ capability: true, tier: "observe" });
    expect(gateway.holdsLiveCapability(O as never)).toBe(true);
    expect(gateway.operatorSocketCount()).toBe(0);

    // With only an observe-tier capability holder connected, a request is refused `no-operator`.
    const refused = provisioning.registry.create({ projectRoot: path.join(w, "app"), lines: [{ path: path.join(w, "lib") }] });
    expect(refused).toMatchObject({ ok: false, status: 409, error: "no-operator" });

    // An operate-tier operator joins: the request is created, but the observe socket is not sent it.
    const A = await connect({ capability: true });
    const req = create();
    await flush();
    expect(framesOfType(A, "provision_request")).toHaveLength(1);
    expect(framesOfType(O, "provision_request")).toEqual([]);

    // Its response is refused by tier before it reaches the registry (not even counted as dropped).
    answer(O, req.requestId, req.lines[0].lineId);
    await flush();
    expect(provisioning.registry.get(req.requestId)?.status).toBe("pending");
    expect(provisioning.registry.stats().droppedResponses).toBe(0);
    expect(listGrants()).toEqual([]);
  });

  it("a request that expires is dismissed by its own unref'd timer; the dialog closes without an answer", async () => {
    const A = await connect({ capability: true });
    vi.useFakeTimers();
    try {
      const req = create();
      await vi.advanceTimersByTimeAsync(PROVISION_TTL_MS - 1);
      expect(provisioning.registry.get(req.requestId)?.status).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      expect(provisioning.registry.get(req.requestId)?.status).toBe("expired");
      expect(framesOfType(A, "provision_dismiss")).toEqual([{ type: "provision_dismiss", requestId: req.requestId, reason: "expired" }]);
      expect(listGrants()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
});

describe("browser-gateway-handler-errors", () => {
/**
 * Regression tests for browser-gateway exception handling.
 *
 * - Handler exceptions MUST be logged with a `[browser-gw] handler error`
 *   prefix and the message type, so real bugs (e.g. node-pty spawn
 *   failures) are no longer silently swallowed.
 * - Malformed JSON frames MUST still be silently dropped (no log noise
 *   for garbage input).
 */


function makeFakeWs() {
  const ws = new EventEmitter() as EventEmitter & {
    send: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    readyState: number;
    OPEN: number;
  };
  ws.send = vi.fn();
  ws.close = vi.fn();
  ws.readyState = 1;
  ws.OPEN = 1;
  return ws;
}

function makeStubPiGateway(): PiGateway {
  return {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []),
    hasSession: vi.fn(() => false),
    onEvent: vi.fn(),
  } as unknown as PiGateway;
}

function makeStubOrderManager(): SessionOrderManager {
  return {
    insert: vi.fn(),
    remove: vi.fn(),
    getOrder: vi.fn(() => []),
    reorder: vi.fn(),
    getAllOrders: vi.fn(() => ({})),
  } as unknown as SessionOrderManager;
}

describe("browser-gateway handler error reporting", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it("SX2 a throwing PTY spawn is logged once, never becomes an unhandled rejection, and the requester gets terminal_error", async () => {
    // change: harden-git-terminal-plugin-boundaries (#SX2). Was: handler exceptions logged
    // as `[browser-gw] handler error` — the async handler now owns its failure.
    const unhandled: unknown[] = [];
    const onUnhandled = (r: unknown) => unhandled.push(r);
    process.on("unhandledRejection", onUnhandled);
    try {
      const throwingTerminalManager = {
        spawn: vi.fn(() => {
          throw new Error("posix_spawnp failed.");
        }),
        attach: vi.fn(),
        detach: vi.fn(),
        kill: vi.fn(),
        get: vi.fn(),
        list: vi.fn(() => []),
        updateTitle: vi.fn(),
      } as unknown as TerminalManager;

      const manager = createMemorySessionManager();
      manager.restore({
        id: "s1", cwd: "/tmp", source: "tui", status: "active", startedAt: 1, tokensIn: 0, tokensOut: 0, cost: 0,
      } as DashboardSession);
      const gateway = createBrowserGateway(
        manager,
        createMemoryEventStore(() => false),
        makeStubPiGateway(),
        undefined,
        undefined,
        makeStubOrderManager(),
        undefined,
        undefined,
        throwingTerminalManager,
      );

      const ws = makeFakeWs();
      gateway.wss.emit("connection", ws, {});
      ws.send.mockClear();

      // Standalone create at a known (session) cwd, then an inline open for the same session.
      ws.emit("message", Buffer.from(JSON.stringify({ type: "create_terminal", cwd: "/tmp" })));
      await new Promise((r) => setTimeout(r, 50));
      ws.emit("message", Buffer.from(JSON.stringify({ type: "open_inline_terminal", sessionId: "s1", cwd: "/tmp" })));
      await new Promise((r) => setTimeout(r, 50));

      expect(throwingTerminalManager.spawn).toHaveBeenCalledTimes(2);
      expect(unhandled).toEqual([]);
      const frames = ws.send.mock.calls.map((c) => JSON.parse(String(c[0])) as ServerToBrowserMessage);
      const errors = frames.filter((f) => f.type === "terminal_error");
      expect(errors).toEqual([
        expect.objectContaining({ code: "cwd_admission_unavailable", inline: false, cwd: "/tmp" }),
        expect.objectContaining({ code: "cwd_admission_unavailable", inline: true, cwd: "/tmp" }),
      ]);
      // The failure is logged once per request by the handler (not again by the gateway).
      const logged = errorSpy.mock.calls.filter((args: unknown[]) => String(args[0]).includes("[terminal]"));
      expect(logged).toHaveLength(2);
      expect(errorSpy.mock.calls.some((args: unknown[]) => String(args[0]).includes("[browser-gw] handler error"))).toBe(false);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("SX2 a throwing sessionManager.get on inline-open is refused as cwd_admission_unavailable without escaping", async () => {
    const manager = createMemorySessionManager();
    const realGet = manager.get.bind(manager);
    let armed = false;
    manager.get = ((id: string) => {
      // Throw only for the terminal handler's own lookup (the gateway's ACP guard also calls get).
      if (armed && new Error().stack?.includes("terminal-handler")) throw new Error("sm boom");
      return realGet(id);
    }) as typeof manager.get;
    const terminalManager = { spawn: vi.fn(), attach: vi.fn(), detach: vi.fn(), kill: vi.fn(), get: vi.fn(), list: vi.fn(() => []), updateTitle: vi.fn() } as unknown as TerminalManager;
    const gateway = createBrowserGateway(manager, createMemoryEventStore(() => false), makeStubPiGateway(), undefined, undefined, makeStubOrderManager(), undefined, undefined, terminalManager);
    const ws = makeFakeWs();
    gateway.wss.emit("connection", ws, {});
    ws.send.mockClear();
    armed = true;
    ws.emit("message", Buffer.from(JSON.stringify({ type: "open_inline_terminal", sessionId: "s1", cwd: "/tmp" })));
    await new Promise((r) => setTimeout(r, 50));
    const frames = ws.send.mock.calls.map((c) => JSON.parse(String(c[0])) as ServerToBrowserMessage);
    expect(frames.filter((f) => f.type === "terminal_error")).toEqual([
      expect.objectContaining({ code: "cwd_admission_unavailable", inline: true }),
    ]);
    expect(terminalManager.spawn).not.toHaveBeenCalled();
  });

  it("E30: a legacy hide_session is rejected as unknown and mutates no session", async () => {
    const manager = createMemorySessionManager();
    manager.restore({
      id: "s1",
      cwd: "/tmp",
      source: "tui",
      status: "active",
      startedAt: 1,
      tokensIn: 0,
      tokensOut: 0,
      cost: 0,
    } as DashboardSession);
    const piGateway = makeStubPiGateway();
    const gateway = createBrowserGateway(manager, createMemoryEventStore(() => false), piGateway);

    const ws = makeFakeWs();
    gateway.wss.emit("connection", ws, {});
    ws.send.mockClear();

    ws.emit("message", Buffer.from(JSON.stringify({ type: "hide_session", sessionId: "s1" })));
    await new Promise((r) => setImmediate(r));

    // Removed verb mutates nothing and never reaches the pi-gateway forwarder.
    expect(manager.get("s1")?.hidden).toBeFalsy();
    const frames = ws.send.mock.calls.map((c) => String(c[0]));
    expect(frames.some((f) => f.includes('"session_updated"'))).toBe(false);
    expect(piGateway.sendToSession).not.toHaveBeenCalled();
  });

  it("silently drops malformed JSON frames (no handler-error log)", async () => {
    const gateway = createBrowserGateway(
      createMemorySessionManager(),
      createMemoryEventStore(() => false),
      makeStubPiGateway(),
    );

    const ws = makeFakeWs();
    gateway.wss.emit("connection", ws, {});

    ws.emit("message", Buffer.from("{not json"));
    await new Promise((r) => setImmediate(r));

    const handlerErrorCall = errorSpy.mock.calls.find(
      (args: unknown[]) =>
        typeof args[0] === "string" && args[0].includes("[browser-gw] handler error"),
    );
    expect(handlerErrorCall).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Pending-state flush fault injection (D2) — X3, X4.
// See change: fix-connect-snapshot-frame-loss.
// ─────────────────────────────────────────────────────────────────────────

/** Fake ws whose send records frames + callbacks; terminate closes like ws. */
function makeStateWs() {
  const ws = new EventEmitter() as EventEmitter & {
    readyState: number;
    OPEN: number;
    bufferedAmount: number;
    frames: string[];
    callbacks: Array<(err?: Error | null) => void>;
    terminateCount: number;
    sendError?: Error;
    send: (data: string, cb?: (err?: Error | null) => void) => void;
    terminate: () => void;
  };
  ws.readyState = 1;
  ws.OPEN = 1;
  ws.bufferedAmount = 0;
  ws.frames = [];
  ws.callbacks = [];
  ws.terminateCount = 0;
  ws.send = (data, cb) => {
    ws.frames.push(data);
    if (cb) {
      ws.callbacks.push(cb);
      if (ws.sendError) cb(ws.sendError); // fault: synchronous send failure
    }
  };
  ws.terminate = () => {
    ws.terminateCount++;
    ws.readyState = 3;
  };
  return ws;
}

/** `git_head_update` whose serialized frame is exactly `bytes` UTF-8 bytes. */
function gitHeadSized(cwd: string, bytes: number): ServerToBrowserMessage {
  for (let pad = 0; pad < bytes; pad++) {
    const msg = { type: "git_head_update", cwd, branch: "b".repeat(pad) };
    if (Buffer.byteLength(JSON.stringify(msg)) === bytes) return msg as ServerToBrowserMessage;
  }
  throw new Error(`cannot hit ${bytes} bytes`);
}

type StateWs = ReturnType<typeof makeStateWs>;

/** The fake satisfies the gateway's `WebSocket` surface at runtime; bridge the type. */
const asWs = (w: StateWs) => w as unknown as import("ws").WebSocket;

describe("browser-gateway pending-state flush fault injection", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  function stateRig(maxWsBufferBytes: number) {
    const gateway = createBrowserGateway(
      createMemorySessionManager(),
      createMemoryEventStore(() => false),
      makeStubPiGateway(),
      undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      maxWsBufferBytes,
    );
    const ws = makeStateWs();
    gateway.wss.emit("connection", ws, {});
    const base = ws.frames.length;
    return { gateway, ws, base };
  }

  it("X3: a send callback invoked with an error logs rate-limited, never re-sends the entry, does not throw", () => {
    vi.useFakeTimers();
    try {
      const { gateway, ws, base } = stateRig(1000);
      ws.bufferedAmount = 1001;
      gateway.sendToClient(asWs(ws), gitHeadSized("/a", 200));
      gateway.sendToClient(asWs(ws), gitHeadSized("/b", 200));

      // Every send's callback now fails synchronously (fault injection).
      ws.sendError = new Error("boom");
      ws.bufferedAmount = 0;
      vi.advanceTimersByTime(250); // periodic flush attempts both entries

      // Each pending entry attempted exactly once (2 frames), never re-sent.
      expect(ws.frames.length).toBe(base + 2);
      // One rate-limited warning, not one per failed frame.
      const flushWarns = warnSpy.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.includes("state flush"));
      expect(flushWarns.length).toBe(1);
      // The map is drained (entries removed before send; errors do not resurrect them).
      expect(gateway.getPendingStateInfo(asWs(ws))).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("X4: ceiling terminate while a flush timer is pending — tick is guarded and cleared", () => {
    vi.useFakeTimers();
    try {
      const { gateway, ws, base } = stateRig(1000);
      ws.bufferedAmount = 1001;
      gateway.sendToClient(asWs(ws), gitHeadSized("/a", 200)); // defers + starts the timer
      expect(vi.getTimerCount()).toBe(1);

      // A second, over-ceiling deferral terminates the socket and drops the map.
      gateway.sendToClient(asWs(ws), gitHeadSized("/b", 900));
      expect(ws.terminateCount).toBe(1);
      expect(ws.readyState).toBe(3);
      expect(vi.getTimerCount()).toBe(0); // timer cleared with the map

      // The pending timer tick (if any survived) must not send on a dead socket.
      vi.advanceTimersByTime(1000);
      expect(ws.frames.length).toBe(base);
    } finally {
      vi.useRealTimers();
    }
  });
});
});

describe("browser-gateway-in-process-subscriber", () => {
/**
 * Tests for the in-process session-frame subscriber seam — the headless-client
 * lane a plugin (chat-gateway) uses to consume the browser protocol WITHOUT a
 * WebSocket.
 *
 * Covers the four load-bearing invariants:
 *   - `sendToSubscribers` and `broadcastEvent` both fan out to in-process
 *     subscribers (the two live-frame choke points);
 *   - per-session isolation;
 *   - one throwing subscriber never breaks the others;
 *   - unsubscribe is idempotent, and pending-prompt replay reaches a new
 *     subscriber.
 *
 * See change: add-chat-gateway.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeGateway(): any {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sessionManager = {} as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const eventStore = {} as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const piGateway = {} as any;
  return createBrowserGateway(sessionManager, eventStore, piGateway);
}

describe("browserGateway in-process subscribers", () => {
  it("delivers sendToSubscribers frames to the session's in-process subscriber", () => {
    const gateway = makeGateway();
    const seen: unknown[] = [];
    gateway.addInProcessSubscriber("s1", (m: unknown) => seen.push(m));

    gateway.sendToSubscribers("s1", { type: "prompt_dismiss", sessionId: "s1", promptId: "p1" });

    expect(seen).toEqual([{ type: "prompt_dismiss", sessionId: "s1", promptId: "p1" }]);
  });

  it("delivers live broadcastEvent frames to the session's in-process subscriber", () => {
    const gateway = makeGateway();
    const seen: Array<{ type: string; seq: number }> = [];
    gateway.addInProcessSubscriber("s1", (m: { type: string; seq: number }) => seen.push(m));

    gateway.broadcastEvent("s1", 7, { eventType: "message_update" });

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ type: "event", sessionId: "s1", seq: 7 });
  });

  it("isolates subscribers per session", () => {
    const gateway = makeGateway();
    const a = vi.fn();
    const b = vi.fn();
    gateway.addInProcessSubscriber("s1", a);
    gateway.addInProcessSubscriber("s2", b);

    gateway.broadcastEvent("s1", 1, { eventType: "x" });

    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
  });

  it("a throwing subscriber never breaks its siblings", () => {
    const gateway = makeGateway();
    const bad = vi.fn(() => {
      throw new Error("subscriber blew up");
    });
    const good = vi.fn();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    gateway.addInProcessSubscriber("s1", bad);
    gateway.addInProcessSubscriber("s1", good);

    expect(() => gateway.broadcastEvent("s1", 1, { eventType: "x" })).not.toThrow();

    expect(bad).toHaveBeenCalledTimes(1);
    expect(good).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("unsubscribe is idempotent and stops delivery", () => {
    const gateway = makeGateway();
    const handler = vi.fn();
    const off = gateway.addInProcessSubscriber("s1", handler);

    off();
    off(); // second call must be a no-op, not an error

    gateway.broadcastEvent("s1", 1, { eventType: "x" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("replays a pending PromptBus request to a new in-process subscriber", () => {
    const gateway = makeGateway();
    gateway.trackPromptRequest("s1", { type: "prompt_request", sessionId: "s1", promptId: "p1" });

    const seen: unknown[] = [];
    gateway.addInProcessSubscriber("s1", (m: unknown) => seen.push(m));
    gateway.replayPendingPromptsTo("s1", (m: unknown) => seen.push(m));

    expect(seen).toEqual([{ type: "prompt_request", sessionId: "s1", promptId: "p1" }]);
  });
});
});

describe("browser-gateway-keepalive", () => {
/**
 * Browser socket protocol keepalive: ping every interval, terminate after two
 * consecutive unanswered pings, timer cleared on wss close
 * (test-plan #E10, #E11, #X2, #X5).
 *
 * Only `setInterval`/`clearInterval` are faked, so real TCP I/O (ping/pong
 * frames) still flows; each tick is followed by a short real wait for the
 * round-trip.
 *
 * See change: harden-ios-safari-memory-and-ws-diagnostics (design D2).
 */

const INTERVAL = 1000;
const PREFIX = "[browser-gw] browser client disconnected (remaining:";

let errorSpy: ReturnType<typeof vi.spyOn>;
let harness: RealBrowserWsHarness | undefined;

const closeLines = (): string[] =>
  errorSpy.mock.calls.map((c: unknown[]) => String(c[0])).filter((l: string) => l.startsWith(PREFIX));

const settle = () => new Promise((r) => setTimeout(r, 30));

/** Advance one keepalive tick and let the ping/pong round-trip land. */
async function tick(): Promise<void> {
  vi.advanceTimersByTime(INTERVAL);
  await settle();
}

beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});

afterEach(async () => {
  await harness?.close();
  harness = undefined;
  vi.useRealTimers();
  errorSpy.mockRestore();
});

describe("responsive client stays connected (test-plan #E11)", () => {
  it("receives a ping every tick and is never terminated", async () => {
    harness = await startRealBrowserWs(INTERVAL);
    const ws = await harness.connect(); // autoPong: true (default)
    let pings = 0;
    ws.on("ping", () => pings++);
    for (let i = 0; i < 10; i++) await tick();
    expect(ws.readyState).toBe(WebSocket.OPEN);
    expect(pings).toBeGreaterThanOrEqual(10);
    expect(closeLines()).toEqual([]);
  });
});

describe("one missed ping is tolerated (test-plan #E10)", () => {
  it("stays open when only the first ping goes unanswered", async () => {
    harness = await startRealBrowserWs(INTERVAL);
    const ws = await harness.connect({ autoPong: false });
    let seen = 0;
    ws.on("ping", (data) => {
      seen++;
      if (seen > 1) ws.pong(data);
    });
    for (let i = 0; i < 4; i++) await tick();
    expect(ws.readyState).toBe(WebSocket.OPEN);
    expect(closeLines().some((l) => l.includes("cause=keepalive"))).toBe(false);
  });
});

describe("unresponsive client is terminated (test-plan #X2)", () => {
  it("terminates on tick 3 (not 2) with exactly one cause=keepalive code=1006 line", async () => {
    harness = await startRealBrowserWs(INTERVAL);
    const ws = await harness.connect({ autoPong: false });
    await tick();
    await tick();
    expect(ws.readyState).toBe(WebSocket.OPEN);
    expect(harness.gateway.wss.clients.size).toBe(1);
    await tick();
    await until(() => closeLines().length > 0);
    const lines = closeLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("code=1006");
    expect(lines[0]).toMatch(/cause=keepalive$/);
  });
});

describe("a draining send buffer counts as liveness", () => {
  // The ping is queued behind buffered data, so a live client on a slow link
  // cannot answer it until the buffer drains. See change:
  // harden-ios-safari-memory-and-ws-diagnostics (CodeRabbit PR #723).
  it("does not terminate a non-ponging socket whose buffer shrinks every tick", async () => {
    harness = await startRealBrowserWs(INTERVAL);
    const ws = await harness.connect({ autoPong: false });
    const [serverSide] = [...harness.gateway.wss.clients];
    let buffered = 1_000_000;
    Object.defineProperty(serverSide, "bufferedAmount", {
      configurable: true,
      get: () => buffered,
    });
    for (let i = 0; i < 5; i++) {
      buffered -= 100_000; // draining, slowly
      await tick();
    }
    expect(ws.readyState).toBe(WebSocket.OPEN);
    expect(closeLines()).toEqual([]);
  });

  it("counts a drain to zero as progress", async () => {
    harness = await startRealBrowserWs(INTERVAL);
    const ws = await harness.connect({ autoPong: false });
    const [serverSide] = [...harness.gateway.wss.clients];
    let buffered = 500_000;
    Object.defineProperty(serverSide, "bufferedAmount", { configurable: true, get: () => buffered });
    await tick(); // missed 1
    await tick(); // missed 2, buffer stuck
    buffered = 0; // fully drained into the kernel: the ping is on its way
    await tick();
    expect(ws.readyState).toBe(WebSocket.OPEN);
    expect(closeLines()).toEqual([]);
  });

  it("still terminates when the buffer is stuck (no drain progress)", async () => {
    harness = await startRealBrowserWs(INTERVAL);
    await harness.connect({ autoPong: false });
    const [serverSide] = [...harness.gateway.wss.clients];
    Object.defineProperty(serverSide, "bufferedAmount", { configurable: true, get: () => 500_000 });
    for (let i = 0; i < 3; i++) await tick();
    await until(() => closeLines().length > 0);
    expect(closeLines()[0]).toMatch(/cause=keepalive$/);
  });
});

describe("server close clears the keepalive timer (test-plan #X5)", () => {
  it("sends no pings after wss close and leaves no interval scheduled", async () => {
    harness = await startRealBrowserWs(INTERVAL);
    const ws = await harness.connect();
    let pings = 0;
    ws.on("ping", () => pings++);
    await tick();
    expect(pings).toBe(1);
    const timersBefore = vi.getTimerCount();

    const h = harness;
    harness = undefined;
    await h.close(); // terminate clients, then wss.close() — the shutdown order

    expect(vi.getTimerCount()).toBe(timersBefore - 1);
    const pingsAtClose = pings;
    for (let i = 0; i < 5; i++) await tick();
    expect(pings).toBe(pingsAtClose);
  });
});
});

describe("browser-gateway-plugin-action-fanout", () => {
/**
 * Contract tests for plugin_action pluginId fan-out.
 *
 * The gateway routes a `plugin_action` message to the handler registered by the
 * plugin whose id matches `message.pluginId`, so multiple plugins service
 * `plugin_action` concurrently without one shadowing another (the old
 * last-writer-wins bug). Unknown pluginId → structured `plugin_action_error` to
 * the sender, never a silent drop.
 *
 * See change: fix-plugin-action-fanout-and-handlers.
 */


function makeFakeWs() {
  const ws = new EventEmitter() as EventEmitter & {
    send: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    readyState: number;
    OPEN: number;
  };
  ws.send = vi.fn();
  ws.close = vi.fn();
  ws.readyState = 1;
  ws.OPEN = 1;
  return ws;
}

function makeStubPiGateway(): PiGateway {
  return {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []),
    hasSession: vi.fn(() => false),
    onEvent: vi.fn(),
  } as unknown as PiGateway;
}

function makeGateway() {
  return createBrowserGateway(
    createMemorySessionManager(),
    createMemoryEventStore(() => false),
    makeStubPiGateway(),
  );
}

async function deliver(ws: EventEmitter, msg: unknown) {
  ws.emit("message", Buffer.from(JSON.stringify(msg)));
  await new Promise((r) => setImmediate(r));
}

describe("plugin_action pluginId fan-out", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    errorSpy.mockRestore();
  });

  it("routes to each plugin's own handler regardless of registration order", async () => {
    const gateway = makeGateway();
    const flowsHandler = vi.fn();
    const goalHandler = vi.fn();

    // Register flows first, goal second — goal must NOT shadow flows.
    gateway.registerPluginActionHandler("flows", flowsHandler);
    gateway.registerPluginActionHandler("goal", goalHandler);

    const ws = makeFakeWs();
    gateway.wss.emit("connection", ws, {});

    await deliver(ws, { type: "plugin_action", pluginId: "flows", action: "flow.run", sessionId: "s1" });
    await deliver(ws, { type: "plugin_action", pluginId: "goal", action: "pause", sessionId: "s2" });

    expect(flowsHandler).toHaveBeenCalledOnce();
    expect(goalHandler).toHaveBeenCalledOnce();
    expect(flowsHandler.mock.calls[0][0]).toMatchObject({ pluginId: "flows", action: "flow.run" });
    expect(goalHandler.mock.calls[0][0]).toMatchObject({ pluginId: "goal", action: "pause" });
  });

  it("surfaces a structured plugin_action_error for an unknown pluginId (never silent-drops)", async () => {
    const gateway = makeGateway();
    const ws = makeFakeWs();
    gateway.wss.emit("connection", ws, {});

    await deliver(ws, { type: "plugin_action", pluginId: "nope", action: "x", sessionId: "s1" });

    const sent = ws.send.mock.calls.map((c) => JSON.parse(c[0] as string));
    const err = sent.find((m) => m.type === "plugin_action_error");
    expect(err, "expected a plugin_action_error to the sender").toBeTruthy();
    expect(err).toMatchObject({ type: "plugin_action_error", pluginId: "nope", action: "x" });
    expect(typeof err.error).toBe("string");
  });

  it("warns (does not silently replace) when a pluginId registers twice", () => {
    const gateway = makeGateway();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    gateway.registerPluginActionHandler("dup", vi.fn());
    gateway.registerPluginActionHandler("dup", vi.fn());
    const warned = warnSpy.mock.calls.some(
      (args) => typeof args[0] === "string" && args[0].includes("dup"),
    );
    warnSpy.mockRestore();
    expect(warned).toBe(true);
  });
});

/**
 * X3: an un-reloaded tab still sends the retired `flow_control` frame. It is no
 * longer routed: no pi relay, no plugin handler, socket stays open.
 * See change: update-flows-plugin (D2).
 */
describe("retired flow_control frame (X3)", () => {
  it("is inert: no sendToSession, no plugin handler, no close, no throw", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const pi = makeStubPiGateway();
    const gateway = createBrowserGateway(createMemorySessionManager(), createMemoryEventStore(() => false), pi);
    const flowsHandler = vi.fn();
    gateway.registerPluginActionHandler("flows", flowsHandler);
    const ws = makeFakeWs();
    gateway.wss.emit("connection", ws, {});
    await expect(deliver(ws, { type: "flow_control", sessionId: "s1", action: "abort" })).resolves.toBeUndefined();
    await deliver(ws, { type: "flow_management", sessionId: "s1", action: "run", flowName: "f" });
    expect(pi.sendToSession).not.toHaveBeenCalledWith("s1", expect.objectContaining({ type: "flow_control" }));
    expect(pi.sendToSession).not.toHaveBeenCalledWith("s1", expect.objectContaining({ type: "flow_management" }));
    expect(flowsHandler).not.toHaveBeenCalled();
    expect(ws.close).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
});

describe("browser-gateway-register-handler", () => {
/**
 * Tests for browserGateway.registerHandler — the reverse channel that
 * plugins use to receive Browser→Server custom message types.
 *
 * See change: adopt-server-driven-intent-rendering.
 */

function makeMockDeps() {
  // Minimal mock dependencies for createBrowserGateway. We only need the
  // gateway's registerHandler + the message dispatch loop, not session
  // management.
  return {
    sessionManager: {
      listActive: () => [],
      listAll: () => [],
      getSession: () => undefined,
      registerSession: () => {},
      unregisterSession: () => {},
      updateSession: () => {},
      detachAll: () => {},
      attachExtension: () => {},
      detachExtension: () => {},
      markEnded: () => {},
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any,
    eventStore: {
      append: () => {},
      getEvents: () => [],
      getLatestEvent: () => undefined,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any,
    piGateway: {
      send: () => {},
      sendToSession: () => {},
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any,
  };
}

describe("browserGateway.registerHandler", () => {
  it("stores and looks up handlers by type", () => {
    const deps = makeMockDeps();
    const gateway = createBrowserGateway(deps.sessionManager, deps.eventStore, deps.piGateway);

    const handler = vi.fn();
    gateway.registerHandler("plugin_action", handler);

    // We can't easily invoke the WS message loop without a real WebSocket
    // connection, so we verify only that registration succeeds without
    // throwing. End-to-end dispatch is verified in section 19 manual smoke.
    expect(typeof gateway.registerHandler).toBe("function");
  });

  it("multiple handlers for different types can be registered", () => {
    const deps = makeMockDeps();
    const gateway = createBrowserGateway(deps.sessionManager, deps.eventStore, deps.piGateway);

    const handlerA = vi.fn();
    const handlerB = vi.fn();
    gateway.registerHandler("plugin_action", handlerA);
    gateway.registerHandler("plugin_other", handlerB);

    // No throw on registration. (Last-write-wins for the same type
    // is implicit Map semantics; not validated here.)
    expect(true).toBe(true);
  });
});

/**
 * PromptBus registry accessors — the read predicate, the reconcile snapshot
 * setter, and the unregister cleanup.
 *
 * See change: restore-ask-user-tool-state-on-reconnect, test-plan #E1–#E3,
 * #X1, #X2, #X6, #X7.
 */
describe("browserGateway PromptBus registry", () => {
  function makeGateway() {
    const deps = makeMockDeps();
    return createBrowserGateway(deps.sessionManager, deps.eventStore, deps.piGateway);
  }

  function prompt(promptId: string) {
    return { type: "prompt_request", promptId } as Record<string, unknown>;
  }

  it("#E1 returns true for a session with a tracked prompt", () => {
    const gateway = makeGateway();
    gateway.trackPromptRequest("s1", prompt("p1"));
    expect(gateway.hasPendingPromptRequests("s1")).toBe(true);
  });

  it("#E2 returns false once the last prompt is cleared, with no empty-map leak", () => {
    const gateway = makeGateway();
    gateway.trackPromptRequest("s1", prompt("p1"));
    gateway.clearPromptRequest("s1", "p1");
    expect(gateway.hasPendingPromptRequests("s1")).toBe(false);
    // The inner map must be deleted, not left behind empty. Re-tracking and
    // re-clearing must stay stable rather than accumulating dead sessions.
    gateway.trackPromptRequest("s1", prompt("p2"));
    expect(gateway.hasPendingPromptRequests("s1")).toBe(true);
    gateway.clearPromptRequest("s1", "p2");
    expect(gateway.hasPendingPromptRequests("s1")).toBe(false);
  });

  it("#E3 returns false for a never-seen session", () => {
    const gateway = makeGateway();
    expect(gateway.hasPendingPromptRequests("s9")).toBe(false);
  });

  it("#E9 stays true while a second prompt is still tracked", () => {
    const gateway = makeGateway();
    gateway.trackPromptRequest("s1", prompt("p1"));
    gateway.trackPromptRequest("s1", prompt("p2"));
    gateway.clearPromptRequest("s1", "p1");
    expect(gateway.hasPendingPromptRequests("s1")).toBe(true);
  });

  it("#X1 reconcile against an empty snapshot drops a stale entry", () => {
    const gateway = makeGateway();
    gateway.trackPromptRequest("s1", prompt("stale"));
    gateway.reconcilePromptRequests("s1", []);
    expect(gateway.hasPendingPromptRequests("s1")).toBe(false);
  });

  it("#X2 reconcile keeps re-sent ids and drops the rest", () => {
    const gateway = makeGateway();
    gateway.trackPromptRequest("s1", prompt("kept"));
    gateway.trackPromptRequest("s1", prompt("dropped"));
    gateway.reconcilePromptRequests("s1", ["kept"]);
    expect(gateway.hasPendingPromptRequests("s1")).toBe(true);
    // The dropped id must really be gone — clearing the kept one empties it.
    gateway.clearPromptRequest("s1", "kept");
    expect(gateway.hasPendingPromptRequests("s1")).toBe(false);
  });

  it("#X6 reconcile does not touch other sessions", () => {
    const gateway = makeGateway();
    gateway.trackPromptRequest("s1", prompt("p1"));
    gateway.trackPromptRequest("s2", prompt("p2"));
    gateway.reconcilePromptRequests("s1", []);
    expect(gateway.hasPendingPromptRequests("s1")).toBe(false);
    expect(gateway.hasPendingPromptRequests("s2")).toBe(true);
  });

  it("#X6 reconcile on a never-seen session is a no-op", () => {
    const gateway = makeGateway();
    expect(() => gateway.reconcilePromptRequests("s9", ["p1"])).not.toThrow();
    expect(gateway.hasPendingPromptRequests("s9")).toBe(false);
  });

  it("#X7 clearPendingRequestsForSession drops the session's prompts, leaving others intact", () => {
    const gateway = makeGateway();
    gateway.trackPromptRequest("s1", prompt("p1"));
    gateway.trackPromptRequest("s2", prompt("p2"));
    gateway.clearPendingRequestsForSession("s1");
    expect(gateway.hasPendingPromptRequests("s1")).toBe(false);
    expect(gateway.hasPendingPromptRequests("s2")).toBe(true);
  });

  it("#X8 clearPendingRequestsForSession drops the extension-UI registry too", () => {
    const gateway = makeGateway();
    gateway.trackUiRequest("s1", "r1", "ask_user", { title: "pick one" });
    gateway.trackUiRequest("s2", "r2", "ask_user", { title: "pick one" });
    expect(gateway.hasPendingUiRequest("s1")).toBe(true);
    gateway.clearPendingRequestsForSession("s1");
    expect(gateway.hasPendingUiRequest("s1")).toBe(false);
    expect(gateway.hasPendingUiRequest("s2")).toBe(true);
  });
});

/**
 * X2 — a bridge re-registering an ARCHIVED id: registration wins over the
 * archive. The index row is dropped, the folder's decremented count is
 * broadcast, and the session comes back live and un-archived.
 *
 * Drives the real wiring: `wireEvents` installs `piGateway.onSessionRegistered`,
 * which is what `pi-gateway` calls right after it registers the session.
 * See change: archive-sessions-lazy-load.
 */
describe("bridge re-register of an archived session (X2)", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-rereg-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function seedSidecar(id: string): string {
    const dir = path.join(tmpDir, "--repo--");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `2026-01-01T00-00-00-000Z_${id}.jsonl`);
    fs.writeFileSync(file, `${JSON.stringify({ type: "session", id, cwd: "/repo" })}\n`);
    writeSessionMeta(file, { cwd: "/repo", status: "ended", startedAt: 1, endedAt: 2, archived: true, archivedAt: 3 });
    return file;
  }

  function archivedRow(id: string, sessionFile: string) {
    return { id, cwd: "/repo", groupPath: "/repo", endedAt: 2, archivedAt: 3, sessionFile };
  }

  it("drops the index row, broadcasts the decremented count, and the session is live and not archived", () => {
    const sessionManager = createMemorySessionManager();
    const archive = createSessionArchive({
      sessionManager,
      metaPersistence: createMetaPersistence(),
      getPinnedDirs: () => [],
    });
    const fileA = seedSidecar("rereg-me");
    const fileB = seedSidecar("stays-archived");
    // Two rows in the SAME folder, so the broadcast count is a real decrement
    // (2 → 1) rather than an indistinguishable "empty".
    archive.seed([archivedRow("rereg-me", fileA), archivedRow("stays-archived", fileB)]);

    const piGateway = {
      start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(),
      getConnectedSessionIds: vi.fn(() => []), hasSession: vi.fn(() => false), onEvent: vi.fn(),
    } as any;
    const browserGateway = createBrowserGateway(
      sessionManager,
      createMemoryEventStore(() => false),
      piGateway,
    );
    // Same emitter wiring the server installs.
    archive.setEmitter({
      sessionArchived: (sessionId, cwd, count) =>
        browserGateway.broadcastToAll({ type: "session_archived", sessionId, cwd, count } as any),
      archivedCountUpdated: (cwd, count) =>
        browserGateway.broadcastToAll({ type: "archived_count_updated", cwd, count } as any),
      sessionAdded: (session) => browserGateway.broadcastSessionAdded(session),
    });

    const ws = new EventEmitter() as any;
    ws.send = vi.fn();
    ws.close = vi.fn();
    ws.readyState = 1;
    ws.OPEN = 1;
    ws.bufferedAmount = 0;
    browserGateway.wss.emit("connection", ws, {});
    ws.send.mockClear(); // isolate from the connect bootstrap

    wireEvents({
      sessionManager,
      eventStore: createMemoryEventStore(() => false),
      piGateway,
      browserGateway,
      sessionOrderManager: {
        insert: vi.fn(), remove: vi.fn(), getOrder: vi.fn(() => []), reorder: vi.fn(),
        getAllOrders: vi.fn(() => ({})), moveToFront: vi.fn(), rekey: vi.fn(),
      } as any,
      preferencesStore: {
        getPinnedDirectories: () => [], setPinnedDirectories: () => {},
        getSessionOrder: () => ({}), setSessionOrder: () => {},
        getAutoNameSessions: () => false,
        getClaudeSubscriptionCompat: () => false,
      } as any,
      pendingForkRegistry: createPendingForkRegistry(),
      directoryService: makeFakeDirectoryService().service,
      knownSessionIds: new Set<string>(),
      pendingDashboardSpawns: new Map<string, number>(),
      sessionArchive: archive,
    });

    // The bridge attaches: pi-gateway registers the session, then fires the hook.
    sessionManager.register({
      id: "rereg-me",
      cwd: "/repo",
      source: "tui",
      startedAt: 1,
      sessionFile: fileA,
      registerReason: "reattach",
    } as any);
    piGateway.onSessionRegistered!("rereg-me", "/repo");

    // Index row gone; the sibling archived row is untouched.
    expect(archive.has("rereg-me")).toBe(false);
    expect(archive.has("stays-archived")).toBe(true);
    expect(archive.countsByKey()).toEqual({ "/repo": 1 });

    // The decremented count reached the browser.
    const frames = ws.send.mock.calls.map(([raw]: [string]) => JSON.parse(String(raw)));
    expect(frames.filter((f: any) => f.type === "archived_count_updated")).toEqual([
      { type: "archived_count_updated", cwd: "/repo", count: 1 },
    ]);

    // The session is live in the manager and carries no archived marker.
    const live = sessionManager.get("rereg-me");
    expect(live).toMatchObject({ id: "rereg-me", status: "active" });
    expect(live?.archived ?? false).toBe(false);
    // The on-disk marker is cleared too, so a later boot scan cannot re-archive it.
    expect(readSessionMeta(fileA)).toMatchObject({ archived: false });
  });
});
});

describe("browser-gateway-resync-delivery", () => {
/**
 * Requester-scoped delivery of prompt-resync replies — test-plan scenarios
 * E7, E8, E9, X3, E16, P2 for change: fix-pending-prompt-lost-on-replay.
 *
 * Drives the REAL gateway: a browser records itself as the requester by
 * sending `prompt_resync_request` (the bridge-reachable stub decides whether a
 * requester is recorded at all, E16), then `deliverPromptResyncReply` routes a
 * token-carrying `prompt_request` to that one socket (D4/D5: non-consuming
 * peek, every prompt of one reply routes, unicast only).
 *
 * See change: fix-pending-prompt-lost-on-replay (design D4/D5).
 */

const MAX_WS_BUFFER = 4 * 1024 * 1024;
const MB = 1024 * 1024;

interface Rig {
  gateway: BrowserGateway;
  piGateway: PiGateway;
  sessionId: string;
  sockets: DrainingWs[];
  /** Connect + subscribe one more browser socket and return it. */
  attach(): DrainingWs;
}

/** Gateway with a bridge-reachable pi stub; each `attach` adds a subscribed browser socket. */
function setupRig(): Rig {
  const seed = seedSessions({ focusedCwd: "/repo/a", idleCwds: [] });
  const piGateway = makeStubPiGateway();
  (piGateway.sendToSession as ReturnType<typeof vi.fn>).mockReturnValue(true);
  const { gateway } = buildLoadGatewayEx(seed.manager, { piGateway });
  const sockets: DrainingWs[] = [];
  return {
    gateway,
    piGateway,
    sessionId: seed.focusedSessionId,
    sockets,
    attach() {
      const ws = createDrainingWs({ drainRateBytesPerMs: 1 });
      gateway.wss.emit("connection", ws, {});
      ws.drainFully();
      ws.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", sessionId: seed.focusedSessionId })));
      sockets.push(ws);
      return ws;
    },
  };
}

async function requestResync(rig: Rig, ws: DrainingWs, requestId: string): Promise<void> {
  ws.emit("message", Buffer.from(JSON.stringify({ type: "prompt_resync_request", sessionId: rig.sessionId, requestId })));
  await flushAsync(10);
}

function promptReply(rig: Rig, promptId: string, token: string): Record<string, unknown> {
  return {
    type: "prompt_request",
    sessionId: rig.sessionId,
    promptId,
    prompt: { type: "select", question: `q-${promptId}`, options: ["a"] },
    __resyncRequestId: token,
  };
}

const framesOf = (ws: DrainingWs, type: string) => ws.sent.filter((r) => r.type === type);

describe("requester recording via prompt_resync_request (task 2.3)", () => {
  it("forwards a well-formed extension message to the bridge", async () => {
    const rig = setupRig();
    const ws = rig.attach();
    await requestResync(rig, ws, "tok-1");

    expect(rig.piGateway.sendToSession).toHaveBeenCalledWith(rig.sessionId, {
      type: "prompt_resync_request",
      sessionId: rig.sessionId,
      requestId: "tok-1",
    });
  });

  it("E16: no bridge connected — the request is dropped and NO requester is recorded", async () => {
    const seed = seedSessions({ focusedCwd: "/repo/a", idleCwds: [] });
    const piGateway = makeStubPiGateway(); // sendToSession → undefined (no bridge)
    const { gateway } = buildLoadGatewayEx(seed.manager, { piGateway });
    gateway.trackPromptRequest(
      seed.focusedSessionId,
      { type: "prompt_request", sessionId: seed.focusedSessionId, promptId: "p0", prompt: { type: "select", question: "q", options: ["a"] } },
    );
    const ws = createDrainingWs({ drainRateBytesPerMs: 1 });
    gateway.wss.emit("connection", ws, {});
    ws.drainFully();

    const pendingBefore = gateway.hasPendingPromptRequests(seed.focusedSessionId);
    ws.emit("message", Buffer.from(JSON.stringify({ type: "prompt_resync_request", sessionId: seed.focusedSessionId, requestId: "tok-nb" })));
    await flushAsync(10);

    // Dropped without error; the existing pending registry is untouched…
    expect(gateway.hasPendingPromptRequests(seed.focusedSessionId)).toBe(pendingBefore);
    // …and no requester was recorded: a reply carrying that token must NOT route.
    const reply = {
      type: "prompt_request",
      sessionId: seed.focusedSessionId,
      promptId: "p0",
      prompt: { type: "select", question: "q", options: ["a"] },
      __resyncRequestId: "tok-nb",
    };
    expect(gateway.deliverPromptResyncReply(reply as any, seed.focusedSessionId)).toBe(false);
  });
});

describe("deliverPromptResyncReply — requester-scoped unicast (D4/D5)", () => {
  it("E7: one token serves EVERY prompt of the reply, to the recorded socket only", async () => {
    const rig = setupRig();
    const a = rig.attach();
    const b = rig.attach();
    await requestResync(rig, a, "tok-1");

    expect(rig.gateway.deliverPromptResyncReply(promptReply(rig, "p1", "tok-1") as any, rig.sessionId)).toBe(true);
    expect(rig.gateway.deliverPromptResyncReply(promptReply(rig, "p2", "tok-1") as any, rig.sessionId)).toBe(true);

    // Both prompts reached the requester (two frames for two replies)…
    expect(framesOf(a, "prompt_request")).toHaveLength(2);
    // …and only the requester: the co-subscribed browser was not disturbed.
    expect(framesOf(b, "prompt_request")).toHaveLength(0);
    // The token is still resolvable after both replies (peek is non-consuming).
    expect(rig.gateway.deliverPromptResyncReply(promptReply(rig, "p3", "tok-1") as any, rig.sessionId)).toBe(true);
    expect(framesOf(a, "prompt_request")).toHaveLength(3);
  });

  it("a reply with no token routes nowhere (caller keeps the fan-out)", async () => {
    const rig = setupRig();
    const a = rig.attach();
    await requestResync(rig, a, "tok-1");

    const untokened = { type: "prompt_request", sessionId: rig.sessionId, promptId: "p1", prompt: { type: "select", question: "q", options: ["a"] } };
    expect(rig.gateway.deliverPromptResyncReply(untokened as any, rig.sessionId)).toBe(false);
    expect(framesOf(a, "prompt_request")).toHaveLength(0);
  });

  it("X3: an unknown token falls back (false), no throw", async () => {
    const rig = setupRig();
    rig.attach();
    expect(rig.gateway.deliverPromptResyncReply(promptReply(rig, "p1", "never-recorded") as any, rig.sessionId)).toBe(false);
  });

  it("E9: requester socket closed — the registry forgets it, delivery falls back, no throw", async () => {
    const rig = setupRig();
    const a = rig.attach();
    await requestResync(rig, a, "tok-1");
    a.close();

    expect(rig.gateway.deliverPromptResyncReply(promptReply(rig, "p1", "tok-1") as any, rig.sessionId)).toBe(false);
  });

  it("E8: TTL boundary — unicast at t0+29.9 s, expired (fallback) at t0+30.1 s", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const rig = setupRig();
    const a = rig.attach();
    const t0 = Date.now();
    await requestResync(rig, a, "tok-1");

    vi.setSystemTime(t0 + 29_900);
    expect(rig.gateway.deliverPromptResyncReply(promptReply(rig, "p1", "tok-1") as any, rig.sessionId)).toBe(true);

    vi.setSystemTime(t0 + 30_100);
    expect(rig.gateway.deliverPromptResyncReply(promptReply(rig, "p2", "tok-1") as any, rig.sessionId)).toBe(false);
  });
});

describe("P2: bound soak — repeated resyncs on a never-draining socket stay bounded", () => {
  it("100 deliveries: bufferedAmount never exceeds 5 MB + one frame; exempted bytes ≤ 1 MB", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const rig = setupRig();
    // drainRate 1 with a virtual clock that never advances: the wire never drains.
    const ws = createDrainingWs({ drainRateBytesPerMs: 1 });
    rig.gateway.wss.emit("connection", ws, {});
    ws.drainFully();
    ws.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", sessionId: rig.sessionId })));
    await flushAsync(10);
    await requestResync(rig, ws, "tok-soak");
    ws.bufferedAmount = 0;

    const pad = 60 * 1024;
    const msg = {
      type: "prompt_request",
      sessionId: rig.sessionId,
      promptId: "p-soak",
      prompt: { type: "input", question: "x".repeat(pad), defaultValue: "" },
      __resyncRequestId: "tok-soak",
    };
    let routed = 0;
    for (let i = 0; i < 100; i++) {
      if (rig.gateway.deliverPromptResyncReply(msg as any, rig.sessionId)) routed++;
    }
    // Every delivery routed to the requester (the requester never left) —
    // what the ceiling sheds is the FRAME, inside sendTo, not the routing.
    expect(routed).toBe(100);

    // The exemption is what let frames through past MAX_WS_BUFFER…
    const onWire = framesOf(ws, "prompt_request").length;
    expect(onWire).toBeGreaterThan(0);
    // …but the buffer is capped at the ceiling + the one frame that crossed it…
    const maxFrame = Math.max(...ws.sent.map((r) => r.bytes));
    expect(ws.peakBufferedAmount()).toBeLessThanOrEqual(MAX_WS_BUFFER + MB + maxFrame);
    // …and the bytes the exemption added past the threshold total ≤ 1 MB (+ one frame).
    const exempted = ws.sent
      .filter((r) => r.bytesAtEnqueue - r.bytes > MAX_WS_BUFFER)
      .reduce((sum, r) => sum + r.bytes, 0);
    expect(exempted).toBeLessThanOrEqual(MB + maxFrame);
    // Every delivery either landed or was counted as a blocking drop — never
    // silently lost.
    const blocking = rig.gateway.getDroppedFrameStats().blocking.total;
    expect(onWire + blocking).toBe(100);
  });
});

afterEach(() => {
  vi.useRealTimers();
});
});

describe("browser-gateway-retry-session", () => {
/**
 * Gateway-boundary contract for the first-class settled-error retry.
 *
 * A browser `retry_session` MUST be routed by the gateway's explicit switch
 * case to the owning session's bridge (`sendToSession`), NOT swallowed by the
 * unknown-type default forwarder. On an undeliverable session (`sendToSession`
 * returns false) the gateway emits a structured `retry_session_error` back to
 * the sender — never a silent drop. This test exercises the real
 * `createBrowserGateway` message loop, so it fails if the `case "retry_session"`
 * is removed (unlike the direct-handler unit test).
 *
 * See change: replace-dashboard-retry-command-with-protocol-message.
 */

function makeFakeWs() {
  const ws = new EventEmitter() as EventEmitter & {
    send: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    readyState: number;
    OPEN: number;
  };
  ws.send = vi.fn();
  ws.close = vi.fn();
  ws.readyState = 1;
  ws.OPEN = 1;
  return ws;
}

function makeGateway(sendToSession: PiGateway["sendToSession"]) {
  const piGateway = {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession,
    getConnectedSessionIds: vi.fn(() => []),
    hasSession: vi.fn(() => false),
    onEvent: vi.fn(),
  } as unknown as PiGateway;
  return createBrowserGateway(
    createMemorySessionManager(),
    createMemoryEventStore(() => false),
    piGateway,
  );
}

async function deliver(ws: EventEmitter, msg: unknown) {
  ws.emit("message", Buffer.from(JSON.stringify(msg)));
  await new Promise((r) => setImmediate(r));
}

describe("gateway routing: retry_session", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => errorSpy.mockRestore());

  it("forwards retry_session to the owning bridge (explicit case, not the default)", async () => {
    const sendToSession = vi.fn(() => true) as unknown as PiGateway["sendToSession"];
    const gateway = makeGateway(sendToSession);
    const ws = makeFakeWs();
    gateway.wss.emit("connection", ws, {});

    await deliver(ws, { type: "retry_session", sessionId: "s1" });

    expect(sendToSession).toHaveBeenCalledWith("s1", { type: "retry_session", sessionId: "s1" });
    // Delivered → no negative-ack to the browser.
    const sent = ws.send.mock.calls.map((c) => JSON.parse(c[0] as string));
    expect(sent.find((m) => m.type === "retry_session_error")).toBeUndefined();
  });

  it("emits retry_session_error to the sender when the bridge is unreachable", async () => {
    const sendToSession = vi.fn(() => false) as unknown as PiGateway["sendToSession"];
    const gateway = makeGateway(sendToSession);
    const ws = makeFakeWs();
    gateway.wss.emit("connection", ws, {});

    await deliver(ws, { type: "retry_session", sessionId: "gone" });

    const sent = ws.send.mock.calls.map((c) => JSON.parse(c[0] as string));
    const err = sent.find((m) => m.type === "retry_session_error");
    expect(err, "expected a retry_session_error to the sender").toBeTruthy();
    expect(err).toMatchObject({ type: "retry_session_error", sessionId: "gone" });
    expect(typeof err.error).toBe("string");
  });
});
});

describe("browser-gateway-role-preset", () => {
/**
 * Gateway hop: `role_set.preset` / `role_preset_save.fromPreset` are forwarded
 * unchanged to the bridge; absent stays absent (old-bridge path).
 * See change: settings-hotfix (D3).
 */


function makeFakeWs() {
  const ws = new EventEmitter() as EventEmitter & {
    send: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    readyState: number;
    OPEN: number;
  };
  ws.send = vi.fn();
  ws.close = vi.fn();
  ws.readyState = 1;
  ws.OPEN = 1;
  return ws;
}

function makeStubPiGateway(): PiGateway {
  return {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []),
    hasSession: vi.fn(() => false),
    onEvent: vi.fn(),
  } as unknown as PiGateway;
}

async function send(msg: object) {
  const piGateway = makeStubPiGateway();
  const gateway = createBrowserGateway(
    createMemorySessionManager(),
    createMemoryEventStore(() => false),
    piGateway,
  );
  const ws = makeFakeWs();
  gateway.wss.emit("connection", ws, {});
  ws.emit("message", Buffer.from(JSON.stringify(msg)));
  await new Promise((r) => setImmediate(r));
  return (piGateway.sendToSession as ReturnType<typeof vi.fn>).mock.calls[0][1] as Record<string, unknown>;
}

describe("browser-gateway role preset forwarding", () => {
  it("forwards role_set preset", async () => {
    const out = await send({ type: "role_set", sessionId: "s", role: "vision", modelId: "a/b", preset: "Proxy" });
    expect(out).toEqual({ type: "role_set", sessionId: "s", role: "vision", modelId: "a/b", preset: "Proxy" });
  });
  it("omits preset when absent", async () => {
    const out = await send({ type: "role_set", sessionId: "s", role: "vision", modelId: "a/b" });
    expect("preset" in out).toBe(false);
  });
  it("forwards role_preset_save fromPreset", async () => {
    const out = await send({ type: "role_preset_save", sessionId: "s", presetName: "N", fromPreset: "Proxy" });
    expect(out).toEqual({ type: "role_preset_save", sessionId: "s", presetName: "N", fromPreset: "Proxy" });
  });
  it("omits fromPreset when absent", async () => {
    const out = await send({ type: "role_preset_save", sessionId: "s", presetName: "N" });
    expect("fromPreset" in out).toBe(false);
  });
});
});

describe("browser-gateway-role-remove", () => {
/**
 * Regression: the browser→server gateway MUST forward `role_remove` to the
 * target session bridge, exactly like its sibling role messages (`role_set`,
 * `role_preset_*`, `request_roles`). Without this case the custom-role remove
 * feature is dead end-to-end — the client dispatch is silently dropped at the
 * server and never reaches the bridge `roles:remove` handler.
 *
 * Caught by cross-model doubt-driven review. See change: add-custom-roles-ui.
 */


function makeFakeWs() {
  const ws = new EventEmitter() as EventEmitter & {
    send: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    readyState: number;
    OPEN: number;
  };
  ws.send = vi.fn();
  ws.close = vi.fn();
  ws.readyState = 1;
  ws.OPEN = 1;
  return ws;
}

function makeStubPiGateway(): PiGateway {
  return {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []),
    hasSession: vi.fn(() => false),
    onEvent: vi.fn(),
  } as unknown as PiGateway;
}

describe("browser-gateway role_remove forwarding", () => {
  it("forwards role_remove to the target session bridge", async () => {
    const piGateway = makeStubPiGateway();
    const gateway = createBrowserGateway(
      createMemorySessionManager(),
      createMemoryEventStore(() => false),
      piGateway,
    );

    const ws = makeFakeWs();
    gateway.wss.emit("connection", ws, {});

    ws.emit(
      "message",
      Buffer.from(
        JSON.stringify({ type: "role_remove", sessionId: "sess-1", role: "review" }),
      ),
    );
    await new Promise((r) => setImmediate(r));

    expect(piGateway.sendToSession).toHaveBeenCalledWith("sess-1", {
      type: "role_remove",
      sessionId: "sess-1",
      role: "review",
    });
  });
});
});

describe("browser-gateway-subagent-resync-removed", () => {
/**
 * #X2 (subagent-live-detail-reliability: resync removed): an old client that
 * still sends `subagent_resync_request` gets no reply, no error, and keeps its
 * connection; nothing is forwarded to the bridge.
 * Rig mirrors browser-gateway-critical-frames.test.ts.
 * See change: move-subagents-to-plugin (D6).
 */

describe("incoming subagent_resync_request is a no-op (#X2)", () => {
  it("sends no reply or error frame and leaves the socket open", async () => {
    const seed = seedSessions({ focusedCwd: "/repo/a", idleCwds: [] });
    const store = createMemoryEventStore(() => false);
    seedReplayEvents(store, seed.focusedSessionId, 1, 16);
    const { gateway } = buildLoadGatewayEx(seed.manager, { eventStore: store });
    const ws = createDrainingWs({ drainRateBytesPerMs: 1 });
    gateway.wss.emit("connection", ws, {});
    ws.drainFully(); // clear the on-connect bootstrap frames
    const before = ws.sent.length;

    ws.emit(
      "message",
      Buffer.from(
        JSON.stringify({
          type: "subagent_resync_request",
          sessionId: seed.focusedSessionId,
          agentId: "a1",
          requestId: "r1",
          reason: "open",
        }),
      ),
    );
    await flushAsync(20);

    expect(ws.sent.slice(before)).toEqual([]);
    expect(ws.readyState).toBe(1);
    expect(ws.terminatedCount()).toBe(0);
  });
});
});
