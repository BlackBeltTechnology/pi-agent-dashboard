/**
 * Consolidated event tiny satellite tests (merged from 8 files).
 */

import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { readSessionMeta } from "@blackbelt-technology/pi-dashboard-shared/session-meta.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { getAuthStatus } from "../auth/provider-auth-storage.js";
import { wireEvents } from "../event-wiring.js";
import { _resetForTests, getLatestCatalogue } from "../package/provider-catalogue-cache.js";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createPendingForkRegistry } from "../pending/pending-fork-registry.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { _resetForwardedReloads, type DispatchReloadContext, dispatchReload } from "../rpc-keeper/dispatch-reload.js";
import { createServer, type DashboardServer } from "../server.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { proofWebSocket } from "../test-support/local-credential-stamp.js";
import { makeFakeDirectoryService } from "./helpers/load-fixtures.js";

describe("event-wiring-dispatch-tombstone", () => {
/**
 * Tombstone regression tests for the retired `dispatch_extension_command`
 * message (test-plan F3, X4).
 *
 * The bridge dispatches extension slash commands in-process now, so the only
 * producer left is a bridge that was NOT reloaded after this server restarted.
 * The tombstone must answer with a TERMINAL `command_feedback` error that is
 * PERSISTED and BROADCAST — a broadcast-only terminal would re-create the
 * stuck "in progress" pill on browser reattach, which is exactly why the
 * deleted `dispatch-router.ts` stored before broadcasting.
 *
 * Harness: `browser-gateway-register-handler.test.ts` for the `wireEvents`
 * dependency stub, and the (now deleted) `dispatch-extension-command-router`
 * test for the `insertEvent` + `broadcastEvent` spy shape.
 *
 * See change: retire-slash-dispatch-via-expand-prompt-templates (design D4).
 */

type TombstoneMsg = {
  type: "dispatch_extension_command";
  sessionId: string;
  command: string;
  requestId: string;
};

const TOMBSTONE_MESSAGE = "bridge outdated — reload the session";

function makeRig() {
  const sessionManager = createMemorySessionManager();
  const eventStore = createMemoryEventStore(() => false);
  const piGateway = {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []),
    onEvent: vi.fn(),
  } as any;
  const browserGateway = createBrowserGateway(sessionManager, eventStore, piGateway);

  wireEvents({
    sessionManager,
    eventStore,
    piGateway,
    browserGateway,
    sessionOrderManager: {
      insert: vi.fn(),
      remove: vi.fn(),
      getOrder: vi.fn(() => []),
      reorder: vi.fn(),
      getAllOrders: vi.fn(() => ({})),
      moveToFront: vi.fn(),
      rekey: vi.fn(),
    } as any,
    preferencesStore: {
      getPinnedDirectories: () => [],
      setPinnedDirectories: () => {},
      getSessionOrder: () => ({}),
      setSessionOrder: () => {},
      getAutoNameSessions: () => false,
    } as any,
    pendingForkRegistry: createPendingForkRegistry(),
    directoryService: makeFakeDirectoryService().service,
    knownSessionIds: new Set<string>(),
    pendingDashboardSpawns: new Map<string, number>(),
  });

  // `wireEvents` ASSIGNED piGateway.onEvent; that is the bridge→server entry.
  const send = (msg: TombstoneMsg) => piGateway.onEvent!(msg.sessionId, msg as any);

  return { sessionManager, eventStore, piGateway, browserGateway, send };
}

describe("event-wiring: dispatch_extension_command tombstone", () => {
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  afterEach(() => {
    warnSpy.mockClear();
  });

  it("F3: persists AND broadcasts a terminal command_feedback error, warns once, writes no keeper socket", () => {
    const { eventStore, browserGateway, send } = makeRig();
    const insertSpy = vi.spyOn(eventStore, "insertEvent");
    const broadcastSpy = vi.spyOn(browserGateway, "broadcastEvent");

    send({
      type: "dispatch_extension_command",
      sessionId: "S1",
      command: "/ctx-stats",
      requestId: "r1",
    });

    // Persisted exactly once with the terminal payload.
    expect(insertSpy).toHaveBeenCalledTimes(1);
    const [sid, event] = insertSpy.mock.calls[0];
    expect(sid).toBe("S1");
    expect(event.eventType).toBe("command_feedback");
    expect(event.data).toEqual({
      command: "/ctx-stats",
      status: "error",
      message: TOMBSTONE_MESSAGE,
    });

    // Broadcast exactly once, with the STORED event (so reattach replays it).
    expect(broadcastSpy).toHaveBeenCalledTimes(1);
    const [bSid, seq, stored] = broadcastSpy.mock.calls[0];
    expect(bSid).toBe("S1");
    expect(seq).toBe(insertSpy.mock.results[0].value);
    expect(stored).toMatchObject({ eventType: "command_feedback" });

    // One warning naming the tombstone.
    const tombstoneWarns = warnSpy.mock.calls
      .map((c) => String(c[0]))
      .filter((l) => l.includes("[event-wiring] tombstone"));
    expect(tombstoneWarns).toHaveLength(1);
    expect(tombstoneWarns[0]).toContain("/ctx-stats");

    // No keeper socket write is even possible: the UDS write client is gone.
    const registry = (browserGateway as any).headlessPidRegistry;
    expect(registry).toBeTruthy();
    expect(typeof registry.writeRpc).toBe("undefined");
    expect(typeof registry.writeRpcToSockPath).toBe("undefined");
  });

  it("F3b: the terminal is replayable — it is readable back out of the store", () => {
    const { eventStore, send } = makeRig();
    const insertSpy = vi.spyOn(eventStore, "insertEvent");

    send({
      type: "dispatch_extension_command",
      sessionId: "S2",
      command: "/curator",
      requestId: "r2",
    });

    const seq = insertSpy.mock.results[0].value;
    const replayed = eventStore.getEvents("S2", seq);
    expect(replayed.map((e) => e.event)).toEqual([
      expect.objectContaining({
        eventType: "command_feedback",
        data: { command: "/curator", status: "error", message: TOMBSTONE_MESSAGE },
      }),
    ]);
  });

  it("X4: a throwing eventStore does not escape the handler and is logged", () => {
    const { eventStore, browserGateway, send } = makeRig();
    vi.spyOn(eventStore, "insertEvent").mockImplementation(() => {
      throw new Error("store exploded");
    });
    const broadcastSpy = vi.spyOn(browserGateway, "broadcastEvent");

    // A `void`-invoked throw here would surface as an unhandled rejection and
    // take the bridge WS handler down; the tombstone swallows it.
    expect(() =>
      send({
        type: "dispatch_extension_command",
        sessionId: "S3",
        command: "/ctx-stats",
        requestId: "r3",
      }),
    ).not.toThrow();

    // No seq ⇒ nothing safe to broadcast; the failure is logged instead.
    expect(broadcastSpy).not.toHaveBeenCalled();
    const failed = warnSpy.mock.calls
      .map((c) => String(c[0]))
      .filter((l) => l.includes("failed to persist command_feedback"));
    expect(failed).toHaveLength(1);
  });
});
});

