/**
 * Task 1.6: automation `model` resolver goldens over every parity-corpus case,
 * expanded (since P4) through the recorded fixture provider of the config as the
 * `model.aliases` facade, with and without a configured fallback default model.
 * See change: extract-roles-from-core.
 */
import { describe, it } from "vitest";
import {
  createFixtureServerAliasProvider,
  loadAliasFixture,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { resolveModel } from "../server/model-resolver.js";

const fixture = loadAliasFixture();

describe("automation model resolver goldens", () => {
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    it(caseId, () => {
      const aliases = createFixtureServerAliasProvider(() => config);
      assertGolden(`entry-automation/${caseId}`, {
        noDefault: resolveModel(ref, { aliases }),
        withDefault: resolveModel(ref, { aliases, defaultModel: "anthropic/claude-opus-4-5" }),
      });
    });
  }
});
