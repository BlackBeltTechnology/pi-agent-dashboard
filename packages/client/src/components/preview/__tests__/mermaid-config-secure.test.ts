import mermaid from "mermaid";
import { describe, expect, it } from "vitest";
import { mermaidConfig } from "../mermaid-config.js";

// Real mermaid (no mock): pins that a diagram's `%%{init}%%` directive cannot put CSS
// or its own font rule into the SVG, while harmless theme customization still works.
// See change: sanitize-untrusted-rendered-content (design D5), upgrade-mermaid-13.
describe("mermaidConfig secure keys", () => {
  it("refuses themeCSS and fontFamily directives but keeps other themeVariables", async () => {
    mermaid.initialize(mermaidConfig("dark"));
    const directive = {
      themeCSS: "@import url(//evil.example/x.css)",
      fontFamily: "x;*{display:none}",
      themeVariables: { fontFamily: "EVIL;*{display:none}", mainBkg: "#123456" },
    };
    const { svg, warnings } = await mermaid.render("secure", `%%{init: ${JSON.stringify(directive)}}%%\ngraph TD\nA-->B`);
    expect(svg).not.toMatch(/@import|evil\.example|display:\s*none|<style/i);
    const refused = warnings.filter((w) => w.code === "CONFIG_SECURE_KEY").map((w) => w.message).join("\n");
    expect(refused).toContain("themeCSS");
    expect(refused).toContain("fontFamily");
    expect(svg).toContain("#123456");
  });
});
