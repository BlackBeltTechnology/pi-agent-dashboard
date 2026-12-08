// `structuredContent` composition (test-plan #E48): a tool returns `content` C and
// `structuredContent` S. Consumer A returns new `content` only → no
// `structuredContent`; B returns `content` + `structuredContent` S2 → S2; C returns
// `details` only → S kept. Case A also runs through pi's own runner on the real
// AgentSession; its result equals the fake runner's.
// See change: context-manager-kernel (task 5.1a).
import { afterEach, describe, expect, it } from "vitest";
import { bindConsumers, type Consumer } from "../chassis.js";
import { createKernel } from "../extension.js";
import { fauxAssistantMessage, fauxToolCall, type Harness, startHarness } from "./helpers/agent-session.js";
import { binder, kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakeExtension } from "./helpers/fake-pi.js";

const env = useKernelEnv();

const C = [{ type: "text", text: "C" }];
const S = { s: 1 };
const S2 = { s: 2 };
const NEW = [{ type: "text", text: "NEW" }];

const consumers: Record<"A" | "B" | "C", Consumer> = {
  A: { hook: "tool_result", order: 10, fn: () => ({ content: NEW }) },
  B: { hook: "tool_result", order: 10, fn: () => ({ content: NEW, structuredContent: S2 }) },
  C: { hook: "tool_result", order: 10, fn: () => ({ details: { d: 1 } }) },
};

const fields = (r: Record<string, unknown> | undefined) =>
  r && { content: r.content, structuredContent: r.structuredContent, details: r.details };

describe("structuredContent composition on the fake runner (E48)", () => {
  const run = async (which: "A" | "B" | "C") => {
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), binder("o", () => [consumers[which]])] });
    await fake.start();
    return fake.toolResult({ toolName: "sc", toolCallId: "c1", input: {}, content: C, structuredContent: S, details: {}, isError: false });
  };

  it("A: new content only → structuredContent absent", async () => {
    const r = await run("A");
    expect(r?.content).toEqual(NEW);
    expect(r?.structuredContent).toBeUndefined();
  });
  it("B: content + structuredContent → S2", async () => {
    const r = await run("B");
    expect(r?.content).toEqual(NEW);
    expect(r?.structuredContent).toEqual(S2);
  });
  it("C: details only → structuredContent S kept", async () => {
    const r = await run("C");
    expect(r?.details).toEqual({ d: 1 });
    expect(r?.content).toEqual(C);
    expect(r?.structuredContent).toEqual(S);
  });
});

describe("case A through pi's own runner (contract harness)", () => {
  const open: Harness[] = [];
  afterEach(() => {
    for (const h of open.splice(0)) h.cleanup();
  });

  /** A test extension: the `sc` tool, the consumer binder and a recorder that sees what follows the kernel. */
  const rig = (seen: Record<string, unknown>[]) => (pi: never) => {
    const api = pi as unknown as {
      registerTool(def: Record<string, unknown>): void;
      on(event: string, fn: (ev: Record<string, unknown>, ctx: { sessionManager: object }) => unknown): void;
    };
    api.registerTool({
      name: "sc",
      label: "sc",
      description: "returns content and structuredContent",
      parameters: { type: "object", properties: {} },
      async execute() {
        return { content: C, structuredContent: S, details: {} };
      },
    });
    api.on("tool_result", (ev) => {
      if (ev.toolName === "sc") seen.push({ content: ev.content, structuredContent: ev.structuredContent, details: ev.details });
    });
  };

  it("A: the recorder behind the chassis sees the fake runner's result", async () => {
    const seenReal: Record<string, unknown>[] = [];
    const bind = (pi: never) =>
      (pi as unknown as { on: (e: string, fn: (ev: unknown, ctx: { sessionManager: object }) => void) => void }).on(
        "session_start",
        (_ev, ctx) => bindConsumers(ctx.sessionManager, "o", [consumers.A]),
      );
    const h = await startHarness({
      extensionFactories: [createKernel({ loadCwd: env.loadDir }), bind, rig(seenReal)],
      script: [fauxAssistantMessage([fauxToolCall("sc", {})]), fauxAssistantMessage("done")],
    });
    open.push(h);
    await h.run("go");

    // the same recorder behind the chassis on the fake runner
    const seenFake: Record<string, unknown>[] = [];
    const recorder: FakeExtension = { name: "rig", factory: (pi) => rig(seenFake)(pi as never) };
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), binder("o", () => [consumers.A]), recorder] });
    await fake.start();
    await fake.toolResult({ toolName: "sc", toolCallId: "c1", input: {}, content: C, structuredContent: S, details: {}, isError: false });

    expect(seenReal).toHaveLength(1);
    expect(seenReal[0]).toEqual({ content: NEW, structuredContent: undefined, details: {} });
    expect(fields(seenReal[0])).toEqual(fields(seenFake[0]));
    expect(h.toolResults().find((t) => t.tool === "sc")?.text).toBe("NEW");
  });
});
