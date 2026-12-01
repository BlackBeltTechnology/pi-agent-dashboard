/**
 * Exit barrier: close the auth gate, then wait (bounded) for in-flight
 * credential writes. Pins test-plan #E2-#E7, #E15, #X1-#X3.
 * See change: settle-server-credential-writes-on-exit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  _setRuntimeModuleLoaderForTests,
  getServerModelRuntime,
} from "../../model-proxy/server-model-runtime.js";
import {
  CREDENTIAL_SETTLE_BUDGET_MS,
  exitBarrier,
  ServerStoppingError,
  settleThenExit,
} from "../credential-exit-barrier.js";

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}
function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** A runtime whose `settleCredentialWrites` has pi's snapshot semantics. */
function fakeRuntime(pending: Set<Promise<void>>, extra: Record<string, unknown> = {}) {
  return {
    getProviders: () => [],
    settleCredentialWrites: () => Promise.all([...pending]).then(() => undefined),
    ...extra,
  };
}

function useRuntime(runtime: unknown): void {
  _setRuntimeModuleLoaderForTests(async () => ({
    VERSION: "1.6.0",
    ModelRuntime: { create: async () => runtime },
  }));
}

const flush = () => new Promise<void>((r) => setImmediate(r));

describe("credential exit barrier", () => {
  let logs: string[];
  const log = (line: string) => {
    logs.push(line);
  };

  beforeEach(() => {
    logs = [];
    exitBarrier.reopen();
    _setRuntimeModuleLoaderForTests(null);
  });
  afterEach(() => {
    vi.useRealTimers();
    exitBarrier.reopen();
    _setRuntimeModuleLoaderForTests(null);
  });

  it("E2: waits for a pending runtime modification before exit", async () => {
    const d = deferred();
    useRuntime(fakeRuntime(new Set([d.promise])));
    await getServerModelRuntime();
    const exit = vi.fn();

    const done = settleThenExit(0, { exit, log });
    await flush();
    await flush();
    expect(exit).not.toHaveBeenCalled();

    d.resolve();
    await done;
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("E3: a modification registered after the first pass began is still awaited", async () => {
    const pending = new Set<Promise<void>>();
    const d1 = deferred();
    const d2 = deferred();
    pending.add(d1.promise);
    useRuntime(fakeRuntime(pending));
    await getServerModelRuntime();
    const exit = vi.fn();

    const done = settleThenExit(0, { exit, log });
    await flush();
    // The first snapshot is {d1}; d2 appears only after it was taken.
    pending.add(d2.promise);
    d1.resolve();
    await flush();
    await flush();
    expect(exit).not.toHaveBeenCalled();

    d2.resolve();
    await done;
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("E3: an in-flight guarded call that starts its write late is awaited", async () => {
    const pending = new Set<Promise<void>>();
    useRuntime(fakeRuntime(pending));
    await getServerModelRuntime();
    const exit = vi.fn();
    const gate = deferred();
    const write = deferred();

    const call = exitBarrier.guard(async () => {
      await gate.promise;
      pending.add(write.promise);
      await write.promise;
      return "token";
    });
    const done = settleThenExit(0, { exit, log });
    await flush();
    gate.resolve();
    await flush();
    expect(exit).not.toHaveBeenCalled();

    write.resolve();
    await expect(call).resolves.toBe("token");
    await done;
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("E4: a stuck write cannot hold the exit past the budget; one count-only log line", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    useRuntime(fakeRuntime(new Set([new Promise<void>(() => {})])));
    await getServerModelRuntime();
    const exit = vi.fn();

    const done = settleThenExit(0, { exit, log });
    await vi.advanceTimersByTimeAsync(CREDENTIAL_SETTLE_BUDGET_MS - 1);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await done;

    expect(exit).toHaveBeenCalledTimes(1);
    const lines = logs.filter((l) => /exiting with 1 unsettled credential operation/.test(l));
    expect(lines).toHaveLength(1);
    expect(logs).toHaveLength(1);
  });

  it("E5: never creates a runtime just to settle it", async () => {
    const loader = vi.fn(async () => ({ ModelRuntime: { create: async () => fakeRuntime(new Set()) } }));
    _setRuntimeModuleLoaderForTests(loader);
    const exit = vi.fn();

    await settleThenExit(0, { exit, log });

    expect(loader).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("E6a: a runtime still being created is awaited and its write settled", async () => {
    const d = deferred();
    const created = deferred();
    _setRuntimeModuleLoaderForTests(async () => {
      await created.promise;
      return { ModelRuntime: { create: async () => fakeRuntime(new Set([d.promise])) } };
    });
    getServerModelRuntime().catch(() => {
      /* creation outcome is asserted through settle() */
    });
    const exit = vi.fn();

    const done = settleThenExit(0, { exit, log });
    created.resolve();
    await flush();
    await flush();
    expect(exit).not.toHaveBeenCalled();
    d.resolve();
    await done;
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("E6b: a failed creation is skipped with one log line", async () => {
    _setRuntimeModuleLoaderForTests(async () => {
      throw new Error("boom secret-detail");
    });
    getServerModelRuntime().catch(() => {
      /* creation failure is the scenario under test */
    });
    const exit = vi.fn();

    await settleThenExit(0, { exit, log });

    expect(exit).toHaveBeenCalledWith(0);
    expect(logs).toHaveLength(1);
    expect(logs.join("\n")).not.toContain("secret-detail");
  });

  it("E6c: a creation that never finishes exits at the budget", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    _setRuntimeModuleLoaderForTests(() => new Promise<never>(() => {}));
    getServerModelRuntime().catch(() => {
      /* creation failure is the scenario under test */
    });
    const exit = vi.fn();

    const done = settleThenExit(0, { exit, log });
    await vi.advanceTimersByTimeAsync(CREDENTIAL_SETTLE_BUDGET_MS);
    await done;

    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("E7: a runtime without settleCredentialWrites is skipped, guarded calls still awaited", async () => {
    useRuntime({ getProviders: () => [] });
    await getServerModelRuntime();
    const exit = vi.fn();
    const gate = deferred();
    exitBarrier.guard(() => gate.promise).catch(() => {
      /* the guarded call's own outcome is irrelevant here */
    });

    const done = settleThenExit(0, { exit, log });
    await flush();
    await flush();
    expect(exit).not.toHaveBeenCalled();
    gate.resolve();
    await done;

    expect(exit).toHaveBeenCalledTimes(1);
    expect(logs).toHaveLength(1);
  });

  it("E15: the exit code is write-once", async () => {
    const exit = vi.fn();
    exitBarrier.commitExit(75);
    exitBarrier.commitExit(0);

    await settleThenExit(0, { exit, log });

    expect(exit).toHaveBeenCalledWith(75);
  });

  it("X1: a rejecting runtime settle never blocks the exit and never leaks its message", async () => {
    useRuntime(
      fakeRuntime(new Set(), {
        settleCredentialWrites: () => Promise.reject(new Error("token=abc123")),
      }),
    );
    await getServerModelRuntime();
    const exit = vi.fn();

    await settleThenExit(0, { exit, log });

    expect(exit).toHaveBeenCalledWith(0);
    expect(logs.join("\n")).not.toContain("abc123");
  });

  it("X2: the memo is cleared once a settle resolves, even by timeout", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const stuck = deferred();
    const pending = new Set<Promise<void>>([stuck.promise]);
    useRuntime(fakeRuntime(pending));
    await getServerModelRuntime();

    const first = exitBarrier.settle(CREDENTIAL_SETTLE_BUDGET_MS, log);
    await vi.advanceTimersByTimeAsync(CREDENTIAL_SETTLE_BUDGET_MS);
    await first;

    stuck.resolve();
    pending.clear();
    const second = await exitBarrier.settle(CREDENTIAL_SETTLE_BUDGET_MS, log);
    expect(second.timedOut).toBe(false);
  });

  it("X3: an in-flight guarded call that rejects is swallowed by the barrier, not the caller", async () => {
    useRuntime(fakeRuntime(new Set()));
    await getServerModelRuntime();
    const exit = vi.fn();
    const gate = deferred();
    const call = exitBarrier.guard(async () => {
      await gate.promise;
      throw new Error("refresh failed");
    });
    const callResult = call.catch((e: Error) => e.message);

    const done = settleThenExit(0, { exit, log });
    gate.resolve();
    await done;

    expect(await callResult).toBe("refresh failed");
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("gate: guard and assertOpen refuse once closed and never call the work", async () => {
    exitBarrier.closeGate();
    const work = vi.fn(async () => "x");

    await expect(exitBarrier.guard(work)).rejects.toBeInstanceOf(ServerStoppingError);
    expect(() => exitBarrier.assertOpen()).toThrow(ServerStoppingError);
    expect(work).not.toHaveBeenCalled();
    expect(new ServerStoppingError().code).toBe("SERVER_STOPPING");

    exitBarrier.reopen();
    await expect(exitBarrier.guard(work)).resolves.toBe("x");
  });
});
