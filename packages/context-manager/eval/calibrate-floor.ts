#!/usr/bin/env tsx
// Calibrate the per-project abstention floor of `context_search` (K9) against kb's golden sets and the committed
// negative sets. REPORT by default; `--write` stores `retrieval.floor.docs = { value, norm, chunks }` (chunks = the calibration chunk count) in the project's
// `context_manager.json` only when the ship rule (judged on the verify halves) passes.
//
//   tsx packages/context-manager/eval/calibrate-floor.ts [--write] [--db <index.db>] [--repo <dir>]
//                                                         [--config <context_manager.json>] [--measurements <md>]
//
// Report mode appends/replaces the "Abstention floor calibration" section of the measurements file (default: this
// change's `measurements.md`) and writes no config. `--write` writes only the config (a failing rule writes nothing
// and prints why). The search runs on the cached fixture index of `packages/kb/eval/run-fixtures.ts`
// (`<tmpdir>/kb-eval-fixture-index/index.db`, root id `repo`), opened read-only-style (no migration).
//
// Data: golden.markdown-intent.json + golden.source-intent.json (packages/kb/eval) and
// eval/negatives.in-domain.json (items `{q, term}`: `term` is the key term) + eval/negatives.off-domain.json
// (items `{q}`), each a bare array or `{ items: [...] }`. Every set is split into select/verify halves by a hash
// of the query text. All logic below is pure over `CalibrationDeps` / `CalibrationIo`, so the unit tests run it on
// tiny synthetic fixtures with no index and no disk.
// See change: context-manager-kernel (tasks 10.2–10.4).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DEFAULTS, type KbStore, type ResolvedSource, SqliteFtsStore, searchOptsFromConfig } from "@blackbelt-technology/pi-dashboard-kb";
import { abstains, type Floor, type FloorNorm, relevanceOf } from "../src/floor.js";

// --- the ship rule's numbers (spec: "The ship rule is judged on the verify halves") ---
export const MAX_SELECT_LOST = 2;
export const MAX_VERIFY_LOST = 3;
export const MIN_IN_DOMAIN_ABSTENTION = 0.5;
export const MAX_SOURCE_DELTA = 0.02;
const RECALL_K = 10;
const SECTION_HEADING = "## Abstention floor calibration (task 10.6, `eval/calibrate-floor.ts`)";

export type Half = "select" | "verify";
export type GoldenSetName = "markdown-intent" | "source-intent";
export const GOLDEN_SETS: readonly GoldenSetName[] = ["markdown-intent", "source-intent"];
const NORMS: readonly FloorNorm[] = ["raw", "per-term"];

export interface GoldenItem {
  q: string;
  expect: string;
}
/** A negative query; in-domain items carry the key term the validator looks up in the index. */
export interface NegativeItem {
  q: string;
  term?: string;
}
export interface SearchHit {
  path: string;
  /** kb's score (lower = more relevant), proximity bonus included. */
  score: number;
}
/** One golden query's measurement: its first hit's score (null: no hit at all) and the rank of its expected path in the top 10 (0: absent). */
export interface GoldenProbe {
  set: GoldenSetName;
  q: string;
  half: Half;
  score: number | null;
  rank: number;
}
export interface NegativeProbe {
  q: string;
  half: Half;
  score: number | null;
}

/** Everything the calibration reads: injectable, so the unit tests need no index. */
export interface CalibrationDeps {
  golden: Record<GoldenSetName, GoldenItem[]>;
  negatives: { inDomain: NegativeItem[]; offDomain: NegativeItem[] };
  /** The docs scope's top-10 for a query. */
  search(query: string): SearchHit[];
  /** True when the term has a match in the docs index (eval files excluded). */
  termInIndex(term: string): boolean;
  chunks: number;
  /** Golden items whose expected path is outside the indexed roots are skipped (default: all reachable). */
  isReachable?(expect: string): boolean;
}
export interface CalibrationIo {
  read(path: string): string | undefined;
  write(path: string, text: string): void;
  log(line: string): void;
}
export interface RunOptions {
  write: boolean;
  configPath: string;
  measurementsPath: string;
}

