/**
 * test-plan #C35 (task 1.16): Default-model saves mirror the parity corpus —
 * every alias-default matrix row through the fixture alias provider, saved via
 * `PUT /api/config`: pi `settings.json` bytes + the mirror skip reason
 * (`unresolved-role` when nothing resolves) equal the 1.10 goldens
 * (`pi-default/<row>|save`). Only ids listed in `alias-parity.divergences.json`
 * may differ — enforced by the golden immutability check, never here.
 * Verify-only (never records). Exemplar: pi-agent-settings.test.ts.
 * See change: extract-roles-from-core.
 */
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { loadAliasFixture, useTmpHome } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { defaultRowId, defaultRows, resetRow, saveDefault } from "./helpers/pi-default-driver.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
const prevAgentDir = process.env.PI_CODING_AGENT_DIR;
beforeAll(() => {
  delete process.env.PI_CODING_AGENT_DIR;
  tmp = useTmpHome();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterAll(() => {
  tmp.restore();
  if (prevAgentDir !== undefined) process.env.PI_CODING_AGENT_DIR = prevAgentDir;
});

describe.skipIf(process.env.UPDATE_GOLDENS === "1")("C35: Default model saves mirror — parity corpus", () => {
  for (const row of defaultRows(fixture)) {
    const id = defaultRowId(row);
    it(id, async () => {
      resetRow(tmp.home, fixture, row);
      assertGolden(`pi-default/${id}|save`, await saveDefault(tmp.home, row));
    });
  }
});
