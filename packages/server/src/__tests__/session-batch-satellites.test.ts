/**
 * Consolidated session tiny satellite tests (merged from 9 files).
 */
import { isHostAdmitted } from "../auth/host-admission.js";
import { createPendingForkRegistry } from "../pending/pending-fork-registry.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { createMetaPersistence, type MetaPersistence } from "../persistence/meta-persistence.js";
import { type PreferencesStore } from "../persistence/preferences-store.js";
import { createPiGateway } from "../pi/pi-gateway.js";
import { registerSessionRoutes } from "../routes/session-routes.js";
import { type DashboardServer } from "../server.js";
import { createMemorySessionManager, type SessionManager } from "../session/memory-session-manager.js";
import { buildSessionDiff, MAX_FILES } from "../session/session-diff.js";
import { createSessionOrderManager } from "../session/session-order-manager.js";
import { scanAllSessions, sessionFromMeta } from "../session/session-scanner.js";
import { sessionToMeta } from "../session/session-to-meta.js";
import { proofWebSocket } from "../test-support/local-credential-stamp.js";
import { createTestServer, type TestServerHandle } from "../test-support/test-server.js";
import { FILE_COUNT, makeChangedRepo, relPath, writeEvent } from "./helpers/session-diff-repo-kit.js";
import { readSessionMeta, writeSessionMeta } from "@blackbelt-technology/pi-dashboard-shared/session-meta.js";
import { sessionUiPath } from "@blackbelt-technology/pi-dashboard-shared/session-ui-path.js";
import { condenseForFirstMessage } from "@blackbelt-technology/pi-dashboard-shared/skill-block-parser.js";
import { type DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import Fastify from "fastify";
import { type FastifyInstance } from "fastify";
import fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { tmpdir } from "node:os";
import path from "node:path";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

describe("session-diff.perf", () => {
/**
 * Functional outcome of `GET /api/session-diff`'s core (`buildSessionDiff` + git
 * enrichment) over a REAL temp git repo with 200 changed files, which is the
 * server's `MAX_FILES` cap and so the worst case a refresh can return.
 *
 * The composer dock refetches this endpoint at turn end, on dirty-count change
 * and on expand (coalesced, ≤ 1 per 2 s), so p95 of one refresh bounds the
 * dock's cost. Real git (no mocks); `session-diff.test.ts` mocks `node:fs`/git at
 * module scope, so this lives in its own file. The p95 < 300 ms bound over 20 runs is
 * timed by `session-diff.budget.test.ts`.
 *
 * See change: add-composer-dock (task 4.3, test-plan #P1), migrate-budget-assertions (B-srv-131).
 */

const RUNS = 20;

let repo = "";

beforeAll(() => {
  repo = makeChangedRepo();
});

afterAll(() => {
  if (repo) rmSync(repo, { recursive: true, force: true });
});

describe("session-diff over a 200-file repo (#P1)", () => {
  it("every one of 20 sequential runs returns all 200 changed files", async () => {
    const events = Array.from({ length: FILE_COUNT }, (_, i) => writeEvent(relPath(i), 1_000 + i));

    const warm = await buildSessionDiff(events, repo);
    expect(warm.files).toHaveLength(FILE_COUNT);
    expect(warm.files.length).toBeLessThanOrEqual(MAX_FILES);
    expect(warm.totalAdditions).toBeGreaterThan(0);

    for (let run = 0; run < RUNS; run++) {
      const result = await buildSessionDiff(events, repo);
      expect(result.files).toHaveLength(FILE_COUNT);
    }
  }, 60_000);
});
});

describe("session-discovery-skill-firstmessage", () => {
/**
 * See change: render-skill-invocations-collapsibly.
 *
 * Verifies that session-scanner extracts the first user message and condenses
 * it to a slash-command form when the message is wrapped in a `<skill>`
 * envelope. Tests both the wrapped path (skill invocation) and the plain path
 * (regular text) end-to-end via readJsonlHeaderSync (the path firstMessage
 * actually flows through).
 */


const SESSION_HEADER = {
  type: "session",
  id: "01JABCDEFGHIJKLMNOPQRSTUVWX",
  cwd: "/some/cwd",
  timestamp: "2026-05-05T10:00:00.000Z",
};

function userMsgEntry(text: string) {
  return {
    type: "message",
    id: "msg-1",
    parentId: null,
    timestamp: "2026-05-05T10:00:01.000Z",
    message: { role: "user", content: [{ type: "text", text }], timestamp: 1777032001000 },
  };
}

describe("condenseForFirstMessage (used by session-scanner / session-discovery)", () => {
  it("returns slash form when content is a wrapped <skill> envelope", () => {
    const wrapped =
      `<skill name="openspec-explore" location="/abs/path/SKILL.md">\nReferences are relative to /abs/path.\n\nbody body body\n</skill>\n\ncontinue with X`;
    expect(condenseForFirstMessage(wrapped, 200)).toBe(
      "/skill:openspec-explore continue with X",
    );
  });

  it("returns slash form even when condensed exceeds maxLen, truncated to maxLen", () => {
    const longArgs = "x".repeat(500);
    const wrapped = `<skill name="foo" location="/p">\nb\n</skill>\n\n${longArgs}`;
    const out = condenseForFirstMessage(wrapped, 200);
    expect(out.length).toBe(200);
    expect(out.startsWith("/skill:foo ")).toBe(true);
  });

  it("returns raw text slice when content is plain text", () => {
    expect(condenseForFirstMessage("Hello world", 200)).toBe("Hello world");
  });

  it("returns raw text slice when content is partial / unparseable wrapper", () => {
    // No closing </skill> — falls through to raw slice
    const broken = `<skill name="foo" location="/x">\nbody`;
    expect(condenseForFirstMessage(broken, 200)).toBe(broken);
  });
});

// End-to-end against the actual session-scanner path. We touch the same JSONL
// reader the scanner uses indirectly by importing the module.
describe("session-scanner firstMessage condensation (end-to-end via scanAllSessions)", () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = join(tmpdir(), `pi-firstmsg-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    mkdirSync(tmpRoot, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(tmpRoot)) rmSync(tmpRoot, { recursive: true, force: true });
  });

  // Replaces a source-text pin (`condenseForFirstMessage(...)` present in the scanner
  // sources) with the behaviour it stood for. See change: test-trust-audit (D4).
  function writeSession(name: string, text: string): void {
    const cwdDir = join(tmpRoot, "--some-cwd--");
    mkdirSync(cwdDir, { recursive: true });
    const lines = [SESSION_HEADER, userMsgEntry(text)].map((e) => JSON.stringify(e)).join("\n");
    writeFileSync(join(cwdDir, `2026-05-05T10-00-00-000Z_${name}.jsonl`), `${lines}\n`);
  }

  function firstMessageOf(id: string): string | undefined {
    const { sessions } = scanAllSessions(tmpRoot, { archiveAfterDays: 0, archiveServiceSessionsOnEnd: false });
    return sessions.find((s) => s.id === id)?.firstMessage;
  }

  it("a JSONL whose first user message is a wrapped <skill> envelope scans to the slash form", () => {
    const wrapped = `<skill name="openspec-explore" location="/abs/SKILL.md">\nbody\n</skill>\n\ncontinue with X`;
    writeSession("wrapped-1", wrapped);
    expect(firstMessageOf("wrapped-1")).toBe("/skill:openspec-explore continue with X");
  });

  it("a JSONL whose first user message is plain text scans to the raw text", () => {
    writeSession("plain-1", "Hello world");
    expect(firstMessageOf("plain-1")).toBe("Hello world");
  });
});
});

describe("session-driver-persistence", () => {
/**
 * `driver` / `acpAgentId` survive meta save → restart. See change:
 * add-acp-session-driver (test-plan #E42, D12).
 */

const base = (over: Partial<DashboardSession>): DashboardSession =>
  ({ id: "s1", cwd: "/w", status: "ended", source: "dashboard", startedAt: 1, ...over }) as DashboardSession;

describe("driver persistence (E42)", () => {
  it("an ACP session round-trips driver + acpAgentId through the sidecar", () => {
    const sessionFile = path.join(mkdtempSync(path.join(os.tmpdir(), "drv-")), "s1.jsonl");
    writeSessionMeta(sessionFile, sessionToMeta(base({ driver: "acp", acpAgentId: "qmt" })));
    const meta = readSessionMeta(sessionFile);
    expect(meta).toMatchObject({ driver: "acp", acpAgentId: "qmt" });
    const restored = sessionFromMeta("s1", sessionFile, path.dirname(sessionFile), meta as never, 1);
    expect(restored).toMatchObject({ driver: "acp", acpAgentId: "qmt" });
  });

  it("a pi session carries no driver key at all", () => {
    expect(JSON.parse(JSON.stringify(sessionToMeta(base({}))))).not.toHaveProperty("driver");
    expect(JSON.parse(JSON.stringify(sessionToMeta(base({}))))).not.toHaveProperty("acpAgentId");
  });

  it("register: driver acp is stored; a pi register without driver stays absent; a re-register never downgrades", () => {
    const sm = createMemorySessionManager();
    sm.register({ id: "a", cwd: "/w", source: "dashboard", driver: "acp", acpAgentId: "qmt" } as never);
    expect(sm.get("a")).toMatchObject({ driver: "acp", acpAgentId: "qmt" });
    sm.register({ id: "a", cwd: "/w", source: "dashboard", registerReason: "reattach" } as never);
    expect(sm.get("a")).toMatchObject({ driver: "acp", acpAgentId: "qmt" });
    sm.register({ id: "p", cwd: "/w", source: "tui" } as never);
    expect(sm.get("p")?.driver).toBeUndefined();
  });
});
});

describe("session-file-dedup", () => {
/**
 * Tests that when a new session registers with a sessionFile already used by
 * an ENDED session, the old session is superseded (evicted via
 * `session_archived`, never left as a fileless orphan). This prevents resuming
 * a stale session from loading the wrong conversation AND an un-archivable card.
 * See change: fix-orphaned-ended-session-archive.
 */

function waitForOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    if (ws.readyState === WebSocket.OPEN) return resolve();
    ws.on("open", resolve);
    ws.on("error", reject);
    setTimeout(() => reject(new Error("open timeout")), 3000);
  });
}

function collectMsgs(ws: WebSocket, ms: number): Promise<any[]> {
  return new Promise((resolve) => {
    const arr: any[] = [];
    const h = (raw: any) => arr.push(JSON.parse(raw.toString()));
    ws.on("message", h);
    setTimeout(() => { ws.off("message", h); resolve(arr); }, ms);
  });
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
let handle: TestServerHandle;
let server: DashboardServer;
let piPort: number;


describe("session file deduplication", () => {
  afterAll(async () => {
    if (handle) await handle.stop();
  });

  it("supersedes (evicts) the ended old session when a new session registers with the same file", async () => {
    handle = await createTestServer();
    server = handle.server;
    piPort = handle.piPort;
    const httpPort = handle.httpPort;

    const sharedFile = "/tmp/sessions/test.jsonl";

    // Bridge registers session A with a sessionFile
    const bridge = new WebSocket(`ws://127.0.0.1:${piPort}`);
    await waitForOpen(bridge);
    bridge.send(JSON.stringify({
      type: "session_register",
      sessionId: "session-a",
      cwd: "/tmp/project",
      source: "tui",
      name: "filesystem-browser",
      sessionFile: sharedFile,
    }));
    await delay(100);

    // Session A ends
    bridge.send(JSON.stringify({
      type: "session_unregister",
      sessionId: "session-a",
    }));
    await delay(100);

    // Browser connects to observe updates
    const browser = proofWebSocket(`ws://127.0.0.1:${httpPort}/ws`);
    await waitForOpen(browser);
    const msgs = collectMsgs(browser, 500);
    await delay(50);

    // Bridge registers session B (continued from same file) with same sessionFile
    bridge.send(JSON.stringify({
      type: "session_register",
      sessionId: "session-b",
      cwd: "/tmp/project",
      source: "tui",
      name: "fix-concurrent-server-launch",
      sessionFile: sharedFile,
    }));

    const collected = await msgs;

    // The ended predecessor is evicted with a `session_archived` frame, not
    // left behind with a cleared sessionFile.
    const evicted = collected.find((m: any) => m.type === "session_archived" && m.sessionId === "session-a");
    expect(evicted).toBeDefined();
    const clearUpdate = collected.find(
      (m: any) => m.type === "session_updated" && m.sessionId === "session-a" && m.updates?.sessionFile === null,
    );
    expect(clearUpdate).toBeUndefined();
    expect(server.sessionManager.get("session-a")).toBeUndefined();

    // Session B should have the sessionFile
    const addedB = collected.find(
      (m: any) => m.type === "session_added" && m.session?.id === "session-b",
    );
    expect(addedB?.session?.sessionFile).toBe(sharedFile);

    bridge.close();
    browser.close();
    await delay(50);
  });
});
});

