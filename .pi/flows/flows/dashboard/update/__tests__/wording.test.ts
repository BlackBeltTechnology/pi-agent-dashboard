import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const flowDir = path.resolve(__dirname, "..");
const agent = path.resolve(flowDir, "../../../agents/dashboard-update-resolver.md");

describe("#E20 wording", () => {
  it.each([path.join(flowDir, "flow.yaml"), agent])("%s has no automation-only 'daily' wording", (f) => {
    expect(fs.readFileSync(f, "utf8")).not.toMatch(/daily/i);
  });
});
