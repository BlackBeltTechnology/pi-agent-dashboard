// First run without `session_start` (SDK-style sessions, a `pi-dashboard-subagents` child; test-plan #E47,
// spec "Subagent child without settlement hooks"): the first event is `before_agent_start`, the state resolves
// lazily, kb-extension's providers are not bound yet. In either load order the kernel registers its tools on
// that event, delivers the doctrine inside the `context` section (kb-extension writes no `dox_doctrine` that
// survives) and delivers the first-contact nudge once, as its per-turn message. A `refused` session keeps
// kb-extension's own delivery.
// See change: context-manager-kernel (task 9.9h).
import { afterEach, describe, expect, it } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakeExtension } from "./helpers/fake-pi.js";
import { count, DOCTRINE_MARK, loadOrders } from "./helpers/kb-rig.js";

const env = useKernelEnv();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const hermes: FakeExtension = {
  name: "hermes",
  sourceInfo: { source: "npm:pi-hermes-memory@0.9.9", path: "/nowhere/hermes/index.ts", origin: "package" },
  factory: (pi) => (pi as unknown as { registerTool: (t: Record<string, unknown>) => void }).registerTool({ name: "memory_search", description: "m", parameters: {} }),
};

const doctrineCopies = (sections: Record<string, string>): number => Object.values(sections).reduce((n, text) => n + count(text, DOCTRINE_MARK), 0);

describe("first run without session_start (E47)", () => {
  for (const [name, extensions] of [0, 1].map((i) => [["kernel first", "kb first"][i], i] as const)) {
    it(`${name}: the kernel registers its tools and delivers the doctrine once in \`context\`, the nudge once as a message`, async () => {
      const fake = createFakePi({ cwd: env.cwd, extensions: loadOrders(env.loadDir)[extensions][1] });
      await fake.start("startup", { sessionStart: false });
      expect(fake.getAllTools().map((t) => t.name)).not.toContain("context_search");

      const first = await fake.beforeAgentStart({ messageType: "user", prompt: "hi" });
      const sections = first.systemPromptOptions.sections;
      expect(count(sections.context ?? "", DOCTRINE_MARK)).toBe(1);
      expect(sections.dox_doctrine).toBeUndefined();
      expect(doctrineCopies(sections)).toBe(1);
      expect(first.messages).toHaveLength(1); // the first-contact nudge, once
      expect(fake.getActiveTools()).toEqual(expect.arrayContaining(["context_search", "context_get"]));

      const second = await fake.beforeAgentStart({ messageType: "user", prompt: "again" });
      expect(second.systemPromptOptions.sections.context).toBe(sections.context); // byte-stable
      expect(second.systemPromptOptions.sections.dox_doctrine).toBeUndefined();
      expect(second.messages).toEqual([]);
      expect(fake.errors).toEqual([]);
    });

    it(`${name}: a refused session keeps kb-extension's own doctrine, with no tools and no \`context\` section`, async () => {
      const fake = createFakePi({ cwd: env.cwd, extensions: [hermes, ...loadOrders(env.loadDir)[extensions][1]] });
      await fake.start("startup", { sessionStart: false });

      const first = await fake.beforeAgentStart({ messageType: "user", prompt: "hi" });
      const sections = first.systemPromptOptions.sections;
      expect(sections.context).toBeUndefined();
      expect(count(sections.dox_doctrine ?? "", DOCTRINE_MARK)).toBe(1);
      expect(doctrineCopies(sections)).toBe(1);
      expect(fake.getAllTools().map((t) => t.name)).not.toContain("context_search");
      expect(fake.errors).toEqual([]);
    });
  }
});