describe("session-lifecycle-logging", () => {
/**
 * Tests for session lifecycle logging in pi-gateway.
 */

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

function waitForOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    if (ws.readyState === WebSocket.OPEN) return resolve();
    ws.on("open", resolve);
    ws.on("error", reject);
    setTimeout(() => reject(new Error("open timeout")), 3000);
  });
}

const SHORT_HB = 300;
let portCounter = 19600;

describe("Session lifecycle logging", () => {
  let gateway: ReturnType<typeof createPiGateway>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  afterEach(() => {
    gateway?.stop();
    errorSpy?.mockRestore();
  });

  it("should log on session_register", async () => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sessionManager = createMemorySessionManager();
    gateway = createPiGateway(sessionManager, { heartbeatTimeout: 5000 });
    const port = portCounter++;
    gateway.start(port);

    const ws = new WebSocket(`ws://localhost:${port}`);
    await waitForOpen(ws);
    ws.send(JSON.stringify({
      type: "session_register", sessionId: "log-reg", cwd: "/tmp/test", source: "tui",
    }));
    await delay(100);

    const logs = errorSpy.mock.calls.map((c: any) => c[0]);
    expect(logs).toContainEqual(expect.stringContaining("[gateway] session registered: log-reg cwd=/tmp/test"));
    ws.close();
  }, 10000);

  it("should log on explicit session_unregister", async () => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sessionManager = createMemorySessionManager();
    gateway = createPiGateway(sessionManager, { heartbeatTimeout: 5000 });
    const port = portCounter++;
    gateway.start(port);

    const ws = new WebSocket(`ws://localhost:${port}`);
    await waitForOpen(ws);
    ws.send(JSON.stringify({
      type: "session_register", sessionId: "log-unreg", cwd: "/tmp", source: "tui",
    }));
    await delay(100);
    ws.send(JSON.stringify({ type: "session_unregister", sessionId: "log-unreg" }));
    await delay(100);

    const logs = errorSpy.mock.calls.map((c: any) => c[0]);
    expect(logs).toContainEqual(expect.stringContaining("[gateway] session unregistered: log-unreg (explicit)"));
    ws.close();
  }, 10000);

  it("should log on heartbeat timeout", async () => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sessionManager = createMemorySessionManager();
    gateway = createPiGateway(sessionManager, { heartbeatTimeout: SHORT_HB, pingInterval: 60000 });
    const port = portCounter++;
    gateway.start(port);

    const ws = new WebSocket(`ws://localhost:${port}`);
    await waitForOpen(ws);
    ws.send(JSON.stringify({
      type: "session_register", sessionId: "log-timeout", cwd: "/tmp", source: "tui",
    }));
    await delay(100);

    // Close without unregister — triggers heartbeat timeout
    ws.close();
    await delay(SHORT_HB + 300);

    const logs = errorSpy.mock.calls.map((c: any) => c[0]);
    // Heartbeat-timeout path now goes through a reconnect grace period first;
    // the terminal log message ends with "(reconnect grace period expired)".
    expect(logs).toContainEqual(expect.stringContaining("[gateway] session timed out: log-timeout (reconnect grace period expired)"));
  }, 10000);

  it("should log on connection close", async () => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sessionManager = createMemorySessionManager();
    gateway = createPiGateway(sessionManager, { heartbeatTimeout: 5000 });
    const port = portCounter++;
    gateway.start(port);

    const ws = new WebSocket(`ws://localhost:${port}`);
    await waitForOpen(ws);
    ws.send(JSON.stringify({
      type: "session_register", sessionId: "log-close", cwd: "/tmp", source: "tui",
    }));
    await delay(100);
    ws.close();
    await delay(200);

    const logs = errorSpy.mock.calls.map((c: any) => c[0]);
    expect(logs).toContainEqual(expect.stringContaining("[gateway] connection closed: log-close"));
  }, 10000);

  // TODO(fix-failing-tests-followup): pi-gateway ping-timeout now keeps the
  // session alive when the TCP socket is still writable (logs "ping: N misses
  // but TCP alive, keeping session"), so the old "connection dead" path is no
  // longer reachable by pausing the socket in tests. See §7.
  it.skip("should log on ping timeout", async () => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sessionManager = createMemorySessionManager();
    gateway = createPiGateway(sessionManager, {
      heartbeatTimeout: 60000,
      pingInterval: 200,
    });
    const port = portCounter++;
    gateway.start(port);

    const ws = new WebSocket(`ws://localhost:${port}`);
    await waitForOpen(ws);
    ws.send(JSON.stringify({
      type: "session_register", sessionId: "log-ping", cwd: "/tmp", source: "tui",
    }));
    await delay(100);

    // Pause socket to prevent pong — need 2 missed pings before kill
    (ws as any)._socket?.pause();
    await delay(200 * 4);

    const logs = errorSpy.mock.calls.map((c: any) => c[0]);
    expect(logs).toContainEqual(expect.stringContaining("[gateway] connection dead (ping timeout, 2 misses): log-ping"));
  }, 10000);
});
});