/** Select or verify half, by the parity of a hash of the query text (stable across runs and machines). */
export function halfOf(q: string): Half {
  return (createHash("sha256").update(q).digest()[0] & 1) === 0 ? "select" : "verify";
}

// --- negatives validation (an in-domain item must have no match in the docs index) ---

/** The eval files, excluded from the validation lookup so an item cannot match itself (root id `repo`). */
export const EVAL_EXCLUDES: { root: string; pathPrefix: string }[] = [{ root: "repo", pathPrefix: "packages/context-manager/eval/negatives." }];

/** True when a docs-index chunk outside `excludes` matches `term`. */
export function termInIndex(store: Pick<KbStore, "search">, term: string, excludes: { root: string; pathPrefix: string }[]): boolean {
  return store.search(term, { limit: 1, ...(excludes.length ? { excludePaths: excludes } : {}) }).length > 0;
}

export interface Validated {
  kept: NegativeItem[];
  rejected: { item: NegativeItem; reason: string }[];
}
/** Keep the in-domain items whose key term has no match in the index; reject the rest with the reason. */
export function validateInDomain(items: NegativeItem[], inIndex: (term: string) => boolean): Validated {
  const out: Validated = { kept: [], rejected: [] };
  for (const item of items) {
    const term = item.term?.trim();
    if (!term) out.rejected.push({ item, reason: "no key term to validate" });
    else if (inIndex(term)) out.rejected.push({ item, reason: `key term "${term}" matches an indexed doc` });
    else out.kept.push(item);
  }
  return out;
}

// --- probing ---

const rankOf = (hits: SearchHit[], expect: string): number => {
  const i = hits.findIndex((h) => h.path.includes(expect));
  return i < 0 ? 0 : i + 1;
};

export function probeGolden(set: GoldenSetName, items: GoldenItem[], search: (q: string) => SearchHit[], isReachable: (expect: string) => boolean = () => true): GoldenProbe[] {
  return items
    .filter((g) => isReachable(g.expect))
    .map((g) => {
      const hits = search(g.q).slice(0, RECALL_K);
      return { set, q: g.q, half: halfOf(g.q), score: hits[0]?.score ?? null, rank: rankOf(hits, g.expect) };
    });
}

export const probeNegatives = (items: NegativeItem[], search: (q: string) => SearchHit[]): NegativeProbe[] =>
  items.map((n) => ({ q: n.q, half: halfOf(n.q), score: search(n.q)[0]?.score ?? null }));

// --- selection ---

/** A probe's top hit falls below the floor. No hit at all counts as abstained for a negative (nothing is answered). */
const abstainedNegative = (p: NegativeProbe, f: Floor): boolean => p.score === null || abstains(p.score, p.q, f);
/** A golden query that had its hit in the top 10 loses it when its set abstains. */
const lostHit = (p: GoldenProbe, f: Floor): boolean => p.rank > 0 && p.score !== null && abstains(p.score, p.q, f);

const floorDown = (v: number): number => Math.floor(v * 1e4) / 1e4; // never above the measured value: no extra abstention at the boundary

function candidateFor(golden: Record<GoldenSetName, GoldenProbe[]>, norm: FloorNorm): Floor {
  const perSet = GOLDEN_SETS.map((set) => {
    const rels = golden[set]
      .filter((p) => p.half === "select" && p.rank > 0 && p.score !== null)
      .map((p) => relevanceOf(p.score as number, p.q, norm))
      .sort((a, b) => a - b);
    return rels[MAX_SELECT_LOST] ?? Number.POSITIVE_INFINITY; // the (MAX+1)-th weakest: a floor at it loses at most MAX hits
  });
  const f = Math.min(...perSet);
  return { value: Number.isFinite(f) && f > 0 ? floorDown(f) : 0, norm };
}

const rate = (probes: NegativeProbe[], f: Floor): number => {
  const sel = probes.filter((p) => p.half === "select");
  return sel.length ? sel.filter((p) => abstainedNegative(p, f)).length / sel.length : 0;
};

