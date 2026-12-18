/**
 * Pure settings search: ranks pages and fields for the rail combobox. Every query word must match
 * (case-insensitive) a page title, group, row label, help text, section, config key or keyword.
 * Results are ranked (label matches first, then exact keys/keywords, help text last) and capped at 12.
 * Option labels, block titles and camelCase key words match too; a word of 5+ letters that matches
 * nothing exactly may match one edit away (label/section/block/key/keyword/option words only), ranked
 * after every exact hit. See change: settings-search-coverage (D5, D7).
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
/** Key words: split on separators AND camelCase boundaries (before lowercasing). See change: settings-search-coverage (D5). */
const keySegments = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[.\s·()_-]+/).filter(Boolean);

/** Setup step id of a `setup-<step>` entry id. */
const setupStepOf = (entryId: string) => entryId.replace(/^setup-/, "");

/** Shortest query word that may be fuzzy-matched (D7): "prot" ~ "port" is noise. */
const FUZZY_MIN = 5;

type ReasonKind = "option" | "keyword" | "fuzzy" | "hint";
interface Scored { hit: SearchHit; score: number; tier: number }
interface TermScore { score: number; why?: string; kind?: ReasonKind }
interface EntryScore { score: number; why?: string; fuzzy: boolean }

/** True when `a` and `b` are at most one edit apart (insert, delete, substitute, adjacent swap). */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true; // substitute
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); // swap
  }
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1); // delete / insert
}

/** `t` is one edit from `w` or from a prefix of `w` (lengths `t.length-1 .. t.length+1`). */
function fuzzyHits(t: string, w: string): boolean {
  for (let n = t.length - 1; n <= t.length + 1; n++) {
    if (n > w.length) break;
    if (withinOneEdit(t, w.slice(0, n))) return true;
  }
  return false;
}

/** Fuzzy-eligible words of an entry, memoised: label words weigh 4, every other eligible word 2. */
interface FuzzyWord { w: string; weight: number }
const fuzzyCache = new WeakMap<SearchEntry, FuzzyWord[]>();
const textWords = (s: string) => norm(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= FUZZY_MIN - 1);
function fuzzyWordsOf(e: SearchEntry): FuzzyWord[] {
  let out = fuzzyCache.get(e);
  if (out) return out;
  const seen = new Map<string, number>();
  const add = (ws: string[], weight: number) => { for (const w of ws) if ((seen.get(w) ?? 0) < weight) seen.set(w, weight); };
  add([e.label, ...(e.altLabels ?? [])].flatMap(textWords), 4);
  add([e.section, e.block ?? "", ...e.kw, ...(e.options ?? [])].flatMap(textWords), 2);
  if (e.key) add(keySegments(e.key).filter((w) => w.length >= FUZZY_MIN - 1), 2);
  out = [...seen].map(([w, weight]) => ({ w, weight }));
  fuzzyCache.set(e, out);
  return out;
}

/** Best one-edit match of a query word in the entry's eligible words; null when none (D7). */
function fuzzyTerm(e: SearchEntry, t: string): TermScore | null {
  if (t.length < FUZZY_MIN) return null;
  let best: FuzzyWord | undefined;
  for (const fw of fuzzyWordsOf(e)) if ((!best || fw.weight > best.weight) && fuzzyHits(t, fw.w)) best = fw;
  return best ? { score: best.weight, why: `similar to “${best.w}”`, kind: "fuzzy" } : null;
}

