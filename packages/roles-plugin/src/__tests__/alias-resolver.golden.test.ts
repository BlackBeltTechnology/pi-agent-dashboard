/**
 * Task 1.3: layer-(a) resolver goldens over the parity corpus, recorded from
 * TODAY's resolvers — the shared `resolveModelRef` / `resolveDefaultModel`
 * (read through `readRoleConfigFromDisk`), the bridge `lookupRole` (incl. the
 * exact throw on `@role:<level>`), and the deprecated `role:resolve-model`
 * probe (exact `reason` + `available`). Also the per-config role schema.
 *
 * Under `UPDATE_GOLDENS=1` it also writes the recorded fixture alias provider's
 * data (`dashboard-plugin-runtime/src/test-support/alias-fixture.recorded.json`).
 * See change: extract-roles-from-core.
 */
import { writeFileSync } from "node:fs";
import { readRoleConfigFromDisk } from "@blackbelt-technology/pi-dashboard-shared/role-config-disk.js";
import { effectiveRoleNames, overlayRoles } from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import {
  ALIAS_FIXTURE_RECORDED,
  type AliasFixtureRecorded,
  resolverCaseId,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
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

describe("layer (a) resolver goldens", () => {
  for (const [config, { providersJson }] of Object.entries(corpus.configs)) {
    it(`role schema: ${config}`, () => {
      writeProvidersJson(tmp.home, providersJson);
      const cfg = readRoleConfigFromDisk();
      assertGolden(`resolver/${config}`, { roleConfig: cfg, overlay: overlayRoles(cfg), effective: effectiveRoleNames(cfg) });
    });
  }

  for (const c of aliasParityCases(corpus)) {
    it(c.caseId, () => {
      writeProvidersJson(tmp.home, c.providersJson);
      assertGolden(resolverCaseId(c.config, c.ref), resolverAnswer(c.ref));
    });
  }

  it.runIf(process.env.UPDATE_GOLDENS === "1")("records the fixture alias provider data", () => {
    const recorded: AliasFixtureRecorded = {
      registry: corpus.registry,
      configs: Object.fromEntries(Object.entries(corpus.configs).map(([k, v]) => [k, v.providersJson])),
      cases: Object.fromEntries(aliasParityCases(corpus).map((c) => [c.caseId, { config: c.config, ref: c.ref }])),
      defaults: corpus.defaults,
      naming: corpus.naming,
    };
    writeFileSync(ALIAS_FIXTURE_RECORDED, `${JSON.stringify(recorded, null, 2)}\n`);
  });
});
