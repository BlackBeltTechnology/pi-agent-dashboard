/**
 * Pure logic of the screenshot capture builder (no browser, no filesystem unless injected): the
 * run plan (lang × mode × manifest entry, minus what cannot run), route / mock expansion, the
 * output layout, CLI option parsing and the drift summary. `run.ts` drives Chromium with it;
 * `src/__tests__/capture-core.test.ts` covers it.
 *
 * Design D8 (manifest + determinism) and the welcome-capture-builder spec ("Reproducible screenshot
 * builder"). Observability: `summarize` + `summaryLines` give the produced / skipped / failed drift report.
 *
 * See change: add-welcome-tutorial (task 5.5).
 */
import { WELCOME_LOCAL_PROOF_ENV } from "@blackbelt-technology/pi-dashboard-shared/welcome-shots.js";
import {
  CAPTURE_LANGS,
  CAPTURE_MODES,
  type CaptureLang,
  type CaptureMode,
  GLOBAL_MASKS,
  type MockEntry,
  SHIPPED_LANGS,
  SHOT_MANIFEST_VERSION,
  SHOTS,
  type ShotEntry,
} from "./shots.manifest";

/** Folder cwd the docs-site seed pins; the default `{project}` of a harness capture. */
export const DEFAULT_PROJECT = "/fixtures/sample-git";

/** `encodeFolderPath` of the client (`lib/util/folder-encoding.ts`): UTF-8 → base64url without padding. */
export function encodeFolderPath(cwd: string): string {
  return Buffer.from(cwd, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const PROJECT_TOKEN = "{project}";

/** Does the entry's route need the fixture project? */
export const routeNeedsProject = (route: string): boolean => route.includes(PROJECT_TOKEN);

/** Expand `{project}`; `null` when the route needs a project and none is given. */
export function expandRoute(route: string, project: string | undefined): string | null {
  if (!routeNeedsProject(route)) return route;
  return project ? route.split(PROJECT_TOKEN).join(encodeFolderPath(project)) : null;
}

const NOW_TOKEN = /^\$now(?:\+(\d+))?$/;

/** Deep-copy a mock body replacing `"$now"` / `"$now+<ms>"` strings with the frozen clock's epoch ms. */
export function resolveMockBody(value: unknown, nowMs: number): unknown {
  if (typeof value === "string") {
    const m = NOW_TOKEN.exec(value);
    return m ? nowMs + Number(m[1] ?? 0) : value;
  }
  if (Array.isArray(value)) return value.map((v) => resolveMockBody(v, nowMs));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveMockBody(v, nowMs)]));
  }
  return value;
}

export const resolveMocks = (mocks: readonly MockEntry[], nowMs: number): MockEntry[] =>
  mocks.map((m) => ({ url: m.url, json: resolveMockBody(m.json, nowMs) }));

/** Every selector blanked in a capture: the global list plus the entry's own, deduplicated, global first. */
export const maskSelectors = (entry: Pick<ShotEntry, "mask">): string[] => [...new Set([...GLOBAL_MASKS, ...entry.mask])];

/** Path of a shot under the output root: `{lang}/{light|dark}/{id}.webp` (POSIX separators). */
export const shotRelPath = (lang: string, mode: CaptureMode, id: string): string => `${lang}/${mode}/${id}.webp`;

type SkipReason = "requires-plugin" | "needs-fixture-project";

export interface ShotJob {
  entry: ShotEntry;
  lang: CaptureLang;
  mode: CaptureMode;
  /** Route with `{project}` expanded. */
  route: string;
  /** Output path relative to the output root. */
  file: string;
}

export interface SkippedShot {
  id: string;
  lang: CaptureLang;
  mode: CaptureMode;
  reason: SkipReason;
  detail: string;
}

export interface PlanOptions {
  langs: readonly CaptureLang[];
  modes: readonly CaptureMode[];
  /** Restrict to these ids (an unknown id is an error, see `unknownIds`). */
  only?: readonly string[];
  /** Fixture project cwd for `{project}` routes; absent → those entries are skipped. */
  project?: string | undefined;
  /** Plugin ids the server reports loaded; `null` = unknown (nothing is skipped for `requires`). */
  loadedPlugins: ReadonlySet<string> | null;
}

export function unknownIds(only: readonly string[] | undefined, shots: readonly ShotEntry[] = SHOTS): string[] {
  const known = new Set(shots.map((s) => s.id));
  return (only ?? []).filter((id) => !known.has(id));
}

/** Why an entry cannot run in this plan, or `null`; `route` is the expanded route when it can. */
function runnable(entry: ShotEntry, opts: PlanOptions): { route: string } | { reason: SkipReason; detail: string } {
  if (entry.requires && opts.loadedPlugins && !opts.loadedPlugins.has(entry.requires)) {
    return { reason: "requires-plugin", detail: `plugin "${entry.requires}" is not loaded` };
  }
  const route = expandRoute(entry.route, opts.project);
  return route === null ? { reason: "needs-fixture-project", detail: "route needs a fixture project (--project)" } : { route };
}

