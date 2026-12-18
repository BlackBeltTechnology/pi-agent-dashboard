/**
 * In-process terminal-hosted reload: requesting side (B1), handler, reloaded
 * side (B2) and the bridge re-entry guard. Mocked `pi`, vitest fake timers.
 * Scenario ids reference openspec/changes/fix-terminal-session-dashboard-reload/test-plan.md.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCommandHandler } from "../command-handler.js";
import {
  BRIDGE_RELEASE_REASONS,
  consumePendingReloadOnSessionStart,
  createTerminalReload,
  FINISH_TIMEOUT_MS,
  isBridgeReentry,
  type PendingReloadSlot,
  readPendingReload,
  releaseBridgeOwnerOnShutdown,
  START_TIMEOUT_MS,
  writePendingReload,
} from "../terminal-reload.js";
import { readBridgeSource } from "./helpers/bridge-source.js";

const SID = "sess-1";

function setup(opts: { send?: (text: string, o: any) => void } = {}) {
  let n = 0;
  const sendUserMessage = vi.fn(opts.send ?? (() => {}));
  const tr = createTerminalReload({
    pi: { sendUserMessage },
    getSessionId: () => SID,
    mintToken: () => `tok-${++n}`,
  });
  return { tr, sendUserMessage };
}

/**
 * Run the handler the way pi does (not awaited by the dispatcher). A rejection
 * would be a test bug, so surface it instead of discarding it.
 */
function fire(p: Promise<void>): void {
  void p.catch((err) => console.error("handler rejected", err));
}

function mockCtx(reloadImpl: () => Promise<void> = async () => {}) {
  return { reload: vi.fn(reloadImpl), ui: { notify: vi.fn() } };
}