describe("event-wiring-is-git-repo", () => {
/**
 * Contract tests for the `isGitRepo` tri-state on the `session_register`
 * path in `event-wiring.ts`.
 *
 * Pins:
 *   - `session_register` with `isGitRepo: false` stamps the in-memory
 *     session AND persists `isGitRepo: false` to `.meta.json`.
 *   - `session_register` with `isGitRepo: true` persists `true`.
 *   - `session_register` omitting the field leaves it `undefined` (no
 *     persistence) — legacy-bridge back-compat.
 *
 * See change: gate-session-worktree-button-on-git.
 */


const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface TestRig {
  stop: () => Promise<void>;
  sessionManager: { get: (id: string) => { isGitRepo?: boolean } | undefined };
  piPort: number;
  tmpDir: string;
}

async function startServer(): Promise<TestRig> {
  const { createServer } = await import("../server.js");
  const server = await createServer({
    port: 0,
    piPort: 0,
    host: "127.0.0.1",
    dev: true,
    autoShutdown: false,
    shutdownIdleSeconds: 999,
    tunnel: false,
  });
  await server.start();
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "pi-isgitrepo-"));
  return {
    stop: () => server.stop(),
    sessionManager: server.sessionManager,
    piPort: server.piPort()!,
    tmpDir,
  };
}

