/**
 * Static scan: the shell (App.tsx) never imports the subagent detail page/claim
 * under any name — the page is mounted only through the plugin's
 * `shell-overlay-route` claim. See change: background-subagent-ux (D7).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as url from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");

/**
 * @structural-pin shell/plugin boundary: App.tsx must not import plugin overlay components; no render-level equivalent
 */
describe("App.tsx import ban for subagent detail components", () => {
  // Whole declarations (a multi-line `import { … } from "…"` included), not single lines.
  const importLines = src.match(/^\s*(?:import|export)\b[^;]*?(?:from\s*["'][^"']*["']|["'][^"']*["'])/gm) ?? [];
  for (const name of ["SubagentDetailPage", "SubagentDetailClaim", "SubagentPopoutPage", "SubagentPopoutClaim"]) {
    it(`does not import ${name}`, () => {
      expect(importLines.join("\n")).not.toContain(name);
    });
  }
  it("does not import from the subagents plugin client entry", () => {
    expect(importLines.join("\n")).not.toMatch(/subagents-plugin/);
  });
});
