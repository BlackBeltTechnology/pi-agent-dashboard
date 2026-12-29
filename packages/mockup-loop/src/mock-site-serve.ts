/**
 * `serve_mock_site` process management: a registry of mock sites (one per project root), idempotent start / reuse /
 * adoption, a port policy with fall-forward, staged progress-aware readiness, a conditional warm-up probe that heals a stale
 * optimizer cache, stop, and kill-everything on shutdown. Erasable-only TypeScript (jiti gate).
 * See change: add-live-component-mock-site (design D11), add-mock-site-exact-env (D1, D10), harden-mock-site-lifecycle (D1-D5, D10-D12).
 */
import { type ChildProcess, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { validateBase } from "./mock-site/base.mjs";
import { prepareMockSite } from "./mock-site/env.mjs";
import { describeOwner, findPortOwner, type PortOwner } from "./mock-site/port-owner.mjs";
import { cacheDirOf, pidAlive, readProofs, removeProof, rootIdOf, type SiteProof } from "./mock-site/root-id.mjs";

export const DEFAULT_MOCK_SITE_PORT = 5299;
/** Fall-forward range for an omitted `port` (inclusive); never overlaps {@link forbiddenPorts}. */
export const FALL_FORWARD_LAST_PORT = 5319;
const DEFAULT_STALL_MS = 30_000;
export const DEFAULT_MAX_MS = 180_000;
const MIN_STALL_MS = 5_000;
const KILL_GRACE_MS = 3_000;
const WARM_BUDGET_MS = 5_000;
const PORT_RELEASE_WAIT_MS = 5_000;
const WARM_MAX_DEPS = 8;
/** How long the emitter waits for a host to answer `mock-site:base-reservation` (canonical, D9). */
export const RESERVATION_WAIT_MS = 2_000;
/** The neutral probe name; no host-specific event name appears in this package. */
const RESERVATION_EVENT = "mock-site:base-reservation";
const REUSE_NOTE = "reservation held by the starting session, not re-verified";

/** Readiness stages, in order; `ready` = handed out. */
type Stage = "preparing" | "spawned" | "listening" | "serving" | "warm" | "ready";

export interface Site {
  port: number;
  root: string;
  rootId: string;
  lan: boolean;
  /** Resolved base (`/preview/<id>/`), or null when served at the root. */
  base: string | null;
  child: ChildProcess | null;
  /** Pid of the process listening: the child for an owned site, the proof file's pid for an adopted one. */
  pid: number | null;
  owned: boolean;
  startedAt: number;
  stage: Stage;
  status: "starting" | "up" | "down";
  downReason?: string;
  /** Resolves with the start's result (shared by overlapping callers). */
  ready: Promise<ServeResult>;
  launcher: string;
  config: string;
  generated: string;
  baseFlag: string | null;
  forceFlag: string | null;
  lockFlag: string | null;
  abortReservation: () => void;
  /** Set by stop / abort while the start is still running. */
  aborted: boolean;
  /** Set around a deliberate kill so the exit handler does not flag the site down. */
  expectExit: boolean;
  exited: boolean;
  tail: string;
  /** Last time the child printed or the stage advanced (progress for the stall window). */
  progressAt: number;
  restarts: number;
  reuseCount: number;
  lanIp: string | null;
  lanStale: boolean;
  /** `ok` | `skipped` | `recovered` | `degraded: …` | `timeout`. */
  warm: string;
  /** Consecutive failed heartbeat probes. */
  failedProbes: number;
}

export type ServeResult =
  | {
      ok: true; port: number; local: string; lan: string | null; root: string; launcher: string; config: string; base: string | null;
      note?: string; reused: boolean; owned: boolean; stage: Stage; pid: number | null;
    }
  | { ok: false; error: string };

export interface StartOptions {
  dir?: string;
  port?: number;
  lan?: boolean;
  base?: unknown;
  events?: ReservationEvents;
  /** Abort kills the child, releases the port and aborts the reservation signal. */
  signal?: AbortSignal;
  /** Called on every stage change (`onUpdate` of the tool). */
  onStage?: (stage: Stage, site: { port: number; root: string }) => void;
  /** Stall window in ms (clamped 5-180 s). Precedence: this > `MOCK_SITE_READY_STALL_MS` > default. */
  readyTimeoutMs?: number;
}

export const children = new Map<number, ChildProcess>();
/** One entry per port, registered when the port is chosen (so a start in progress is visible to stop / status). */
export const sites = new Map<number, Site>();
/** Starts in flight per root (overlapping calls share one start). */
const starting = new Map<string, Promise<ServeResult>>();

/** Test seam: owner lookup and the free-port check. */
export const serveDeps = {
  findPortOwner: (port: number): Promise<PortOwner | null> => findPortOwner(port),
  portInUse: (port: number): Promise<boolean> => portInUseReal(port),
};

/** Forget every site and start (tests; `stopAllMockSites` is the real shutdown path). */
export function resetMockSites(): void {
  sites.clear();
  starting.clear();
  children.clear();
}

/**
 * The tier-3 preview pool range the host applies when its `portPool` setting is absent. This package is
 * published standalone and cannot import `shared`, so the value is duplicated; a parity test pins it to
 * `PREVIEW_POOL_DEFAULT`. See change: enable-remote-preview-origins-by-default (D6).
 */
export const DEFAULT_POOL = "18600-18699";

/** Ports the mock site must never take: 8000, PI_DASHBOARD_PORT, ~/.pi/dashboard/config.json port + the effective tier-3 preview pool. */
export function forbiddenPorts(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): Set<number> {
  const out = new Set<number>([8000]);
  const p = Number(env.PI_DASHBOARD_PORT);
  if (Number.isInteger(p) && p > 0) out.add(p);
  // Tier-3 pool ports belong to the dashboard's preview listeners (`liveServer.previewOrigins.portPool`, "a-b", ≤ 100 ports):
  // absent → the built-in default; `"off"` or invalid → tier 3 is off server-side, so nothing is reserved.
  let pool: unknown = DEFAULT_POOL;
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(home, ".pi", "dashboard", "config.json"), "utf8"));
    const c = Number(cfg?.port);
    if (Number.isInteger(c) && c > 0) out.add(c);
    const configured = cfg?.liveServer?.previewOrigins?.portPool;
    if (configured !== undefined && configured !== null) pool = configured;
  } catch {
    /* no config */
  }
  const m = /^(\d{1,5})-(\d{1,5})$/.exec(String(pool));
  if (m && Number(m[2]) >= Number(m[1]) && Number(m[2]) - Number(m[1]) < 100) for (let p2 = Number(m[1]); p2 <= Number(m[2]); p2++) out.add(p2);
  return out;
}

