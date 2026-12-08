// Coexistence with the real section-based bridge injector (test-plan #E15): kernel,
// kb-extension and the bridge's `registerDashboardContextInjector` in both orders.
// The rendered prompt carries one `context` section (one doctrine fragment), one
// `dashboard_session` section and no `dox_doctrine` section, and turn 1 byte-equals
// turn 2 in each order.
// See change: context-manager-kernel (task 7.2).
import { afterEach, describe, expect, it } from "vitest";
import { CONTEXT_DELIMITER, registerDashboardContextInjector } from "../../../extension/src/dashboard-context-injector.js";
import { REGISTRY_KEY } from "../registry.js";
import { kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi, fromPiFactory } from "./helpers/fake-pi.js";
import { count, DOCTRINE_MARK, kbFake } from "./helpers/kb-rig.js";

const env = useKernelEnv();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const bridge = () =>
  fromPiFactory("bridge", (pi: Parameters<typeof registerDashboardContextInjector>[0]) =>
    registerDashboardContextInjector(pi, () => ({ sessionId: "S1", attachedChange: null }), () => true),
  );

describe("coexists with the section-based injectors in either order (E15)", () => {
  const orders: [string, () => ReturnType<typeof kbFake>[]][] = [
    ["kernel before bridge", () => [kernelExtension(env.loadDir), kbFake(), bridge()]],
    ["bridge before kernel", () => [bridge(), kernelExtension(env.loadDir), kbFake()]],
  ];
  for (const [name, extensions] of orders) {
    it(`${name}: one context, one dashboard_session, no dox_doctrine; turn 1 = turn 2`, async () => {
      const fake = createFakePi({ cwd: env.cwd, extensions: extensions() });
      await fake.start();

      const turns = [];
      for (let i = 0; i < 2; i++) turns.push(await fake.beforeAgentStart({ messageType: "user", prompt: `p${i}` }));
      for (const turn of turns) {
        const sections = turn.systemPromptOptions.sections;
        expect(Object.keys(sections).filter((k) => k === "context")).toHaveLength(1);
        expect(sections.dashboard_session).toContain(CONTEXT_DELIMITER);
        expect(sections).not.toHaveProperty("dox_doctrine");
        expect(count(turn.systemPrompt, DOCTRINE_MARK)).toBe(1);
        expect(count(turn.systemPrompt, CONTEXT_DELIMITER)).toBe(1);
      }
      expect(turns[1].systemPrompt).toBe(turns[0].systemPrompt);
      expect(fake.errors).toEqual([]);
    });
  }
});
