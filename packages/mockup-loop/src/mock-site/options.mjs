// @ts-check
// Mock options file (`mockups/mock-site.config.ts`): a plain options object, never
// a build config. Build plugins come only from the app's own config, so nothing
// can be registered twice. Optional. See change: add-mock-site-exact-env (D9).

/**
 * @typedef {{ id: string, label: string, attrs?: Record<string, string|null>, system?: { dark: string, light: string } }} ThemeSpec
 * @typedef {{
 *   title?: string,
 *   themes?: ThemeSpec[],
 *   app?: string,
 *   aliases?: Record<string, string>,
 *   launcher?: string,
 *   config?: string,
 *   redact?: string[],
 *   budget?: LoadBudget,
 * }} MockSiteUserOptions
 * @typedef {{ requests: number, ms: number }} LoadBudget
 */

const KEYS = new Set(["title", "themes", "app", "aliases", "launcher", "config", "redact", "budget"]);
/** Load budget per measured document (`mock-check`). See change: mock-site-load-budget (D4). */
export const DEFAULT_BUDGET = Object.freeze({ requests: 700, ms: 3000 });
/** The budget a mock is checked against. @param {MockSiteUserOptions} o @returns {LoadBudget} */
export const budgetOf = (o) => o.budget ?? { ...DEFAULT_BUDGET };
/** @param {unknown} v */
const posInt = (v) => typeof v === "number" && Number.isInteger(v) && v > 0;
/** Keys that only make sense in a build config: refused with the "not a build config" message. */
const BUILD_KEYS = new Set(["plugins", "resolve", "server", "build", "css", "define", "optimizeDeps", "root", "publicDir", "esbuild"]);

/** @public Identity helper for typed options files (consumer `mockups/mock-site.config.ts`). @param {MockSiteUserOptions} o */
export const defineMockSite = (o) => o;

/**
 * Validate a loaded options object; throws naming the file and the offending key.
 * @param {unknown} o @param {string} file
 * @returns {MockSiteUserOptions}
 */
export function validateOptions(o, file) {
  if (o === undefined || o === null) return {};
  if (typeof o !== "object" || Array.isArray(o)) throw new Error(`mock options must be an object: ${file}`);
  for (const k of Object.keys(o)) {
    if (BUILD_KEYS.has(k)) throw new Error(`mock options are not a build config: ${file} sets "${k}"; build settings and plugins come from the app config (package.json "mockSite.config")`);
    if (!KEYS.has(k)) throw new Error(`unknown mock option "${k}" in ${file} (allowed: ${[...KEYS].join(", ")})`);
  }
  const r = /** @type {Record<string, unknown>} */ (o);
  for (const k of ["title", "app", "launcher", "config"]) if (r[k] !== undefined && typeof r[k] !== "string") throw new Error(`mock option "${k}" must be a string: ${file}`);
  if (r.aliases !== undefined && (typeof r.aliases !== "object" || Array.isArray(r.aliases) || Object.values(/** @type {object} */ (r.aliases)).some((v) => typeof v !== "string")))
    throw new Error(`mock option "aliases" must map strings to paths: ${file}`);
  if (r.themes !== undefined && !Array.isArray(r.themes)) throw new Error(`mock option "themes" must be an array: ${file}`);
  if (r.redact !== undefined && (!Array.isArray(r.redact) || r.redact.some((v) => typeof v !== "string"))) throw new Error(`mock option "redact" must be a string array: ${file}`);
  if (r.budget !== undefined) {
    const b = /** @type {Record<string, unknown>} */ (r.budget);
    if (!b || typeof b !== "object" || Array.isArray(b) || Object.keys(b).some((k) => k !== "requests" && k !== "ms") || !posInt(b.requests) || !posInt(b.ms))
      throw new Error(`mock option "budget" must be { requests, ms } with positive integers: ${file}`);
  }
  return /** @type {MockSiteUserOptions} */ (o);
}