export function lanIp(): string | null {
  for (const list of Object.values(os.networkInterfaces())) for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  return null;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Direct loopback GET of `path`; resolves status + body, or null on a network error / timeout. */
function httpGetLocal(port: number, urlPath: string, timeoutMs = 2000): Promise<{ status: number; body: string } | null> {
  return new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path: urlPath, agent: false, timeout: timeoutMs }, (res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: b }));
      res.on("error", () => resolve(null));
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => { req.destroy(); resolve(null); });
  });
}

/** The readiness marker: `{mockSite:true}` at `<base>__mock/decisions` and nothing else. */
export async function probe(port: number, base = "/"): Promise<boolean> {
  const r = await httpGetLocal(port, `${base}__mock/decisions`);
  if (!r) return false;
  try { return JSON.parse(r.body)?.mockSite === true; } catch { return false; }
}

export interface HealthDoc {
  mockSite: true;
  rootId?: string;
  base?: string;
  lan?: boolean;
  pid?: number;
  port?: number;
  startedAt?: number;
  optimizer?: { outdated: number; processing: number; outdatedRequest: number; restarts: number; recentOutdated: boolean; lastKind: string | null; degraded: string | null };
  pageErrors?: { at: number; kind: string; message: string; status?: number; retry: boolean; source: string }[];
  pageErrorCount?: number;
}

/** Direct loopback `GET <base>__mock/health` (the FULL document is answered to a loopback peer only), or null. */
export async function probeHealth(port: number, base = "/", timeoutMs = 2000): Promise<HealthDoc | null> {
  const r = await httpGetLocal(port, `${base}__mock/health`, timeoutMs);
  if (r?.status !== 200) return null;
  try {
    const d = JSON.parse(r.body);
    return d?.mockSite === true ? (d as HealthDoc) : null;
  } catch { return null; }
}

function portInUseReal(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = http.createServer();
    s.once("error", () => resolve(true));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(false)));
  });
}

function tcpOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port });
    s.setTimeout(1000, () => { s.destroy(); resolve(false); });
    s.once("connect", () => { s.destroy(); resolve(true); });
    s.once("error", () => resolve(false));
  });
}

function killChild(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const t = setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS);
    child.once("exit", () => { clearTimeout(t); resolve(); });
    child.kill("SIGTERM");
  });
}

/** The slice of `pi.events` the emitter needs. */
export interface ReservationEvents {
  emit(channel: string, data: unknown): void;
}

/**
 * Ask the host for a base (D9/D11): emit the neutral probe, then wait up to {@link RESERVATION_WAIT_MS} for `probe.pending`.
 * No listener / a listener that never sets `pending` / a throwing emit = no reservation WITHOUT waiting. A timeout, a
 * rejection or a malformed answer aborts `signal` (so a late reservation is released by the host) and means "root".
 */
async function reserveBase(events: ReservationEvents, port: number): Promise<{ base: string | null; why?: string; abort: () => void }> {
  const ac = new AbortController();
  const probeData: { port: number; pending?: Promise<unknown>; signal: AbortSignal } = { port, signal: ac.signal };
  try {
    events.emit(RESERVATION_EVENT, probeData);
  } catch {
    return { base: null, abort: () => ac.abort() };
  }
  if (probeData.pending === undefined) return { base: null, abort: () => ac.abort() };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((r) => { timer = setTimeout(() => r("timeout"), RESERVATION_WAIT_MS); });
  try {
    const got = await Promise.race([Promise.resolve(probeData.pending), timeout]);
    if (got === "timeout") { ac.abort(); return { base: null, why: "no answer within 2 s", abort: () => ac.abort() }; }
    if (got === null || got === undefined) return { base: null, abort: () => ac.abort() };
    const v = validateBase((got as { base?: unknown })?.base);
    if (!v.ok || v.base === null) { ac.abort(); return { base: null, why: "the host answered with an unusable base", abort: () => ac.abort() }; }
    return { base: v.base, abort: () => ac.abort() };
  } catch (e) {
    ac.abort();
    const msg = String((e as Error)?.message ?? e).replace(/^base reservation unavailable:\s*/, "").slice(0, 120);
    return { base: null, why: msg || "the host refused", abort: () => ac.abort() };
  } finally {
    clearTimeout(timer);
  }
}

