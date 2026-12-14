/**
 * `gate` routes a corruption signature, or a not-initialized status over the folder's own database, to heal
 * instead of returning an error. Fake driver seam. See change: codegraph-project-config-wizard (task 6.2a).
 */
import { describe, expect, it } from "vitest";
import { createLifecycle, type LifecycleDriver } from "../lifecycle.js";

type R<T> = { kind: "ok"; value: T } | { kind: "error"; code: string; reason: string; stderr?: string };
const ok = <T,>(value: T): R<T> => ({ kind: "ok", value });
const MALFORMED: R<never> = { kind: "error", code: "exit-nonzero", reason: "Error: database disk image is malformed", stderr: "database disk image is malformed" };
const TIMEOUT: R<never> = { kind: "error", code: "timeout", reason: "codegraph timed out" };
const notInit = ok({ initialized: false, ready: false, rebuildInProgress: false, pendingTotal: 0, state: null });
const ready = ok({ initialized: true, ready: true, rebuildInProgress: false, pendingTotal: 0, state: "complete" });

function fakeDriver(status: () => R<unknown>, heal?: () => Promise<R<unknown>>) {
  const calls = { heal: 0, init: 0 };
  const d = {
    resolve: async () => ({ kind: "ok", binary: {}, rejected: [] }),
    status: async () => status(),
    init: async () => {
      calls.init++;
      return ok(undefined);
    },
    sync: async () => ok(undefined),
    explore: async () => ok("EXPLORE"),
    writerBusy: () => false,
    ...(heal
      ? {
          heal: async () => {
            calls.heal++;
            return heal();
          },
        }
      : {}),
  } as unknown as LifecycleDriver;
  return { d, calls };
}

const CWD = process.cwd();
const settle = () => new Promise((r) => setTimeout(r, 10));
const HEALED = async () => ok({ healed: true });
const SKIPPED = (skipped: string) => async () => ok({ healed: false, skipped });

describe("gate routes corruption to heal (6.2a)", () => {
  it("a corruption status error starts heal and answers `building`, not `error`", async () => {
    let healed = false;
    const { d, calls } = fakeDriver(() => (healed ? ready : MALFORMED), async () => {
      healed = true;
      return ok({ healed: true });
    });
    const lc = createLifecycle(d);
    const first = await lc.explore(CWD, "q");
    expect(first.kind).toBe("building");
    expect(first.details.healScheduled).toBe(true);
    await settle();
    expect(calls.heal).toBe(1);
    expect(calls.init).toBe(0); // heal replaces init, it is not stacked on it
    expect((await lc.explore(CWD, "q")).kind).toBe("result"); // healed: the index serves again
  });

  it("not-initialized with the folder's own non-empty database starts heal", async () => {
    const { d, calls } = fakeDriver(() => notInit, HEALED);
    const lc = createLifecycle(d, { hasOwnDatabase: () => true });
    const r = await lc.explore(CWD, "q");
    expect(r.kind).toBe("building");
    expect(r.details.healScheduled).toBe(true);
    await settle();
    expect(calls.heal).toBe(1);
    expect(calls.init).toBe(0);
  });

  it("not-initialized WITHOUT an own database keeps the plain init path", async () => {
    const { d, calls } = fakeDriver(() => notInit, HEALED);
    const lc = createLifecycle(d, { hasOwnDatabase: () => false });
    const r = await lc.explore(CWD, "q");
    expect(r.details.initScheduled).toBe(true);
    await settle();
    expect(calls.heal).toBe(0);
    expect(calls.init).toBe(1);
  });

  it("a timeout / non-corruption status error is still an error, never a heal", async () => {
    const { d, calls } = fakeDriver(() => TIMEOUT, HEALED);
    const r = await createLifecycle(d).explore(CWD, "q");
    expect(r.kind).toBe("error");
    expect(calls.heal).toBe(0);
  });

  it("one heal in flight: a second explore during it does not start another", async () => {
    let release!: () => void;
    const gateP = new Promise<void>((res) => {
      release = res;
    });
    const { d, calls } = fakeDriver(() => MALFORMED, async () => {
      await gateP;
      return ok({ healed: true });
    });
    const lc = createLifecycle(d);
    await lc.explore(CWD, "q");
    const second = await lc.explore(CWD, "q");
    expect(second.kind).toBe("building");
    expect(calls.heal).toBe(1);
    release();
    await settle();
  });

  it("when the one heal was already spent (`already-attempted`), the original error outcome returns", async () => {
    const { d, calls } = fakeDriver(() => MALFORMED, SKIPPED("already-attempted"));
    const lc = createLifecycle(d);
    await lc.explore(CWD, "q");
    await settle();
    const again = await lc.explore(CWD, "q");
    expect(again.kind).toBe("error");
    expect(calls.heal).toBe(1); // not retried every explore
  });

  it("a failed heal counts one failure with its cause and is not retried", async () => {
    const { d, calls } = fakeDriver(() => MALFORMED, async () => ({ kind: "error", code: "exit-nonzero", reason: "disk full" }));
    const lc = createLifecycle(d);
    await lc.explore(CWD, "q");
    await settle();
    expect(lc.stateOf(CWD)).toMatchObject({ failures: 1, lastError: "disk full" });
    expect((await lc.explore(CWD, "q")).kind).toBe("error");
    expect(calls.heal).toBe(1);
  });

  it("a live lock skip does not spend the heal: a later explore may route to it again", async () => {
    const { d, calls } = fakeDriver(() => MALFORMED, SKIPPED("live-lock"));
    const lc = createLifecycle(d);
    await lc.explore(CWD, "q");
    await settle();
    await lc.explore(CWD, "q");
    await settle();
    expect(calls.heal).toBe(2);
  });

  it.each(["no-own-db", "not-corrupt"])("a `%s` skip spends the heal: the next explore returns the error outcome, not `building` forever", async (skipped) => {
    // An uninitialized subfolder under a corrupt initialized ancestor: status walks up and reports corruption,
    // but the folder owns no database, so heal refuses. Rescheduling it every explore would never converge.
    const { d, calls } = fakeDriver(() => MALFORMED, SKIPPED(skipped));
    const lc = createLifecycle(d);
    expect((await lc.explore(CWD, "q")).kind).toBe("building");
    await settle();
    const again = await lc.explore(CWD, "q");
    expect(again.kind).toBe("error");
    expect(again.details.healScheduled).toBeUndefined();
    expect(calls.heal).toBe(1);
  });

  it("a driver without `heal` keeps today's behaviour (error / init)", async () => {
    const { d } = fakeDriver(() => MALFORMED);
    expect((await createLifecycle(d).explore(CWD, "q")).kind).toBe("error");
  });
});
