/** `search`: terms, ranking, filters and snippets on top of the ticket index (design A5). */
import type { DatabaseSync } from "node:sqlite";
import { type SearchWeightRule, searchWeight } from "../format/conditions.js";
import { CONFIG_FILE } from "../format/config-check.js";
import { compareKeys } from "../format/helpers.js";
import { LOCAL_KEY } from "../format/shapes.js";
import { invalid, usage } from "./errors.js";
import { type CompiledFilter, compileFilters, matches } from "./filters.js";
import { checkOptions, checkText } from "./guards.js";
import type { Operation } from "./operation.js";
import { REREAD_DELAY, readState, type TicketState, unreadable } from "./read.js";
import { loadRules, type Rules } from "./repo.js";
import { foldTitle, withIndex } from "./search-index.js";
import type { SearchHit, SearchOptions, SearchResult, TicketWarning } from "./types.js";

const DEFAULT_LIMIT = 10;
/** More words narrow nothing down, and FTS5 limits the depth of an expression. */
const MAX_TERMS = 64;
const TITLE_WEIGHT = 12;

const STOP_WORDS = new Set("a an and are as at be but by for from has have in into is it its of on or that the their then there these this to was were will with".split(" "));

/** The words of a query, each one literal text whatever characters it holds. */
function termsOf(query: string): string[] {
  const words = [...new Set(query.split(/\s+/u).filter((part) => /[\p{L}\p{N}]/u.test(part)))];
  const telling = words.filter((word) => !STOP_WORDS.has(word.toLowerCase()));
  return (telling.length > 0 ? telling : words).slice(0, MAX_TERMS);
}

const quoted = (term: string): string => `"${term.replaceAll('"', '""')}"`;

/** Refuse a config that cannot give states and weights their meaning (spec "Invalid tickets config stops a search"). */
function usableRules(op: Operation): Rules {
  const rules = loadRules(op);
  const errors = rules.diagnostics.filter((d) => d.severity === "error");
  const schema = errors.filter((d) => d.file === "tickets/.schema/config.json");
  if (schema.length > 0) throw invalid(schema, undefined, { cause: "config-schema-unusable" });
  const config = errors.filter((d) => d.file === CONFIG_FILE);
  if (config.length > 0) throw invalid(config, undefined, { cause: "config-invalid" });
  return rules;
}

export async function search(op: Operation, query: string, options: SearchOptions = {}): Promise<SearchResult> {
  checkOptions(options, ["filters", "limit"], "search");
  const { limit = DEFAULT_LIMIT } = options;
  if (!Number.isSafeInteger(limit) || limit < 1) throw usage(`\`limit\` must be a positive integer, not ${String(limit)}`);
  const text = checkText(query, "the query");
  const terms = termsOf(text);
  if (terms.length === 0) throw usage("the query holds no word; list tickets without a query with `list`");
  const rules = usableRules(op);
  const filters = compileFilters(op, rules, options.filters === undefined ? [] : options.filters);
  const aboutFilters = [...op.warnings];
  return withIndex(op, async (index) => {
    op.warnings.splice(0, op.warnings.length, ...aboutFilters);
    const notices: TicketWarning[] = index.stale
      ? [{ code: "index-stale", message: "the ticket index could not be brought up to date; recent changes may be missing" }]
      : [];
    const damaged = index.database.prepare("SELECT key, problem FROM ticket WHERE problem IS NOT NULL").all() as { key: string; problem: string }[];
    for (const { key, problem } of damaged.sort((a, b) => compareKeys(a.key, b.key))) op.warn(unreadable(key, problem));
    const page = new Page(op, rules, filters, limit);
    await rank(index.database, page, text.trim(), terms);
    const hits = page.hits.map(({ id, state }) => hitOf(index.database, id, state, terms));
    return { hits, notices, warnings: op.warnings };
  });
}

// ── ranking ──────────────────────────────────────────────────────────────────

interface Match {
  id: number;
  key: string;
  /** BM25 of SQLite: negative, lower is better. */
  score: number;
}

/** Fills the page group by group; in a group the search weight counts, between groups it does not. */
class Page {
  readonly hits: { id: number; state: TicketState }[] = [];
  private readonly seen = new Set<number>();
  private readonly op: Operation;
  private readonly rules: Rules;
  private readonly filters: readonly CompiledFilter[];
  private readonly limit: number;
  private readonly weights: readonly SearchWeightRule[];

  constructor(op: Operation, rules: Rules, filters: readonly CompiledFilter[], limit: number) {
    this.op = op;
    this.rules = rules;
    this.filters = filters;
    this.limit = limit;
    this.weights = (rules.config.search_weights ?? []) as readonly SearchWeightRule[];
  }

  get isFull(): boolean {
    return this.hits.length >= this.limit;
  }

  /** Add the matches of one group that pass the filters, best first. */
  async add(matchesOfGroup: readonly Match[]): Promise<void> {
    const passed: { match: Match; state: TicketState; score: number }[] = [];
    let count = 0;
    for (const match of matchesOfGroup) {
      if (this.seen.has(match.id)) continue;
      this.seen.add(match.id);
      if (++count % 200 === 0) await this.op.breathe();
      const state = await this.stateOf(match.key);
      if (!state.state || !matches(state.state, this.filters)) continue;
      passed.push({ match, state, score: match.score * searchWeight(state.state, this.weights) });
    }
    passed.sort((a, b) => a.score - b.score || compareKeys(b.match.key, a.match.key));
    for (const { match, state } of passed.slice(0, this.limit - this.hits.length)) this.hits.push({ id: match.id, state });
  }