// ── timeouts ────────────────────────────────────────────────────────────────────────────────────────────────────────────

function envMs(name: string): number | undefined {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Stall window and hard cap: param > env > defaults; the stall window is clamped 5-180 s; the cap is never below it. */
export function resolveReadyTimeouts(param?: number): { stallMs: number; maxMs: number } {
  const fromParam = typeof param === "number" && Number.isFinite(param) ? param : undefined;
  const raw = fromParam ?? envMs("MOCK_SITE_READY_STALL_MS") ?? DEFAULT_STALL_MS;
  const stallMs = Math.min(DEFAULT_MAX_MS, Math.max(MIN_STALL_MS, raw));
  const maxMs = Math.max(envMs("MOCK_SITE_READY_MAX_MS") ?? DEFAULT_MAX_MS, stallMs);
  return { stallMs, maxMs };
}

function loadText(): string {
  if (process.platform === "win32") return ""; // platform-branch-ok: os.loadavg() is all zeros on Windows; mockup-loop ships standalone and cannot import the host's platform primitives
  const l = os.loadavg();
  if (!l[0] && !l[1] && !l[2]) return "";
  return `, load ${l[0].toFixed(1)}/${os.cpus().length} cores`;
}

// ── results ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

function urlsOf(site: Site): { local: string; lan: string | null } {
  const at = site.base ?? "";
  const ip = site.lan ? lanIp() : null;
  return { local: `http://localhost:${site.port}${at}`, lan: ip ? `http://${ip}:${site.port}${at}` : null };
}

function okResult(site: Site, extra: { reused?: boolean; note?: string } = {}): ServeResult {
  const u = urlsOf(site);
  return {
    ok: true, port: site.port, local: u.local, lan: u.lan, root: site.root, launcher: site.launcher, config: site.config, base: site.base,
    ...(extra.note ? { note: extra.note } : {}), reused: extra.reused === true, owned: site.owned, stage: site.stage, pid: site.pid,
  };
}

const failResult = (error: string): ServeResult => ({ ok: false, error });

function setStage(site: Site, stage: Stage, onStage?: StartOptions["onStage"]): void {
  site.progressAt = Date.now(); // every explicit stage event is progress, also a repeat of the current stage (a restart re-enters `spawned`)
  if (site.stage === stage) return;
  site.stage = stage;
  try { onStage?.(stage, { port: site.port, root: site.root }); } catch { /* a progress sink must never break a start */ }
}

// ── start lock (cross-process) ──────────────────────────────────────────────────────────────────────────────────────────

/** A held lock is stale when its pid is dead or it is older than `maxMs`; unreadable metadata is stale only once the file itself is that old. */
function lockIsStale(file: string, maxMs: number): boolean {
  try {
    const held = JSON.parse(fs.readFileSync(file, "utf8"));
    return !pidAlive(Number(held?.pid)) || Date.now() - Number(held?.ts) > maxMs;
  } catch {
    // Empty / half-written metadata (the owner is between `open` and `write`) is INCONCLUSIVE: only an old file is reclaimable.
    try { return Date.now() - fs.statSync(file).mtimeMs > maxMs; } catch { return false; }
  }
}

/** `<cacheDir>/start.lock`, created `O_EXCL` with `{pid, ts}`; stale when its pid is dead or it is older than `maxMs`. */
function acquireStartLock(cacheDir: string, maxMs: number): { release: () => void } | null {
  const file = path.join(cacheDir, "start.lock");
  fs.mkdirSync(cacheDir, { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(file, "wx");
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, ts: Date.now() }));
      fs.closeSync(fd);
      return { release: () => { try { fs.rmSync(file, { force: true }); } catch { /* best-effort */ } } };
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code !== "EEXIST") return { release: () => {} }; // unwritable tree: do not block the start
      if (!lockIsStale(file, maxMs)) return null;
      try { fs.rmSync(file, { force: true }); } catch { /* retry once */ }
    }
  }
  return null;
}

// ── adoption ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const baseOf = (b: string): string | null => (b === "/" ? null : b);

/**
 * A busy port is adopted only with proof: proof file exists, its pid is alive (readProofs), and a DIRECT loopback request at the file's
 * base returns this root id, that pid and that port. Anything else — old marker, other root, spoofed id — is foreign.
 */
async function verifyProof(rootId: string, p: SiteProof): Promise<boolean> {
  const h = await probeHealth(p.port, p.base, 300);
  return !!h && h.rootId === rootId && h.pid === p.pid && h.port === p.port;
}

function registerAdopted(root: string, rootId: string, p: SiteProof): Site {
  const site: Site = {
    port: p.port, root, rootId, lan: p.lan, base: baseOf(p.base), child: null, pid: p.pid, owned: false, startedAt: p.startedAt || Date.now(),
    stage: "ready", status: "up", ready: Promise.resolve(null as unknown as ServeResult), launcher: "(started by another process)", config: "(started by another process)",
    generated: "", baseFlag: null, forceFlag: null, lockFlag: null, abortReservation: () => {}, aborted: false, expectExit: false, exited: false, tail: "",
    progressAt: Date.now(), restarts: 0, reuseCount: 0, lanIp: p.lan ? lanIp() : null, lanStale: false, warm: "skipped", failedProbes: 0,
  };
  site.ready = Promise.resolve(okResult(site, { reused: true }));
  sites.set(p.port, site);
  return site;
}

