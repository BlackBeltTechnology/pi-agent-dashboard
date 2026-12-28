/**
 * Bundle budgets of the welcome tutorial, in ONE place (design D7/D9; welcome-capture-builder "Drift detection").
 *
 * The tutorial ships as a single-file page per language (a sandboxed frame with an opaque origin cannot fetch
 * chunks), so a "per-chapter chunk" does not exist on disk. Two budgets apply instead:
 *
 *  - `CHAPTER_BUDGET_BYTES` (BLOCKING): the modules reachable from a chapter and from nothing else, measured as if
 *    the chapter were its own chunk (`chapterChunkSizes` in `analyze-bundle.mjs`; rendered, pre-minify bytes).
 *  - the whole page per language: the DESIGN budget `PAGE_BUDGET_BYTES` (~1.0 MB) is REPORT-ONLY
 *    (`ENFORCE_PAGE_BUDGET = false`) because every language currently exceeds it (see
 *    `openspec/changes/add-welcome-tutorial/tasks.md`, open items); `PAGE_CEILING_BYTES` is the BLOCKING regression
 *    guard just above today's measurement, so the page cannot grow while the overrun is being closed. Lower the
 *    ceilings as the page shrinks; flip `ENFORCE_PAGE_BUDGET` once every language fits `PAGE_BUDGET_BYTES`.
 *    Never raise a number here to make a build pass.
 *
 * See change: add-welcome-tutorial (task 5.6).
 */

/** Binary megabyte, as the design's "~1.0 MB/language". */
const MB = 1024 * 1024;

/** Design budget for one language's page (html incl. inlined script + style). */
export const PAGE_BUDGET_BYTES = 1 * MB;

/** `false`: exceeding `PAGE_BUDGET_BYTES` is reported, not failed. */
export const ENFORCE_PAGE_BUDGET = false;

/**
 * Regression ceiling per language (decimal bytes, ≈ +4% over the measurement of 2026-12-28: en 1 211 125,
 * hu 1 560 011, zh-CN 1 512 500). Raised once by owner decision for react-dom 19.3 (+29 KB per page).
 * See change: bump-runtime-security-advisories.
 */
export const PAGE_CEILING_BYTES = { en: 1_260_000, hu: 1_622_000, "zh-CN": 1_573_000 };

/** Exclusive rendered bytes of one chapter (measured today: 2.8 KB – 13 KB). */
export const CHAPTER_BUDGET_BYTES = 20 * 1024;

/**
 * @param {string} lang
 * @param {number} htmlBytes
 * @returns {{ lang: string, bytes: number, budget: number, overBudgetBy: number, withinBudget: boolean, ceiling: number | undefined, withinCeiling: boolean }}
 */
export function evaluatePage(lang, htmlBytes) {
  const ceiling = PAGE_CEILING_BYTES[lang];
  return {
    lang,
    bytes: htmlBytes,
    budget: PAGE_BUDGET_BYTES,
    overBudgetBy: Math.max(0, htmlBytes - PAGE_BUDGET_BYTES),
    withinBudget: htmlBytes <= PAGE_BUDGET_BYTES,
    ceiling,
    withinCeiling: ceiling !== undefined && htmlBytes <= ceiling,
  };
}

/**
 * @param {Record<string, { bytes: number, modules: number }>} chapters
 * @returns {Array<{ chapter: string, bytes: number, over: boolean }>} largest first
 */
export function evaluateChapters(chapters) {
  return Object.entries(chapters)
    .map(([chapter, c]) => ({ chapter, bytes: c.bytes, over: c.bytes > CHAPTER_BUDGET_BYTES }))
    .sort((a, b) => b.bytes - a.bytes);
}

/** One human line per language for the report-only page budget. */
export function pageBudgetLine(e) {
  const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
  return e.withinBudget
    ? `welcome page ${e.lang}: ${kb(e.bytes)} within the ${kb(e.budget)} design budget`
    : `welcome page ${e.lang}: ${kb(e.bytes)} EXCEEDS the ${kb(e.budget)} design budget by ${kb(e.overBudgetBy)} (report-only; ceiling ${kb(e.ceiling ?? 0)})`;
}