async function sendRegister(piPort: number, payload: Record<string, unknown>): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${piPort}`);
  await new Promise<void>((resolve, reject) => {
    ws.on("error", reject);
    ws.on("open", () => {
      ws.send(JSON.stringify({ type: "session_register", ...payload }));
      resolve();
    });
  });
  return ws;
}

describe("event-wiring: isGitRepo tri-state persistence", () => {
  let rig: TestRig | undefined;

  afterEach(async () => {
    if (rig) {
      await rig.stop();
      rig = undefined;
    }
  });

  it("persists isGitRepo:false to .meta.json and stamps in-memory", async () => {
    rig = await startServer();
    const SID = "isgit-false-sess";
    const sessionFile = path.join(rig.tmpDir, `${SID}.jsonl`);
    writeFileSync(sessionFile, "");

    await sendRegister(rig.piPort, {
      sessionId: SID,
      cwd: rig.tmpDir,
      source: "tui",
      sessionFile,
      isGitRepo: false,
    });
    await wait(80);

    expect(rig.sessionManager.get(SID)?.isGitRepo).toBe(false);
    expect(readSessionMeta(sessionFile)?.isGitRepo).toBe(false);
  }, 15000);

  it("persists isGitRepo:true to .meta.json and stamps in-memory", async () => {
    rig = await startServer();
    const SID = "isgit-true-sess";
    const sessionFile = path.join(rig.tmpDir, `${SID}.jsonl`);
    writeFileSync(sessionFile, "");

    await sendRegister(rig.piPort, {
      sessionId: SID,
      cwd: rig.tmpDir,
      source: "tui",
      sessionFile,
      isGitRepo: true,
    });
    await wait(80);

    expect(rig.sessionManager.get(SID)?.isGitRepo).toBe(true);
    expect(readSessionMeta(sessionFile)?.isGitRepo).toBe(true);
  }, 15000);

  it("leaves isGitRepo undefined and unpersisted when the field is absent (legacy bridge)", async () => {
    rig = await startServer();
    const SID = "isgit-absent-sess";
    const sessionFile = path.join(rig.tmpDir, `${SID}.jsonl`);
    writeFileSync(sessionFile, "");

    await sendRegister(rig.piPort, {
      sessionId: SID,
      cwd: rig.tmpDir,
      source: "tui",
      sessionFile,
    });
    await wait(80);

    expect(rig.sessionManager.get(SID)?.isGitRepo).toBeUndefined();
    expect(readSessionMeta(sessionFile)?.isGitRepo).toBeUndefined();
  }, 15000);
});
});

describe("event-wiring-pr-status", () => {
/**
 * `git_info_update` PR-tuple pass-through in `event-wiring.ts`.
 *
 * test-plan #E18: new fields value → stored, `null` → cleared, absent →
 * untouched; `gitPrNumber` null → cleared.
 * test-plan #X3a: an old bridge (number only, no new fields) leaves the new
 * fields absent.
 *
 * See change: redesign-composer-session-strip (D5).
 */


const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Rig {
  stop: () => Promise<void>;
  get: (id: string) => DashboardSession | undefined;
  piPort: number;
  tmpDir: string;
}

async function startServer(): Promise<Rig> {
  const { createServer } = await import("../server.js");
  const server = await createServer({
    port: 0,
    piPort: 0,
    host: "127.0.0.1",
    dev: true,
    autoShutdown: false,
    shutdownIdleSeconds: 999,
    tunnel: false,
  });
  await server.start();
  return {
    stop: () => server.stop(),
    get: (id) => server.sessionManager.get(id) as DashboardSession | undefined,
    piPort: server.piPort()!,
    tmpDir: mkdtempSync(path.join(os.tmpdir(), "pi-prstatus-")),
  };
}

async function connect(rig: Rig, sid: string): Promise<(msg: Record<string, unknown>) => Promise<void>> {
  const sessionFile = path.join(rig.tmpDir, `${sid}.jsonl`);
  writeFileSync(sessionFile, "");
  const ws = new WebSocket(`ws://127.0.0.1:${rig.piPort}`);
  await new Promise<void>((resolve, reject) => {
    ws.on("error", reject);
    ws.on("open", () => resolve());
  });
  ws.send(JSON.stringify({ type: "session_register", sessionId: sid, cwd: rig.tmpDir, source: "tui", sessionFile }));
  await wait(80);
  return async (msg) => {
    ws.send(JSON.stringify({ type: "git_info_update", sessionId: sid, gitBranch: "os/x", ...msg }));
    await wait(80);
  };
}

const FULL = {
  gitPrNumber: 747,
  gitPrUrl: "https://github.com/o/r/pull/747",
  gitPrState: "open",
  gitPrDraft: false,
  gitPrChecks: "passing",
  gitPrCheckedAt: 1234,
};