describe("session-name-provenance-persistence", () => {
/**
 * Persistence contract for session-name provenance (`nameSource`): the
 * debounced full-overwrite save (`sessionToMeta` — the SAME enumeration
 * server.ts wires into `sessionManager.onChange`) must ENUMERATE `nameSource`,
 * and `scanAllSessions` must restore it on cold start. Without both, the
 * auto-naming lockout would silently reset across an unrelated save or a
 * server restart.
 *
 * Mirrors session-tags-persistence.test.ts. See change: add-auto-session-naming.
 */

describe("session name provenance persistence", () => {
  let tmpDir: string;
  let mgr: SessionManager;
  let metaPersistence: MetaPersistence;
  let sessionFile: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "namesrc-persist-"));
    const dir = path.join(tmpDir, "--test-cwd--");
    fs.mkdirSync(dir, { recursive: true });
    sessionFile = path.join(dir, "2026-03-30T21-39-43-034Z_name-id.jsonl");
    fs.writeFileSync(
      sessionFile,
      `${JSON.stringify({ type: "session", id: "name-id", cwd: "/test/cwd", timestamp: "2026-03-30T21:39:43.034Z" })}\n`,
    );

    mgr = createMemorySessionManager();
    metaPersistence = createMetaPersistence();
    mgr.onChange = (id) => {
      const s = mgr.get(id);
      if (!s?.sessionFile) return;
      metaPersistence.save(s.sessionFile, sessionToMeta(s));
    };

    mgr.register({ id: "name-id", cwd: "/test/cwd", source: "tui", startedAt: 1000 });
    mgr.update("name-id", { sessionFile, status: "ended" });
  });

  afterEach(() => {
    metaPersistence.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("does NOT wipe nameSource on a subsequent unrelated meta save", () => {
    mgr.update("name-id", { name: "Auth Refactor", nameSource: "auto" });
    mgr.update("name-id", { processDrawerCollapsed: true });
    metaPersistence.flushAll();

    const onDisk = readSessionMeta(sessionFile);
    expect(onDisk?.nameSource).toBe("auto");
    expect(onDisk?.name).toBe("Auth Refactor");
  });

  it("round-trips nameSource and restores it on cold-start scan", () => {
    mgr.update("name-id", { name: "Hand Typed", nameSource: "user" });
    metaPersistence.flushAll();

    expect(readSessionMeta(sessionFile)?.nameSource).toBe("user");

    const result = scanAllSessions(tmpDir);
    const restored = result.sessions.find((s) => s.id === "name-id");
    expect(restored?.nameSource).toBe("user");
  });
  /**
   * The stop must survive a PROCESS restart, not merely an extension reload.
   * `prev`-carried state lives on the process, so without the persisted field a
   * cold start re-spends a full attempt budget, re-emits the error, and the
   * "permanent" stop is not in fact permanent.
   * See change: fix-auto-naming-reasoning-model (design D7, task 11.3).
   */
  it("X11: round-trips the auto-namer stop state and restores it on cold-start scan", () => {
    const stopped = {
      hardStopped: true,
      errorEmitted: true,
      attemptsUsed: 3,
      starvedCount: 3,
      waitingCount: 0,
      sawStarved: true,
      stoppedModelRef: "deepseek/deepseek-v4-flash",
      stopCause: "budget",
      hasAutoName: false,
    };
    mgr.update("name-id", { autoNamerState: stopped });
    metaPersistence.flushAll();

    expect(readSessionMeta(sessionFile)?.autoNamerState).toMatchObject(stopped);

    const restored = scanAllSessions(tmpDir).sessions.find((s) => s.id === "name-id");
    expect(restored?.autoNamerState).toMatchObject({
      hardStopped: true,
      attemptsUsed: 3,
      stoppedModelRef: "deepseek/deepseek-v4-flash",
    });
  });

  it("X11: does NOT wipe the stop state on a subsequent unrelated meta save", () => {
    // The save is a FULL overwrite, so an unenumerated field is silently lost.
    mgr.update("name-id", {
      autoNamerState: {
        hardStopped: true, errorEmitted: true, attemptsUsed: 3,
        starvedCount: 3, waitingCount: 0, sawStarved: true, hasAutoName: false,
      },
    });
    mgr.update("name-id", { processDrawerCollapsed: true });
    metaPersistence.flushAll();

    expect(readSessionMeta(sessionFile)?.autoNamerState).toMatchObject({
      hardStopped: true,
      attemptsUsed: 3,
    });
  });

  // E15: the witness rides the same full-overwrite save + scanner.
  // See change: investigate-auto-name-provenance-relabel.
  it("E15: keeps nameSource=system + nameSourceFor across an unrelated save and a rescan", () => {
    mgr.update("name-id", { name: "add-x", nameSource: "system", nameSourceFor: "add-x" });
    mgr.update("name-id", { processDrawerCollapsed: true });
    metaPersistence.flushAll();

    const onDisk = readSessionMeta(sessionFile);
    expect(onDisk?.nameSource).toBe("system");
    expect(onDisk?.nameSourceFor).toBe("add-x");

    const scanned = scanAllSessions(tmpDir).sessions.find((x) => x.id === "name-id");
    expect(scanned?.nameSource).toBe("system");
    expect(scanned?.nameSourceFor).toBe("add-x");
  });
});
});