async function findAdoptable(root: string, rootId: string, onlyPort?: number): Promise<SiteProof | null> {
  for (const p of readProofs(root)) {
    if (onlyPort !== undefined && p.port !== onlyPort) continue;
    if (sites.has(p.port)) continue; // ours already
    if (await verifyProof(rootId, p)) return p;
  }
  return null;
}

// ── spawn ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

function spawnChild(site: Site, force: boolean): ChildProcess {
  const args = [site.launcher, "--config", site.generated, "--port", String(site.port), "--strictPort",
    ...(site.base && site.baseFlag ? [site.baseFlag, site.base] : []), ...(force && site.forceFlag ? [site.forceFlag] : []), ...(site.lockFlag ? [site.lockFlag] : [])];
  const child = spawn(process.execPath, args, {
    cwd: site.root,
    env: { ...process.env, MOCK_SITE_LAN: site.lan ? "1" : "0", FORCE_COLOR: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  site.child = child;
  site.pid = child.pid ?? null;
  site.exited = false;
  site.tail = "";
  const keep = (c: Buffer) => { site.tail = (site.tail + c.toString()).slice(-2000); site.progressAt = Date.now(); };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  children.set(site.port, child); // at spawn time, so a start in progress is reachable by stop / shutdown
  child.once("exit", () => {
    if (site.child !== child) return; // a newer child replaced this one
    site.exited = true;
    if (children.get(site.port) === child) children.delete(site.port);
    if (!site.expectExit && site.status === "up") { site.status = "down"; site.downReason = "the launcher process exited"; }
  });
  child.once("error", () => { if (site.child === child) site.exited = true; });
  return child;
}

/** Kill an owned site's child deliberately (no "down" flag from the exit handler). */
async function killSiteChild(site: Site): Promise<void> {
  site.expectExit = true;
  try { if (site.child) await killChild(site.child); } finally { site.expectExit = false; }
  if (site.child && children.get(site.port) === site.child) children.delete(site.port);
}

async function waitPortFree(port: number, ms = PORT_RELEASE_WAIT_MS): Promise<boolean> {
  const t0 = Date.now();
  for (;;) {
    if (!(await serveDeps.portInUse(port))) return true;
    if (Date.now() - t0 >= ms) return false;
    await sleep(200);
  }
}

/** Drop a site that failed to start: kill, forget, release the reservation. */
async function discardSite(site: Site): Promise<void> {
  await killSiteChild(site);
  sites.delete(site.port);
  site.abortReservation();
  if (site.owned) removeProof(site.root, site.port);
}

/** One readiness step: `spawned` → `listening` (TCP connect) → `serving` (marker answers at the base). True once serving. */
async function advanceStage(site: Site, onStage?: StartOptions["onStage"]): Promise<boolean> {
  if (site.stage === "spawned" && (await tcpOpen(site.port))) setStage(site, "listening", onStage);
  if (site.stage === "listening" && (await probe(site.port, site.base ?? "/"))) { setStage(site, "serving", onStage); return true; }
  return false;
}

/** "not ready: …" with the stage, the elapsed time, the load and the tail of the child's output. */
function notReadyText(site: Site, t: { stallMs: number; maxMs: number }, elapsedMs: number, stalled: boolean): string {
  const probed = site.base ? ` (probed ${site.base}__mock/decisions)` : "";
  const what = stalled ? `stuck in stage "${site.stage}" for ${Math.round(t.stallMs / 1000)} s` : `still in stage "${site.stage}" at the ${Math.round(t.maxMs / 1000)} s cap`;
  return `not ready: ${what} (elapsed ${Math.round(elapsedMs / 1000)} s${loadText()})${probed}; last output:\n${site.tail.trim()}`;
}

/**
 * Wait until the marker answers at the site's base, in stages. The deadline is a stall (no stage advance and no new output for
 * `stallMs`) under a hard cap, not a fixed wall.
 */
async function waitServing(site: Site, t: { stallMs: number; maxMs: number }, onStage?: StartOptions["onStage"]): Promise<{ ok: true } | { ok: false; error: string }> {
  const t0 = Date.now();
  setStage(site, "spawned", onStage);
  for (;;) {
    if (site.aborted) return { ok: false, error: `start aborted (port ${site.port})` };
    if (site.exited) return { ok: false, error: `mock site exited during start (port ${site.port}):\n${site.tail.trim()}` };
    if (await advanceStage(site, onStage)) return { ok: true };
    const now = Date.now();
    const stalled = now - site.progressAt >= t.stallMs;
    if (stalled || now - t0 >= t.maxMs) return { ok: false, error: notReadyText(site, t, now - t0, stalled) };
    await sleep(200);
  }
}

// ── warm-up probe ───────────────────────────────────────────────────────────────────────────────────────────────────────

type WarmOutcome = { kind: "ok" } | { kind: "outdated"; status: number; url: string } | { kind: "degraded"; detail: string } | { kind: "timeout" };

async function fetchLocal(port: number, urlPath: string, ms: number): Promise<{ status: number; body: string } | null> {
  return httpGetLocal(port, urlPath, Math.max(250, ms));
}

/** The page's own module entry, not Vite's `/@vite/client` injected ahead of it. */
const entryModuleSrc = (html: string): string | undefined =>
  [...html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g)].map((m) => m[1]).find((u) => !u.includes("/@vite/"));

/** Up to 8 optimized-dependency imports (`/deps/…?v=`) of a transformed module, whatever the prefix. */
const depImports = (code: string): string[] => {
  const out = new Set<string>();
  for (const m of code.matchAll(/["'](\/[^"']*\/deps\/[^"'?]+\?v=[0-9a-f]+)["']/g)) { out.add(m[1]); if (out.size >= WARM_MAX_DEPS) break; }
  return [...out];
};

/**
 * Fetch the entry, its module script and up to 8 `/deps/…?v=` imports found in it. `504` on such a request = outdated
 * (classified by status, never by `statusText`); any other `5xx` = a user-code error, `degraded` and never a restart reason.
 */
async function warmProbe(site: Site, budgetMs = WARM_BUDGET_MS): Promise<WarmOutcome> {
  const deadline = Date.now() + budgetMs;
  const left = () => deadline - Date.now();
  const html = await fetchLocal(site.port, site.base ?? "/", left());
  if (!html) return { kind: "timeout" };
  if (html.status >= 500) return { kind: "degraded", detail: `entry page answered ${html.status}` };
  const src = entryModuleSrc(html.body);
  if (!src || left() <= 0) return { kind: "ok" };
  const mod = await fetchLocal(site.port, src, left());
  if (!mod) return { kind: "timeout" };
  if (mod.status >= 500) return { kind: "degraded", detail: `module ${src.split("/").pop()} answered ${mod.status}` };
  const deps = await probeDeps(site.port, depImports(mod.body), left);
  if (deps) return deps;
  return left() <= 0 ? { kind: "timeout" } : { kind: "ok" };
}

/** Fetch each optimized dependency: a `504` is `outdated` at once; another `5xx` marks the probe `degraded`. Null = all fine. */
async function probeDeps(port: number, urls: string[], left: () => number): Promise<WarmOutcome | null> {
  let degraded: string | null = null;
  for (const dep of urls) {
    if (left() <= 0) break;
    const r = await fetchLocal(port, dep, left());
    if (r?.status === 504) return { kind: "outdated", status: 504, url: dep };
    if (r && r.status >= 500) degraded = `dependency ${dep.split("/").pop()?.split("?")[0]} answered ${r.status}`;
  }
  return degraded ? { kind: "degraded", detail: degraded } : null;
}

/**
 * The `warm` stage (D5). Runs only when an optimizer cache existed before this start. A `504` restarts the launcher ONCE with the
 * forced re-optimize flag (when the launcher has one), unless the plugin classified it as a real bundling error.
 */
async function warmUp(site: Site, t: { stallMs: number; maxMs: number }, onStage?: StartOptions["onStage"]): Promise<{ ok: true } | { ok: false; error: string }> {
  setStage(site, "warm", onStage);
  const cacheDir = cacheDirOf(site.root);
  let out = await warmProbe(site);
  if (out.kind === "ok") { site.warm = "ok"; return { ok: true }; }
  if (out.kind === "timeout") { site.warm = "timeout"; return { ok: true }; }
  if (out.kind === "degraded") { site.warm = `degraded: ${out.detail}`; return { ok: true }; }
  const health = await probeHealth(site.port, site.base ?? "/", 1000);
  if (health?.optimizer?.lastKind === "processing") { site.warm = "degraded: optimizer reported a bundling error (Optimize Deps Processing Error); see the site log"; return { ok: true }; }
  const stale = `warm probe: ${out.status} on ${out.url.split("?")[0].split("/").pop()} (optimized dependency out of date)`;
  if (!site.forceFlag) return { ok: false, error: `${stale}; this launcher cannot force a re-optimize, delete the optimizer cache directory ${cacheDir} and retry` };
  await killSiteChild(site);
  if (!(await waitPortFree(site.port))) return { ok: false, error: `${stale}; the port ${site.port} was not released for the forced restart` };
  if (site.aborted) return { ok: false, error: `start aborted (port ${site.port})` }; // stopped while the port was being released
  spawnChild(site, true);
  setStage(site, "spawned", onStage);
  const again = await waitServing(site, t, onStage);
  if (!again.ok) return { ok: false, error: `${stale}; forced restart failed: ${again.error}` };
  setStage(site, "warm", onStage);
  out = await warmProbe(site);
  if (out.kind === "outdated") return { ok: false, error: `${stale}; still ${out.status} after a forced re-optimize, delete the optimizer cache directory ${cacheDir} and retry` };
  site.warm = out.kind === "degraded" ? `degraded: ${out.detail}` : "recovered";
  return { ok: true };
}

// ── port choice ─────────────────────────────────────────────────────────────────────────────────────────────────────────

async function ownerOf(port: number): Promise<string> {
  const own = sites.get(port);
  if (own) return `another mock site of this session (root ${own.root})`;
  return describeOwner(await serveDeps.findPortOwner(port).catch(() => null));
}

/** First free port of 5299-5319 outside {@link forbiddenPorts}; every skipped port is reported with its owner. */
async function pickFallForward(tried: Set<number>): Promise<{ port: number; skipped: { port: number; owner: string }[] } | { error: string }> {
  const forbidden = forbiddenPorts();
  const skipped: { port: number; owner: string }[] = [];
  for (let p = DEFAULT_MOCK_SITE_PORT; p <= FALL_FORWARD_LAST_PORT; p++) {
    if (forbidden.has(p) || tried.has(p)) continue;
    if (sites.has(p) || (await serveDeps.portInUse(p))) { skipped.push({ port: p, owner: await ownerOf(p) }); continue; }
    return { port: p, skipped };
  }
  const list = skipped.map((s) => `${s.port}: ${s.owner}`).join("; ");
  return { error: `no free port in ${DEFAULT_MOCK_SITE_PORT}-${FALL_FORWARD_LAST_PORT} (${list || "all excluded"}); pass an explicit \`port\` or free one` };
}

// ── start ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function startMockSite(opts: StartOptions): Promise<ServeResult> {
  const root = path.resolve(opts.dir ?? process.cwd());
  const rootId = rootIdOf(root);
  // Overlapping starts for one root are chained: the second waits for the first, then reuses its site (or shares its failure).
  const prior = starting.get(rootId);
  const run = async (): Promise<ServeResult> => {
    if (prior) {
      const r = await prior.catch((): ServeResult => failResult("a concurrent start failed"));
      if (!r.ok) return r;
    }
    return doStart(opts, root, rootId);
  };
  const p = run();
  starting.set(rootId, p);
  const clear = () => { if (starting.get(rootId) === p) starting.delete(rootId); };
  p.then(clear, clear);
  return p;
}

interface Ctx {
  opts: StartOptions;
  root: string;
  rootId: string;
  /** Release callback of the host reservation an owned restart inherits (no new probe is made for it). */
  inheritAbort?: () => void;
  /** Validated explicit base, or undefined when the caller gave none. `base: null` = explicit "/". */
  explicit: { base: string | null } | undefined;
  lan: boolean;
  port: number | undefined;
}

/** Why a request does not match a running site, or null when it does (reuse as is). */
function mismatch(site: { lan: boolean; base: string | null }, ctx: Ctx): "lan" | "base" | null {
  if (!site.lan && ctx.lan) return "lan";
  if (ctx.explicit !== undefined && ctx.explicit.base !== site.base) return "base";
  return null;
}

const mismatchError = (port: number, pid: number | null, what: "lan" | "base", base: string | null): ServeResult =>
  failResult(`a mock site for this project (started by another process, pid ${pid}) is running on port ${port} with ${what === "lan" ? "no LAN access" : `base ${base ?? "/"}`}, which does not match this request; stop that process or match its settings`);

/**
 * A site of this root already registered in this process: reuse it, refuse an adopted mismatch, or (owned mismatch) stop it so the
 * fresh start below re-creates it on the same port with the RESOLVED base passed explicitly (no reservation event, signal stays live).
 * Returns a result when the call is settled, undefined to continue with a fresh start.
 */
async function handleRegistered(existing: Site, ctx: Ctx): Promise<ServeResult | undefined> {
  if (!(await isAlive(existing))) { await discardSite(existing); return undefined; }
  if (ctx.port !== undefined && ctx.port !== existing.port) {
    return failResult(`a mock site for this project is already running on port ${existing.port}; use that port or stop it first`);
  }
  const why = mismatch(existing, ctx);
  if (why === null) return reuse(existing, ctx);
  if (!existing.owned) return mismatchError(existing.port, existing.pid, why, existing.base);
  const keepBase = ctx.explicit !== undefined ? ctx.explicit.base : existing.base;
  await stopSite(existing);
  ctx.explicit = { base: keepBase };
  ctx.lan = ctx.lan || existing.lan;
  ctx.port = existing.port;
  ctx.inheritAbort = existing.abortReservation; // the host's reservation (and its release callback) outlives the restart
  if (!(await waitPortFree(existing.port))) return failResult(`port ${existing.port} was not released for the restart; try again`);
  return undefined;
}

/**
 * A same-root site of another process, found through its proof file (NOT filtered by the requested port, so an explicit other port is
 * an error instead of a second server on one cache). Reused when it matches the request, refused when it does not.
 */
async function discoverSameRoot(ctx: Ctx): Promise<ServeResult | null> {
  const found = await findAdoptable(ctx.root, ctx.rootId);
  if (!found) return null;
  if (ctx.port !== undefined && ctx.port !== found.port) {
    return failResult(`a mock site for this project is already running on port ${found.port}; use that port or stop it first`);
  }
  const why = mismatch({ lan: found.lan, base: baseOf(found.base) }, ctx);
  if (why) return mismatchError(found.port, found.pid, why, baseOf(found.base));
  return reuse(registerAdopted(ctx.root, ctx.rootId, found), ctx);
}

async function doStart(opts: StartOptions, root: string, rootId: string): Promise<ServeResult> {
  if (opts.port !== undefined && (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535)) return failResult(`invalid port ${opts.port}; use 1-65535`);
  if (opts.port !== undefined && forbiddenPorts().has(opts.port)) return failResult(`port ${opts.port} is reserved; pick another port`);
  // An explicit base is validated BEFORE anything starts; `/` means "no base" and emits no probe.
  const v = opts.base === undefined ? undefined : validateBase(opts.base);
  if (v && !v.ok) return failResult(v.error);
  const ctx: Ctx = { opts, root, rootId, explicit: v?.ok ? { base: v.base } : undefined, lan: opts.lan === true, port: opts.port };

  // 1. a site of this root already registered in this process
  for (const existing of [...sites.values()].filter((s) => s.rootId === rootId)) {
    const settled = await handleRegistered(existing, ctx);
    if (settled) return settled;
  }

  // 2. a same-root site started by another process (proof file + direct loopback health)
  const peer = await discoverSameRoot(ctx);
  if (peer) return peer;

  return freshStart(ctx);
}

async function isAlive(site: Site): Promise<boolean> {
  if (site.status === "down") return false;
  if (site.owned) return !site.exited || site.status === "starting";
  // An adopted site is the same site only while its health still names this root, pid and port (the port may have been reused).
  const h = await probeHealth(site.port, site.base ?? "/", 500);
  return h !== null && h.rootId === site.rootId && h.pid === site.pid && h.port === site.port;
}

async function reuse(site: Site, ctx: Ctx): Promise<ServeResult> {
  if (site.status === "starting") { const r = await site.ready; if (!r.ok) return r; }
  site.reuseCount++;
  const note = ctx.explicit === undefined && site.base ? REUSE_NOTE : undefined;
  return okResult(site, { reused: true, note });
}

async function stopSite(site: Site): Promise<void> {
  site.aborted = true;
  await killSiteChild(site);
  sites.delete(site.port);
  if (site.status === "starting") site.abortReservation();
  if (site.owned) removeProof(site.root, site.port);
}

/** Another process holds the start lock for this root: wait for its proof file and adopt it, else "retry". */
async function adoptFromPeer(ctx: Ctx, maxMs: number): Promise<ServeResult> {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    if (ctx.opts.signal?.aborted) return failResult("start aborted");
    const found = await discoverSameRoot(ctx);
    if (found) return found;
    await sleep(250);
  }
  return failResult(`start in progress in another process for ${ctx.root}; retry in a moment`);
}

/** The port to try next: the explicit one (busy = error naming the owner) or the next free of the fall-forward range. */
async function nextPort(ctx: Ctx, tried: Set<number>): Promise<{ port: number; skipped?: { port: number; owner: string } } | { error: string }> {
  if (ctx.port !== undefined) {
    if (sites.has(ctx.port) || (await serveDeps.portInUse(ctx.port))) return { error: `port ${ctx.port} is busy (held by ${await ownerOf(ctx.port)}); stop that process or pass another port` };
    return { port: ctx.port };
  }
  const pick = await pickFallForward(tried);
  return "error" in pick ? pick : { port: pick.port, skipped: pick.skipped[0] };
}

/** What one attempt of the start loop decided: a final result, or "try the next port". */
type Round = { done: ServeResult } | { retry: true };

async function startRound(ctx: Ctx, prep: Prep, cacheDir: string, stall: { stallMs: number; maxMs: number }, state: { tried: Set<number>; held?: { port: number; owner: string } }): Promise<Round> {
  const { opts } = ctx;
  if (opts.signal?.aborted) return { done: failResult("start aborted") };
  // Every round (lock held): a peer may have won the same root since the first discovery, or during a lost race.
  const peer = await discoverSameRoot(ctx);
  if (peer) return { done: peer };
  const next = await nextPort(ctx, state.tried);
  if ("error" in next) return { done: failResult(next.error) };
  state.held ??= next.skipped;
  const r = await attemptStart(ctx, prep, next.port, cacheDir, stall);
  if (r.lostRace) {
    if (ctx.port !== undefined) return { done: failResult(`port ${next.port} is busy (taken during start); stop that process or pass another port`) };
    state.tried.add(next.port);
    state.held ??= { port: next.port, owner: await ownerOf(next.port) };
    return { retry: true };
  }
  if (!r.result.ok) return { done: r.result };
  const note = [r.result.note, state.held ? `port ${state.held.port} is held by ${state.held.owner}; using ${next.port}` : undefined].filter(Boolean).join("; ");
  return { done: note ? { ...r.result, note } : r.result };
}

/** A start that fails after an owned restart took over the host reservation must release it (the failed site never existed to do so). */
async function freshStart(ctx: Ctx): Promise<ServeResult> {
  const r = await freshStartInner(ctx);
  if (!r.ok) ctx.inheritAbort?.();
  return r;
}

async function freshStartInner(ctx: Ctx): Promise<ServeResult> {
  const { opts, root } = ctx;
  const stall = resolveReadyTimeouts(opts.readyTimeoutMs);
  if (opts.signal?.aborted) return failResult("start aborted");
  try { opts.onStage?.("preparing", { port: ctx.port ?? DEFAULT_MOCK_SITE_PORT, root }); } catch { /* progress sink only */ }
  const prep = await prepareMockSite(root);
  if (!prep.ok) return failResult(prep.error);
  if (ctx.explicit?.base && !prep.baseFlag) {
    return failResult(`the ${prep.adapter} launcher adapter cannot apply a base path; start without \`base\` (the site is served at the root)`);
  }
  const cacheDir = cacheDirOf(root);
  const lock = acquireStartLock(cacheDir, stall.maxMs);
  if (!lock) return adoptFromPeer(ctx, stall.maxMs);
  try {
    const state: { tried: Set<number>; held?: { port: number; owner: string } } = { tried: new Set() };
    for (;;) {
      const round = await startRound(ctx, prep, cacheDir, stall, state);
      if ("done" in round) return round.done;
    }
  } finally {
    lock.release();
  }
}

type Prep = Extract<Awaited<ReturnType<typeof prepareMockSite>>, { ok: true }>;

async function attemptStart(ctx: Ctx, prep: Prep, port: number, cacheDir: string, stall: { stallMs: number; maxMs: number }): Promise<{ result: ServeResult; lostRace?: false } | { lostRace: true; result: ServeResult }> {
  const { opts, root, rootId } = ctx;
  const cacheExisted = fs.existsSync(path.join(cacheDir, "deps", "_metadata.json"));
  let base: string | null = ctx.explicit ? ctx.explicit.base : null;
  let note: string | undefined;
  let abortReservation: () => void = ctx.inheritAbort ?? (() => {});
  if (ctx.explicit === undefined && prep.baseFlag && opts.events) {
    const r = await reserveBase(opts.events, port);
    base = r.base;
    abortReservation = r.abort;
    if (r.why) note = `base reservation unavailable: ${r.why}; the site starts at the root`;
  }
  const ip = ctx.lan ? lanIp() : null;
  const site: Site = {
    port, root, rootId, lan: ctx.lan, base, child: null, pid: null, owned: true, startedAt: Date.now(), stage: "preparing", status: "starting",
    ready: undefined as unknown as Promise<ServeResult>, launcher: prep.launcher, config: prep.config, generated: prep.generated, baseFlag: prep.baseFlag,
    forceFlag: prep.forceFlag, lockFlag: prep.lockFlag, abortReservation, aborted: false, expectExit: false, exited: false, tail: "", progressAt: Date.now(), restarts: 0,
    reuseCount: 0, lanIp: ip, lanStale: false, warm: "skipped", failedProbes: 0,
  };
  let resolveReady!: (r: ServeResult) => void;
  site.ready = new Promise<ServeResult>((r) => { resolveReady = r; });
  sites.set(port, site);
  const onAbort = () => { site.aborted = true; void killSiteChild(site); };
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  const finish = async (res: ServeResult, lost = false) => {
    opts.signal?.removeEventListener("abort", onAbort);
    if (!res.ok) await discardSite(site);
    resolveReady(res);
    return lost ? { lostRace: true as const, result: res } : { result: res };
  };
  if (opts.signal?.aborted) { site.aborted = true; return finish(failResult("start aborted")); } // aborted while the reservation was pending

  spawnChild(site, false);
  const served = await waitServing(site, stall, opts.onStage);
  if (!served.ok) {
    // The launcher refused the port itself (strictPort): somebody took it between the free check and the spawn.
    const lost = /already in use|EADDRINUSE|port \d+ is in use/i.test(site.tail) && site.exited;
    if (lost) { abortReservation(); return finish(failResult(served.error), true); }
    return finish(failResult(served.error));
  }
  if (cacheExisted) {
    const w = await warmUp(site, stall, opts.onStage);
    if (!w.ok) return finish(failResult(w.error));
  }
  // A stop / abort during `warm` kills the child; a warm timeout must not turn that into a handed-out URL.
  if (site.aborted || site.exited) return finish(failResult(site.aborted ? `start aborted (port ${site.port})` : `mock site exited during start (port ${site.port}):\n${site.tail.trim()}`));
  site.status = "up";
  setStage(site, "ready", opts.onStage);
  const res = okResult(site, { note });
  return finish(res);
}

// ── stop ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type StopResult = { stopped: true } | { stopped: false; error?: string };

export async function stopMockSite(port: number): Promise<StopResult> {
  const site = sites.get(port);
  if (!site) {
    const c = children.get(port);
    if (!c) return { stopped: false };
    await killChild(c);
    children.delete(port);
    return { stopped: true };
  }
  if (!site.owned) return { stopped: false, error: `the mock site on port ${port} was started by another process, pid ${site.pid}; it was not stopped` };
  await stopSite(site);
  return { stopped: true };
}

export async function stopAllMockSites(): Promise<void> {
  await Promise.all([...sites.values()].filter((s) => s.owned).map((s) => stopSite(s)));
  await Promise.all([...children.values()].map((c) => killChild(c)));
  children.clear();
  for (const [port, s] of sites) if (!s.owned) sites.delete(port);
}

// ── restart (heartbeat / resume) ────────────────────────────────────────────────────────────────────────────────────────

/**
 * Restart an owned site once (same args, resolved base kept so no reservation event is emitted). Waits up to 5 s for the port to be
 * released (a declared launcher may leave a grandchild holding it); otherwise the site is `down` naming the holder and the
 * reservation signal is aborted.
 */
export async function restartOwnedSite(site: Site, onStage?: StartOptions["onStage"]): Promise<boolean> {
  if (!site.owned || site.aborted) return false;
  site.restarts++;
  site.status = "starting";
  site.warm = "skipped"; // a restart is not the start whose warm result / down reason these labels describe
  site.downReason = undefined;
  let resolveReady!: (r: ServeResult) => void;
  site.ready = new Promise<ServeResult>((r) => { resolveReady = r; });
  const down = async (why: string): Promise<boolean> => {
    site.status = "down";
    site.downReason = why;
    site.abortReservation();
    resolveReady(failResult(why));
    return false;
  };
  await killSiteChild(site);
  if (site.aborted) return down("the site was stopped during the restart");
  if (!(await waitPortFree(site.port))) return down(`port ${site.port} is still held by ${describeOwner(await serveDeps.findPortOwner(site.port).catch(() => null))}; the site could not be restarted`);
  if (site.aborted) return down("the site was stopped during the restart");
  spawnChild(site, false);
  setStage(site, "spawned", onStage); // the only writer of `progressAt`: the restart's stall clock starts now, not at the last pre-sleep output
  const r = await waitServing(site, resolveReadyTimeouts(), onStage);
  if (!r.ok) { await killSiteChild(site); return down(r.error); }
  site.status = "up";
  site.failedProbes = 0;
  setStage(site, "ready", onStage);
  resolveReady(okResult(site, { reused: true }));
  return true;
}
