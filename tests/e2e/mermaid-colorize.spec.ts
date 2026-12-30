import { test, expect } from "./fixtures.js";
import { spawnFreshGitSession, sendPrompt } from "./helpers/index.js";

// Faux round-trip — mermaid default-node colorization.
//
// The `mermaid-colorize` faux scenario (qa/fixtures/faux-scenarios.ts) streams a
// fenced ```mermaid block with three flowchart nodes: A/C are default
// (un-authored) and B carries `style B fill:#ff0000`. This drives the real
// pipeline → bridge → /ws → ChatView → MarkdownContent → MermaidBlock, where
// mermaid.render() runs in the browser and colorizeDefaultNodes() post-processes
// the SVG. We assert the rendered DOM directly:
//   - default nodes get an accent mixed into their theme fill
//   - the authored node keeps its #ff0000 fill and gets NO accent
// See change: colorize-mermaid-default-nodes, upgrade-mermaid-13.

const TINT = /^color-mix\(in srgb, var\(--accent-\w+\) 12%, var\(/;

test.describe("faux round-trip — mermaid default-node colorization", () => {
  test("default nodes get an accent tint; authored node keeps its color", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();

    await sendPrompt(page, "[[faux:mermaid-colorize]] go");

    // Wait for the rendered diagram SVG to mount.
    const svg = page.locator(".mermaid-diagram svg").first();
    await expect(svg).toBeVisible({ timeout: 30_000 });

    const body = (id: string) => svg.locator(`g.node[data-id="${id}"]`).locator("rect, path, polygon").first();
    await expect(body("A")).toHaveAttribute("fill", TINT);
    await expect(body("C")).toHaveAttribute("fill", TINT);

    // Authored node B (style B fill:#ff0000) → author color preserved, no accent.
    await expect(body("B")).toHaveAttribute("fill", /^#ff0000$/i);
    await expect(body("B")).not.toHaveAttribute("stroke", /--accent-/);
  });
});

// Sanitizer scenarios (change: sanitize-untrusted-rendered-content, F2–F4).
// mermaid.render() needs real layout, so these run in the browser, not jsdom.
test.describe("faux round-trip — mermaid SVG sanitization", () => {
  test("F2: every diagram type keeps its colours, arrowheads and labels; <br> breaks lines", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    await sendPrompt(page, "[[faux:mermaid-sanitize-types]] go");

    const svgs = page.locator(".mermaid-diagram svg");
    await expect(svgs).toHaveCount(4, { timeout: 45_000 });

    // Mermaid's colours live in custom properties on the root's `style`.
    for (let i = 0; i < 4; i++) await expect(svgs.nth(i)).toHaveAttribute("style", /--_\w+:/);
    // Flowchart (arrow) + sequence (arrow) + class (inheritance) + ER (relation) all draw arrowheads.
    for (let i = 0; i < 4; i++) await expect(svgs.nth(i).locator(".marker, .arrowhead").first()).toBeAttached();
    await expect(svgs.nth(1)).toContainText("Alice");
    await expect(svgs.nth(2)).toContainText("Animal");
    await expect(svgs.nth(3)).toContainText("CUSTOMER");

    // The `<br>` label renders `one` and `two` on different line boxes.
    const lines = await svgs
      .nth(0)
      .locator("g.node", { hasText: "one" })
      .locator("tspan")
      .evaluateAll((spans) => spans.map((t) => t.getBoundingClientRect().top));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines[1]).toBeGreaterThan(lines[0]);
  });

  test("F3: an %%{init}%% themeCSS/fontFamily payload cannot restyle the page or fetch remotely", async ({ page }) => {
    let evilRequests = 0;
    await page.route(/evil\.example/, (route) => {
      evilRequests++;
      return route.abort();
    });
    const card = await spawnFreshGitSession(page);
    await card.click();
    await sendPrompt(page, "[[faux:mermaid-theme-css]] go");

    const svg = page.locator(".mermaid-diagram svg").first();
    await expect(svg).toBeVisible({ timeout: 30_000 });
    const markup = await svg.evaluate((el) => el.outerHTML);
    expect(markup).not.toMatch(/@import|evil\.example|<style/i);
    expect(markup).not.toMatch(/display:\s*none/);
    await expect(page.getByPlaceholder(/message/i).first()).toBeVisible();
    expect(evilRequests).toBe(0);
  });

  test("F4: an un-styled multi-line label node is still accent-tinted", async ({ page }) => {
    const card = await spawnFreshGitSession(page);
    await card.click();
    await sendPrompt(page, "[[faux:mermaid-br-label]] go");

    const node = page.locator('.mermaid-diagram svg g.node[data-id="A"]').first();
    await expect(node).toBeVisible({ timeout: 30_000 });
    await expect(node.locator("rect").first()).toHaveAttribute("fill", TINT);
    await expect(node).toContainText("one");
    await expect(node).toContainText("two");
  });
});
