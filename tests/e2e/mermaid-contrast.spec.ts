import { expect, type Page, test } from "./fixtures.js";
import { setThemeMode } from "./helpers/computed-contrast.js";
import { ensureGitSession } from "./helpers/index.js";
import { fileViewUrl, removeFile, seedFile } from "./helpers/trusted-types.js";
import { MERMAID_GALLERY_DIAGRAMS } from "./helpers/tt-fixtures.js";

// Diagram text is readable in every palette (change: upgrade-mermaid-13, design D2/D3, test-plan #F2).
// SVG shapes have no CSS background, so the background is read from the pixels: the text is painted
// black, then white; the pixels that differ are the glyphs. With the text hidden, the colours at those
// pixels are what is behind it. The worst colour that covers at least 10% of the glyphs counts.
// Exemplar: tests/e2e/trusted-types-visual.spec.ts.

const FILE = "mermaid-contrast.md";
const EXTRA = [
  "requirementDiagram\n  requirement r1 {\n    id: 1\n    text: readable\n    risk: high\n    verifymethod: test\n  }\n  element e1 {\n    type: simulation\n  }\n  e1 - satisfies -> r1",
  'block-beta\n  columns 2\n  a["Client"] b["Server"]\n  a --> b',
  "kanban\n  todo[To do]\n    t1[Write tests]\n  done[Done]\n    t2[Pin version]",
  'C4Context\n  title Context\n  Person(u, "User", "Runs sessions")\n  System(d, "Dashboard", "Shows sessions")\n  Rel(u, d, "Uses")',
  "gantt\n  dateFormat YYYY-MM-DD\n  title Critical\n  section Work\n  Urgent task :crit, c1, 2024-01-01, 4d\n  Next task :after c1, 3d",
];
const DIAGRAMS = [...MERMAID_GALLERY_DIAGRAMS, ...EXTRA];
/** One label or more of every diagram, in the order of `DIAGRAMS`. */
const EXPECTED = [
  "Default", "Hello", "Animal", "Still", "CUSTOMER", "Task one", "Pets", "Branch A", "Review", "c1", "Growth", "Reach", "Sales",
  "Text: readable", "Client", "Write tests", "Dashboard", "Urgent task",
];
const PALETTES = ["base", "dracula", "nord", "github", "catppuccin", "tokyo-night", "rose-pine", "solarized", "gruvbox"];
const CONTROL = "control";

test.beforeAll(() => seedFile(FILE, DIAGRAMS.map((d) => `\`\`\`mermaid\n${d}\n\`\`\`\n`).join("\n")));
test.afterAll(() => removeFile(FILE));