describe("session-ordering-integration", () => {
/**
 * Integration tests for session ordering flows.
 */

function createMockPreferencesStore(): PreferencesStore {
  let order: Record<string, string[]> = {};
  return {
    getSessionOrder: vi.fn(() => order),
    setSessionOrder: vi.fn((o: Record<string, string[]>) => { order = o; }),
    getPinnedDirectories: vi.fn(() => []),
    setPinnedDirectories: vi.fn(),
    pinDirectory: vi.fn(),
    unpinDirectory: vi.fn(),
    reorderPinnedDirs: vi.fn(),
    getCollapsedFolders: vi.fn(() => []),
    setFolderCollapsed: vi.fn(() => false),
    setExpandedFolder: vi.fn(() => false),
    setFocusEnabled: vi.fn(() => false),
    setFocusProfile: vi.fn(() => false),
    getExpandedFolders: vi.fn(() => []),
    getGroupByPrefs: vi.fn(() => ({ defaultGroupBy: "none" as const, folderGroupBy: {}, collapsedLanes: [] })),
    setFolderGroupBy: vi.fn(() => false),
    setDefaultGroupBy: vi.fn(() => false),
    setLaneCollapsed: vi.fn(() => false),
    getCardSections: vi.fn(() => ({})),
    setCardSectionVisibility: vi.fn(() => false),
    resetFolderCardSections: vi.fn(() => false),
    getFavoriteModels: vi.fn(() => []),
    setFavoriteModels: vi.fn(),
    addFavoriteModel: vi.fn(),
    removeFavoriteModel: vi.fn(),
    getWorkspaces: vi.fn(() => []),
    createWorkspace: vi.fn(() => null),
    renameWorkspace: vi.fn(() => false),
    deleteWorkspace: vi.fn(() => false),
    setWorkspaceCollapsed: vi.fn(() => false),
    addFolderToWorkspace: vi.fn(() => false),
    removeFolderFromWorkspace: vi.fn(() => false),
    moveFolderToWorkspace: vi.fn(() => false),
    reorderWorkspaceFolders: vi.fn(() => false),
    reorderWorkspaces: vi.fn(() => false),
    onWorkspacesChanged: vi.fn(() => () => {}),
    flush: vi.fn(),
    getDisplayPrefs: vi.fn(() => undefined),
    getOpenSpecUpdateSignature: vi.fn(() => undefined),
    getAutoInitWorktreeOnSpawn: vi.fn(() => false),
    getAutoNameSessions: vi.fn(() => true),
    setAutoNameSessions: vi.fn(),
    getClaudeSubscriptionCompat: vi.fn(() => false),
    setClaudeSubscriptionCompat: vi.fn(),
    getLiveServers: vi.fn(() => []),
    setLiveServers: vi.fn(),
    setAutoInitWorktreeOnSpawn: vi.fn(),
    setOpenSpecUpdateSignature: vi.fn(),
    setDisplayPrefs: vi.fn((p) => p as any),
    dispose: vi.fn(),
  };
}

describe("Session ordering integration", () => {
  let stateStore: PreferencesStore;

  beforeEach(() => {
    stateStore = createMockPreferencesStore();
  });

  it("new session prepends to order", () => {
    const orderMgr = createSessionOrderManager(stateStore);
    orderMgr.insert("/project", "s1");
    orderMgr.insert("/project", "s2");
    orderMgr.insert("/project", "s3");
    expect(orderMgr.getOrder("/project")).toEqual(["s3", "s2", "s1"]);
  });

  it("fork inserts after parent", () => {
    const orderMgr = createSessionOrderManager(stateStore);
    const forkRegistry = createPendingForkRegistry();

    // Setup: two sessions exist
    orderMgr.insert("/project", "s1");
    orderMgr.insert("/project", "s2"); // s2 is at front: ["s2", "s1"]

    // User forks s1
    forkRegistry.recordFork("/project", "s1", 95_000);

    // New session registers — simulate server checking fork registry
    const forkParent = forkRegistry.consumeFork("/project");
    orderMgr.insert("/project", "s3", forkParent ?? undefined);

    // s3 should be after s1: ["s2", "s1", "s3"]
    expect(orderMgr.getOrder("/project")).toEqual(["s2", "s1", "s3"]);
  });

  it("reorder replaces order", () => {
    const orderMgr = createSessionOrderManager(stateStore);
    orderMgr.insert("/project", "s1");
    orderMgr.insert("/project", "s2");
    orderMgr.insert("/project", "s3"); // ["s3", "s2", "s1"]

    orderMgr.reorder("/project", ["s1", "s3", "s2"]);
    expect(orderMgr.getOrder("/project")).toEqual(["s1", "s3", "s2"]);
  });

  it("continue preserves position (no re-insert for existing ID)", () => {
    const orderMgr = createSessionOrderManager(stateStore);
    orderMgr.insert("/project", "s1");
    orderMgr.insert("/project", "s2"); // ["s2", "s1"]

    // s1 re-registers (continue) — insert is a no-op because ID already exists
    orderMgr.insert("/project", "s1");
    expect(orderMgr.getOrder("/project")).toEqual(["s2", "s1"]);
  });

  it("getOrder prunes stale IDs", () => {
    const orderMgr = createSessionOrderManager(stateStore);
    orderMgr.insert("/project", "s1");
    orderMgr.insert("/project", "s2");
    orderMgr.insert("/project", "s3"); // ["s3", "s2", "s1"]

    // s2 no longer exists
    const validIds = new Set(["s1", "s3"]);
    expect(orderMgr.getOrder("/project", validIds)).toEqual(["s3", "s1"]);
  });

  it("concurrent registrations in same cwd maintain correct order", () => {
    const orderMgr = createSessionOrderManager(stateStore);

    // Simulate rapid concurrent registrations (all synchronous in Node.js)
    orderMgr.insert("/project", "s1");
    orderMgr.insert("/project", "s2");
    orderMgr.insert("/project", "s3");
    orderMgr.insert("/project", "s4");
    orderMgr.insert("/project", "s5");

    // All should be in reverse order (most recent first)
    expect(orderMgr.getOrder("/project")).toEqual(["s5", "s4", "s3", "s2", "s1"]);
  });
});
});

