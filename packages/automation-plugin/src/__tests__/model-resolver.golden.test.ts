/**
 * Task 1.6: automation `model` resolver goldens over every parity-corpus case,
 * read from providers.json on disk (the entry's default role reader), with and
 * without a configured fallback default model. See change: extract-roles-from-core.
 */
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import {
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { resolveModel } from "../server/model-resolver.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
beforeAll(() => {
  tmp = useTmpHome();
});
afterAll(() => tmp.restore());

describe("automation model resolver goldens", () => {
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    it(caseId, () => {
      writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
      assertGolden(`entry-automation/${caseId}`, {
        noDefault: resolveModel(ref),
        withDefault: resolveModel(ref, { defaultModel: "anthropic/claude-opus-4-5" }),
      });
    });
  }
});
