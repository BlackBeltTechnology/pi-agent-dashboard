// Dispatch overhead budget (test-plan #P1), timed like the P1 scenario of
// kb-extension's doctrine-hook.test.ts: 1,000 synthetic `tool_call` and
// `tool_result` events through the kernel's handlers with five no-op consumers per
// hook; per-event p95 < 1 ms.
// See change: context-manager-kernel (task 5.4).
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import type { Consumer } from "../chassis.js";
import { binder, kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";

const env = useKernelEnv();

const p95 = (times: number[]): number => [...times].sort((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1] ?? 0;

describe("dispatch overhead (P1)", () => {
  it("per-event p95 < 1 ms over 1,000 tool_call + 1,000 tool_result events, 5 no-op consumers", async () => {
    const noops = (hook: Consumer["hook"]): Consumer[] => Array.from({ length: 5 }, (_, i) => ({ hook, order: i, fn: () => undefined }));
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [kernelExtension(env.loadDir), binder("o", () => [...noops("tool_call"), ...noops("tool_result")])],
    });
    await fake.start();
    const content = [{ type: "text", text: "x" }];
    const one = async (i: number, timed: number[] | undefined) => {
      const call = { toolName: "read", toolCallId: `c${i}`, input: { path: "a" } };
      const t0 = performance.now();
      await fake.toolCall(call);
      const t1 = performance.now();
      await fake.toolResult({ ...call, content, isError: false });
      const t2 = performance.now();
      timed?.push(t1 - t0, t2 - t1);
    };
    for (let i = 0; i < 100; i++) await one(i, undefined); // warm
    const times: number[] = [];
    for (let i = 0; i < 1000; i++) await one(i, times);
    expect(times).toHaveLength(2000);
    expect(p95(times)).toBeLessThan(1);
  });
});