  /** The ticket's state in its files now; the index holds none. */
  private async stateOf(key: string): Promise<TicketState> {
    const withComments = this.filters.some((f) => f.needsComments);
    const read = () => readState(this.op, this.rules, key, withComments);
    let state = read();
    if (state.problem !== undefined) {
      await this.op.seams.clock.sleep(REREAD_DELAY, this.op.abortSignal);
      this.op.checkpoint();
      state = read();
    }
    if (state.problem !== undefined) this.op.warn(unreadable(key, state.problem));
    return state;
  }
}

async function rank(database: DatabaseSync, page: Page, query: string, terms: readonly string[]): Promise<void> {
  const plain = (sql: string, value: string): Match[] => (database.prepare(sql).all(value) as Omit<Match, "score">[]).map((m) => ({ ...m, score: -1 }));
  const key = query.toUpperCase();
  if (LOCAL_KEY.test(key)) await page.add(plain("SELECT id, key FROM ticket WHERE key = ? AND problem IS NULL", key));
  if (page.isFull) return;
  await page.add(plain("SELECT id, key FROM ticket WHERE title = ? AND problem IS NULL", foldTitle(query)));

  const find = (table: "typed" | "stemmed", expression: string): Match[] =>
    database
      .prepare(`SELECT t.id, t.key, bm25(${table}, 1, ${TITLE_WEIGHT}, 1, 1) AS score FROM ${table} JOIN ticket t ON t.id = ${table}.rowid WHERE ${table} MATCH ?`)
      .all(expression) as unknown as Match[];
  const words = terms.map(quoted);
  const starts = words.map((word) => `${word} *`);
  const groups: (() => Match[])[] = [
    () => find("typed", words.join(" AND ")),
    () => find("stemmed", words.join(" AND ")),
    () => find("typed", starts.join(" AND ")),
    // One word in another form and another one cut short: neither table alone finds all of them.
    () => (terms.length > 1 ? everyWord(find, words, starts) : []),
    () => find("typed", words.join(" OR ")),
    () => find("stemmed", words.join(" OR ")),
    () => find("typed", starts.join(" OR ")),
  ];
  for (const group of groups) {
    if (page.isFull) return;
    await page.add(group());
  }
}

function everyWord(find: (table: "typed" | "stemmed", expression: string) => Match[], words: readonly string[], starts: readonly string[]): Match[] {
  let common: Map<number, Match> | undefined;
  for (const [i, word] of words.entries()) {
    const found = new Map([...find("stemmed", word), ...find("typed", starts[i])].map((m) => [m.id, m]));
    const previous: Map<number, Match> | undefined = common;
    common = previous === undefined ? found : new Map([...found].flatMap(([id, m]) => {
      const other = previous.get(id);
      return other ? [[id, { ...m, score: m.score + other.score }] as const] : [];
    }));
  }
  return [...(common?.values() ?? [])];
}

// ── result text ──────────────────────────────────────────────────────────────

const SNIPPET_BEFORE = 60;
const SNIPPET_LENGTH = 200;

/** Lower case without accents, every UTF-16 unit still at its place. */
function foldInPlace(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const base = text[i].normalize("NFD")[0].toLowerCase();
    out += base.length === 1 ? base : text[i];
  }
  return out;
}

const isWordChar = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}]/u.test(c);

/** Where a word starts that is the term, begins with it, or shares its stem. */
function findTerm(text: string, term: string): number {
  // Without its last letters a term finds most of its other forms.
  for (const cut of [0, 1, 2, 3]) {
    const wanted = term.slice(0, term.length - cut);
    if (wanted.length < 3 && cut > 0) break;
    for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + 1)) if (!isWordChar(text[at - 1])) return at;
  }
  return -1;
}

function hitOf(database: DatabaseSync, id: number, { summary, key }: TicketState, terms: readonly string[]): SearchHit {
  const row = database.prepare("SELECT title, description, comments FROM stemmed WHERE rowid = ?").get(id) as Record<"title" | "description" | "comments", string>;
  const wanted = terms.map(foldInPlace);
  let best: { field: SearchHit["field"]; found: number; at: number } = { field: "title", found: 0, at: 0 };
  for (const field of ["title", "description", "comments"] as const) {
    const text = foldInPlace(row[field]);
    const places = wanted.map((term) => findTerm(text, term)).filter((at) => at >= 0);
    if (places.length > best.found) best = { field, found: places.length, at: Math.min(...places) };
  }
  return {
    key,
    title: summary?.title ?? "",
    status: summary?.status ?? "",
    statusCategory: summary?.statusCategory ?? "",
    assignee: summary?.assignee ?? "",
    rank: summary?.rank ?? null,
    field: best.field,
    snippet: snippetOf(row[best.field], best.at),
  };
}

function snippetOf(text: string, at: number): string {
  let from = Math.max(0, at - SNIPPET_BEFORE);
  // Start at a word.
  while (from > 0 && from < at && !/\s/.test(text[from - 1])) from++;
  const part = [...text.slice(from, from + SNIPPET_LENGTH)].join("").replace(/\s+/g, " ").trim();
  return `${from > 0 ? "…" : ""}${part}${from + SNIPPET_LENGTH < text.length ? "…" : ""}`;
}