/** Score one query word against a field; null when nothing matches. Best field wins per word. */
function scoreTerm(e: SearchEntry, t: string, pageLabel: string, group: string): TermScore | null {
  let best = 0;
  for (const l of [e.label, ...(e.altLabels ?? [])]) {
    const label = norm(l);
    if (label.includes(t)) best = Math.max(best, label.startsWith(t) ? 30 : 20);
  }
  // A key word also in the label outranks a key-word-only match (camelCase split makes key words common).
  if (e.key && keySegments(e.key).includes(t)) return { score: Math.max(best, 28) + (best > 0 ? 2 : 0) };
  if (best === 0 && e.kw.some((w) => norm(w) === t)) return { score: 25, why: `matches “${t}”`, kind: "keyword" };
  if (best > 0) return { score: best };
  const opt = e.options?.find((o) => norm(o).includes(t));
  if (opt) return { score: 25, why: `matches “${opt}”`, kind: "option" };
  if (norm(e.hint).includes(t)) return { score: 6, why: e.hint, kind: "hint" };
  if (norm(e.section).includes(t)) return { score: 8 };
  if (e.block !== undefined && (norm(e.block).includes(t) || "advanced".includes(t))) return { score: 8 };
  if (norm(pageLabel).includes(t) || norm(group).includes(t)) return { score: 7 };
  if (e.key && norm(e.key).includes(t)) return { score: 12 };
  const k = e.kw.find((w) => norm(w).includes(t));
  return k ? { score: 5, why: `matches “${k}”`, kind: "keyword" } : fuzzyTerm(e, t);
}

/** Reason pick per entry (D5): option holding every word > option/keyword > fuzzy > help text. */
const REASON_RANK: Record<ReasonKind, number> = { option: 0, keyword: 0, fuzzy: 1, hint: 2 };
function pickReason(e: SearchEntry, terms: string[], ms: TermScore[]): string | undefined {
  if (ms.some((m) => m.kind === "option")) {
    const all = e.options?.find((o) => terms.every((t) => norm(o).includes(t)));
    if (all) return `matches “${all}”`;
  }
  let pick: TermScore | undefined;
  for (const m of ms) {
    if (!m.kind) continue;
    if (!pick?.kind || REASON_RANK[m.kind] < REASON_RANK[pick.kind] || (REASON_RANK[m.kind] === REASON_RANK[pick.kind] && m.score > pick.score)) pick = m;
  }
  return pick?.why;
}

function scoreEntry(e: SearchEntry, terms: string[], pageLabel: string, group: string): EntryScore | null {
  let score = 0;
  const ms: TermScore[] = [];
  for (const t of terms) {
    const m = scoreTerm(e, t, pageLabel, group);
    if (!m) return null;
    score += m.score;
    ms.push(m);
  }
  return { score, why: pickReason(e, terms, ms), fuzzy: ms.some((m) => m.kind === "fuzzy") };
}

function pageHits(terms: string[], pages: ReadonlyArray<SearchPage>): Scored[] {
  const out: Scored[] = [];
  for (const p of pages) {
    if (p.key === SETUP_PAGE) continue;
    if (!terms.every((t) => norm(p.label).includes(t) || norm(p.group).includes(t))) continue;
    out.push({
      hit: { id: `page-${p.key.replace(/\//g, "-")}`, kind: "page", pageKey: p.key, path: p.path, label: p.label, heading: `${p.group} › ${p.label}`, why: "page" },
      score: 40 + (norm(p.label).startsWith(terms[0]) ? 10 : 0),
      tier: 0,
    });
  }
  return out;
}

/** Jump target of an entry; a plugin entry without a `configKey` has none (its page just opens). */
function fieldTargetOf(e: SearchEntry): FieldTarget | undefined {
  if (e.id.startsWith("plugin-")) return e.configKey ? { id: e.id, label: e.label, advanced: false, configKey: e.configKey } : undefined;
  return { id: e.id, label: e.label, advanced: e.block !== undefined };
}

function fieldHit(e: SearchEntry, page: SearchPage, m: EntryScore, opts: SearchOptions): SearchHit {
  const setup = e.page === SETUP_PAGE;
  return {
    id: e.id,
    kind: setup ? "setup" : "field",
    pageKey: e.page,
    path: setup ? (opts.setupPath ?? ((s) => `/?setup=${s}`))(setupStepOf(e.id)) : page.path,
    label: e.label,
    heading: setup ? page.group : `${page.group} › ${page.label}`,
    section: (e.section || e.block) === e.label ? undefined : e.section || e.block,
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
    if (page && m) out.push({ hit: fieldHit(e, page, m, opts), score: m.score, tier: m.fuzzy ? 1 : 0 });
  }
  // Exact tier first, then score; stable: ties keep registry / index order. Cap after sorting (D7).
  return out
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.tier - b.s.tier || b.s.score - a.s.score || a.i - b.i)
    .slice(0, SEARCH_RESULT_CAP)
    .map(({ s }) => s.hit);
}
