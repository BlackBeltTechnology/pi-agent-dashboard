// A third-party handler ahead of the kernel forces the system prompt (test-plan #E16):
// the kernel returns no `systemPrompt` (a returned one would replace the forced text),
// the forced text is byte-unchanged, the section is still set, and exactly one
// `[context-manager]` forced-prompt line is logged in the session.
// See change: context-manager-kernel (task 7.3).
import { afterEach, describe, expect, it } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakeExtension } from "./helpers/fake-pi.js";
import { kbFake } from "./helpers/kb-rig.js";

const env = useKernelEnv();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const FORCED = "FORCED BY A THIRD PARTY";
const forcer: FakeExtension = {
  name: "forcer",
  factory: (pi) => {
    (pi as unknown as { on: (e: string, fn: () => unknown) => void }).on("before_agent_start", () => ({ systemPrompt: FORCED }));
  },
};

describe("forced prompt is left alone and logged once (E16)", () => {
  it("two prompts: forced text unchanged, section set but not sent, one forced-prompt log line", async () => {
    const fake = createFakePi({ cwd: env.cwd, extensions: [forcer, kernelExtension(env.loadDir), kbFake()] });
    await fake.start();

    for (let i = 0; i < 2; i++) {
      const turn = await fake.beforeAgentStart({ messageType: "user", prompt: `p${i}` });
      expect(turn.systemPrompt).toBe(FORCED);
      expect(turn.systemPromptOptions.forceSystemPrompt).toBe(FORCED);
      expect(turn.systemPromptOptions.sections.context).toContain("── dox doctrine ──"); // recorded, not sent
    }
    const lines = env.warn.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[context-manager]") && l.includes("forced"));
    expect(lines).toEqual(["[context-manager] prompt forced by an earlier handler; pinned section not delivered"]);
    expect(fake.errors).toEqual([]);
  });
});