describe("event-wiring: git_info_update PR tuple", () => {
  let rig: Rig | undefined;
  afterEach(async () => {
    await rig?.stop();
    rig = undefined;
  });

  it("#E18: value → stored; absent → untouched; null → cleared", async () => {
    rig = await startServer();
    const send = await connect(rig, "pr-e18");

    await send(FULL);
    expect(rig.get("pr-e18")).toMatchObject(FULL);

    // Partially absent new fields → the absent ones stay untouched.
    await send({ gitPrNumber: 747, gitPrUrl: FULL.gitPrUrl, gitPrChecks: "failing" });
    expect(rig.get("pr-e18")).toMatchObject({ ...FULL, gitPrChecks: "failing" });

    // Known-absent → every field cleared.
    await send({ gitPrNumber: null, gitPrUrl: null, gitPrState: null, gitPrDraft: null, gitPrChecks: null, gitPrCheckedAt: null });
    const s = rig.get("pr-e18")!;
    expect(s.gitPrNumber ?? null).toBeNull();
    expect(s.gitPrState ?? null).toBeNull();
    expect(s.gitPrDraft ?? null).toBeNull();
    expect(s.gitPrChecks ?? null).toBeNull();
    expect(s.gitPrCheckedAt ?? null).toBeNull();
  }, 15000);

  it("doubt-review #1: an unknown PR number (fields omitted after a fork) clears the status fields too — no stale open/passing", async () => {
    rig = await startServer();
    const send = await connect(rig, "pr-unknown");
    await send(FULL);
    await send({}); // new bridge, unknown tuple: every PR field omitted
    const s = rig.get("pr-unknown")!;
    expect(s.gitPrNumber ?? null).toBeNull();
    expect(s.gitPrState ?? null).toBeNull();
    expect(s.gitPrChecks ?? null).toBeNull();
    expect(s.gitPrCheckedAt ?? null).toBeNull();
  }, 15000);

  it("review r1: full tuple → number-only (older bridge) clears the stale status fields", async () => {
    rig = await startServer();
    const send = await connect(rig, "pr-downgrade");
    await send(FULL);
    await send({ gitPrNumber: 748, gitPrUrl: "https://github.com/o/r/pull/748" });
    const s = rig.get("pr-downgrade")!;
    expect(s.gitPrNumber).toBe(748);
    expect(s.gitPrState ?? null).toBeNull();
    expect(s.gitPrChecks ?? null).toBeNull();
    expect(s.gitPrCheckedAt ?? null).toBeNull();
  }, 15000);

  it("#X3a: an old bridge (number only) leaves the new fields absent", async () => {
    rig = await startServer();
    const send = await connect(rig, "pr-x3");
    await send({ gitPrNumber: 747, gitPrUrl: FULL.gitPrUrl });
    const s = rig.get("pr-x3")!;
    expect(s.gitPrNumber).toBe(747);
    expect(s.gitPrState).toBeUndefined();
    expect(s.gitPrDraft).toBeUndefined();
    expect(s.gitPrChecks).toBeUndefined();
    expect(s.gitPrCheckedAt).toBeUndefined();
  }, 15000);
});
});

