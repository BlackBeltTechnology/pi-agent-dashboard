// Nothing to pin (test-plan #E17): `doctrine.inject: off` and no other provider gives no
// `context` section and no `dox_doctrine` section.
// See change: context-manager-kernel (task 7.4).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { loadOrders } from "./helpers/kb-rig.js";

const env = useKernelEnv();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

describe("an empty pinned block has no section (E17)", () => {
  for (const order of [0, 1]) {
    it(`${["kernel first", "kb first"][order]}: inject off → no context and no dox_doctrine section`, async () => {
      mkdirSync(join(env.cwd, ".pi", "dashboard"), { recursive: true });
      writeFileSync(join(env.cwd, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ doctrine: { inject: "off" } }));
      const fake = createFakePi({ cwd: env.cwd, extensions: loadOrders(env.loadDir)[order][1] });
      await fake.start();

      // a stale section from an earlier owner must go too: the key is deleted, not left empty
      const turn = await fake.beforeAgentStart({ messageType: "user", prompt: "hi" }, { sections: { context: "stale" } });
      expect(turn.systemPromptOptions.sections).not.toHaveProperty("context");
      expect(turn.systemPromptOptions.sections).not.toHaveProperty("dox_doctrine");
      expect(turn.messages).toEqual([]);
      expect(fake.errors).toEqual([]);
    });
  }
});
