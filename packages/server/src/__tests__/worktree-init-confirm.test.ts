/**
 * `worktree_init_confirm` over the REAL browser gateway (change: worktree-init-confirm-over-ws,
 * test-plan #E1-#E6, #X1-#X6). Real gateway, handler, admission, trust stores and pi mirror; only the
 * sockets are fakes. Exemplar: `browser-gateway-pipeline-trust.test.ts`.
 */
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as guard from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import { getDashboardConfigDir } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { createPiTrustMirrorService, type PiTrustMirrorService, setPiTrustMirror } from "../access/pi-trust-mirror-service.js";
import { __resetPromptChannels } from "../access/prompt-channel.js";
import * as gitOps from "../git-worktree/git-operations.js";
import { hookDefHash, type WorktreeInitHook } from "../git-worktree/worktree-init.js";
import { createWorktreeInitConfirm } from "../git-worktree/worktree-init-confirm.js";
import { __resetSessionTrust, isTrusted, listPersistedTrust, listSessionTrust } from "../git-worktree/worktree-init-trust.js";
import type { RouteAdmissionDeps } from "../lib/route-admission.js";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import type { PiGateway } from "../pi/pi-gateway.js";
import { registerGitRoutes } from "../routes/git-routes.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { failingRunner } from "./helpers/admission-test-kit.js";

type FakeWs = EventEmitter & {
  send: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  readyState: number;
  OPEN: number;
  bufferedAmount: number;
  sessionTier?: () => string;
};

function makeFakeWs(): FakeWs {
  const ws = new EventEmitter() as FakeWs;
  ws.send = vi.fn();
  ws.close = vi.fn();
  ws.readyState = 1;
  ws.OPEN = 1;
  ws.bufferedAmount = 0;
  return ws;
}

const stubPiGateway = (): PiGateway =>
  ({
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []),
    hasSession: vi.fn(() => false),
    onEvent: vi.fn(),
  }) as unknown as PiGateway;

const browserReq = { headers: { origin: "http://127.0.0.1:8000", host: "127.0.0.1:8000" } };
const flush = () => new Promise((r) => setTimeout(r, 20));
async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
}

const results = (ws: FakeWs): Array<Record<string, unknown>> =>
  ws.send.mock.calls
    .map(([raw]) => JSON.parse(String(raw)) as Record<string, unknown>)
    .filter((m) => m?.type === "worktree_init_confirm_result");
const refused = (requestId: string, code: string) => ({ type: "worktree_init_confirm_result", requestId, ok: false, code });
const accepted = (requestId: string) => ({ type: "worktree_init_confirm_result", requestId, ok: true });

const HOOK_A: WorktreeInitHook = { gate: "true", run: { type: "script", command: "touch RAN_MARKER" } };
const HOOK_B: WorktreeInitHook = { gate: "true", run: { type: "script", command: "touch RAN_MARKER # b" } };
const HASH_A = hookDefHash(HOOK_A);
const trustFile = () => path.join(getDashboardConfigDir(), "worktree-init-trust.json");