describe("event-wiring-process-classify", () => {
/**
 * End-to-end: a `process_list` from a bridge is forwarded to subscribed
 * browsers as `process_list_update` with each entry classified. A `pi` pid
 * matching a connected session becomes `kind: "sub-session"` + `sessionRef`;
 * a context-mode bun entry becomes `kind: "plugin"`. Late subscribers replay
 * the stored, already-classified entries.
 * See change: classify-process-list-entries.
 */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function connectSession(piPort: number, sessionId: string, pid?: number): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${piPort}`);
  await new Promise<void>((resolve) => {
    ws.on("open", () => {
      ws.send(JSON.stringify({ type: "session_register", sessionId, cwd: "/tmp", source: "cli", pid }));
      ws.send(JSON.stringify({ type: "replay_complete", sessionId }));
      setTimeout(resolve, 60);
    });
  });
  return ws;
}

async function connectBrowser(browserPort: number, sessionId: string, sink: any[]): Promise<WebSocket> {
  const ws = proofWebSocket(`ws://127.0.0.1:${browserPort}/ws`);
  // Attach the message listener synchronously so the `sessions_snapshot`
  // sent on connect (the replay path for stored processes) is captured.
  ws.on("message", (raw) => {
    try { sink.push(JSON.parse(raw.toString())); } catch { /* ignore */ }
  });
  await new Promise<void>((resolve) => ws.on("open", () => resolve()));
  ws.send(JSON.stringify({ type: "subscribe", sessionId, lastSeq: 0 }));
  await wait(60);
  return ws;
}

describe("process_list classification — server wiring", () => {
  let server: DashboardServer;
  let piPort: number;
  let browserPort: number;

  beforeEach(async () => {
    server = await createServer({
      port: 0,
      piPort: 0,
      host: "127.0.0.1",
      dev: true,
      autoShutdown: false,
      shutdownIdleSeconds: 999,
      tunnel: false,
    });
    await server.start();
    browserPort = server.httpPort()!;
    piPort = server.piPort()!;
  });

  afterEach(async () => {
    await server.stop();
  });

  it("forwards a pi pid as sub-session and a context-mode entry as plugin", async () => {
    // A child session whose pid the parent's process_list will reference.
    const childWs = await connectSession(piPort, "child", 4242);
    const parentWs = await connectSession(piPort, "parent");

    const msgs: any[] = [];
    const browserWs = await connectBrowser(browserPort, "parent", msgs);
    msgs.length = 0;

    parentWs.send(JSON.stringify({
      type: "process_list",
      sessionId: "parent",
      processes: [
        { pid: 4242, pgid: 4242, command: "pi", elapsedMs: 60000 },
        { pid: 51, pgid: 51, command: "bun /Users/x/.pi/agent/npm/node_modules/context-mode/server.bundle.mjs", elapsedMs: 60000 },
        { pid: 60, pgid: 60, command: "node vite --watch", elapsedMs: 60000 },
      ],
    }));
    await wait(80);

    const update = msgs.filter((m) => m.type === "process_list_update").pop();
    expect(update).toBeDefined();
    const byPid = Object.fromEntries(update.processes.map((p: any) => [p.pid, p]));

    expect(byPid[4242].kind).toBe("sub-session");
    expect(byPid[4242].sessionRef).toBe("child");
    expect(byPid[51].kind).toBe("plugin");
    expect(byPid[51].label).toBe("context-mode");
    expect(byPid[60].kind).toBe("task");

    childWs.close();
    parentWs.close();
    browserWs.close();
  });

  it("replays stored classified entries to a late subscriber", async () => {
    await connectSession(piPort, "child", 4242);
    const parentWs = await connectSession(piPort, "parent");

    parentWs.send(JSON.stringify({
      type: "process_list",
      sessionId: "parent",
      processes: [{ pid: 4242, pgid: 4242, command: "pi", elapsedMs: 60000 }],
    }));
    await wait(80);

    // Late browser subscribes AFTER the process_list was processed.
    const msgs: any[] = [];
    const browserWs = await connectBrowser(browserPort, "parent", msgs);
    await wait(80);

    const snapshot = msgs.find((m) => m.type === "sessions_snapshot");
    const parent = snapshot?.sessions?.find((s: any) => s.id === "parent");
    expect(parent?.processes?.[0]?.kind).toBe("sub-session");
    expect(parent?.processes?.[0]?.sessionRef).toBe("child");

    browserWs.close();
  });
});
});

