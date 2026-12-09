// `session_before_compact` (test-plan #E39) and the notification hooks of the chassis:
// the first non-undefined result decides and later consumers are not called; a throwing
// consumer is skipped and the next one called; notifications call every consumer and
// their results are ignored.
// See change: context-manager-blackhole-fork (task 2.4).
import { describe, expect, it, vi } from "vitest";
import type { Consumer } from "../chassis.js";
import { binder, kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";

const env = useKernelEnv();

const boot = async (consumers: Consumer[]) => {
  const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), binder("o", () => consumers)] });
  await fake.start();
  return fake;
};
const compaction = { compaction: { summary: "s", firstKeptEntryId: "e1", tokensBefore: 1 } };

describe("session_before_compact", () => {
  it("E39: 1st throws, 2nd returns a compaction, 3rd spy → 2nd's compaction returned, 3rd not called", async () => {
    const spy = vi.fn();
    const fake = await boot([
      { hook: "session_before_compact", order: 1, fn: () => { throw new Error("boom"); } },
      { hook: "session_before_compact", order: 2, fn: () => compaction },
      { hook: "session_before_compact", order: 3, fn: spy },
    ]);
    expect(await fake.emit("session_before_compact", { preparation: {} })).toEqual([compaction]);
    expect(spy).not.toHaveBeenCalled();
  });

  it("two consumers that would both compact: only the first is called", async () => {
    const second = vi.fn(() => ({ compaction: { summary: "2" } }));
    const fake = await boot([
      { hook: "session_before_compact", order: 2, fn: second },
      { hook: "session_before_compact", order: 1, fn: () => compaction },
    ]);
    expect(await fake.emit("session_before_compact", {})).toEqual([compaction]);
    expect(second).not.toHaveBeenCalled();
  });

  it("a `{ cancel }` result decides too; undefined results fall through to the next consumer", async () => {
    const fake = await boot([
      { hook: "session_before_compact", order: 1, fn: () => undefined },
      { hook: "session_before_compact", order: 2, fn: () => ({ cancel: true }) },
      { hook: "session_before_compact", order: 3, fn: () => compaction },
    ]);
    expect(await fake.emit("session_before_compact", {})).toEqual([{ cancel: true }]);
  });

  it("all consumers return undefined or throw → no result", async () => {
    const fake = await boot([
      { hook: "session_before_compact", order: 1, fn: () => undefined },
      { hook: "session_before_compact", order: 2, fn: async () => { throw new Error("late boom"); } },
    ]);
    expect(await fake.emit("session_before_compact", {})).toEqual([undefined]);
  });
});

describe("notification hooks", () => {
  for (const hook of ["agent_start", "agent_end", "agent_settled", "session_compact", "session_compact_failed"] as const) {
    it(`${hook}: every consumer is called in order, results ignored, a throw does not stop the rest`, async () => {
      const calls: string[] = [];
      const fake = await boot([
        { hook, order: 2, fn: () => (calls.push("b"), { cancel: true }) },
        { hook, order: 1, fn: () => { calls.push("a"); throw new Error("boom"); } },
        { hook, order: 3, fn: (e) => void calls.push(`c:${String(e.marker)}`) },
      ]);
      expect(await fake.emit(hook, { marker: 7 })).toEqual([undefined]);
      expect(calls).toEqual(["a", "b", "c:7"]);
    });
  }
});