function reloadFeedback(sink: ReturnType<typeof vi.fn>) {
  return sink.mock.calls
    .map((c) => c[0])
    .filter((m: any) => m?.event?.eventType === "command_feedback" && m.event.data.command === "/reload")
    .map((m: any) => m.event.data);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  writePendingReload(undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  writePendingReload(undefined);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/**
 * @structural-pin bridge.ts cannot be instantiated in a test; the re-entry guard placement is pinned in its text beside mocked-pi behavioural cases
 */
describe("requesting side (B1)", () => {
  it("E2: no pi version gate — reload self-dispatches immediately and arms the slot", async () => {
    // pi >= 1.0.0 is the single supported pi; the 0.84.2 gate is retired.
    // See change: update-pi-core-1-0-adopt-apis.
    const { tr, sendUserMessage } = setup();
    const p = tr.reload();
    expect(sendUserMessage).toHaveBeenCalledWith("/__dashboard_reload tok-1", { expandPromptTemplates: true });
    expect(readPendingReload()).toMatchObject({ token: "tok-1", sessionId: SID, state: "armed" });
    // Settle the dispatch (no handler runs) so the promise is observed, not discarded.
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS);
    await expect(p).resolves.toMatchObject({ ok: false });
  });

  it.each([
    { name: "same session, fresh", slot: { sessionId: SID, ageMs: 10_000 }, refused: true },
    { name: "other session", slot: { sessionId: "other", ageMs: 10_000 }, refused: false },
    { name: "same session, 61 s old", slot: { sessionId: SID, ageMs: 61_000 }, refused: false },
  ])("E4: in-flight table — $name", async ({ slot, refused }) => {
    const existing: PendingReloadSlot = {
      token: "old",
      sessionId: slot.sessionId,
      state: "started",
      armedAt: Date.now() - slot.ageMs,
    };
    writePendingReload(existing);
    const { tr, sendUserMessage } = setup();
    const p = tr.reload();
    if (refused) {
      const outcome = await p;
      expect(outcome).toEqual({ ok: false, reason: expect.stringContaining("already in progress") });
      expect(sendUserMessage).not.toHaveBeenCalled();
      expect(readPendingReload()).toEqual(existing);
    } else {
      expect(sendUserMessage).toHaveBeenCalledTimes(1);
      expect(sendUserMessage).toHaveBeenCalledWith("/__dashboard_reload tok-1", { expandPromptTemplates: true });
      expect(readPendingReload()).toMatchObject({ token: "tok-1", sessionId: SID, state: "armed" });
    }
  });

  it("X1: handler never starts → 'did not run' at 5 s, slot deleted, late handler does not reload", async () => {
    const { tr } = setup();
    const p = tr.reload();
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS);
    const outcome = await p;
    expect(outcome).toEqual({ ok: false, reason: expect.stringContaining("did not run") });
    expect(readPendingReload()).toBeUndefined();

    const ctx = mockCtx();
    await tr.handleReloadCommand("tok-1", ctx);
    expect(ctx.reload).not.toHaveBeenCalled();
  });

  it("X2: handler started at 4999 ms → no start timeout at 5001 ms", async () => {
    const { tr } = setup();
    const outcome = tr.reload();
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS - 1);
    const ctx = mockCtx(() => new Promise<void>(() => {}));
    fire(tr.handleReloadCommand("tok-1", ctx));
    await vi.advanceTimersByTimeAsync(2);
    const state = await Promise.race([outcome.then(() => "settled"), Promise.resolve("pending")]);
    expect(state).toBe("pending");
    expect(readPendingReload()?.state).toBe("started");
  });

  it("X3: ctx.reload resolves without session_start → 'pi did not reload', slot deleted", async () => {
    const { tr } = setup({
      send: () => {
        fire(tr.handleReloadCommand("tok-1", mockCtx()));
      },
    });
    const outcome = await tr.reload();
    expect(outcome).toEqual({ ok: false, reason: expect.stringContaining("pi did not reload") });
    expect(readPendingReload()).toBeUndefined();
  });

  it("X4: ctx.reload never settles → timeout at 60 s, slot expired, B2 emits nothing", async () => {
    const { tr } = setup({
      send: () => {
        fire(tr.handleReloadCommand("tok-1", mockCtx(() => new Promise<void>(() => {}))));
      },
    });
    const p = tr.reload();
    await vi.advanceTimersByTimeAsync(FINISH_TIMEOUT_MS);
    const outcome = await p;
    expect(outcome).toEqual({ ok: false, reason: expect.stringContaining("60 s") });
    expect(readPendingReload()?.state).toBe("expired");
    expect(consumePendingReloadOnSessionStart("reload", SID)).toBe(false);
  });

  it("X5: slow success (B2 delivered at 59 s, reload resolves at 61 s) → handedOff, one feedback total", async () => {
    let resolveReload!: () => void;
    const { tr } = setup({
      send: () => {
        fire(tr.handleReloadCommand("tok-1", mockCtx(() => new Promise<void>((r) => (resolveReload = r)))));
      },
    });
    const sink = vi.fn();
    const handler = createCommandHandler({} as any, SID, { eventSink: sink, reload: tr.reload });
    const handled = handler.handle({ type: "send_prompt", sessionId: SID, text: "/reload" } as any);

    await vi.advanceTimersByTimeAsync(59_000);
    const b2Emits = consumePendingReloadOnSessionStart("reload", SID) ? 1 : 0;
    await vi.advanceTimersByTimeAsync(2_000); // through the 60 s finish timer
    resolveReload();
    await handled;

    expect(reloadFeedback(sink)).toEqual([]);
    expect(b2Emits + reloadFeedback(sink).length).toBe(1);
  });

  it("happy path: B2 delivers before ctx.reload resolves → handedOff, slot cleared", async () => {
    const { tr } = setup({
      send: () => {
        fire(tr.handleReloadCommand(
          "tok-1",
          mockCtx(async () => {
            expect(consumePendingReloadOnSessionStart("reload", SID)).toBe(true);
          }),
        ));
      },
    });
    expect(await tr.reload()).toEqual({ ok: true, handedOff: true });
    expect(readPendingReload()).toBeUndefined();
  });

  it("a slot replaced before ctx.reload settles is not a handoff → error, foreign slot untouched", async () => {
    const foreign: PendingReloadSlot = { token: "other", sessionId: "other-session", state: "armed", armedAt: Date.now() };
    const { tr } = setup({
      send: () => {
        fire(
          tr.handleReloadCommand(
            "tok-1",
            mockCtx(async () => {
              writePendingReload({ ...foreign });
            }),
          ),
        );
      },
    });
    const outcome = await tr.reload();
    expect(outcome).toEqual({ ok: false, reason: expect.stringContaining("superseded") });
    expect(readPendingReload()).toEqual(foreign);
  });

  it("a slot replaced before the handler starts → superseded error at the 5 s start deadline", async () => {
    const { tr } = setup();
    const outcome = tr.reload();
    writePendingReload({ token: "other", sessionId: "other-session", state: "armed", armedAt: Date.now() });
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS);
    expect(await outcome).toEqual({ ok: false, reason: expect.stringContaining("superseded") });
    expect(readPendingReload()?.token).toBe("other");
  });

  it("X6: sendUserMessage throws synchronously → one error feedback, nothing escapes, slot deleted", async () => {
    const { tr } = setup({
      send: () => {
        throw new Error("stale");
      },
    });
    const sink = vi.fn();
    const handler = createCommandHandler({} as any, SID, { eventSink: sink, reload: tr.reload });
    await expect(
      handler.handle({ type: "send_prompt", sessionId: SID, text: "/reload" } as any),
    ).resolves.not.toThrow();
    const fb = reloadFeedback(sink);
    expect(fb).toHaveLength(1);
    expect(fb[0]).toMatchObject({ status: "error", message: expect.stringContaining("stale") });
    expect(readPendingReload()).toBeUndefined();
  });

  it("X7: ctx.reload rejects → 'pi did not reload', slot deleted, no completed", async () => {
    const { tr } = setup({
      send: () => {
        fire(tr.handleReloadCommand(
          "tok-1",
          mockCtx(async () => {
            throw new Error("boom");
          }),
        ));
      },
    });
    const outcome = await tr.reload();
    expect(outcome).toEqual({ ok: false, reason: expect.stringContaining("pi did not reload") });
    expect((outcome as any).reason).toContain("boom");
    expect(readPendingReload()).toBeUndefined();
  });
});

