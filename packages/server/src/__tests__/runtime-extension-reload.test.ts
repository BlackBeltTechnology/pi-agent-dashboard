/**
 * D8 convergent bridge reload guard. Test plan F6 (+ convergence units).
 * See change: electron-runtime-overlay-updates.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { _resetForwardedReloads, type DispatchReloadContext, dispatchReload } from "../rpc-keeper/dispatch-reload.js";
import { activeExtensionFromEnv, createExtensionReloadGuard } from "../runtime-overlay/extension-reload.js";

const SETTLE = 6_000;

type Active = { runtimeId: string; dir: string; version?: string } | null;

function setup(active: Active = { runtimeId: "0.9.1", dir: "/rt/0.9.1/ext", version: "0.9.1" }) {
  let current = active;
  /** Default: the dispatch lands at once (`onTerminal(true)`), like an idle respawn. */
  const reload = vi.fn<(sid: string, onTerminal: (ok: boolean) => void) => void>((_sid, onTerminal) => onTerminal(true));
  const onMismatch = vi.fn();
  const guard = createExtensionReloadGuard({
    active: () => current,
    reload,
    onMismatch,
    realpath: (p) => p.replace(/\/link$/, "/0.9.1/ext"),
    settleMs: SETTLE,
  });
  return { guard, reload, onMismatch, setActive: (a: Active) => (current = a) };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("extension reload guard (D8)", () => {
  it("matching identity (dir + version, realpath'd) → no reload", async () => {
    const { guard, reload } = setup();
    expect(guard.onRegister("s1", { dir: "/rt/0.9.1/ext", version: "0.9.1" })).toBe("match");
    expect(guard.onRegister("s2", { dir: "/rt/link", version: "0.9.1" })).toBe("match");
    await vi.advanceTimersByTimeAsync(SETTLE * 2);
    expect(reload).not.toHaveBeenCalled();
  });

  it("same dir but a different version (in-place update) is a mismatch", async () => {
    const { guard, reload } = setup();
    expect(guard.onRegister("s1", { dir: "/rt/0.9.1/ext", version: "0.9.0" })).toBe("scheduled");
    await vi.advanceTimersByTimeAsync(SETTLE);
    expect(reload).toHaveBeenCalledWith("s1", expect.any(Function));
  });

  it("mismatch (or a legacy bridge reporting none) → one /reload, only after the settle delay", async () => {
    const { guard, reload } = setup();
    expect(guard.onRegister("s1", { dir: "/rt/0.9.0/ext" })).toBe("scheduled");
    expect(guard.onRegister("s2", undefined)).toBe("scheduled");
    await vi.advanceTimersByTimeAsync(SETTLE - 1);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(reload.mock.calls.map((c) => c[0])).toEqual(["s1", "s2"]);
  });

  it("#E21 a busy session with a mismatched identity is enqueued on the shared queue; reloadedFor unset until completed, set after", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    _resetForwardedReloads();
    try {
      const status = { value: "streaming" };
      const feedback: string[] = [];
      const respawn = vi.fn(async () => "completed" as const);
      const ctx: DispatchReloadContext = {
        headlessPidRegistry: { getPid: () => 1, listSessions: () => [] },
        getSession: () => ({ status: status.value }),
        isSessionConnected: () => true,
        sendToSession: () => true,
        respawn,
        emitCommandFeedback: (_s, _c, st) => feedback.push(st),
        serverStartedAt: 0,
      };
      const guard = createExtensionReloadGuard({
        active: () => ({ runtimeId: "0.9.1", dir: "/rt/0.9.1/ext", version: "0.9.1" }),
        reload: (sid, onTerminal) => dispatchReload(sid, ctx, { trigger: "extension-guard", onTerminal: (_s, ok) => onTerminal(ok) }),
        realpath: (p) => p,
        settleMs: SETTLE,
      });
      expect(guard.onRegister("s1", { dir: "/rt/0.9.0/ext" })).toBe("scheduled");
      await vi.advanceTimersByTimeAsync(SETTLE);
      // enqueued (one deferred notice), not delivered, not consumed
      expect(feedback).toEqual(["deferred"]);
      expect(respawn).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(respawn).not.toHaveBeenCalled();
      // not consumed: a still-mismatched re-register schedules (does not report "mismatch")
      expect(guard.onRegister("s1", { dir: "/rt/0.9.0/ext" })).toBe("scheduled");
      await vi.advanceTimersByTimeAsync(SETTLE); // merges into the queued entry; no 2nd notice
      expect(feedback).toEqual(["deferred"]);
      // idle → fires once, completes → consumed
      status.value = "idle";
      await vi.advanceTimersByTimeAsync(2_100);
      expect(respawn).toHaveBeenCalledTimes(1);
      expect(guard.onRegister("s1", { dir: "/rt/0.9.0/ext" })).toBe("mismatch");
      await vi.advanceTimersByTimeAsync(SETTLE * 2);
      expect(respawn).toHaveBeenCalledTimes(1);
    } finally {
      _resetForwardedReloads();
    }
  });

  it("a reload that ends in failure (onTerminal(false)) does not consume the one reload — a later register retries", async () => {
    const { guard, reload } = setup();
    reload.mockImplementationOnce((_sid, onTerminal) => onTerminal(false));
    guard.onRegister("s1", { dir: "/rt/0.9.0/ext" });
    await vi.advanceTimersByTimeAsync(SETTLE);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(guard.onRegister("s1", { dir: "/rt/0.9.0/ext" })).toBe("scheduled");
    await vi.advanceTimersByTimeAsync(SETTLE);
    expect(reload).toHaveBeenCalledTimes(2);
    // landed → a still-mismatched re-register does not reload again
    expect(guard.onRegister("s1", { dir: "/rt/0.9.0/ext" })).toBe("mismatch");
  });

  it("a rejecting dispatch is logged, never unhandled, and does not consume the reload", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { guard, reload } = setup();
    reload.mockImplementationOnce(() => {
      throw new Error("socket gone");
    });
    guard.onRegister("s1", { dir: "/rt/0.9.0/ext" });
    await vi.advanceTimersByTimeAsync(SETTLE);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(guard.onRegister("s1", { dir: "/rt/0.9.0/ext" })).toBe("scheduled");
  });

  it("F6: re-register still mismatched after its reload → no 2nd /reload; extension_mismatch recorded", async () => {
    const { guard, reload, onMismatch } = setup();
    guard.onRegister("s1", { dir: "/rt/0.9.0/ext" });
    await vi.advanceTimersByTimeAsync(SETTLE);
    expect(guard.onRegister("s1", { dir: "/rt/0.9.0/ext" })).toBe("mismatch");
    expect(guard.onRegister("s1", { dir: "/rt/0.9.0/ext" })).toBe("mismatch");
    await vi.advanceTimersByTimeAsync(SETTLE * 3);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(onMismatch).toHaveBeenCalledWith("s1", expect.stringContaining("extension_mismatch"));
    expect(guard.mismatches()).toEqual([
      expect.objectContaining({ sessionId: "s1", runtimeId: "0.9.1", reported: "/rt/0.9.0/ext", expected: "/rt/0.9.1/ext" }),
    ]);
  });

  it("a reload that re-registers under a NEW session id (same transcript) still counts as reloaded — no loop", async () => {
    const { guard, reload, onMismatch } = setup();
    const file = "/home/u/.pi/agent/sessions/docs/a.jsonl";
    expect(guard.onRegister("s1", { dir: "/rt/0.9.0/ext" }, file)).toBe("scheduled");
    await vi.advanceTimersByTimeAsync(SETTLE);
    expect(reload).toHaveBeenCalledWith("s1", expect.any(Function));
    // pi came back from /reload with a fresh id but the same session file
    expect(guard.onRegister("s2", { dir: "/rt/0.9.0/ext" }, file)).toBe("mismatch");
    await vi.advanceTimersByTimeAsync(SETTLE * 3);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(onMismatch).toHaveBeenCalledWith("s2", expect.stringContaining("extension_mismatch"));
    // a different transcript is a different session: it gets its own reload
    expect(guard.onRegister("s3", { dir: "/rt/0.9.0/ext" }, "/other.jsonl")).toBe("scheduled");
  });

  it("a re-register during the settle window reschedules (one reload, not two)", async () => {
    const { guard, reload } = setup();
    guard.onRegister("s1", { dir: "/rt/0.9.0/ext" });
    await vi.advanceTimersByTimeAsync(SETTLE / 2);
    expect(guard.onRegister("s1", { dir: "/rt/0.9.0/ext" })).toBe("scheduled");
    await vi.advanceTimersByTimeAsync(SETTLE * 2);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("converging before the settle delay cancels the pending reload and clears the mismatch", async () => {
    const { guard, reload } = setup();
    guard.onRegister("s1", { dir: "/rt/0.9.0/ext" });
    expect(guard.onRegister("s1", { dir: "/rt/0.9.1/ext", version: "0.9.1" })).toBe("match");
    await vi.advanceTimersByTimeAsync(SETTLE * 2);
    expect(reload).not.toHaveBeenCalled();
    expect(guard.mismatches()).toEqual([]);
  });

  it("the once-per-session guard is per runtime id: a new active runtime may reload again", async () => {
    const { guard, reload, setActive } = setup();
    guard.onRegister("s1", { dir: "/rt/0.9.0/ext" });
    await vi.advanceTimersByTimeAsync(SETTLE);
    setActive({ runtimeId: "0.9.2", dir: "/rt/0.9.2/ext" });
    expect(guard.onRegister("s1", { dir: "/rt/0.9.0/ext" })).toBe("scheduled");
    await vi.advanceTimersByTimeAsync(SETTLE);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("no active identity (not Electron / devMonorepo) → never reloads", async () => {
    const { guard, reload } = setup(null);
    expect(guard.onRegister("s1", { dir: "/x" })).toBe("skipped");
    await vi.advanceTimersByTimeAsync(SETTLE * 2);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("activeExtensionFromEnv (fail-closed override)", () => {
  function extDir(name: string, version = "0.9.1"): string {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "ext-"));
    fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name, version }));
    return fs.realpathSync(d);
  }

  it("Electron + real dashboard-extension dir → dir (realpath) + version", () => {
    vi.useRealTimers();
    const dir = extDir("@blackbelt-technology/pi-dashboard-extension");
    expect(activeExtensionFromEnv({ PI_DASHBOARD_ELECTRON_INSTANCE: "tok", PI_DASHBOARD_EXTENSION_DIR: dir, PI_DASHBOARD_RUNTIME_ID: "0.9.1" })).toEqual({
      runtimeId: "0.9.1",
      dir,
      version: "0.9.1",
    });
  });

  it("refuses without the Electron owner token, a wrong package, a missing dir or no runtime id", () => {
    vi.useRealTimers();
    const good = extDir("@blackbelt-technology/pi-dashboard-extension");
    const wrong = extDir("evil-package");
    const base = { PI_DASHBOARD_ELECTRON_INSTANCE: "tok", PI_DASHBOARD_RUNTIME_ID: "0.9.1" };
    expect(activeExtensionFromEnv({ PI_DASHBOARD_EXTENSION_DIR: good, PI_DASHBOARD_RUNTIME_ID: "0.9.1" })).toBeNull();
    expect(activeExtensionFromEnv({ ...base, PI_DASHBOARD_EXTENSION_DIR: wrong })).toBeNull();
    expect(activeExtensionFromEnv({ ...base, PI_DASHBOARD_EXTENSION_DIR: "/nope/missing" })).toBeNull();
    expect(activeExtensionFromEnv({ PI_DASHBOARD_ELECTRON_INSTANCE: "tok", PI_DASHBOARD_EXTENSION_DIR: good })).toBeNull();
  });
});
