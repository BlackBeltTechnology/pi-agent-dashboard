/**
 * Task 1.12 (MCP half): the role entries of the MCP `tools/list` payload per
 * caller tier (name / description / annotations / input schema; the transport
 * binding never leaks). Only role tools are recorded so unrelated tool
 * additions never touch the golden. Seam: MCP tools listing.
 * See change: extract-roles-from-core.
 */
import { TIERS } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import { describe, it } from "vitest";
import { assertGolden } from "../../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { GENERATED_TOOLS } from "../generated/tools.js";
import { listTools } from "../tools.js";

describe("MCP tool list goldens (role tools)", () => {
  for (const tier of TIERS) {
    it(`mcp-tools/${tier}`, () => {
      const roleTools = listTools(GENERATED_TOOLS, tier).filter((t) => /role/i.test(t.name));
      assertGolden(`mcp-tools/${tier}`, roleTools);
    });
  }
});
