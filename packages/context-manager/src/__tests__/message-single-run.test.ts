// At most one `context-manager` message per `before_agent_start` run (review round 4, B7), also when one provider is
// bound before the kernel's handler (an early cue) and another binds during the run (kb-extension's onboarding through
// `injectLate`): pi appends every handler's message, so the delivery is one decision per run. The suppressed late
// onboarding stays eligible for the next user run. See change: context-manager-kernel (task 7.9).
import { afterEach, describe, expect, it } from "vitest";
import { getRegistry, REGISTRY_KEY } from "../registry.js";
import { kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakeExtension } from "./helpers/fake-pi.js";
import { kbFake } from "./helpers/kb-rig.js";

const env = useKernelEnv();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const CUE = "cue-from-the-early-provider";
type OnApi = { on: (event: string, fn: (ev: unknown, ctx: { sessionManager: object }) => void) => void };
/** Binds a cue provider in its own `before_agent_start` handler: loaded first, it is bound when the kernel's handler runs. */
const earlyProvider: FakeExtension = {
  name: "early",
  factory: (pi) => {
    (pi as unknown as OnApi).on("before_agent_start", (_ev, ctx) => {
      const registry = getRegistry();
      if (registry) registry.slot(ctx.sessionManager).providers.early = { messageItems: () => [{ id: "early-cue", kind: "cue", text: CUE }] };
    });
  },
};

const user = { messageType: "user", prompt: "hi" } as const;
const contents = (messages: unknown[]): string[] => messages.map((m) => String((m as { content?: string }).content));
const nudgeOf = (messages: unknown[]): string[] => contents(messages).filter((c) => c.includes("which mode to enable"));

describe("one message per run (B7)", () => {
  it("kernel handler first, kb-extension binding late: the early cue is the run's one message, the onboarding waits for the next user run", async () => {
    const fake = createFakePi({ cwd: env.cwd, extensions: [earlyProvider, kernelExtension(env.loadDir), kbFake()] });
    await fake.start("startup", { sessionStart: false });

    const first = await fake.beforeAgentStart(user);
    expect(first.messages).toHaveLength(1);
    expect(contents(first.messages)[0]).toContain(CUE);
    expect(nudgeOf(first.messages)).toEqual([]); // not delivered: still eligible
    expect(fake.errors).toEqual([]);

    const second = await fake.beforeAgentStart(user);
    expect(second.messages).toHaveLength(1);
    expect(nudgeOf(second.messages)).toHaveLength(1); // the onboarding, in the kernel's own handler this time

    const third = await fake.beforeAgentStart(user);
    expect(third.messages).toHaveLength(1);
    expect(nudgeOf(third.messages)).toEqual([]); // once per session
  });

  it("kb-extension handler first: it binds both providers, the kernel's one message carries cue and onboarding", async () => {
    const fake = createFakePi({ cwd: env.cwd, extensions: [earlyProvider, kbFake(), kernelExtension(env.loadDir)] });
    await fake.start("startup", { sessionStart: false });

    const first = await fake.beforeAgentStart(user);
    expect(first.messages).toHaveLength(1);
    expect(contents(first.messages)[0]).toContain(CUE);
    expect(nudgeOf(first.messages)).toHaveLength(1);

    const second = await fake.beforeAgentStart(user);
    expect(nudgeOf(second.messages)).toEqual([]);
    expect(fake.errors).toEqual([]);
  });
});