describe("__dashboard_reload handler (E3)", () => {
  const armed = (token: string, state: PendingReloadSlot["state"], ageMs = 0): PendingReloadSlot => ({
    token,
    sessionId: SID,
    state,
    armedAt: Date.now() - ageMs,
  });

  it.each([
    { name: "no args, no slot (TUI)", args: "", slot: undefined, reloads: 1, warns: 0 },
    { name: "matching armed token", args: "tokA", slot: armed("tokA", "armed"), reloads: 1, warns: 0 },
    { name: "mismatched token", args: "tokB", slot: armed("tokA", "armed"), reloads: 0, warns: 0 },
    { name: "expired slot", args: "tokA", slot: armed("tokA", "expired"), reloads: 0, warns: 0 },
    { name: "no args while in flight", args: "", slot: armed("tokA", "started", 1_000), reloads: 0, warns: 1 },
  ])("$name", async ({ args, slot, reloads, warns }) => {
    writePendingReload(slot && { ...slot });
    const { tr, sendUserMessage } = setup();
    const ctx = mockCtx();
    await tr.handleReloadCommand(args, ctx);
    expect(ctx.reload).toHaveBeenCalledTimes(reloads);
    expect(ctx.ui.notify).toHaveBeenCalledTimes(warns);
    if (warns) expect(ctx.ui.notify).toHaveBeenCalledWith(expect.any(String), "warning");
    if (args === "tokA" && slot?.state === "armed") expect(readPendingReload()?.state).toBe("started");
    // The handler never emits dashboard feedback itself.
    expect(sendUserMessage).not.toHaveBeenCalled();
  });
});

describe("reloaded side (B2) slot consumption (E5)", () => {
  it.each([
    { name: "reload, match, started, 59 s", reason: "reload", sid: SID, state: "started", age: 59_000, emit: true, after: "delivered" },
    { name: "reload, match, started, 61 s", reason: "reload", sid: SID, state: "started", age: 61_000, emit: false, after: "deleted" },
    { name: "reload, match, expired, 10 s", reason: "reload", sid: SID, state: "expired", age: 10_000, emit: false, after: "deleted" },
    { name: "reload, other session, started", reason: "reload", sid: "other", state: "started", age: 10_000, emit: false, after: "untouched" },
    { name: "startup, match, started", reason: "startup", sid: SID, state: "started", age: 10_000, emit: false, after: "untouched" },
  ] as const)("$name", ({ reason, sid, state, age, emit, after }) => {
    const slot: PendingReloadSlot = { token: "t", sessionId: sid, state, armedAt: Date.now() - age };
    writePendingReload({ ...slot });
    expect(consumePendingReloadOnSessionStart(reason, SID)).toBe(emit);
    const now = readPendingReload();
    if (after === "delivered") expect(now?.state).toBe("delivered");
    if (after === "deleted") expect(now).toBeUndefined();
    if (after === "untouched") expect(now).toEqual(slot);
  });
});