describe("session-routes-ui-links", () => {
/**
 * Test-plan #E6 (uiUrl/diffUrl mapping, owner filter, no persistence) and #E7
 * (`?id=` filter) for `GET /api/sessions`.
 * See change: add-session-ui-deep-links-for-agents (D1, D3).
 */


const PASSTHRU_GUARD = async () => {};
const A = { iss: "https://idp", sub: "a" };
const B = { iss: "https://idp", sub: "b" };

const ID1 = "01a16086-aaaa-4aaa-8aaa-000000000001";
const ID2 = "01a16086-bbbb-4bbb-8bbb-000000000002";
const ENDED = "ffff0000-1111-4222-8333-000000000003";
const OTHER = "cccc1111-1111-4222-8333-000000000004";

type Row = { id: string; status: string; principalOwner: { iss: string; sub: string } };
const rows: Row[] = [
  { id: ID1, status: "active", principalOwner: A },
  { id: ID2, status: "active", principalOwner: A },
  { id: ENDED, status: "ended", principalOwner: A },
  { id: OTHER, status: "active", principalOwner: B },
];

describe("GET /api/sessions — UI links and id filter", () => {
  let fastify: FastifyInstance;

  beforeEach(async () => {
    fastify = Fastify();
    fastify.addHook("onRequest", async (req) => {
      (req as unknown as { principal: unknown }).principal = A;
    });
    registerSessionRoutes(fastify, {
      sessionManager: { listAll: () => rows, get: (id: string) => rows.find((r) => r.id === id) } as never,
      eventStore: createMemoryEventStore(() => false),
      networkGuard: PASSTHRU_GUARD,
      isResolverActive: () => true,
      uiLinks: {
        configuredOrigins: () => [],
        isAdmitted: (h) => isHostAdmitted(h, {}),
        port: () => 8000,
      },
    });
    await fastify.ready();
  });

  afterEach(async () => {
    await fastify.close();
  });

  const get = async (qs = "") => {
    const res = await fastify.inject({
      method: "GET",
      url: `/api/sessions${qs}`,
      headers: { host: "localhost:8000" },
    });
    return { status: res.statusCode, body: res.json() as { data?: Array<Record<string, unknown>> } };
  };

  it("E6: owner-filtered rows carry uiUrl/diffUrl; nothing is persisted on the session", async () => {
    const { body } = await get();
    const data = body.data ?? [];
    expect(data.map((r) => r.id).sort()).toEqual([ID1, ID2, ENDED].sort());
    for (const r of data) {
      expect(r.uiUrl).toBe(`http://localhost:8000${sessionUiPath(String(r.id))}`);
      expect(r.diffUrl).toBe(`${String(r.uiUrl)}/diff`);
    }
    expect(data.find((r) => r.id === OTHER)).toBeUndefined();
    expect(rows.every((r) => !("uiUrl" in r) && !("diffUrl" in r))).toBe(true);
  });

  it("the response depends on the request Host, so it is never cacheable", async () => {
    const res = await fastify.inject({ method: "GET", url: "/api/sessions", headers: { host: "localhost:8000" } });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("E7: id filter — case-insensitive prefix >= 8, exact full id, owner-gated, single value", async () => {
    expect(((await get("?id=01A16086")).body.data ?? []).length).toBe(2);
    expect(((await get("?id=01a1608")).body.data ?? []).length).toBe(0);
    const full = (await get(`?id=${ENDED}`)).body.data ?? [];
    expect(full.map((r) => r.id)).toEqual([ENDED]);
    expect(full[0]?.uiUrl).toBe(`http://localhost:8000${sessionUiPath(ENDED)}`);
    expect(((await get(`?id=${OTHER}`)).body.data ?? []).length).toBe(0);
    expect((await get("?id=a&id=b")).status).toBe(400);
    expect(((await get()).body.data ?? []).length).toBe(3);
  });
});
});

describe("session-tags-persistence", () => {
/**
 * Persistence contract for session tags: the debounced full-overwrite save
 * (`sessionToMeta` \u2014 the SAME enumeration server.ts wires into
 * `sessionManager.onChange`) must ENUMERATE `tags`, and `scanAllSessions`
 * must restore them on cold start.
 *
 *   - wipe-regression: set tags, then an UNRELATED meta change (drawer
 *     collapse), then flush \u2014 tags survive (they are re-enumerated on every
 *     full-overwrite save, not merged).
 *   - round-trip: the flushed `.meta.json` carries `tags` AND a fresh
 *     `scanAllSessions` (simulated restart) restores them.
 *
 * Using the real `sessionToMeta` guarantees no divergence from server.ts: if
 * the enumeration ever drops `tags`, this test fails alongside production.
 * See change: add-session-tags.
 */


describe("session tags persistence", () => {
  let tmpDir: string;
  let mgr: SessionManager;
  let metaPersistence: MetaPersistence;
  let sessionFile: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tags-persist-"));
    const dir = path.join(tmpDir, "--test-cwd--");
    fs.mkdirSync(dir, { recursive: true });
    sessionFile = path.join(dir, "2026-03-30T21-39-43-034Z_tag-id.jsonl");
    // Minimal .jsonl so scanAllSessions treats the sidecar as non-orphaned.
    fs.writeFileSync(
      sessionFile,
      `${JSON.stringify({ type: "session", id: "tag-id", cwd: "/test/cwd", timestamp: "2026-03-30T21:39:43.034Z" })}\n`,
    );

    mgr = createMemorySessionManager();
    metaPersistence = createMetaPersistence();
    // Mirror server.ts exactly: full-overwrite save from the shared enumeration.
    mgr.onChange = (id) => {
      const s = mgr.get(id);
      if (!s?.sessionFile) return;
      metaPersistence.save(s.sessionFile, sessionToMeta(s));
    };

    mgr.register({ id: "tag-id", cwd: "/test/cwd", source: "tui", startedAt: 1000 });
    mgr.update("tag-id", { sessionFile, status: "ended" });
  });

  afterEach(() => {
    metaPersistence.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("does NOT wipe tags on a subsequent unrelated meta save", () => {
    mgr.update("tag-id", { tags: ["feature", "backend"] });
    // Unrelated field change triggers another full-overwrite save.
    mgr.update("tag-id", { processDrawerCollapsed: true });
    metaPersistence.flushAll();

    const onDisk = readSessionMeta(sessionFile);
    expect(onDisk?.tags).toEqual(["feature", "backend"]);
    expect(onDisk?.processDrawerCollapsed).toBe(true);
  });

  it("round-trips tags through the sidecar and restores them on cold-start scan", () => {
    mgr.update("tag-id", { tags: ["docs"] });
    metaPersistence.flushAll();

    expect(readSessionMeta(sessionFile)?.tags).toEqual(["docs"]);

    // Simulated restart: fresh scan reads the sidecar back via sessionFromMeta.
    const result = scanAllSessions(tmpDir);
    const restored = result.sessions.find((s) => s.id === "tag-id");
    expect(restored?.tags).toEqual(["docs"]);
  });

  it("preserves tags across a bridge reattach (register with registerReason=reattach)", () => {
    mgr.update("tag-id", { tags: ["feature"] });
    metaPersistence.flushAll();
    expect(readSessionMeta(sessionFile)?.tags).toEqual(["feature"]);

    // Simulate reboot-resume: the pi session's bridge reattaches and re-registers.
    mgr.register({
      id: "tag-id",
      cwd: "/test/cwd",
      source: "tui",
      startedAt: 1000,
      sessionFile,
      registerReason: "reattach",
    });

    // In-memory survival: the reattach carry-over must keep user-owned tags.
    expect(mgr.get("tag-id")?.tags).toEqual(["feature"]);

    // Disk survival: the reattach onChange full-overwrite save must not wipe them.
    metaPersistence.flushAll();
    expect(readSessionMeta(sessionFile)?.tags).toEqual(["feature"]);
  });

  it("leaves tags undefined on a genuine first register (no prior record)", () => {
    const fresh = createMemorySessionManager();
    const s = fresh.register({ id: "fresh-id", cwd: "/test/cwd", source: "tui", startedAt: 2000 });
    expect(s.tags).toBeUndefined();
  });
});
});
