/**
 * `quietRefusal`: a busy refusal returns `refused` without the refusal
 * `command_feedback`; the package drain defers and settles later.
 * See change: rework-addons-browse-tab (test-plan #X2).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  _resetForwardedReloads,
  type DispatchReloadContext,
  dispatchReload,
  isReloadBusy,
} from "../rpc-keeper/dispatch-reload.js";
import { createDeferredReloader } from "../runtime-overlay/deferred-reloader.js";

function ctxWith(session: { status: string; compacting?: boolean }) {
  const feedback: Array<{ command: string; status: string; message?: string }> = [];
  const ctx: DispatchReloadContext = {
    headlessPidRegistry: { getPid: () => 1234, listSessions: () => [] },
    getSession: () => session,
    isSessionConnected: () => true,
    sendToSession: vi.fn(() => true),
    respawn: vi.fn(async () => {}),
    emitCommandFeedback: (_sid, command, status, message) => feedback.push({ command, status, message }),
  };
  return { ctx, feedback, session };
}

beforeEach(() => {
  vi.useFakeTimers();
  _resetForwardedReloads();
});
afterEach(() => {
  _resetForwardedReloads();
  vi.useRealTimers();
});

describe("dispatchReload quietRefusal", () => {
  it("default refusal still emits feedback", async () => {
    const h = ctxWith({ status: "streaming" });
    expect(await dispatchReload("S", h.ctx)).toBe("refused");
    expect(h.feedback).toHaveLength(1);
  });

  it("quietRefusal returns refused without refusal feedback", async () => {
    const h = ctxWith({ status: "streaming" });
    expect(await dispatchReload("S", h.ctx, { quietRefusal: true })).toBe("refused");
    expect(h.feedback).toEqual([]);
    expect(h.ctx.respawn).not.toHaveBeenCalled();
  });

  it("isReloadBusy is exported: compacting and connected streaming are busy; dead-bridge streaming is not", () => {
    expect(isReloadBusy({ status: "idle", compacting: true }, true)).not.toBe(false);
    expect(isReloadBusy({ status: "streaming" }, true)).not.toBe(false);
    expect(isReloadBusy({ status: "streaming" }, false)).toBe(false);
  });

  it("#X2 busy raced in: not busy at check, dispatch refuses quietly → deferred, settled once later, no refusal feedback", async () => {
    const h = ctxWith({ status: "idle" });
    // Busy flips on between the drain's check and the dispatch's own read.
    let reads = 0;
    h.ctx.getSession = () => (++reads === 1 ? { status: "streaming" } : { status: "idle" });
    const settled: Array<[string, string]> = [];
    const busyAtCheck = false; // drain's isReloadBusy check said idle
    const reloader = createDeferredReloader({
      reload: (sid) => dispatchReload(sid, h.ctx, { quietRefusal: true }),
      isBusy: () => busyAtCheck,
      retryMs: 1_000,
      maxWaitMs: 60_000,
      onSettled: (sid, o) => settled.push([sid, o]),
    });
    reloader.schedule("S", { delayMs: 0 });
    await vi.advanceTimersByTimeAsync(1); // first dispatch → refused (raced)
    expect(settled).toEqual([]);
    expect(h.feedback).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000); // retry lands
    expect(settled).toEqual([["S", "reloaded"]]);
    expect(h.ctx.respawn).toHaveBeenCalledTimes(1);
    expect(h.feedback).toEqual([]);
  });
});