describe("bridge wiring (E6, E7)", () => {
  it("E6: completed is sent after replay_complete, from the session_start handler", () => {
    // Structural pin: the bridge module is not instantiable under a unit test
    // (live WS, timers). Source order in the session_start handler is the
    // contract: consume at the top (synchronous CAS), emit after replay_complete.
    const src = readBridgeSource("bridge-handlers/lifecycle.ts");
    const start = src.indexOf('pi.on("session_start"');
    const end = src.indexOf("pi.on(", start + 10);
    const body = src.slice(start, end);
    const consume = body.indexOf("consumePendingReloadOnSessionStart(");
    const register = body.indexOf('type: "session_register"');
    const replay = body.indexOf("replaySessionEntries(");
    const replayComplete = body.indexOf('type: "replay_complete"');
    const completed = body.indexOf("reloadCompletedFeedback(");
    expect(consume).toBeGreaterThan(-1);
    expect(consume).toBeLessThan(register);
    expect(register).toBeLessThan(replay);
    expect(replay).toBeLessThan(replayComplete);
    expect(replayComplete).toBeLessThan(completed);
    expect(body.split("reloadCompletedFeedback(").length - 1).toBe(1);
  });

  it("E7a: session_shutdown{reload} releases ownership → the reloaded instance re-initialises", () => {
    const P1 = {};
    const P2 = {};
    const prev = { generation: 1, pi: P1 as unknown };
    releaseBridgeOwnerOnShutdown(prev, "reload");
    expect(isBridgeReentry(prev, P2)).toBe(false);
  });

  it("E7b: a non-allow-listed shutdown reason does not release → a different pi is still skipped", () => {
    const P1 = {};
    const P3 = {};
    for (const reason of ["quit", undefined, "", "startup", "bogus"]) {
      const prev = { generation: 1, pi: P1 as unknown };
      releaseBridgeOwnerOnShutdown(prev, reason);
      expect(isBridgeReentry(prev, P3), String(reason)).toBe(true);
      expect(prev.pi).toBe(P1);
    }
  });
});

