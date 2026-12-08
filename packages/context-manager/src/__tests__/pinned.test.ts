// Pinned tier is byte-stable (test-plan #E14): with the kernel `active` and kb-extension
// as the doctrine provider, the `context` section is byte-identical on 100 turns that
// alternate `messageType` `user` and `custom`, and the kernel never returns a
// `systemPrompt` (pi would record it as `forceSystemPrompt`).
// See change: context-manager-kernel (task 7.1).
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { count, DOCTRINE_MARK, loadOrders } from "./helpers/kb-rig.js";

const env = useKernelEnv();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const sha = (text: string): string => createHash("sha256").update(text).digest("hex");

describe("the pinned section is byte-stable (E14)", () => {
  for (const order of [0, 1]) {
    const name = ["kernel first", "kb first"][order];
    it(`${name}: 100 alternating user/custom turns give one SHA-256 and never a forced prompt`, async () => {
      mkdirSync(join(env.cwd, ".pi", "dashboard"), { recursive: true });
      writeFileSync(join(env.cwd, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ doctrine: { inject: "kb", write: true } }));
      const fake = createFakePi({ cwd: env.cwd, extensions: loadOrders(env.loadDir)[order][1] });
      await fake.start();

      const hashes = new Set<string>();
      for (let i = 0; i < 100; i++) {
        const turn = await fake.beforeAgentStart(i % 2 === 0 ? { messageType: "user", prompt: "hi" } : { messageType: "custom", message: { customType: "x" } });
        const context = turn.systemPromptOptions.sections.context;
        expect(context, `turn ${i}`).toBeDefined();
        expect(count(context, DOCTRINE_MARK)).toBe(1);
        expect(turn.systemPromptOptions.sections.dox_doctrine).toBeUndefined();
        expect(turn.systemPromptOptions.forceSystemPrompt).toBeUndefined(); // no handler returned `systemPrompt`
        hashes.add(sha(context));
      }
      expect(hashes.size).toBe(1);
      expect(fake.errors).toEqual([]);
    });
  }
});