/** The run plan: one job per lang × mode × runnable entry, plus a reasoned skip for each that cannot run. */
export function planCaptures(opts: PlanOptions, shots: readonly ShotEntry[] = SHOTS): { jobs: ShotJob[]; skipped: SkippedShot[] } {
  const jobs: ShotJob[] = [];
  const skipped: SkippedShot[] = [];
  const wanted = opts.only && opts.only.length > 0 ? new Set(opts.only) : null;
  const selected = shots.filter((entry) => !wanted || wanted.has(entry.id));
  for (const lang of opts.langs) {
    for (const mode of opts.modes) {
      for (const entry of selected) {
        const verdict = runnable(entry, opts);
        if ("route" in verdict) jobs.push({ entry, lang, mode, route: verdict.route, file: shotRelPath(lang, mode, entry.id) });
        else skipped.push({ id: entry.id, lang, mode, ...verdict });
      }
    }
  }
  return { jobs, skipped };
}

// ── drift summary ───────────────────────────────────────────────────────────

export type ShotResult =
  | { id: string; lang: string; mode: string; status: "produced"; file: string; bytes: number }
  | { id: string; lang: string; mode: string; status: "skipped"; reason: SkipReason; detail: string }
  | { id: string; lang: string; mode: string; status: "failed"; error: string };

export interface CaptureSummary {
  manifestVersion: number;
  langs: string[];
  modes: string[];
  anchorMs: number;
  total: number;
  produced: number;
  skipped: number;
  failed: number;
  results: ShotResult[];
}

export function summarize(
  results: readonly ShotResult[],
  meta: { langs: readonly string[]; modes: readonly string[]; anchorMs: number },
): CaptureSummary {
  const count = (s: ShotResult["status"]) => results.filter((r) => r.status === s).length;
  return {
    manifestVersion: SHOT_MANIFEST_VERSION,
    langs: [...meta.langs],
    modes: [...meta.modes],
    anchorMs: meta.anchorMs,
    total: results.length,
    produced: count("produced"),
    skipped: count("skipped"),
    failed: count("failed"),
    results: [...results],
  };
}

/** Human lines: one headline, then one line per skipped / failed shot. */
export function summaryLines(s: CaptureSummary): string[] {
  const lines = [`welcome capture: ${s.produced} produced, ${s.skipped} skipped, ${s.failed} failed of ${s.total} (manifest v${s.manifestVersion}; ${s.langs.join(",")} × ${s.modes.join(",")})`];
  for (const r of s.results) {
    if (r.status === "skipped") lines.push(`  skipped ${r.lang}/${r.mode}/${r.id}: ${r.detail}`);
    else if (r.status === "failed") lines.push(`  FAILED  ${r.lang}/${r.mode}/${r.id}: ${r.error}`);
  }
  return lines;
}

// ── CLI options ─────────────────────────────────────────────────────────────

export interface CaptureOptions {
  /** `http://host:port` of the dashboard to capture. */
  baseUrl: string;
  outDir: string;
  langs: CaptureLang[];
  modes: CaptureMode[];
  only: string[];
  /** Fixture project cwd, or `undefined` (runtime mode: `{project}` entries are skipped). */
  project: string | undefined;
  /** Epoch ms the page clock is frozen at. */
  anchorMs: number;
  /** Print only the JSON summary on stdout. */
  json: boolean;
  summaryFile: string | undefined;
  /** Report the usable browser driver as JSON and exit. */
  detect: boolean;
  /**
   * Runtime mode only: a single-use dashboard local-proof code (`POST /api/local-proof`, handed over in the env var
   * `WELCOME_LOCAL_PROOF_ENV`, never argv), redeemed once before the first navigation so a `requireLocalProof`
   * dashboard admits the capture browser. Never logged or echoed.
   */
  localProofCode?: string | undefined;
}

/** Everything `parseCaptureArgs` reads from the outside world, injectable for tests. */
export interface CaptureEnv {
  env: Record<string, string | undefined>;
  cwd: string;
  /** Contents of a file, `null` when absent/unreadable. */
  readText(path: string): string | null;
  now(): number;
  /** Where the shipped shots live (default output): `packages/server/welcome/shots`. */
  defaultOutDir: string;
  /** Candidate harness state files, in priority order. */
  stateFiles: readonly string[];
  /** Candidate docs-seed anchor files (`{ anchor }`), in priority order. */
  anchorFiles: readonly string[];
}

export class CaptureUsageError extends Error {}

const flagValue = (argv: readonly string[], name: string): string | undefined => {
  const eq = argv.find((a) => a.startsWith(`${name}=`));
  if (eq) return eq.slice(name.length + 1);
  const i = argv.indexOf(name);
  const next = i === -1 ? undefined : argv[i + 1];
  return next !== undefined && !next.startsWith("--") ? next : undefined;
};

const csv = (v: string | undefined): string[] => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

