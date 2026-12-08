// Fault isolation (test-plan #X1): a `tool_result` consumer and a `tool_call`
// consumer that throw on every event are skipped (fail-open). Results equal the
// other consumers' output, no call is blocked, and each faulty consumer produces
// exactly one `[context-manager]` warning for the session.
// See change: context-manager-kernel (task 5.2).
import { describe, expect, it } from "vitest";
import type { Consumer } from "../chassis.js";
import { binder, kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";

const env = useKernelEnv();

const good = (event: Record<string, unknown>): unknown => ({
  content: [{ type: "text", text: `${(event.content as { text: string }[])[0]?.text}+good` }],
});
const warnings = (): string[] =>
  env.warn.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("[context-manager]") && m.includes("threw"));

const boot = async (consumers: Consumer[]) => {
  const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), binder("o", () => consumers)] });
  await fake.start();
  return fake;
};

describe("faulty consumers fail open (X1)", () => {
  it("5 tool calls: results equal the healthy consumers' output, nothing blocked, one warning per faulty consumer", async () => {
    const fake = await boot([
      { hook: "tool_result", order: 5, fn: () => { throw new Error("result boom"); } },
      { hook: "tool_result", order: 10, fn: good },
      { hook: "tool_call", order: 5, fn: () => { throw new Error("call boom"); } },
      { hook: "tool_call", order: 10, fn: () => undefined },
    ]);
    for (let i = 0; i < 5; i++) {
      const id = `c${i}`;
      expect(await fake.toolCall({ toolName: "bash", toolCallId: id, input: {} })).toBeUndefined();
      const r = await fake.toolResult({ toolName: "bash", toolCallId: id, input: {}, content: [{ type: "text", text: "base" }], isError: false });
      expect(r?.content).toEqual([{ type: "text", text: "base+good" }]);
    }
    const w = warnings();
    expect(w).toHaveLength(2);
    expect(w.filter((m) => m.includes("tool_result"))).toHaveLength(1);
    expect(w.filter((m) => m.includes("tool_call"))).toHaveLength(1);
    expect(w.every((m) => m.includes("o/") && m.includes("boom"))).toBe(true);
  });

  it("a rejecting async consumer is isolated the same way", async () => {
    const fake = await boot([{ hook: "tool_result", order: 1, fn: async () => { throw new Error("async boom"); } }, { hook: "tool_result", order: 2, fn: good }]);
    const r = await fake.toolResult({ toolName: "bash", toolCallId: "c1", input: {}, content: [{ type: "text", text: "b" }], isError: false });
    expect(r?.content).toEqual([{ type: "text", text: "b+good" }]);
    expect(warnings()).toHaveLength(1);
  });

  it("a faulty consumer does not stop a later consumer from blocking", async () => {
    const fake = await boot([
      { hook: "tool_call", order: 1, fn: () => { throw new Error("boom"); } },
      { hook: "tool_call", order: 2, fn: () => ({ block: true, reason: "later" }) },
    ]);
    expect(await fake.toolCall({ toolName: "bash", toolCallId: "c1", input: {} })).toEqual({ block: true, reason: "later" });
  });

  it("a faulty non-tool hook consumer is skipped; the others still run", async () => {
    const seen: string[] = [];
    const fake = await boot([
      { hook: "turn_start", order: 1, fn: () => { throw new Error("turn boom"); } },
      { hook: "turn_start", order: 2, fn: () => void seen.push("ok") },
    ]);
    await fake.turnStart();
    await fake.turnStart();
    expect(seen).toEqual(["ok", "ok"]);
    expect(warnings()).toHaveLength(1);
    expect(fake.errors).toEqual([]);
  });

  it("the warning is per session: a fresh session warns again", async () => {
    const mk = (): Consumer[] => [{ hook: "tool_result", order: 1, fn: () => { throw new Error("boom"); } }];
    const a = await boot(mk());
    await a.toolResult({ toolName: "bash", toolCallId: "c1", input: {}, content: [], isError: false });
    const b = await boot(mk());
    await b.toolResult({ toolName: "bash", toolCallId: "c1", input: {}, content: [], isError: false });
    await b.toolResult({ toolName: "bash", toolCallId: "c2", input: {}, content: [], isError: false });
    expect(warnings()).toHaveLength(2);
  });
});
