/**
 * Task 1.6: brief-model resolver goldens (`@fast` → registry model or the
 * exact unavailable reason) per parity-corpus config, through the existing
 * entry `createBriefModelResolver`. See change: extract-roles-from-core.
 */
import { describe, it, vi } from "vitest";
import { loadAliasFixture } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { createBriefModelResolver } from "../questions/brief-model.js";

const fixture = loadAliasFixture();

describe("brief model goldens", () => {
  for (const [config, raw] of Object.entries(fixture.configs)) {
    it(`entry-brief/${config}`, async () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const resolve = createBriefModelResolver({
        readProviders: async () => raw ?? undefined,
        getRegistry: async () => ({
          find: async (provider: string, id: string) =>
            fixture.registry.find((m) => m.provider === provider && m.id === id) ?? null,
        }),
        hasStreamFn: () => true,
      });
      assertGolden(`entry-brief/${config}`, await resolve());
    });
  }
});