describe("bridge ownership release on session replacement (#1175)", () => {
  // test-plan #E1: every replacement reason releases, so the replacement instance re-initialises.
  for (const reason of ["reload", "new", "resume", "fork"] as const) {
    it(`E1: session_shutdown{${reason}} releases ownership`, () => {
      const prev = { generation: 1, pi: {} as unknown };
      releaseBridgeOwnerOnShutdown(prev, reason);
      expect(prev.pi).toBeUndefined();
      expect(isBridgeReentry(prev, {})).toBe(false);
    });
  }

  // test-plan #E3: no shutdown at all (a subagent load) → the guard still rejects.
  it("E3: with no shutdown a different pi is rejected and the owner is untouched", () => {
    const P1 = {};
    const prev = { generation: 1, pi: P1 as unknown };
    expect(isBridgeReentry(prev, {})).toBe(true);
    expect(prev.pi).toBe(P1);
    expect(prev.generation).toBe(1);
  });

  // test-plan #E4: boundary states are never re-entry, widened release or not.
  it("E4: boundary owner states are not re-entry", () => {
    const pi = {};
    expect(isBridgeReentry({}, pi)).toBe(false);
    expect(isBridgeReentry({ generation: 0, pi: {} }, pi)).toBe(false);
    expect(isBridgeReentry({ generation: 1, pi }, pi)).toBe(false);
    expect(isBridgeReentry({ generation: 1, pi: undefined }, pi)).toBe(false);
    for (const reason of ["reload", "new", "resume", "fork", "quit"]) {
      const prev = { generation: 1, pi: undefined as unknown };
      releaseBridgeOwnerOnShutdown(prev, reason);
      expect(isBridgeReentry(prev, pi)).toBe(false);
    }
  });

  // test-plan #E5: characterisation pin of the accepted fail-open window (same as `reload`).
  it("E5: owner shut down with resume and no replacement → a later different pi passes the guard", () => {
    const prev = { generation: 1, pi: {} as unknown };
    releaseBridgeOwnerOnShutdown(prev, "resume");
    expect(isBridgeReentry(prev, {})).toBe(false);
  });

  // test-plan #X7: a new pi shutdown reason must be classified here, so the allow-list is reviewed.
  // The installed pi types are not importable by name under this package's ambient `pi-env.d.ts`
  // shadow, so the `reason` union is read from pi's published declaration file.
  it("X7: pi's SessionShutdownEvent reasons = allow-list ∪ {quit}", () => {
    const dts = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../../../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts",
    );
    const src = readFileSync(dts, "utf8");
    const body = /interface SessionShutdownEvent \{[^}]*?reason:\s*([^;]+);/.exec(src);
    expect(body, "SessionShutdownEvent.reason not found in pi's types.d.ts").not.toBeNull();
    const union = [...body![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort();
    expect(union.length).toBeGreaterThan(0);
    expect([...BRIDGE_RELEASE_REASONS, "quit"].sort()).toEqual(union);
    expect(BRIDGE_RELEASE_REASONS).not.toContain("quit");
  });
});

describe("busy-aware reload (change: fix-reload-during-run)", () => {
  const idle = { streaming: false, compacting: false, settling: false, backgroundWork: [] as Array<{ kind: string; count: number; label?: string }> };
  function setupBusy(state: () => typeof idle) {
    const sendUserMessage = vi.fn();
    const tr = createTerminalReload({ pi: { sendUserMessage }, getSessionId: () => SID, getBusyState: state, mintToken: () => "tok-b" });
    return { tr, sendUserMessage };
  }

  it.each([
    { name: "settling", state: { ...idle, settling: true }, expectWork: /settling/ },
    { name: "flow 1", state: { ...idle, backgroundWork: [{ kind: "flow", count: 1, label: "batch:apply" }] }, expectWork: /flow "batch:apply"/ },
  ])("E29: human /__dashboard_reload refuses with a warning naming the work — $name (test-plan #E29)", async ({ state, expectWork }) => {
    const { tr } = setupBusy(() => state);
    const ctx = mockCtx();
    await tr.handleReloadCommand("", ctx);
    expect(ctx.reload).not.toHaveBeenCalled();
    expect(ctx.ui.notify).toHaveBeenCalledWith(expect.stringMatching(expectWork), "warning");
  });

  it("E29: human reload runs when clear (test-plan #E29)", async () => {
    const { tr } = setupBusy(() => idle);
    const ctx = mockCtx();
    await tr.handleReloadCommand("", ctx);
    expect(ctx.reload).toHaveBeenCalledTimes(1);
  });

  it("E29: server-forwarded reload (token path) is never refused by background work (test-plan #E29)", async () => {
    const { tr, sendUserMessage } = setupBusy(() => ({ ...idle, backgroundWork: [{ kind: "flow", count: 1, label: "f" }] }));
    const p = tr.reload();
    expect(sendUserMessage).toHaveBeenCalledWith("/__dashboard_reload tok-b", { expandPromptTemplates: true });
    const ctx = mockCtx(async () => {});
    fire(tr.handleReloadCommand("tok-b", ctx));
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.reload).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(FINISH_TIMEOUT_MS);
    await p;
  });

  it.each([
    { name: "streaming", state: { ...idle, streaming: true } },
    { name: "compacting", state: { ...idle, compacting: true } },
  ])("E14: forwarded reload while $name reports busy before self-dispatch (test-plan #E14)", async ({ state }) => {
    const { tr, sendUserMessage } = setupBusy(() => state);
    await expect(tr.reload()).resolves.toMatchObject({ ok: false, busy: true });
    expect(sendUserMessage).not.toHaveBeenCalled();
    expect(readPendingReload()).toBeUndefined();
  });

  it("E14: command handler emits command_feedback error with busy:true (test-plan #E14)", async () => {
    const sink = vi.fn();
    const { tr } = setupBusy(() => ({ ...idle, streaming: true }));
    const handler = createCommandHandler({} as any, SID, { eventSink: sink, reload: tr.reload });
    await handler.handle({ type: "send_prompt", sessionId: SID, text: "/reload" } as any);
    const fb = reloadFeedback(sink);
    expect(fb).toHaveLength(1);
    expect(fb[0]).toMatchObject({ status: "error", busy: true });
  });
});
