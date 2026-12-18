/**
 * Task 1.6: grammar check model-role goldens — `checkGrammar` with
 * `llm: { role: <ref> }` per parity-corpus case, resolved by the entry's
 * default resolver over providers.json on disk. Records the outcome (incl. the
 * exact unassigned / unavailable message) and the registry lookups it made.
 * See change: extract-roles-from-core.
 */
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import {
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { DEFAULT_GRAMMAR } from "../grammar-config.js";
import { checkGrammar } from "../server/grammar-service.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
beforeAll(() => {
  tmp = useTmpHome();
});
afterAll(() => tmp.restore());

describe("grammar role goldens", () => {
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    it(caseId, async () => {
      writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
      const finds: string[][] = [];
      const outcome = await checkGrammar({
        text: "this is a sentence",
        config: { ...DEFAULT_GRAMMAR, enabled: true, llm: { role: ref } },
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
