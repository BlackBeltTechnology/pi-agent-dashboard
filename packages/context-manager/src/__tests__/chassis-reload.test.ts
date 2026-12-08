// Reload does not stack consumers (test-plan #E11): an `active` session, `/reload`
// twice, then a markdown write → one entry per consumer owner per hook, and
// exactly one reindex. A consumer that binds at `session_start` is re-bound by the
// factory re-run; the shutdown of the old generation drops its entries.
// See change: context-manager-kernel (task 5.3).
import { describe, expect, it } from "vitest";
import { listConsumers } from "../chassis.js";
import { binder, kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";

const env = useKernelEnv();

describe("reload does not stack consumers (E11)", () => {
  it("/reload twice, then a markdown write: one entry per owner per hook, one reindex", async () => {
    let reindexes = 0;
    let guardCalls = 0;
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [
        kernelExtension(env.loadDir),
        binder("reindexer", () => [
          {
            hook: "tool_result",
            order: 10,
            fn: (event) => {
              if (event.toolName === "write" && String((event.input as { path?: string })?.path).endsWith(".md")) reindexes += 1;
            },
          },
        ]),
        binder("guard", () => [
          { hook: "tool_call", order: 10, fn: () => void (guardCalls += 1) },
          { hook: "turn_start", order: 10, fn: () => undefined },
        ]),
      ],
    });
    await fake.start();
    await fake.reload();
    await fake.reload();

    expect(listConsumers(fake.ctx.sessionManager)).toEqual([
      { owner: "reindexer", hook: "tool_result", order: 10 },
      { owner: "guard", hook: "tool_call", order: 10 },
      { owner: "guard", hook: "turn_start", order: 10 },
    ]);

    await fake.toolCall({ toolName: "write", toolCallId: "c1", input: { path: "docs/a.md" } });
    await fake.toolResult({ toolName: "write", toolCallId: "c1", input: { path: "docs/a.md" }, content: [], isError: false });
    expect(reindexes).toBe(1);
    expect(guardCalls).toBe(1);
  });

  it("the kernel itself keeps one handler per hook after reloads", async () => {
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir)] });
    await fake.start();
    await fake.reload();
    await fake.reload();
    for (const hook of ["session_start", "turn_start", "tool_call", "tool_result", "before_agent_start", "session_shutdown"]) {
      expect(fake.handlerCount(hook, "kernel")).toBe(1);
    }
  });

  it("session_shutdown reaches the consumers before the session's entries are dropped", async () => {
    const seen: string[] = [];
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [kernelExtension(env.loadDir), binder("o", () => [{ hook: "session_shutdown", order: 1, fn: () => void seen.push("shutdown") }])],
    });
    await fake.start();
    await fake.reload();
    expect(seen).toEqual(["shutdown"]);
    expect(listConsumers(fake.ctx.sessionManager)).toEqual([
      { owner: "o", hook: "session_shutdown", order: 1 },
    ]);
  });
});
