/**
 * Task 1.10 (server half): Default-model mirror goldens over the alias-default
 * matrix — pi `settings.json` bytes and the mirror result (incl. skip reason)
 * after a `PUT /api/config` save, after a restart (seed, never a write), after
 * drift repair, and after an unrelated / a resolving role change (written only
 * when the resolution moved). Seam: `PUT /api/config` + pi mirror.
 * See change: extract-roles-from-core.
 */
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { loadAliasFixture, useTmpHome } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { afterSave, defaultRowId, defaultRows, resetRow, saveDefault } from "./helpers/pi-default-driver.js";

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

describe("Default model mirror goldens", () => {
  for (const row of defaultRows(fixture)) {
    const id = defaultRowId(row);
    it(id, async () => {
      resetRow(tmp.home, fixture, row);
      assertGolden(`pi-default/${id}|save`, await saveDefault(tmp.home, row));
      assertGolden(`pi-default/${id}|after-save`, await afterSave(tmp.home, fixture, row));
    });
  }
});