describe("event-wiring-providers-list", () => {
/**
 * End-to-end test: `providers_list` arriving from a (fake) bridge updates
 * the provider-catalogue cache, and `getAuthStatus()` reflects it.
 * Pins the contract that the server emits NO `models_refreshed` broadcast
 * on `providers_list` arrival — the catalogue is a pure read consumer for
 * the Settings UI, the model-selector dropdown lives on the independent
 * `models_list` channel which is per-session-broadcast already.
 * See changes: replace-hardcoded-provider-lists,
 *              fix-providers-list-spurious-models-refreshed,
 *              simplify-model-selection-channels.
 */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function connectSession(piPort: number, sessionId: string): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${piPort}`);
  await new Promise<void>((resolve) => {
    ws.on("open", () => {
      ws.send(JSON.stringify({
        type: "session_register",
        sessionId,
        cwd: "/tmp",
        source: "cli",
      }));
      ws.send(JSON.stringify({ type: "replay_complete", sessionId }));
      setTimeout(resolve, 60);
    });
  });
  return ws;
}

describe("providers_list — server wiring", () => {
  let server: DashboardServer;
  let piPort: number;
  let browserPort: number;

  beforeEach(async () => {
    _resetForTests();
    server = await createServer({
      port: 0,
      piPort: 0,
      host: "127.0.0.1",
      dev: true,
      autoShutdown: false,
      shutdownIdleSeconds: 999,
      tunnel: false,
    });
    await server.start();
    browserPort = server.httpPort()!;
    piPort = server.piPort()!;
  });

  afterEach(async () => {
    await server.stop();
    _resetForTests();
  });

  it("incoming providers_list updates the cache and is visible via getAuthStatus", async () => {
    const piWs = await connectSession(piPort, "p1");
    expect(getLatestCatalogue()).toEqual([]);

    piWs.send(JSON.stringify({
      type: "providers_list",
      sessionId: "p1",
      providers: [
        { id: "deepseek", displayName: "DeepSeek", hasOAuth: false, configured: false },
        { id: "fireworks", displayName: "Fireworks", hasOAuth: false, configured: false, envVar: "FIREWORKS_API_KEY" },
      ],
    }));

    await wait(80);

    const cached = getLatestCatalogue();
    expect(cached).toHaveLength(2);
    expect(cached.map((p) => p.id).sort()).toEqual(["deepseek", "fireworks"]);

    const status = await getAuthStatus();
    const deepseekRow = status.find((r) => r.id === "deepseek");
    const fireworksRow = status.find((r) => r.id === "fireworks");
    expect(deepseekRow).toBeDefined();
    expect(deepseekRow?.flowType).toBe("api_key");
    expect(fireworksRow?.envVar).toBe("FIREWORKS_API_KEY");

    piWs.close();
  });

  // Regression — see change: simplify-model-selection-channels.
  // The server MUST NOT emit `models_refreshed` on routine providers_list
  // arrivals. The previous implementation broadcast on every push (or, in
  // the interim fix, on content change), which globally wiped browsers'
  // modelsMap and left previously-visited sessions with empty model
  // selectors. Per-session `models_list` updates are now the sole signal
  // for dropdown contents.
  it("never broadcasts models_refreshed on providers_list arrival (any flavour)", async () => {
    const piWs = await connectSession(piPort, "p1");
    const browserWs = proofWebSocket(`ws://127.0.0.1:${browserPort}/ws`);
    const browserMessages: any[] = [];
    await new Promise<void>((resolve) => {
      browserWs.on("open", () => resolve());
    });
    browserWs.on("message", (raw) => {
      try {
        const m = JSON.parse(raw.toString());
        browserMessages.push(m);
      } catch { /* ignore */ }
    });
    // Drain initial snapshot/handshake messages.
    await wait(80);
    browserMessages.length = 0;

    const cat1 = [
      { id: "deepseek", displayName: "DeepSeek", hasOAuth: false, configured: false },
      { id: "fireworks", displayName: "Fireworks", hasOAuth: false, configured: false, envVar: "FIREWORKS_API_KEY" },
    ];
    const cat2 = [
      { id: "deepseek", displayName: "DeepSeek", hasOAuth: false, configured: false, custom: true },
      { id: "fireworks", displayName: "Fireworks", hasOAuth: false, configured: false, envVar: "FIREWORKS_API_KEY" },
    ];

    // First push — no broadcast.
    piWs.send(JSON.stringify({ type: "providers_list", sessionId: "p1", providers: cat1 }));
    await wait(80);
    expect(browserMessages.filter((m) => m.type === "models_refreshed").length).toBe(0);

    // Identical re-push — no broadcast.
    piWs.send(JSON.stringify({ type: "providers_list", sessionId: "p1", providers: cat1 }));
    await wait(80);
    expect(browserMessages.filter((m) => m.type === "models_refreshed").length).toBe(0);

    // Content change (custom flag flip) — still no broadcast.
    piWs.send(JSON.stringify({ type: "providers_list", sessionId: "p1", providers: cat2 }));
    await wait(80);
    expect(browserMessages.filter((m) => m.type === "models_refreshed").length).toBe(0);

    // New session sending its first push — still no broadcast (this was the
    // exact scenario that defeated the per-session `changed` gate from the
    // previous fix).
    const piWs2 = await connectSession(piPort, "p2");
    piWs2.send(JSON.stringify({ type: "providers_list", sessionId: "p2", providers: cat1 }));
    await wait(80);
    expect(browserMessages.filter((m) => m.type === "models_refreshed").length).toBe(0);

    piWs.close();
    piWs2.close();
    browserWs.close();
  });
});
});

