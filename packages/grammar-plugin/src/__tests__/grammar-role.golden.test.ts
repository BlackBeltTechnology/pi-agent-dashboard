/**
 * Task 1.6: grammar check model-role goldens — `checkGrammar` with
 * `llm: { role: <ref> }` per parity-corpus case, resolved by the entry's
 * default resolver — since P4 the alias seam: the recorded fixture provider of
 * the config as `aliases` (no providers.json read). Records the outcome (incl. the
 * exact unassigned / unavailable message) and the registry lookups it made.
 * See change: extract-roles-from-core.
 */
import { describe, it } from "vitest";
import {
  createFixtureServerAliasProvider,
  loadAliasFixture,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { DEFAULT_GRAMMAR } from "../grammar-config.js";
import { checkGrammar } from "../server/grammar-service.js";

const fixture = loadAliasFixture();

describe("grammar role goldens", () => {
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    it(caseId, async () => {
      const finds: string[][] = [];
      const outcome = await checkGrammar({
        text: "this is a sentence",
        config: { ...DEFAULT_GRAMMAR, enabled: true, llm: { role: ref } },
        aliases: createFixtureServerAliasProvider(() => config),
        registry: {
          find: async (provider: string, id: string) => {
            finds.push([provider, id]);
            return null;
          },
          getApiKeyAndHeaders: async () => ({ apiKey: "k", headers: {} }),
        },
        streamSimple: (() => {
          throw new Error("not reached");
        }) as never,
      });
      assertGolden(`entry-grammar/${caseId}`, { outcome, finds });
    });
  }
});
