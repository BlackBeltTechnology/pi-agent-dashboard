// Per-turn message budgets (test-plan #E18): `cue` items capped at 2 items / 600 chars by
// priority; the first-contact nudge delivered whole (also in a 120-char cwd) with
// `display: true`; no items, no message; a custom run emits no message and the pending
// nudge waits for the next user run.
// Budget reading: the 600 characters count the items' own text; items are joined by a blank line.
// See change: context-manager-kernel (task 7.5).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildFirstContactNudge } from "../../../kb-extension/src/doctrine.js";
import { REGISTRY_KEY } from "../registry.js";
import { kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { kbFake, loadOrders } from "./helpers/kb-rig.js";
import { providerExtension } from "./helpers/provider-rig.js";

const env = useKernelEnv();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

interface Message {
  customType: string;
  content: string;
  display: boolean;
}
const user = { messageType: "user", prompt: "hi" } as const;
const custom = { messageType: "custom", message: { customType: "x" } } as const;

describe("cue budget (E18a)", () => {
  it("three 300-char cue items with priorities 3/2/1 give the priority-3 and priority-2 items, ≤ 600 chars of items", async () => {
    const items = [1, 2, 3].map((priority) => ({ id: `cue:${priority}`, kind: "cue", priority, text: String(priority).repeat(300) }));
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), providerExtension("cues", () => ({ messageItems: () => items }))] });
    await fake.start();

    const turn = await fake.beforeAgentStart(user);
    expect(turn.messages).toHaveLength(1);
    const message = turn.messages[0] as Message;
    expect(message.customType).toBe("context-manager");
    expect(message.content).toContain("3".repeat(300));
    expect(message.content).toContain("2".repeat(300));
    expect(message.content).not.toContain("1");
    expect(message.content.replaceAll("\n", "").length).toBeLessThanOrEqual(600);
  });

  it("a custom run emits no message", async () => {
    const items = [{ id: "cue:1", kind: "cue", priority: 1, text: "a cue" }];
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), providerExtension("cues", () => ({ messageItems: () => items }))] });
    await fake.start();
    expect((await fake.beforeAgentStart(custom)).messages).toEqual([]);
    expect((await fake.beforeAgentStart(user)).messages).toHaveLength(1); // still eligible on the next user run
  });
});

describe("onboarding nudge (E18b-d)", () => {
  it("(b) the whole first-contact nudge in a 120-char cwd, display true", async () => {
    const cwd = join(env.cwd, "x".repeat(120 - env.cwd.length - 1));
    mkdirSync(cwd, { recursive: true });
    expect(cwd).toHaveLength(120);
    const fake = createFakePi({ cwd, extensions: loadOrders(env.loadDir)[0][1] });
    await fake.start();

    const turn = await fake.beforeAgentStart(user);
    expect(turn.messages).toHaveLength(1);
    const message = turn.messages[0] as Message;
    expect(message.content).toBe(buildFirstContactNudge(cwd));
    expect(message.content.toLowerCase()).toContain("non-interactive");
    expect(message.display).toBe(true);
    expect(turn.systemPromptOptions.sections).not.toHaveProperty("dox_doctrine");
  });

  it("(c) no items, no message", async () => {
    mkdirSync(join(env.cwd, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(env.cwd, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ doctrine: { inject: "kb" } }));
    const fake = createFakePi({ cwd: env.cwd, extensions: loadOrders(env.loadDir)[0][1] });
    await fake.start();
    expect((await fake.beforeAgentStart(user)).messages).toEqual([]);
  });

  it("(d) the pending nudge: no message on a custom run, the whole nudge on the next user run", async () => {
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), kbFake()] });
    await fake.start();

    const first = await fake.beforeAgentStart(custom);
    expect(first.messages).toEqual([]);
    expect(first.systemPromptOptions.sections.context).toContain("── dox doctrine ──"); // the pinned tier is delivered on custom runs
    const second = await fake.beforeAgentStart(user);
    expect(second.messages).toHaveLength(1);
    expect((second.messages[0] as Message).content).toBe(buildFirstContactNudge(env.cwd));
  });
});