describe("event-wiring-reload-feedback", () => {
/**
 * Event-wiring settle hook for forwarded reloads (design D5), end to end over
 * the real bridge socket: a terminal `/reload` `command_feedback` passes
 * through once and settles the watch. The replay-skip-window branch (#X11) is
 * pinned at unit level in dispatch-reload-forwarded-watch.test.ts.
 * See change: fix-terminal-session-dashboard-reload (test-plan #E9).
 */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fwd(sessionId: string, eventType: string, data: Record<string, unknown>) {
  return JSON.stringify({ type: "event_forward", sessionId, event: { eventType, timestamp: Date.now(), data } });
}

function reloadFeedbackRows(server: DashboardServer, sid: string) {
  return server.eventStore
    .getEvents(sid, 1)
    .filter((e: any) => e.event.eventType === "command_feedback" && e.event.data?.command === "/reload");
}

function watchCtx(feedback: string[]): DispatchReloadContext {
  return {
    headlessPidRegistry: { getPid: () => undefined, listSessions: () => [] },
    getSession: () => ({ status: "idle" }),
    isSessionConnected: () => true,
    sendToSession: () => true,
    respawn: async () => "completed",
    serverStartedAt: 0,
    emitCommandFeedback: (_s, _c, status, message) => feedback.push(`${status}:${message ?? ""}`),
  };
}

describe("event-wiring: forwarded /reload feedback", () => {
  let server: DashboardServer;
  let piPort: number;

  beforeEach(async () => {
    _resetForwardedReloads();
    vi.spyOn(console, "log").mockImplementation(() => {});
    server = await createServer({
      port: 0, piPort: 0, host: "127.0.0.1", dev: true,
      autoShutdown: false, shutdownIdleSeconds: 999, tunnel: false,
    });
    await server.start();
    piPort = server.piPort()!;
  });

  afterEach(async () => {
    await server.stop();
    _resetForwardedReloads();
    vi.restoreAllMocks();
  });

  async function openBridge(sid: string): Promise<WebSocket> {
    const ws = new WebSocket(`ws://127.0.0.1:${piPort}`);
    await new Promise<void>((resolve, reject) => {
      ws.on("error", reject);
      ws.on("open", () => resolve());
    });
    ws.send(JSON.stringify({ type: "session_register", sessionId: sid, cwd: "/tmp/reload-fb", source: "cli", eventCount: 1 }));
    ws.send(JSON.stringify({ type: "replay_complete", sessionId: sid }));
    // An idle bridge reports right after its register; until then it counts as busy.
    ws.send(JSON.stringify({ type: "session_heartbeat", sessionId: sid, agentRunning: false }));
    await wait(100);
    return ws;
  }

  it("feedback outside a replay window passes through once and settles the watch", async () => {
    const SID = "reload-fb-live";
    const ws = await openBridge(SID);
    const deadline: string[] = [];
    await dispatchReload(SID, watchCtx(deadline));
    const frames: any[] = [];
    (server.browserGateway as any).addInProcessSubscriber(SID, (m: unknown) => frames.push(m));
    ws.send(fwd(SID, "command_feedback", { command: "/reload", status: "completed" }));
    await wait(100);
    expect(reloadFeedbackRows(server, SID)).toHaveLength(1);
    expect(
      frames.filter((m) => m?.type === "event" && m.event?.data?.command === "/reload"),
    ).toHaveLength(1);
    expect(await dispatchReload(SID, watchCtx(deadline))).toBe("forwarded");
    ws.close();
  });
});
});

describe("event-wiring-resume-clear", () => {
/**
 * Regression test: when a new session registers for a cwd that has a
 * pending auto-resume, `resuming: false` must be set on the OLD session
 * (pendingResume.oldSessionId), not the newly-registered one.
 *
 * Root cause: the original code used `sessionId` (new session) instead
 * of `pendingResume.oldSessionId`, making the update a no-op on the new
 * session and leaving the old session permanently stuck at `resuming: true`.
 * `consume()` also cancels the 30s timeout, so `onTimeout` never fired.
 *
 * See change: fix-electron-server-launch-node-bin (resume stuck bug).
 */


const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("event-wiring: pending-resume clears old session resuming flag", () => {
  let server: DashboardServer;
  let piPort: number;
  let browserPort: number;

  beforeEach(async () => {
    server = await createServer({
      port: 0,
      piPort: 0,
      host: "127.0.0.1",
      dev: true,
      autoShutdown: false,
      shutdownIdleSeconds: 999,
      tunnel: false,
    });
    await server.start();
    browserPort = server.httpPort()!;
    piPort = server.piPort()!;
  });

  afterEach(async () => {
    await server.stop();
  });

  it("clears resuming on oldSessionId (not newSessionId) when resumed session registers", async () => {
    const { sessionManager, browserGateway } = server;

    const OLD_SESSION = "old-session-aaa";
    const NEW_SESSION = "new-session-bbb";
    // Use a real temp dir so meta-persistence doesn't fail on mkdir.
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "pi-resume-test-"));
    const CWD = tmpDir;
    const sessionFile = path.join(tmpDir, "old.jsonl");
    writeFileSync(sessionFile, ""); // create empty file

    // 1. Seed the old session as ended with resuming:true.
    //    register() sets status:"active", so follow up with update() to ended+resuming.
    sessionManager.register({ id: OLD_SESSION, cwd: CWD, sessionFile, source: "terminal" });
    sessionManager.update(OLD_SESSION, { status: "ended", resuming: true });
    expect(sessionManager.get(OLD_SESSION)?.resuming).toBe(true);

    // 2. Record a pending resume for the cwd (mirrors handleSendPrompt auto-resume path)
    browserGateway.pendingResumeRegistry.record(CWD, {
      text: "continue from here",
      oldSessionId: OLD_SESSION,
      sessionFile,
    });

    // 3. A new session with the same cwd registers (the resumed pi process connecting back)
    const newBridgeWs = new WebSocket(`ws://127.0.0.1:${piPort}`);
    await new Promise<void>((resolve, reject) => {
      newBridgeWs.on("error", reject);
      newBridgeWs.on("open", () => {
        newBridgeWs.send(JSON.stringify({
          type: "session_register",
          sessionId: NEW_SESSION,
          cwd: CWD,
          source: "cli",
        }));
        newBridgeWs.send(JSON.stringify({ type: "replay_complete", sessionId: NEW_SESSION }));
        resolve();
      });
    });
    await wait(200); // let event-wiring process

    // 4. OLD session's resuming flag must now be false
    expect(
      sessionManager.get(OLD_SESSION)?.resuming,
      `Old session ${OLD_SESSION} should have resuming:false after new session registered`,
    ).toBe(false);

    // 5. NEW session must not have a spurious resuming:false (it never had resuming:true)
    //    New session's resuming should be undefined (never set).
    const newResuming = sessionManager.get(NEW_SESSION)?.resuming;
    expect(
      newResuming,
      `New session ${NEW_SESSION} should not have resuming set; got ${newResuming}`,
    ).toBeFalsy();

    newBridgeWs.close();
  });
});
});

