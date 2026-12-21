/**
 * Task 1.2: the recorded fixture alias provider
 * (`dashboard-plugin-runtime/src/test-support/alias-fixture.ts`) carries the
 * corpus verbatim and reproduces TODAY's resolver answer for every `@` row;
 * non-`@` refs are not its prefix (undefined). See change: extract-roles-from-core.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createFixtureAliasProvider,
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { aliasParityCases, loadAliasParityCorpus } from "./fixtures/alias-parity.js";
import { resolverAnswer } from "./fixtures/today-resolver.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const corpus = loadAliasParityCorpus();
let tmp: ReturnType<typeof useTmpHome>;
beforeAll(() => {
  tmp = useTmpHome();
});
afterAll(() => tmp.restore());

describe.skipIf(process.env.UPDATE_GOLDENS === "1")("recorded fixture alias provider", () => {
  it("carries the corpus verbatim", () => {
    const recorded = loadAliasFixture();
    expect(recorded.registry).toEqual(corpus.registry);
    expect(recorded.defaults).toEqual(corpus.defaults);
    expect(recorded.naming).toEqual(corpus.naming);
    expect(recorded.configs).toEqual(Object.fromEntries(Object.entries(corpus.configs).map(([k, v]) => [k, v.providersJson])));
    expect(Object.keys(recorded.cases)).toEqual(aliasParityCases(corpus).map((c) => c.caseId));
  });

  for (const c of aliasParityCases(corpus)) {
    it(`reproduces today's resolver: ${c.caseId}`, () => {
      const provider = createFixtureAliasProvider(c.config);
      expect(provider.providersJson).toBe(c.providersJson);
      writeProvidersJson(tmp.home, c.providersJson);
      if (c.ref.startsWith("@")) expect(provider.expand(c.ref)).toEqual(resolverAnswer(c.ref));
      else expect(provider.expand(c.ref)).toBeUndefined();
    });
  }
});
