/**
 * Blocking drift gates of the tutorial (design D9; welcome-capture-builder "Drift detection"), run in `npm test`:
 *
 *  - figure ids ↔ shot manifest / specimen registry, in BOTH directions (a chapter figure the manifest lacks, and a
 *    manifest entry or registered specimen no chapter uses, both fail: an unused shot costs a capture and package bytes);
 *  - every `data-tour` anchor a manifest selector names is a declared anchor (existence in client source is
 *    `tour-anchors.test.ts`);
 *  - no tutorial / specimen source imports `monaco-editor`, `mermaid` or `xterm` / `@xterm/*` (the build also stubs and
 *    records transitive hits: `scripts/__tests__/specimen-bundle.test.ts`);
 *  - the size budgets: `scripts/__tests__/bundle-budget.test.ts`; i18n key parity: `i18n-parity.test.ts`.
 *
 * @structural-pin the drift gates scan chapter / specimen source text (figure ids, `data-tour` anchors, forbidden heavy imports); the contract is on the source, not on runtime behaviour
 *
 * See change: add-welcome-tutorial (task 5.6).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SHOT_IDS, SHOTS } from "../../capture/shots.manifest";
import { fallbackToShot, SPECIMENS } from "../specimens";
import { TOUR_ANCHORS } from "../tour-anchors";

const here = path.dirname(fileURLToPath(import.meta.url));
const welcomeSrc = path.resolve(here, "..");
const packages = path.resolve(here, "..", "..", "..");

function walk(dir: string, accept: (file: string) => boolean): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name === "dist") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, accept));
    else if (accept(full)) out.push(full);
  }
  return out;
}

const chapterDir = path.join(welcomeSrc, "chapters");
const chapterSource = walk(chapterDir, (f) => f.endsWith(".tsx") && !f.endsWith("kit.tsx"))
  .map((f) => readFileSync(f, "utf8"))
  .join("\n");

describe("figure ids ↔ manifest / registry", () => {
  it("every shot the manifest declares is rendered by a chapter (or is a specimen's fallback shot)", () => {
    const rendered = new Set([...chapterSource.matchAll(/<Shot\s+id="([^"]+)"/g)].map((m) => m[1] as string));
    for (const f of fallbackToShot) rendered.add(f.shot);
    expect(SHOT_IDS.filter((id) => !rendered.has(id))).toEqual([]);
  });

  it("every registered specimen is used by a chapter (literal id) or falls back to a shot", () => {
    const fallbackIds = new Set(fallbackToShot.map((f) => f.id));
    const unused = Object.keys(SPECIMENS).filter((id) => !fallbackIds.has(id) && !chapterSource.includes(`"${id}"`));
    expect(unused).toEqual([]);
  });

  it("scans chapters at all (guards the scan)", () => {
    expect(chapterSource.length).toBeGreaterThan(10_000);
    expect(SHOT_IDS.length).toBeGreaterThanOrEqual(12);
  });
});

describe("manifest ↔ anchors", () => {
  const selectors = SHOTS.flatMap((s) => [
    ...s.setup.flatMap((step) => ("click" in step ? [step.click] : "fill" in step ? [step.fill.selector] : [])),
    ...s.mask,
  ]);
  const named = [...selectors.join("\n").matchAll(/data-tour="([^"]+)"/g)].map((m) => m[1] as string);

  it("every data-tour id named by a setup step or mask selector is a declared anchor", () => {
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((id) => !(TOUR_ANCHORS as readonly string[]).includes(id))).toEqual([]);
  });

  it("anchor + crop of every entry are declared anchors", () => {
    for (const s of SHOTS) {
      expect(TOUR_ANCHORS, `${s.id}.anchor`).toContain(s.anchor);
      if (s.crop) expect(TOUR_ANCHORS, `${s.id}.crop`).toContain(s.crop);
    }
  });

  it("selectors outside data-tour are not CSS-by-class guesses (setup/mask use anchors, text=, or attribute selectors)", () => {
    for (const sel of selectors) expect(sel, sel).not.toMatch(/(^|[\s>])\.[a-z]/i);
  });
});

describe("forbidden imports in the tutorial + specimen module graph (source level)", () => {
  const FORBIDDEN = /from\s+["'](monaco-editor|@monaco-editor\/[^"']+|monaco-editor\/[^"']+|mermaid|xterm|xterm\/[^"']+|@xterm\/[^"']+)["']|import\(\s*["'](monaco-editor|mermaid|xterm|@xterm\/[^"']+)["']\s*\)/;
  const roots = [
    welcomeSrc,
    path.join(packages, "client", "src", "specimens"),
    ...readdirSync(packages)
      .map((p) => path.join(packages, p, "src"))
      .filter((d) => {
        try {
          return statSync(path.join(d, "specimens.tsx")).isFile();
        } catch {
          return false;
        }
      }),
  ];
  const files = roots.flatMap((r) => walk(r, (f) => /\.(tsx?|mjs)$/.test(f) && !/\.test\.tsx?$/.test(f)));

  it("finds the module roots (guards the scan)", () => {
    expect(files.length).toBeGreaterThan(40);
    expect(files.some((f) => f.endsWith(path.join("kb-plugin", "src", "specimens.tsx")))).toBe(true);
  });

  it("none of them imports monaco-editor, mermaid or xterm", () => {
    const hits = files.filter((f) => FORBIDDEN.test(readFileSync(f, "utf8"))).map((f) => path.relative(packages, f));
    expect(hits).toEqual([]);
  });

  it("the pattern does catch each forbidden package (negative control)", () => {
    for (const spec of ["monaco-editor", "monaco-editor/esm/vs/editor/editor.api", "@monaco-editor/react", "mermaid", "xterm", "@xterm/xterm", "@xterm/addon-fit"]) {
      expect(FORBIDDEN.test(`import x from "${spec}";`), spec).toBe(true);
    }
    expect(FORBIDDEN.test('import("mermaid")')).toBe(true);
    expect(FORBIDDEN.test('import x from "mermaid-lookalike";')).toBe(false);
  });
});
