// @vitest-environment node
/**
 * Bundle budgets (task 5.6), constants in `scripts/bundle-budget.mjs`:
 *  - per-chapter exclusive size (BLOCKING): each chapter measured as if it were its own chunk;
 *  - whole page per language: the design budget (~1.0 MB) is REPORT-ONLY (every language exceeds it today: printed
 *    as a warning with the numbers), plus a BLOCKING regression ceiling just above the current measurement.
 * Real `vite build` per language (en, hu, zh-CN), once.
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { analyzeBuild, chapterChunkSizes } from "../analyze-bundle.mjs";
import { CHAPTER_BUDGET_BYTES, ENFORCE_PAGE_BUDGET, evaluateChapters, evaluatePage, PAGE_BUDGET_BYTES, PAGE_CEILING_BYTES, pageBudgetLine } from "../bundle-budget.mjs";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const LANGS = ["en", "hu", "zh-CN"] as const;
const chapterNames = readdirSync(path.join(pkgRoot, "src", "chapters"))
  .filter((f) => f.endsWith(".tsx") && f !== "kit.tsx")
  .map((f) => f.replace(/\.tsx$/, ""));

type Analysis = Awaited<ReturnType<typeof analyzeBuild>>;
const analyses = {} as Record<(typeof LANGS)[number], Analysis>;

beforeAll(async () => {
  for (const lang of LANGS) analyses[lang] = await analyzeBuild({ lang });
}, 300_000);

describe("per-chapter chunk budget (blocking)", () => {
  const sizes = () =>
    chapterChunkSizes(analyses.en, {
      entry: (id: string) => id.endsWith("/welcome/src/main.tsx"),
      chapter: (id: string) => {
        const m = /\/welcome\/src\/chapters\/([a-z-]+)\.tsx$/.exec(id);
        return m && m[1] !== "kit" ? (m[1] as string) : null;
      },
    });

  it("measures every chapter module (guards the measurement itself)", () => {
    expect(Object.keys(sizes().chapters).sort()).toEqual([...chapterNames].sort());
    for (const c of Object.values(sizes().chapters)) expect(c.bytes).toBeGreaterThan(500);
  });

  it(`no chapter exceeds ${CHAPTER_BUDGET_BYTES} exclusive rendered bytes`, () => {
    const over = evaluateChapters(sizes().chapters).filter((c) => c.over);
    expect(over.map((c) => `${c.chapter}: ${c.bytes} B`)).toEqual([]);
  });

  it("most of the page is shared (react-dom, specimens): shared dwarfs any single chapter", () => {
    const s = sizes();
    expect(s.sharedBytes).toBeGreaterThan(Math.max(...Object.values(s.chapters).map((c) => c.bytes)) * 10);
  });
});

describe("page budget per language", () => {
  it("design budget is the documented ~1.0 MB and still report-only while languages exceed it", () => {
    expect(PAGE_BUDGET_BYTES).toBe(1024 * 1024);
    const overs = LANGS.filter((l) => !evaluatePage(l, analyses[l].htmlBytes).withinBudget);
    // When this list becomes empty, flip ENFORCE_PAGE_BUDGET to true (and delete the ceilings' slack).
    if (!ENFORCE_PAGE_BUDGET) expect(overs.length === 0 ? "all within budget: enforce it" : "report-only").toBe("report-only");
  });

  it.each(LANGS)("%s: reports the design budget; the regression ceiling blocks growth", (lang) => {
    const e = evaluatePage(lang, analyses[lang].htmlBytes);
    if (!e.withinBudget) console.warn(`[welcome-budget] ${pageBudgetLine(e)}`);
    if (ENFORCE_PAGE_BUDGET) expect(e.withinBudget, pageBudgetLine(e)).toBe(true);
    expect(e.withinCeiling, `${lang} page ${e.bytes} B grew past its ceiling ${PAGE_CEILING_BYTES[lang]} B`).toBe(true);
  });
});