/**
 * On the select halves: per norm the highest floor losing at most 2 Recall@10 hits per golden set; the norm that
 * separates better (more in-domain, then more off-domain negatives abstained at its floor; `raw` on a tie) wins.
 * Floor 0 when a golden set has too few hits to bound a floor.
 */
export function chooseCandidate(golden: Record<GoldenSetName, GoldenProbe[]>, inDomain: NegativeProbe[], offDomain: NegativeProbe[]): Floor {
  const scored = NORMS.map((norm) => {
    const f = candidateFor(golden, norm);
    return { f, sep: [rate(inDomain, f), rate(offDomain, f)] };
  });
  let best = scored[0];
  for (const c of scored.slice(1)) if (c.sep[0] > best.sep[0] || (c.sep[0] === best.sep[0] && c.sep[1] > best.sep[1])) best = c;
  return best.f;
}

// --- verification (the ship rule) ---

export interface GoldenCount {
  lost: number;
  withHit: number;
  n: number;
}
export interface Delta {
  base: number;
  floored: number;
  delta: number;
  n: number;
}
export interface Abstention {
  abstained: number;
  n: number;
  rate: number;
}
export interface Report {
  floor: Floor;
  chunks: number;
  coldFirstSearchMs: number;
  select: Record<GoldenSetName, GoldenCount>;
  verify: Record<GoldenSetName, GoldenCount>;
  sourceP1: Delta;
  sourceMrr: Delta;
  verifyAbstention: { inDomain: Abstention; offDomain: Abstention };
  selectAbstention: { inDomain: Abstention; offDomain: Abstention };
  negatives: { inDomainKept: number; inDomainRejected: number; offDomain: number };
  ship: { pass: boolean; reasons: string[] };
}

const countGolden = (probes: GoldenProbe[], half: Half, f: Floor): GoldenCount => {
  const h = probes.filter((p) => p.half === half);
  return { lost: h.filter((p) => lostHit(p, f)).length, withHit: h.filter((p) => p.rank > 0).length, n: h.length };
};
const countAbstention = (probes: NegativeProbe[], half: Half, f: Floor): Abstention => {
  const h = probes.filter((p) => p.half === half);
  const abstained = h.filter((p) => abstainedNegative(p, f)).length;
  return { abstained, n: h.length, rate: h.length ? abstained / h.length : 0 };
};

/** P@1 and MRR of a probe list under a floor: an abstaining query scores 0. */
function rankMetrics(probes: GoldenProbe[], f: Floor): { p1: number; mrr: number } {
  const n = probes.length || 1;
  let p1 = 0;
  let mrr = 0;
  for (const p of probes) {
    if (p.rank === 0 || lostHit(p, f)) continue;
    if (p.rank === 1) p1++;
    mrr += 1 / p.rank;
  }
  return { p1: p1 / n, mrr: mrr / n };
}

const NO_FLOOR_VALUE: Floor = { value: 0, norm: "raw" };
const pct = (x: number): string => `${Math.round(x * 100)}%`;

