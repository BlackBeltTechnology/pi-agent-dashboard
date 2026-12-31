import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { _outcomeCache, MermaidBlock } from "../preview/MermaidBlock.js";
import { StaticThemeProvider } from "../settings/ThemeProvider.js";

// Real mermaid (no mock). Our node and task colours are chosen for the dashboard's own mermaid theme; on
// another theme that a diagram asks for, its light text would sit on our light node colours.
// See change: upgrade-mermaid-13 (design D2).
const noop = () => {};
async function svgFor(code: string, resolved: "dark" | "light"): Promise<string> {
  const { container } = render(
    <StaticThemeProvider value={{ preference: resolved, resolved, themeName: "base", setPreference: noop, setThemeName: noop }}>
      <MermaidBlock code={code} />
    </StaticThemeProvider>,
  );
  await waitFor(() => expect(container.querySelector(".mermaid-diagram svg")).not.toBeNull(), { timeout: 10_000 });
  return container.querySelector(".mermaid-diagram svg")!.outerHTML;
}
const CLASS = "classDiagram\nclass Animal";
const GANTT = "gantt\ndateFormat YYYY-MM-DD\nsection S\nUrgent :crit, a, 2024-01-01, 2d";
const PASTEL = "#fdf4ff";
const LIGHT_RED = "#fca5a5";
const DARK_RED = "#b91c1c";

describe("a diagram that chooses its own mermaid theme", () => {
  beforeEach(() => _outcomeCache.clear());

  it.each([
    ["init directive", (theme: string, body: string) => `%%{init: {"theme":"${theme}"}}%%\n${body}`],
    ["escaped init key", (theme: string, body: string) => `%%{init: {"\\u0074heme":"${theme}"}}%%\n${body}`],
    ["front matter", (theme: string, body: string) => `---\nconfig: { theme: ${theme} }\n---\n${body}`],
  ])("gets colours that fit that theme, and the next diagram gets ours again (%s)", async (_name, withTheme) => {
    expect(await svgFor(withTheme("dark", CLASS), "light")).not.toContain(PASTEL);
    expect(await svgFor(CLASS, "light")).toContain(PASTEL);
    expect(await svgFor(withTheme("default", CLASS), "dark")).toContain(PASTEL);
    expect(await svgFor(withTheme("dark", GANTT), "light")).toContain(DARK_RED);
    expect(await svgFor(withTheme("default", GANTT), "dark")).toContain(LIGHT_RED);
    const forest = await svgFor(withTheme("forest", GANTT), "light");
    expect(forest).not.toContain(LIGHT_RED);
    expect(forest).not.toContain(DARK_RED);
  });

  it("restores our colours after such a diagram fails to render", async () => {
    const { container } = render(
      <StaticThemeProvider value={{ preference: "light", resolved: "light", themeName: "base", setPreference: noop, setThemeName: noop }}>
        <MermaidBlock code={'%%{init: {"theme":"dark"}}%%\nclassDiagram\nclass {{{'} />
      </StaticThemeProvider>,
    );
    await waitFor(() => expect(container.querySelector('[data-testid="mermaid-error"]')).not.toBeNull(), { timeout: 10_000 });
    expect(await svgFor(CLASS, "light")).toContain(PASTEL);
  });
});