interface Label {
  text: string;
  diagram: string;
  fill: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Natural size instead of the fitted, clipped viewport, so glyphs are not scaled away. */
const NATURAL = `
  .mermaid-diagram > div { height: auto !important; }
  .mermaid-diagram-inner { transform: none !important; }`;

/** White text that starts on a dark area and ends on a white one: unreadable at its end. */
async function addControl(page: Page): Promise<void> {
  await page.evaluate((name) => {
    const ns = "http://www.w3.org/2000/svg";
    const el = (tag: string, attrs: Record<string, string>, parent: Element) => {
      const e = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      parent.appendChild(e);
      return e;
    };
    const host = document.querySelector(".mermaid-diagram")?.parentElement;
    if (!host) throw new Error("no diagram to put the control next to");
    const box = document.createElement("div");
    box.className = "mermaid-diagram-inner";
    host.prepend(box);
    const svg = el("svg", { width: "200", height: "40", "aria-roledescription": name }, box);
    el("rect", { width: "150", height: "40", fill: "#101010" }, svg);
    el("rect", { x: "150", width: "50", height: "40", fill: "#ffffff" }, svg);
    el("text", { x: "10", y: "26", "font-size": "18", textLength: "180", fill: "#ffffff" }, svg).textContent = "dark to white";
  }, CONTROL);
}

const readLabels = (page: Page): Promise<Label[]> =>
  page.locator(".mermaid-diagram-inner svg :is(text, tspan)").evaluateAll((els) =>
    els
      .filter((e) => e.childElementCount === 0 && (e.textContent ?? "").trim() !== "")
      .map((e) => {
        const r = e.getBoundingClientRect();
        const diagram = e.closest("svg")?.getAttribute("aria-roledescription") ?? "";
        return { text: (e.textContent ?? "").trim(), diagram, fill: getComputedStyle(e).fill, x: r.x, y: r.y, w: r.width, h: r.height };
      }),
  );

async function shot(page: Page, css: string): Promise<string> {
  const style = await page.addStyleTag({ content: css });
  const png = await page.screenshot({ animations: "disabled" });
  await style.evaluate((e) => (e as unknown as Element).remove());
  return png.toString("base64");
}

/** Worst contrast per label, or null for a label without glyph pixels. Runs in a page without a CSP. */
function measure(lab: Page, labels: Label[], shots: string[]): Promise<(number | null)[]> {
  return lab.evaluate(
    async ({ labels, shots }) => {
      const context = (w: number, h: number) =>
        new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
      const [black, white, hidden] = await Promise.all(
        shots.map(async (b64) => {
          const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
          const ctx = context(bmp.width, bmp.height);
          ctx.drawImage(bmp, 0, 0);
          return ctx.getImageData(0, 0, bmp.width, bmp.height);
        }),
      );
      const luminance = (r: number, g: number, b: number) => {
        const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * x + 0.7152 * y + 0.0722 * z;
      };
      const swatch = context(1, 1);
      return labels.map((l) => {
        swatch.fillStyle = l.fill;
        swatch.fillRect(0, 0, 1, 1);
        const [r, g, b] = swatch.getImageData(0, 0, 1, 1).data;
        const text = luminance(r, g, b);
        const behind = new Map<number, number>();
        let glyphs = 0;
        for (let y = Math.max(0, Math.floor(l.y)); y < Math.min(hidden.height, l.y + l.h); y++) {
          for (let x = Math.max(0, Math.floor(l.x)); x < Math.min(hidden.width, l.x + l.w); x++) {
            const i = (y * hidden.width + x) * 4;
            if (Math.abs(white.data[i] - black.data[i]) < 32) continue;
            glyphs++;
            const key = (hidden.data[i] << 16) | (hidden.data[i + 1] << 8) | hidden.data[i + 2];
            behind.set(key, (behind.get(key) ?? 0) + 1);
          }
        }
        const colours = [...behind].filter(([, n]) => n >= glyphs / 10).map(([key]) => key);
        if (colours.length === 0) return null;
        return Math.min(
          ...colours.map((key) => {
            const back = luminance(key >> 16, (key >> 8) & 255, key & 255);
            return (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05);
          }),
        );
      });
    },
    { labels, shots },
  );
}

test("F2: every diagram text reaches 4.5:1 on what is painted behind it, in every palette and mode", async ({ page, context }) => {
  test.setTimeout(600_000);
  // Tall enough for the whole file: nothing scrolls, so one screenshot shows every diagram.
  await page.setViewportSize({ width: 1600, height: 12_000 });
  await ensureGitSession(page);
  await page.goto(fileViewUrl(FILE));
  const lab = await context.newPage();

  const low: string[] = [];
  for (const palette of PALETTES) {
    for (const mode of ["dark", "light"] as const) {
      const where = `${palette} ${mode}`;
      await setThemeMode(page, mode, palette);
      await expect(page.locator(".mermaid-diagram-inner svg")).toHaveCount(DIAGRAMS.length, { timeout: 60_000 });
      await page.addStyleTag({ content: NATURAL });
      await addControl(page);
      const labels = await readLabels(page);
      // A label that is not drawn at all would otherwise be skipped, not reported.
      const texts = new Set(labels.map((l) => l.text));
      expect(EXPECTED.filter((t) => !texts.has(t)), `${where}: labels that are missing`).toEqual([]);
      const bottom = Math.max(...labels.map((l) => l.y + l.h));
      expect(bottom, `${where}: labels inside the screenshot`).toBeLessThan(12_000);
      const all = ".mermaid-diagram-inner :is(text, tspan)";
      const shots = [
        await shot(page, `${all} { fill: #000 !important; }`),
        await shot(page, `${all} { fill: #fff !important; }`),
        await shot(page, `${all} { visibility: hidden !important; }`),
      ];
      const contrast = await measure(lab, labels, shots);
      labels.forEach((l, i) => {
        const c = contrast[i];
        const label = `${where}, ${l.diagram}: "${l.text}" ${c === null ? "has no glyph pixels" : c.toFixed(2)}`;
        if (l.diagram === CONTROL) expect(c, label).toBeLessThan(4.5);
        else if (c === null || c < 4.5) low.push(label);
      });
    }
  }
  expect(low, low.join("\n")).toEqual([]);
});