function parseList<T extends string>(raw: string | undefined, all: readonly T[], fallback: readonly T[], what: string): T[] {
  if (raw === undefined) return [...fallback];
  if (raw === "all") return [...all];
  const out = csv(raw);
  const bad = out.filter((x) => !(all as readonly string[]).includes(x));
  if (bad.length > 0) throw new CaptureUsageError(`unknown ${what}: ${bad.join(", ")} (expected ${all.join(", ")} or "all")`);
  return out as T[];
}

function readPort(env: CaptureEnv): number | undefined {
  for (const file of env.stateFiles) {
    const text = env.readText(file);
    if (text === null) continue;
    try {
      const port = Number((JSON.parse(text) as { dashboardPort?: unknown }).dashboardPort);
      if (Number.isInteger(port) && port >= 1 && port <= 65535) return port;
    } catch {
      // malformed state file: try the next candidate
    }
  }
  return undefined;
}

function readAnchor(env: CaptureEnv): number | undefined {
  for (const file of env.anchorFiles) {
    const text = env.readText(file);
    if (text === null) continue;
    try {
      const anchor = Number((JSON.parse(text) as { anchor?: unknown }).anchor);
      if (Number.isFinite(anchor) && anchor > 0) return anchor;
    } catch {
      // malformed anchor file: try the next candidate
    }
  }
  return undefined;
}

function parseAnchorValue(raw: string): number {
  const n = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw);
  if (!Number.isFinite(n) || n <= 0) throw new CaptureUsageError(`--anchor: not an epoch-ms number or ISO date: ${raw}`);
  return n;
}

function resolveBaseUrl(argv: readonly string[], env: CaptureEnv, detect: boolean): string {
  const baseArg = flagValue(argv, "--base") ?? env.env.WELCOME_CAPTURE_BASE;
  if (baseArg) {
    const base = baseArg.replace(/\/+$/, "");
    if (!/^https?:\/\/[^\s/]+$/.test(base)) throw new CaptureUsageError(`--base must be http(s)://host[:port], got ${baseArg}`);
    return base;
  }
  const portArg = flagValue(argv, "--port") ?? env.env.PW_E2E_PORT;
  const port = portArg ? Number(portArg) : readPort(env);
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new CaptureUsageError(`bad port: ${portArg}`);
  if (port !== undefined) return `http://localhost:${port}`;
  if (detect) return "";
  throw new CaptureUsageError(
    `no dashboard to capture: pass --base <url> or --port <n>, set WELCOME_CAPTURE_BASE / PW_E2E_PORT, or start the docker harness (docker/test-up.sh writes .pi-test-harness.json with dashboardPort; looked in ${env.stateFiles.join(", ")})`,
  );
}

function resolveAnchor(argv: readonly string[], env: CaptureEnv): number {
  const arg = flagValue(argv, "--anchor") ?? env.env.WELCOME_CAPTURE_ANCHOR;
  return arg !== undefined ? parseAnchorValue(arg) : (readAnchor(env) ?? Math.floor(env.now() / 60_000) * 60_000);
}

/**
 * The single-use local-proof code the server put in this process's env (`WELCOME_LOCAL_PROOF_ENV`): read it and
 * DELETE it from `env` (in production `process.env`) so nothing this process spawns inherits it.
 */
function takeLocalProofCode(env: Record<string, string | undefined>): string | undefined {
  const code = env[WELCOME_LOCAL_PROOF_ENV] || undefined;
  delete env[WELCOME_LOCAL_PROOF_ENV];
  return code;
}

/**
 * Base URL: `--base` › env `WELCOME_CAPTURE_BASE` › `--port` › env `PW_E2E_PORT` › the harness state file's
 * `dashboardPort` (never a hardcoded port). Anchor: `--anchor` › env `WELCOME_CAPTURE_ANCHOR` › the docs seed's
 * `anchor.json` › the current minute (relative times in the UI then drift between runs).
 */
export function parseCaptureArgs(argv: readonly string[], env: CaptureEnv): CaptureOptions {
  const detect = argv.includes("--detect");
  const baseUrl = resolveBaseUrl(argv, env, detect);
  const only = csv(flagValue(argv, "--only"));
  const bad = unknownIds(only);
  if (bad.length > 0) throw new CaptureUsageError(`unknown shot id: ${bad.join(", ")}`);
  return {
    baseUrl,
    outDir: flagValue(argv, "--out") ?? env.defaultOutDir,
    langs: parseList(flagValue(argv, "--langs"), CAPTURE_LANGS, SHIPPED_LANGS, "language"),
    modes: parseList(flagValue(argv, "--modes"), CAPTURE_MODES, CAPTURE_MODES, "mode"),
    only,
    // Runtime capture runs against the user's own server: no fixture project, so `{project}` entries are skipped.
    project: argv.includes("--runtime") ? undefined : (flagValue(argv, "--project") ?? DEFAULT_PROJECT),
    anchorMs: resolveAnchor(argv, env),
    json: argv.includes("--json"),
    summaryFile: flagValue(argv, "--summary"),
    detect,
    // Env only: argv is world-readable via `ps`. Taken (read + removed) so the browser the runner launches never inherits it.
    localProofCode: takeLocalProofCode(env.env),
  };
}