describe("worktree_init_confirm over the browser gateway", () => {
  let root: string;
  let dir: string;
  let gateway: ReturnType<typeof createBrowserGateway>;
  let logSpy: MockInstance;
  let warnSpy: MockInstance;
  let nextId = 0;

  const writeHook = (folder: string, hook?: WorktreeInitHook): void => {
    fs.mkdirSync(path.join(folder, ".pi"), { recursive: true });
    fs.writeFileSync(path.join(folder, ".pi", "settings.json"), JSON.stringify(hook ? { worktreeInit: hook } : {}));
  };
  const makeFolder = (name: string, hook?: WorktreeInitHook): string => {
    const folder = path.join(root, name);
    writeHook(folder, hook);
    return folder;
  };
  const install = (admission: RouteAdmissionDeps = { knownCwds: () => [dir] }): void => {
    gateway.registerHandler("worktree_init_confirm", createWorktreeInitConfirm({ gateway, admission }));
  };
  const connect = async (opts: { capability: boolean; tier?: "control" | "operate" }): Promise<FakeWs> => {
    const ws = makeFakeWs();
    if (opts.tier) ws.sessionTier = () => opts.tier as string;
    gateway.wss.emit("connection", ws, opts.capability ? browserReq : { headers: {} });
    await flush();
    return ws;
  };
  const operator = () => connect({ capability: true, tier: "operate" });
  const post = (ws: FakeWs, msg: Record<string, unknown>): void => {
    ws.emit("message", Buffer.from(JSON.stringify({ type: "worktree_init_confirm", ...msg })));
  };
  /** Send a confirm for `dir` + hook A (overridable) and return its single answer. */
  const confirm = async (ws: FakeWs, msg: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const requestId = `r${++nextId}`;
    const mine = () => results(ws).filter((m) => m.requestId === requestId);
    post(ws, { cwd: dir, hash: HASH_A, requestId, ...msg });
    await until(() => mine().length > 0);
    await flush();
    expect(mine()).toHaveLength(1);
    const { type: _type, requestId: _id, ...rest } = mine()[0];
    return rest;
  };
  const expectNothingStored = (): void => {
    expect(listPersistedTrust()).toEqual([]);
    expect(listSessionTrust()).toEqual([]);
  };
  const outcomeLines = (): string[] => logSpy.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("worktree_init.confirm"));

  const makeMirror = (opts: { failSnapshot?: boolean } = {}): PiTrustMirrorService =>
    createPiTrustMirrorService({
      getConfig: () => ({
        enabled: true,
        coverInteractive: false,
        liveQuery: true,
        sources: { worktreeInit: true, workflow: true, pinned: true, folderWorkspaces: true, accessGrants: false, yolo: true },
      }),
      listPinned: () => [],
      listWorkspaceFolders: () => [],
      listWorktreeTrust: listPersistedTrust,
      listPersistedGrants: () => [],
      snapshotPath: path.join(root, "pi-trust-mirror.json"),
      overridesPath: path.join(root, "pi-trust-overrides.json"),
      home: path.join(root, "home"),
      denyRules: () => ({ exact: [], subtree: [] }),
      warn: () => {},
      ...(opts.failSnapshot
        ? {
            writeAtomic: (file: string, data: string) => {
              if (file.endsWith("pi-trust-mirror.json")) throw new Error(`EACCES: ${file}`);
              fs.writeFileSync(file, data);
            },
          }
        : {}),
    });

  beforeEach(() => {
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "wt-confirm-")));
    dir = makeFolder("project", HOOK_A);
    fs.rmSync(trustFile(), { recursive: true, force: true });
    __resetSessionTrust();
    gateway = createBrowserGateway(createMemorySessionManager(), createMemoryEventStore(() => false), stubPiGateway());
    gateway.setPromptCapabilityPolicy((h) => typeof h.origin === "string");
    install();
  });
  afterEach(async () => {
    expect(fs.existsSync(path.join(dir, "RAN_MARKER"))).toBe(false); // confirming never runs the hook
    setPiTrustMirror(undefined);
    vi.restoreAllMocks();
    __resetPromptChannels();
    __resetSessionTrust();
    fs.rmSync(trustFile(), { recursive: true, force: true });
    fs.rmSync(root, { recursive: true, force: true });
    await flush();
  });

  it("#E1 only a capability + operate socket records trust", async () => {
    const op = await operator();
    const plain = await connect({ capability: false });
    const lowTier = await connect({ capability: true, tier: "control" });

    expect(await confirm(plain)).toEqual({ ok: false, code: "not_operator" });
    expect(await confirm(plain, { cwd: "/no/such/folder" })).toEqual({ ok: false, code: "not_operator" });
    post(lowTier, { cwd: dir, hash: HASH_A, requestId: "low" });
    await flush();
    expect(results(lowTier)).toEqual([]);
    expectNothingStored();
    expect(outcomeLines().join("\n")).not.toContain(dir); // no folder in the log before admission

    expect(await confirm(op)).toEqual({ ok: true });
    expect(isTrusted(dir, HASH_A)).toBe(true);
    expect(results(plain).filter((m) => m.ok)).toEqual([]);
    expect(outcomeLines().at(-1)).toContain('"ok":true');
  });

  it("#E2 omitted and `project` persist, `session` stays in memory, anything else is bad_request", async () => {
    const op = await operator();
    for (const scope of ["Session", "permanent", "", 5, null]) {
      expect(await confirm(op, { scope }), String(scope)).toEqual({ ok: false, code: "bad_request" });
    }
    expectNothingStored();

    expect(await confirm(op, { scope: "session" })).toEqual({ ok: true });
    expect(isTrusted(dir, HASH_A)).toBe(true);
    expect(listPersistedTrust()).toEqual([]);
    __resetSessionTrust();

    for (const msg of [{}, { scope: "project" }]) {
      expect(await confirm(op, msg)).toEqual({ ok: true });
      expect(listPersistedTrust()).toEqual([{ repoRoot: dir, hash: HASH_A }]);
      fs.rmSync(trustFile());
    }
  });

  it("#E3 a malformed message is refused once, or ignored without a usable requestId", async () => {
    const op = await operator();
    for (const requestId of ["", "x".repeat(129), 7]) post(op, { cwd: dir, hash: HASH_A, requestId });
    await flush();
    expect(results(op)).toEqual([]);

    const bad = [
      { cwd: "" }, { cwd: `/${"a".repeat(4096)}` }, { cwd: `${dir}\0` }, { cwd: 5 }, { cwd: undefined },
      { hash: "" }, { hash: "h".repeat(129) }, { hash: undefined },
    ];
    for (const msg of bad) expect(await confirm(op, msg)).toEqual({ ok: false, code: "bad_request" });

    // At the limit the message is well-formed: refused for what it says, not for its shape.
    expect(await confirm(op, { hash: "h".repeat(128) })).toEqual({ ok: false, code: "hash_mismatch" });
    expect((await confirm(op, { cwd: `/${"a".repeat(4095)}` })).code).not.toBe("bad_request");
    for (const requestId of ["y", "z".repeat(128)]) {
      post(op, { cwd: dir, hash: "other", requestId });
      await until(() => results(op).at(-1)?.requestId === requestId);
      expect(results(op).at(-1)).toEqual(refused(requestId, "hash_mismatch"));
    }
    expectNothingStored();
  });

  it("#E4 a hook edited since it was shown is hash_mismatch and neither version is trusted", async () => {
    const op = await operator();
    writeHook(dir, HOOK_B);
    expect(await confirm(op)).toEqual({ ok: false, code: "hash_mismatch" });
    expect(isTrusted(dir, HASH_A)).toBe(false);
    expect(isTrusted(dir, hookDefHash(HOOK_B))).toBe(false);
  });

  it("#E5 an unknown folder is cwd_not_admitted, a known one without a hook is no_hook", async () => {
    const stranger = makeFolder("stranger", HOOK_A);
    const bare = makeFolder("bare");
    install({ knownCwds: () => [bare] });
    const op = await operator();
    expect(await confirm(op, { cwd: stranger })).toEqual({ ok: false, code: "cwd_not_admitted" });
    expect(await confirm(op, { cwd: bare })).toEqual({ ok: false, code: "no_hook" });
    expectNothingStored();
  });

  it("#E6 trust confirmed through a symlinked path lets POST /init run for the same path", async () => {
    const target = makeFolder("target", HOOK_A);
    const link = path.join(root, "link");
    fs.symlinkSync(target, link);
    const knownCwds = () => [link];
    install({ knownCwds });
    const op = await operator();
    expect(await confirm(op, { cwd: link, scope: "session" })).toEqual({ ok: true });
    const app = Fastify({ logger: false });
    registerGitRoutes(app, { networkGuard: async () => {}, knownCwds });
    await app.ready();
    try {
      const res = await app.inject({ method: "POST", url: "/api/git/worktree/init", payload: { cwd: link } });
      expect(res.json().data).toMatchObject({ ran: true });
    } finally {
      await app.close();
    }
  });

  it("#X1 a socket that closes while admission is pending records nothing", async () => {
    const op = await operator();
    let release = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    const real = guard.admitCwd;
    const spy = vi.spyOn(guard, "admitCwd").mockImplementation(async (...args) => {
      await held;
      return real(...args);
    });
    post(op, { cwd: dir, hash: HASH_A, requestId: "r" });
    await until(() => spy.mock.calls.length > 0);
    op.readyState = 3;
    op.emit("close");
    release();
    await until(() => outcomeLines().length > 0);
    expect(outcomeLines()).toHaveLength(1);
    expect(outcomeLines()[0]).toContain("not_operator");
    expectNothingStored();
  });

  it("a socket the server is closing (device revoked) confirms nothing, on receipt or after admission", async () => {
    const op = await operator();
    op.readyState = 2; // CLOSING: `close()` was called, the capability is released only on the `close` event
    post(op, { cwd: dir, hash: HASH_A, requestId: "r1" });
    await until(() => outcomeLines().length > 0);
    expect(outcomeLines()[0]).toContain("not_operator");

    op.readyState = 1;
    const real = guard.admitCwd;
    vi.spyOn(guard, "admitCwd").mockImplementationOnce(async (...args) => {
      const verdict = await real(...args);
      op.readyState = 2;
      return verdict;
    });
    post(op, { cwd: dir, hash: HASH_A, requestId: "r2" });
    await until(() => outcomeLines().length > 1);
    expect(outcomeLines()[1]).toContain("not_operator");
    expectNothingStored();
  });

  it("#X2 an undecided or throwing admission is cwd_admission_unavailable", async () => {
    const op = await operator();
    const unknown = makeFolder("unknown", HOOK_A);
    install({ knownCwds: () => [dir], admitOptions: { runner: failingRunner } });
    expect(await confirm(op, { cwd: unknown })).toEqual({ ok: false, code: "cwd_admission_unavailable" });
    vi.spyOn(guard, "admitCwd").mockRejectedValueOnce(new Error("boom"));
    expect(await confirm(op)).toEqual({ ok: false, code: "cwd_admission_unavailable" });
    expectNothingStored();
  });

  it.each([["without", false], ["with", true]] as const)("#X3 a failed trust write (%s a pi mirror) is trust_not_recorded", async (_label, withMirror) => {
    if (withMirror) setPiTrustMirror(makeMirror());
    fs.mkdirSync(trustFile(), { recursive: true }); // a directory: the write fails with EISDIR
    const op = await operator();
    expect(await confirm(op, { scope: "project", piTrust: true })).toEqual({ ok: false, code: "trust_not_recorded" });
    expect(isTrusted(dir, HASH_A)).toBe(false);
    expect(outcomeLines()).toHaveLength(1);
    const { reason } = JSON.parse(outcomeLines()[0].slice(outcomeLines()[0].indexOf("{"))) as { reason: string };
    expect(reason).toContain("EISDIR");
    expect(reason).not.toContain(os.homedir());
  });

  it("#X4 a failed pi snapshot after the trust was stored is still ok, with one warning", async () => {
    setPiTrustMirror(makeMirror({ failSnapshot: true }));
    const op = await operator();
    expect(await confirm(op, { scope: "project", piTrust: true })).toEqual({ ok: true });
    expect(isTrusted(dir, HASH_A)).toBe(true);
    expect(warnSpy.mock.calls.filter((c) => String(c[0]).includes("pi snapshot not rewritten"))).toHaveLength(1);
  });

  it("session scope hands the pi choice to the live mirror, never to disk", async () => {
    const setChoice = vi.fn();
    setPiTrustMirror({ live: { setChoice } } as unknown as PiTrustMirrorService);
    const op = await operator();
    expect(await confirm(op, { scope: "session", piTrust: true })).toEqual({ ok: true });
    expect(setChoice).toHaveBeenCalledWith("worktreeInit", dir, true);
    expect(await confirm(op, { scope: "session", piTrust: "yes" })).toEqual({ ok: true }); // non-boolean ignored
    expect(setChoice).toHaveBeenCalledTimes(1);
  });

  it("#X5 an unexpected failure is one internal_error", async () => {
    const op = await operator();
    vi.spyOn(gitOps, "resolveConfigRootAsync").mockRejectedValueOnce(new Error("boom"));
    expect(await confirm(op)).toEqual({ ok: false, code: "internal_error" });
    expectNothingStored();
  });

  it("#X6 the result is delivered after a congested socket drains", async () => {
    const op = await operator();
    op.bufferedAmount = 64 * 1024 * 1024;
    post(op, { cwd: dir, hash: HASH_A, requestId: "slow" });
    await until(() => outcomeLines().length > 0);
    await flush();
    expect(results(op)).toEqual([]);
    op.bufferedAmount = 0;
    await until(() => results(op).length > 0);
    expect(results(op)).toEqual([accepted("slow")]);
  });
});