export function buildReport(golden: Record<GoldenSetName, GoldenProbe[]>, inDomain: NegativeProbe[], offDomain: NegativeProbe[], floor: Floor, meta: { chunks: number; coldFirstSearchMs: number; inDomainRejected: number }): Report {
  const verify = Object.fromEntries(GOLDEN_SETS.map((s) => [s, countGolden(golden[s], "verify", floor)])) as Record<GoldenSetName, GoldenCount>;
  const select = Object.fromEntries(GOLDEN_SETS.map((s) => [s, countGolden(golden[s], "select", floor)])) as Record<GoldenSetName, GoldenCount>;
  const src = golden["source-intent"].filter((p) => p.half === "verify");
  const base = rankMetrics(src, NO_FLOOR_VALUE);
  const cut = rankMetrics(src, floor);
  const delta = (b: number, c: number): Delta => ({ base: b, floored: c, delta: c - b, n: src.length });
  const verifyAbstention = { inDomain: countAbstention(inDomain, "verify", floor), offDomain: countAbstention(offDomain, "verify", floor) };
  const selectAbstention = { inDomain: countAbstention(inDomain, "select", floor), offDomain: countAbstention(offDomain, "select", floor) };
  const sourceP1 = delta(base.p1, cut.p1);
  const sourceMrr = delta(base.mrr, cut.mrr);

  const reasons: string[] = [];
  if (!(floor.value > 0)) reasons.push("no candidate floor: a golden set has too few queries with a Recall@10 hit on the select half");
  const ia = verifyAbstention.inDomain;
  if (ia.n === 0) reasons.push("no in-domain negatives on the verify half");
  else if (ia.rate < MIN_IN_DOMAIN_ABSTENTION) reasons.push(`in-domain abstention ${pct(ia.rate)} (${ia.abstained} of ${ia.n}) < ${pct(MIN_IN_DOMAIN_ABSTENTION)}`);
  for (const s of GOLDEN_SETS) if (verify[s].lost > MAX_VERIFY_LOST) reasons.push(`${s}: ${verify[s].lost} queries lose their Recall@10 hit (> ${MAX_VERIFY_LOST})`);
  if (src.length === 0) reasons.push("no source-intent queries on the verify half");
  for (const [name, d] of [["P@1", sourceP1], ["MRR", sourceMrr]] as const) {
    if (Math.abs(d.delta) > MAX_SOURCE_DELTA + 1e-9) reasons.push(`source-intent ${name} delta ${d.delta.toFixed(3)} outside ±${MAX_SOURCE_DELTA}`);
  }
  return {
    floor,
    chunks: meta.chunks,
    coldFirstSearchMs: meta.coldFirstSearchMs,
    select,
    verify,
    sourceP1,
    sourceMrr,
    verifyAbstention,
    selectAbstention,
    negatives: { inDomainKept: inDomain.length, inDomainRejected: meta.inDomainRejected, offDomain: offDomain.length },
    ship: { pass: reasons.length === 0, reasons },
  };
}

// --- the measurements section ---

const ab = (a: Abstention): string => `${a.abstained} of ${a.n} = ${pct(a.rate)} (n=${a.n})`;
const dl = (d: Delta): string => `${d.delta.toFixed(3)} (${d.base.toFixed(3)} → ${d.floored.toFixed(3)}, n=${d.n})`;

export function renderSection(r: Report): string {
  const golden = (c: Record<GoldenSetName, GoldenCount>): string[] => GOLDEN_SETS.map((s) => `  - ${s}: lost ${c[s].lost} of ${c[s].withHit} queries with a Recall@10 hit (${c === r.verify ? "verify" : "select"} n=${c[s].n})`);
  return [
    SECTION_HEADING,
    "",
    "Report mode: no `context_manager.json` is written. Every set is split into select and verify halves by the parity of a hash of the query text; the candidate is chosen on the select halves and judged on the verify halves.",
    "",
    `- Candidate floor: ${r.floor.value} (norm \`${r.floor.norm}\`)`,
    `- Ship rule: ${r.ship.pass ? "PASS" : `FAIL — ${r.ship.reasons.join("; ")}`}`,
    "- Verify-half golden queries losing their Recall@10 hit (rule: at most 3 per set):",
    ...golden(r.verify),
    `- source-intent P@1 delta: ${dl(r.sourceP1)} (rule: within ±0.02)`,
    `- source-intent MRR delta: ${dl(r.sourceMrr)} (rule: within ±0.02)`,
    `- In-domain negatives abstained (verify): ${ab(r.verifyAbstention.inDomain)} (rule: at least 50%)`,
    `- Off-domain negatives abstained (verify): ${ab(r.verifyAbstention.offDomain)}`,
    "- Select half (candidate chosen here; rule: at most 2 lost per set):",
    ...golden(r.select),
    `  - in-domain negatives abstained: ${ab(r.selectAbstention.inDomain)}`,
    `  - off-domain negatives abstained: ${ab(r.selectAbstention.offDomain)}`,
    `- In-domain negatives after validation: ${r.negatives.inDomainKept} kept, ${r.negatives.inDomainRejected} rejected (key term matched an indexed doc or was missing); off-domain: ${r.negatives.offDomain}`,
    `- Index chunks: ${r.chunks}`,
    `- Cold first search: ${r.coldFirstSearchMs.toFixed(1)} ms (first query of the run, in-process store)`,
    "",
  ].join("\n");
}

