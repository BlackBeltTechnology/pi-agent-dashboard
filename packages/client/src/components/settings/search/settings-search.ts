/**
 * Pure settings search: ranks pages and fields for the rail combobox. Every query word must match
 * (case-insensitive) a page title, group, row label, help text, section, config key or keyword.
 * Results are ranked (label matches first, then exact keys/keywords, help text last) and capped at 12.
 * The caller supplies the page list, so the same function serves Settings (built-in + add-on pages)
 * and Folder settings (the folder's five pages), and a page added at runtime is searchable at once.
 * See change: redesign-settings-ux-and-onboarding (design A3, tasks 9.1).
 */
import { SEARCH_ENTRIES, type SearchEntry } from "./settings-index-data.js";

export const SEARCH_RESULT_CAP = 12;
/** Page id of the Get started pseudo-page. */
export const SETUP_PAGE = "setup";

/** A page the search may open. `key` = page id, or `plugins/<id>` for an add-on page. */
export interface SearchPage {
  key: string;
  label: string;
  /** Group heading label (`Security & access`, `Add-on settings`, `Get started`). */
  group: string;
  path: string;
}

/** Where a picked field lives, for the jump (scroll + pulse + open Advanced). */
export interface FieldTarget {
  id: string;
  label: string;
  /** Inside the page's collapsed Advanced block. */
  advanced: boolean;
  /** Plugin entry: the field's `data-config-key`, compared exactly (never a selector). */
  configKey?: string;
}

export interface SearchHit {
  /** Stable DOM id suffix (`search-hit-<id>`). */
  id: string;
  kind: "page" | "field" | "setup";
  pageKey: string;
  path: string;
  label: string;
  /** Result group heading: `<group> › <page>` (or `Get started`). */
  heading: string;
  /** Secondary line pieces. */
  section?: string;
  why?: string;
  keyName?: string;
  /** A non-default / unsaved value is held in the draft. */
  changed?: boolean;
  field?: FieldTarget;
}

export interface SearchOptions {
  /** Config keys whose draft value differs from the saved one (the changed dot). */
  changedKeys?: ReadonlySet<string>;
  /** Setup step path builder; defaults to `/?setup=<step>`. */
  setupPath?: (stepId: string) => string;
}

const norm = (s: string) => s.toLowerCase();
const words = (q: string) => norm(q).split(/\s+/).filter(Boolean);
const keySegments = (key: string) => norm(key).split(/[.\s·()]+/).filter(Boolean);

/** Setup step id of a `setup-<step>` entry id. */
const setupStepOf = (entryId: string) => entryId.replace(/^setup-/, "");

interface Scored { hit: SearchHit; score: number }
interface TermScore { score: number; why?: string }

/** Score one query word against a field; null when nothing matches. Best field wins per word. */
function scoreTerm(e: SearchEntry, t: string, pageLabel: string, group: string): TermScore | null {
  const label = norm(e.label);
  let best = 0;
  if (label.includes(t)) best = label.startsWith(t) ? 30 : 20;
  if (e.key && keySegments(e.key).includes(t)) return { score: Math.max(best, 28) };
  if (best === 0 && e.kw.some((w) => norm(w) === t)) return { score: 25, why: `matches “${t}”` };
  if (best > 0) return { score: best };
  if (norm(e.hint).includes(t)) return { score: 6, why: e.hint };
  if (norm(e.section).includes(t)) return { score: 8 };
  if (norm(pageLabel).includes(t) || norm(group).includes(t)) return { score: 7 };
  if (e.key && norm(e.key).includes(t)) return { score: 12 };
  const k = e.kw.find((w) => norm(w).includes(t));
  return k ? { score: 5, why: `matches “${k}”` } : null;
}

function scoreEntry(e: SearchEntry, terms: string[], pageLabel: string, group: string): TermScore | null {
  let score = 0;
  let why: string | undefined;
  for (const t of terms) {
    const m = scoreTerm(e, t, pageLabel, group);
    if (!m) return null;
    score += m.score;
    why ??= m.why;
  }
  return { score, why };
}

function pageHits(terms: string[], pages: ReadonlyArray<SearchPage>): Scored[] {
  const out: Scored[] = [];
  for (const p of pages) {
    if (p.key === SETUP_PAGE) continue;
    if (!terms.every((t) => norm(p.label).includes(t) || norm(p.group).includes(t))) continue;
    out.push({
      hit: { id: `page-${p.key.replace(/\//g, "-")}`, kind: "page", pageKey: p.key, path: p.path, label: p.label, heading: `${p.group} › ${p.label}`, why: "page" },
      score: 40 + (norm(p.label).startsWith(terms[0]) ? 10 : 0),
    });
  }
  return out;
}

/** Jump target of an entry; a plugin entry without a `configKey` has none (its page just opens). */
function fieldTargetOf(e: SearchEntry): FieldTarget | undefined {
  if (e.id.startsWith("plugin-")) return e.configKey ? { id: e.id, label: e.label, advanced: false, configKey: e.configKey } : undefined;
  return { id: e.id, label: e.label, advanced: e.section === "Advanced" };
}

function fieldHit(e: SearchEntry, page: SearchPage, m: TermScore, opts: SearchOptions): SearchHit {
  const setup = e.page === SETUP_PAGE;
  return {
    id: e.id,
    kind: setup ? "setup" : "field",
    pageKey: e.page,
    path: setup ? (opts.setupPath ?? ((s) => `/?setup=${s}`))(setupStepOf(e.id)) : page.path,
    label: e.label,
    heading: setup ? page.group : `${page.group} › ${page.label}`,
    section: e.section === e.label ? undefined : e.section,
    why: m.why,
    keyName: e.key,
    changed: !!e.key && !!opts.changedKeys?.has(e.key),
    field: setup ? undefined : fieldTargetOf(e),
  };
}

/**
 * Search `pages` and the static field index. `pages` limits the result set: a field is findable only
 * if its page is in the list (this is how Folder settings stays inside the folder).
 */
export function searchSettings(
  query: string,
  pages: ReadonlyArray<SearchPage>,
  opts: SearchOptions = {},
  entries: ReadonlyArray<SearchEntry> = SEARCH_ENTRIES,
): SearchHit[] {
  const terms = words(query);
  if (!terms.length) return [];
  const byKey = new Map(pages.map((p) => [p.key, p]));
  const out = pageHits(terms, pages);
  for (const e of entries) {
    const page = byKey.get(e.page);
    const m = page && scoreEntry(e, terms, page.label, page.group);
    if (page && m) out.push({ hit: fieldHit(e, page, m, opts), score: m.score });
  }
  // Stable sort: ties keep registry / index order.
  return out
    .map((s, i) => ({ s, i }))
    .sort((a, b) => b.s.score - a.s.score || a.i - b.i)
    .slice(0, SEARCH_RESULT_CAP)
    .map(({ s }) => s.hit);
}
