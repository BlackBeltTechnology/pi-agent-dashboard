/**
 * kb-plugin plugin_action handler — reindex + config mutations reach the SAME
 * cores the REST routes call, guarded by the same cwd allow-list. The cores are
 * mocked so this asserts the WIRING (routing + guard), not the disk walk.
 * See change: fix-plugin-action-fanout-and-handlers.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock is hoisted above module-level const initializers, so the mock fns must
// live in vi.hoisted to avoid a TDZ hit inside the factory.
const { reindexAll, applyConfigPatchAndTrust, admitCwd, preflightWrite } = vi.hoisted(() => ({
  reindexAll: vi.fn(async () => ({ changed: 1, chunks: 2 })),
  applyConfigPatchAndTrust: vi.fn((): { ok: true; projectPath: string; untrustedRefs: string[] } => ({
    ok: true,
    projectPath: "/w/repo/.pi/dashboard/knowledge_base.json",
    untrustedRefs: [],
  })),
  // The async tri-state guard: `admit` / `refuse` / `indeterminate`.
  admitCwd: vi.fn(async (): Promise<unknown> => ({ kind: "admit", token: {} })),
  preflightWrite: vi.fn((_cwd: string, _opts: { needsSources: boolean }): string | null => null),
}));

vi.mock("../kb-routes.js", () => ({
  mountKbRoutes: vi.fn(),
  reindexAll,
  applyConfigPatchAndTrust,
  preflightWrite,
}));
// The stale-resolver routes have their own suites (resolve-stale / stale-summary / resolver-tracking); this file asserts
// only the plugin_action wiring.
vi.mock("../stale-routes.js", () => ({ mountStaleRoutes: vi.fn() }));
// The handler imports the guard DIRECTLY from the shared module (the CodeQL
// barrier model only recognizes that import path, not the kb-routes re-export).
vi.mock("@blackbelt-technology/pi-dashboard-shared/cwd-guard.js", () => ({
  admitCwd,
  admissionAllows: (a: { kind: string }, cwd: unknown) => a.kind === "admit" && typeof cwd === "string",
}));
vi.mock("@blackbelt-technology/pi-dashboard-kb", () => ({
  loadConfig: () => ({ origin: "project" }),
}));

type Handler = (msg: unknown) => void;

async function setup() {
  const { default: registerPlugin } = await import("../index.js");
  let handler: Handler | undefined;
  const ctx = {
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    consume: vi.fn(() => () => ["/w/repo"]),
    provide: vi.fn(),
    sessionManager: { listAll: () => [] },
    fastify: { addHook: vi.fn() },
    onSessionResolved: () => () => {},
    onEvent: () => () => {},
    onSessionEnded: () => () => {},
    sendToSession: vi.fn(),
    spawnSession: vi.fn(),
    registerBrowserHandler: (type: string, h: Handler) => {
      if (type === "plugin_action") handler = h;
    },
  } as unknown as Parameters<typeof registerPlugin>[0];
  await registerPlugin(ctx);
  if (!handler) throw new Error("plugin_action handler not registered");
  return { handler, ctx };
}

// The handler admits asynchronously, then runs the action: let both settle.
const tick = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

describe("kb plugin_action handler", () => {
  beforeEach(() => {
    reindexAll.mockClear();
    applyConfigPatchAndTrust.mockClear();
    admitCwd.mockResolvedValue({ kind: "admit", token: {} });
    preflightWrite.mockReset();
    preflightWrite.mockReturnValue(null);
  });

  it("reindex reaches the reindexAll core for an allowed cwd", async () => {
    const { handler } = await setup();
    handler({ pluginId: "kb", action: "reindex", payload: { cwd: "/w/repo" } });
    await tick();
    expect(reindexAll).toHaveBeenCalledWith("/w/repo", expect.anything(), expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("S36: a reindex action arriving while the job is cancelling is queued behind it, not dropped", async () => {
    let finishFirst!: (e: Error) => void;
    reindexAll.mockImplementationOnce(
      (async () => new Promise((_res, rej) => (finishFirst = rej))) as never,
    );
    const { handler } = await setup();
    handler({ pluginId: "kb", action: "reindex", payload: { cwd: "/w/repo" } });
    await tick();
    expect(reindexAll).toHaveBeenCalledTimes(1);
    // The folder vanishing is the in-process cancel source the job wires through `onFolderGone`.
    (reindexAll.mock.calls[0] as unknown as [string, unknown, { onFolderGone: () => void }])[2].onFolderGone();
    handler({ pluginId: "kb", action: "reindex", payload: { cwd: "/w/repo" } });
    await tick();
    expect(reindexAll).toHaveBeenCalledTimes(1); // waits for the cancelling job to settle
    finishFirst(Object.assign(new Error("reindex cancelled"), { name: "AbortError" }));
    await tick();
    expect(reindexAll).toHaveBeenCalledTimes(2); // one fresh job — not lost, not duplicated
  });

  it("a cancelled reindex (AbortError / KbIndexAborted) is not logged as a failure; a real failure is", async () => {
    const { handler, ctx } = await setup();
    const errors = () => (ctx.logger.error as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));
    reindexAll.mockRejectedValueOnce(Object.assign(new Error("reindex cancelled"), { name: "AbortError" }));
    handler({ pluginId: "kb", action: "reindex", payload: { cwd: "/w/repo" } });
    await tick();
    reindexAll.mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "KbIndexAborted" }));
    handler({ pluginId: "kb", action: "reindex", payload: { cwd: "/w/repo" } });
    await tick();
    expect(errors().filter((e) => e.includes("kb reindex failed"))).toEqual([]);
    reindexAll.mockRejectedValueOnce(new Error("disk on fire"));
    handler({ pluginId: "kb", action: "reindex", payload: { cwd: "/w/repo" } });
    await tick();
    expect(errors().filter((e) => e.includes("kb reindex failed"))).toEqual([expect.stringContaining("disk on fire")]);
  });

  it("config.set reaches the applyConfigPatchAndTrust core", async () => {
    const { handler } = await setup();
    handler({ pluginId: "kb", action: "config.set", payload: { cwd: "/w/repo", patch: { include: ["docs"] } } });
    await tick();
    expect(applyConfigPatchAndTrust).toHaveBeenCalledWith("/w/repo", { include: ["docs"] });
  });

  it("E28 config.set with trustRefs passes them through and warns on untrustedRefs", async () => {
    applyConfigPatchAndTrust.mockReturnValueOnce({ ok: true, projectPath: "/p", untrustedRefs: ["missing"] });
    const { handler, ctx } = await setup();
    handler({ pluginId: "kb", action: "config.set", payload: { cwd: "/w/repo", patch: { trustRefs: ["g", "missing"] } } });
    await tick();
    expect(applyConfigPatchAndTrust).toHaveBeenCalledWith("/w/repo", { trustRefs: ["g", "missing"] });
    const warns = (ctx.logger.warn as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));
    expect(warns.some((w) => w.includes("missing"))).toBe(true);
  });

  it("X8 config.set with trustRefs for a non-admitted cwd is guarded — no core call", async () => {
    admitCwd.mockResolvedValue({ kind: "refuse" });
    const { handler, ctx } = await setup();
    handler({ pluginId: "kb", action: "config.set", payload: { cwd: "/etc", patch: { trustRefs: ["g"] } } });
    await tick();
    expect(applyConfigPatchAndTrust).not.toHaveBeenCalled();
    expect(ctx.logger.warn as ReturnType<typeof vi.fn>).toHaveBeenCalled();
  });

  it("E37: an undecidable admission logs 'cwd admission unavailable', starts nothing, and never prompts", async () => {
    admitCwd.mockResolvedValue({ kind: "indeterminate", failedProbes: ["git-common-dir"], elapsedMs: 3000 });
    const { handler, ctx } = await setup();
    handler({ pluginId: "kb", action: "reindex", payload: { cwd: "/w/repo" } });
    await tick();
    handler({ pluginId: "kb", action: "config.set", payload: { cwd: "/w/repo", patch: { include: ["docs"] } } });
    await tick();
    expect(reindexAll).not.toHaveBeenCalled();
    expect(applyConfigPatchAndTrust).not.toHaveBeenCalled();
    expect(preflightWrite).not.toHaveBeenCalled();
    const warnLines = (ctx.logger.warn as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));
    expect(warnLines.some((w) => w.includes("cwd admission unavailable"))).toBe(true);
    expect(warnLines.some((w) => w.includes("cwd not allowed"))).toBe(false);
    // A WS action has no seam to the access dialog at all.
    expect((ctx as unknown as { holdCwdDenial?: unknown }).holdCwdDenial).toBeUndefined();
  });

  it("rejects a cwd outside the allow-list — no core call", async () => {
    admitCwd.mockResolvedValue({ kind: "refuse" });
    const { handler, ctx } = await setup();
    const result = handler({ pluginId: "kb", action: "reindex", payload: { cwd: "/etc" } });
    await tick();
    expect(reindexAll).not.toHaveBeenCalled();
    // Task 3.3 (design D18): this denial site is NOT an HTTP route — it has no
    // response body to enrich, so it gains no `reason`/`hint` and its behavior
    // is byte-identical (same warn line, void return, no crash).
    expect(result).toBeUndefined();
    expect(ctx.logger.warn as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(
      "kb reindex: cwd not allowed (/etc)",
    );
  });

  it("ignores a mismatched pluginId (defense-in-depth)", async () => {
    const { handler } = await setup();
    handler({ pluginId: "goal", action: "reindex", payload: { cwd: "/w/repo" } });
    await tick();
    expect(reindexAll).not.toHaveBeenCalled();
  });

  // E23 (kb-denied-folder-pin-state, design D9): the action path honours the same
  // preconditions as REST — no job, a warn naming the reason, nothing written.
  describe("E23 preconditions on the action path", () => {
    const warns = (ctx: { logger: { warn: unknown } }) =>
      (ctx.logger.warn as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));

    for (const reason of ["folder missing", "no sources configured"]) {
      it(`reindex refused: ${reason}`, async () => {
        preflightWrite.mockReturnValue(reason);
        const { handler, ctx } = await setup();
        handler({ pluginId: "kb", action: "reindex", payload: { cwd: "/w/repo" } });
        await tick();
        expect(reindexAll).not.toHaveBeenCalled();
        expect(warns(ctx).some((w) => w.includes(reason))).toBe(true);
      });
    }

    it("config.set{reindex} on a removed folder writes nothing and starts no job", async () => {
      preflightWrite.mockImplementation((_cwd, opts) => (opts.needsSources ? "no sources configured" : "folder missing"));
      const { handler, ctx } = await setup();
      handler({ pluginId: "kb", action: "config.set", payload: { cwd: "/w/repo", patch: { include: ["docs"] }, reindex: true } });
      await tick();
      expect(applyConfigPatchAndTrust).not.toHaveBeenCalled();
      expect(reindexAll).not.toHaveBeenCalled();
      expect(warns(ctx).some((w) => w.includes("folder missing"))).toBe(true);
    });

    it("config.set{reindex} with zero sources saves but starts no job", async () => {
      preflightWrite.mockImplementation((_cwd, opts) => (opts.needsSources ? "no sources configured" : null));
      const { handler, ctx } = await setup();
      handler({ pluginId: "kb", action: "config.set", payload: { cwd: "/w/repo", patch: { sources: [] }, reindex: true } });
      await tick();
      expect(applyConfigPatchAndTrust).toHaveBeenCalled();
      expect(reindexAll).not.toHaveBeenCalled();
      expect(warns(ctx).some((w) => w.includes("no sources configured"))).toBe(true);
    });
  });
});

// See change: decouple-kb-plugin-core-hooks: the loader never removes service entries, so hooks are published last.
describe("kb core-hook publication", () => {
  it("publishes both hooks after a successful registration, and none when registration throws", async () => {
    const { default: registerPlugin } = await import("../index.js");
    const mk = (addHook: () => void) => {
      const provide = vi.fn();
      const ctx = {
        logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
        consume: vi.fn(() => () => ["/w/repo"]),
        provide,
        sessionManager: { listAll: () => [] },
        fastify: { addHook },
        onSessionResolved: () => () => {},
        onEvent: () => () => {},
        onSessionEnded: () => () => {},
        sendToSession: vi.fn(),
        spawnSession: vi.fn(),
        registerBrowserHandler: vi.fn(),
      } as unknown as Parameters<typeof registerPlugin>[0];
      return { ctx, provide };
    };
    const ok = mk(() => {});
    await registerPlugin(ok.ctx);
    expect(ok.provide.mock.calls.map((c) => c[0]).sort()).toEqual(["access.trustEntries.kbTrust", "project.configFile.kb"]);
    const bad = mk(() => {
      throw new Error("route registration rejected");
    });
    await expect(registerPlugin(bad.ctx)).rejects.toThrow("route registration rejected");
    expect(bad.provide).not.toHaveBeenCalled();
  });
});