/** Replace the calibration section (its heading up to the next `## ` heading) of `doc`, or append it. Everything else is untouched. */
export function upsertSection(doc: string, section: string): string {
  const lines = doc.split("\n");
  const at = lines.indexOf(section.split("\n", 1)[0]);
  if (at < 0) return `${doc.replace(/\n*$/, "\n")}\n${section}`;
  let end = at + 1;
  while (end < lines.length && !lines[end].startsWith("## ")) end++;
  const before = lines.slice(0, at).join("\n");
  const after = lines.slice(end).join("\n");
  return `${before ? `${before}\n` : ""}${section}${after ? `\n${after}` : ""}`;
}

// --- the run ---

export interface RunResult {
  report: Report;
  exitCode: number;
}

/** Store `retrieval.floor.docs` with its calibration chunk count (`/context status`'s drift baseline), preserving every other key; undefined when the existing config cannot be read. */
function withFloor(existing: string | undefined, floor: Floor, chunks: number): string | undefined {
  let root: Record<string, unknown> = {};
  if (existing !== undefined) {
    try {
      const parsed: unknown = JSON.parse(existing);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
      root = parsed as Record<string, unknown>;
    } catch {
      return undefined;
    }
  }
  const retrieval = (root.retrieval !== null && typeof root.retrieval === "object" ? root.retrieval : {}) as Record<string, unknown>;
  const floors = (retrieval.floor !== null && typeof retrieval.floor === "object" ? retrieval.floor : {}) as Record<string, unknown>;
  return `${JSON.stringify({ ...root, retrieval: { ...retrieval, floor: { ...floors, docs: { value: floor.value, norm: floor.norm, chunks } } } }, null, 2)}\n`;
}

export function runCalibration(deps: CalibrationDeps, opts: RunOptions, io: CalibrationIo): RunResult {
  let coldFirstSearchMs = -1;
  const search = (q: string): SearchHit[] => {
    if (coldFirstSearchMs >= 0) return deps.search(q);
    const t = performance.now();
    const hits = deps.search(q);
    coldFirstSearchMs = performance.now() - t;
    return hits;
  };

  const validated = validateInDomain(deps.negatives.inDomain, deps.termInIndex);
  for (const r of validated.rejected) io.log(`rejected in-domain negative "${r.item.q}": ${r.reason}`);

  const golden = Object.fromEntries(GOLDEN_SETS.map((s) => [s, probeGolden(s, deps.golden[s], search, deps.isReachable)])) as Record<GoldenSetName, GoldenProbe[]>;
  const inDomain = probeNegatives(validated.kept, search);
  const offDomain = probeNegatives(deps.negatives.offDomain, search);
  const floor = chooseCandidate(golden, inDomain, offDomain);
  const report = buildReport(golden, inDomain, offDomain, floor, { chunks: deps.chunks, coldFirstSearchMs: Math.max(0, coldFirstSearchMs), inDomainRejected: validated.rejected.length });
  const section = renderSection(report);
  io.log(section);

  if (!opts.write) {
    io.write(opts.measurementsPath, upsertSection(io.read(opts.measurementsPath) ?? "# Measurements\n", section));
    io.log(`report mode: wrote ${opts.measurementsPath}; no config written`);
    return { report, exitCode: 0 };
  }
  if (!report.ship.pass) {
    io.log(`floor not written: the ship rule failed — ${report.ship.reasons.join("; ")}`);
    return { report, exitCode: 1 };
  }
  const next = withFloor(io.read(opts.configPath), report.floor, report.chunks);
  if (next === undefined) {
    io.log(`floor not written: ${opts.configPath} is malformed (not a JSON object); fix or remove it first`);
    return { report, exitCode: 1 };
  }
  io.write(opts.configPath, next);
  io.log(`wrote retrieval.floor.docs = ${JSON.stringify({ value: report.floor.value, norm: report.floor.norm, chunks: report.chunks })} to ${opts.configPath}`);
  return { report, exitCode: 0 };
}