describe("event-wiring-roles-list-builtin", () => {
/**
 * Regression: the roles plugin server's `roles_list` re-broadcast to browser
 * clients MUST forward `builtinRoleNames` end-to-end. The bridge attaches it (source of
 * truth = DEFAULT_ROLE_NAMES); dropping it on the relay collapses the Roles
 * settings panel to its flat back-compat render and makes custom roles
 * (@fast-style) unreachable in the UI.
 *
 * See change: fix-builtin-role-names-relay.
 */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function connectSession(piPort: number, sessionId: string): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${piPort}`);
  await new Promise<void>((resolve) => {
    ws.on("open", () => {
      ws.send(JSON.stringify({
        type: "session_register",
        sessionId,
        cwd: "/tmp",
        source: "cli",
      }));
      ws.send(JSON.stringify({ type: "replay_complete", sessionId }));
      setTimeout(resolve, 60);
    });
  });
  return ws;
}

describe("roles_list — server relay preserves builtinRoleNames", () => {
  let server: DashboardServer;
  let piPort: number;
  let browserPort: number;

  beforeEach(async () => {
    server = await createServer({
      port: 0,
      piPort: 0,
      host: "127.0.0.1",
      dev: true,
      autoShutdown: false,
      shutdownIdleSeconds: 999,
      tunnel: false,
    });
    await server.start();
    browserPort = server.httpPort()!;
    piPort = server.piPort()!;
  });

  afterEach(async () => {
    await server.stop();
  });

  it("forwards builtinRoleNames from the bridge roles_list plugin message to browser clients", async () => {
    const piWs = await connectSession(piPort, "r1");
    const browserWs = proofWebSocket(`ws://127.0.0.1:${browserPort}/ws`);
    const browserMessages: any[] = [];
    await new Promise<void>((resolve) => browserWs.on("open", () => resolve()));
    browserWs.on("message", (raw) => {
      try {
        browserMessages.push(JSON.parse(raw.toString()));
      } catch { /* ignore */ }
    });
    await wait(80);
    browserMessages.length = 0;

    const builtin = ["planning", "coding", "compact", "fast", "vision", "research"];
    // The roles bridge entry pushes `roles_list` as a plugin message; the roles
    // plugin server relays it. See change: decouple-roles-plugin-bridge-wiring.
    piWs.send(JSON.stringify({
      type: "plugin_pi_message",
      sessionId: "r1",
      pluginId: "roles",
      messageType: "roles_list",
      payload: {
        roles: { fast: "deepseek/deepseek-v4-flash" },
        presets: [],
        activePreset: null,
        builtinRoleNames: builtin,
      },
    }));

    await wait(80);

    const rolesList = browserMessages.find((m) => m.type === "roles_list");
    expect(rolesList).toBeDefined();
    expect(rolesList.builtinRoleNames).toEqual(builtin);
    expect(rolesList.roles).toEqual({ fast: "deepseek/deepseek-v4-flash" });

    piWs.close();
    browserWs.close();
  });
});
});
