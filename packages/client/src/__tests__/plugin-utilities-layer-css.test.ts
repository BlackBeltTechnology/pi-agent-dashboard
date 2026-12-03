/**
 * Host layer order for runtime plugin CSS: `plugin-utilities` is declared
 * before every host layer, so a runtime plugin stylesheet (emitted by the SDK
 * preset into `@layer plugin-utilities`) can never override a host utility.
 * Scenario: test-plan #E23. See change: externalize-flows-and-subagents (D12).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = fs.readFileSync(path.resolve(__dirname, "../index.css"), "utf8");

describe("host declares plugin-utilities below its own layers (#E23)", () => {
  it("first rule is the layer-order statement, before any @import", () => {
    const firstRule = css
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.length > 0);
    expect(firstRule).toBe("@layer plugin-utilities, theme, base, components, utilities;");
  });
});