// --- CLI wiring (real index, real files) ---

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..", "..");
const REPO_ROOT_ID = "repo";

/** A bare array or `{ items: [...] }` of objects with a string `q` (and a string `expect` when `needExpect`). */
function loadItems<T extends { q: string }>(file: string, needExpect: boolean): T[] {
  const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
  const items = Array.isArray(raw) ? raw : (raw as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) throw new Error(`${file}: expected a bare array or an object with an "items" array`);
  items.forEach((it, i) => {
    const o = it as { q?: unknown; expect?: unknown } | null;
    if (typeof o?.q !== "string" || (needExpect && typeof o.expect !== "string")) throw new Error(`${file}: item [${i}] needs a string "q"${needExpect ? ' and a string "expect"' : ""}`);
  });
  return items as T[];
}

const flag = (argv: string[], name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

export function main(argv: string[]): number {
  const repo = resolve(flag(argv, "--repo") ?? REPO);
  const db = resolve(flag(argv, "--db") ?? join(tmpdir(), "kb-eval-fixture-index", "index.db"));
  const opts: RunOptions = {
    write: argv.includes("--write"),
    configPath: resolve(flag(argv, "--config") ?? join(repo, ".pi", "dashboard", "context_manager.json")),
    measurementsPath: resolve(flag(argv, "--measurements") ?? join(repo, "openspec", "changes", "context-manager-kernel", "measurements.md")),
  };
  const negatives = { inDomain: join(HERE, "negatives.in-domain.json"), offDomain: join(HERE, "negatives.off-domain.json") };
  for (const f of Object.values(negatives)) if (!existsSync(f)) return fail(`missing ${f} (task 10.5 authors the negative sets)`);
  const store = SqliteFtsStore.openExisting(db);
  if (!store) return fail(`no index at ${db}: build it once with \`tsx packages/kb/eval/run-fixtures.ts\``);
  try {
    const sources: ResolvedSource[] = [{ id: REPO_ROOT_ID, dir: repo, priority: 0, identity: repo }];
    const searchOpts = { ...searchOptsFromConfig(DEFAULTS, { sources, overrides: { expandGraph: false, rerank: false } }), limit: RECALL_K };
    const top = new Set(readdirSync(repo));
    const deps: CalibrationDeps = {
      golden: {
        "markdown-intent": loadItems<GoldenItem>(join(repo, "packages", "kb", "eval", "golden.markdown-intent.json"), true),
        "source-intent": loadItems<GoldenItem>(join(repo, "packages", "kb", "eval", "golden.source-intent.json"), true),
      },
      negatives: { inDomain: loadItems<NegativeItem>(negatives.inDomain, false), offDomain: loadItems<NegativeItem>(negatives.offDomain, false) },
      search: (q) => store.search(q, searchOpts).map((h) => ({ path: h.path, score: h.score })),
      termInIndex: (term) => termInIndex(store, term, EVAL_EXCLUDES),
      chunks: store.counts().chunks,
      // an expected path outside the repo's top-level entries can never be indexed (kb's reachability rule b)
      isReachable: (expect) => !expect.includes("/") || top.has(expect.split("/")[0]),
    };
    const io: CalibrationIo = {
      read: (p) => (existsSync(p) ? readFileSync(p, "utf8") : undefined),
      write: (p, text) => {
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, text);
      },
      log: (line) => console.log(line),
    };
    return runCalibration(deps, opts, io).exitCode;
  } finally {
    store.close();
  }
}

function fail(message: string): number {
  console.error(`[calibrate-floor] ${message}`);
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
