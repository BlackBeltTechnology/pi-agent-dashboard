/**
 * Status and sleep/resume handling for the mock sites of one pi session: `serve_mock_site{status:true}` reports URL, owner, stage,
 * optimizer health, recent page errors and a fresh LAN URL per site with a one-line verdict; a 5 s heartbeat notices a suspended
 * process (gap > 20 s), re-probes every owned site and restarts a dead one once. Erasable-only TypeScript (jiti gate).
 * See change: harden-mock-site-lifecycle (design D9, D10).
 */
import * as path from "node:path";
import { readProofs, rootIdOf, type SiteProof } from "./mock-site/root-id.mjs";
import { type HealthDoc, lanIp, probe, probeHealth, restartOwnedSite, type Site, sites } from "./mock-site-serve.js";

const HEARTBEAT_MS = 5_000;
const RESUME_GAP_MS = 20_000;
export const MAX_RESTARTS_PER_SITE = 3;

type Verdict = "healthy" | "starting" | "down" | `degraded: ${string}`;

export interface SiteStatus {
  port: number;
  root: string;
  owned: boolean;
  pid: number | null;
  stage: string;
  uptimeSeconds: number;
  local: string;
  lan: string | null;
  lanStale: boolean;
  /** `unverified` for a reused/adopted site under a base whose host reservation belongs to another session (T1). */
  reservation: "unverified" | null;
  warm: string;
  /** Why the site is down when a restart failed (e.g. the port holder). */
  downReason?: string;
  optimizer: NonNullable<HealthDoc["optimizer"]> | null;
  pageErrors: { kind: string; message: string }[];
  verdict: Verdict;
}

const rank = (v: Verdict): number => (v === "down" ? 3 : v.startsWith("degraded") ? 2 : v === "starting" ? 1 : 0);

async function verdictOf(site: Site, health: HealthDoc | null, answering: boolean): Promise<Verdict> {
  if (site.status === "starting") return "starting";
  if (site.status === "down" || (site.owned && site.exited)) return "down";
  if (!answering) {
    // The heartbeat owns the consecutive-probe count (a status query must not push a site toward its restart).
    return site.failedProbes >= 1 ? "down" : "degraded: not answering; check again in a few seconds, then restart the site if it stays unreachable";
  }
  const opt = health?.optimizer;
  if (opt?.degraded) return `degraded: ${opt.degraded}`;
  if (health?.pageErrors?.length) return `degraded: page reported "${health.pageErrors[health.pageErrors.length - 1].message.slice(0, 120)}"; reload the page and check the browser console`;
  if (site.warm.startsWith("degraded")) return `degraded: ${site.warm.slice(10)}; open the site log`;
  return "healthy";
}

function describe(s: SiteStatus): string[] {
  const lines = [
    `Mock site on port ${s.port} (${s.owned ? "owned" : `started by another process, pid ${s.pid}`}) for ${s.root}`,
    `  local: ${s.local}`,
    ...(s.lan ? [`  LAN:   ${s.lan}${s.lanStale ? "  (the LAN address changed since this site was started; use this one)" : ""}`] : []),
    `  stage: ${s.stage}, up ${s.uptimeSeconds} s, warm: ${s.warm}`,
  ];
  if (s.reservation) lines.push(`  reservation: ${s.reservation} (held by the session that started the base)`);
  if (s.optimizer) lines.push(`  optimizer: ${s.optimizer.outdated} outdated, ${s.optimizer.processing} processing-error, ${s.optimizer.outdatedRequest} outdated-request, ${s.optimizer.restarts} forced re-optimize`);
  for (const e of s.pageErrors) lines.push(`  page error (${e.kind}, client-reported): ${e.message}`);
  if (s.downReason) lines.push(`  down: ${s.downReason}`);
  lines.push(`  health: ${s.verdict}`);
  return lines;
}

/** A status row for one site: probe it now and derive the verdict. */
async function statusOf(site: Site): Promise<SiteStatus> {
  const base = site.base;
  const health = site.status === "starting" ? null : await probeHealth(site.port, base ?? "/", 1500);
  // The answering process must be THIS site: a proof file can outlive its process and the port can be taken by another project's site.
  const sameSite = health !== null && (site.owned || (health.rootId === site.rootId && health.pid === site.pid && health.port === site.port));
  const answering = sameSite || site.status === "starting" || (health === null && (await probe(site.port, base ?? "/")));
  const freshIp = site.lan ? lanIp() : null;
  site.lanStale = site.lan && freshIp !== site.lanIp;
  const at = base ?? "";
  return {
    port: site.port, root: site.root, owned: site.owned, pid: site.pid, stage: site.stage, uptimeSeconds: Math.round((Date.now() - site.startedAt) / 1000),
    local: `http://localhost:${site.port}${at}`, lan: freshIp ? `http://${freshIp}:${site.port}${at}` : null, lanStale: site.lanStale,
    reservation: base && (site.reuseCount > 0 || !site.owned) ? "unverified" : null, warm: site.warm, ...(site.downReason ? { downReason: site.downReason } : {}),
    optimizer: health?.optimizer ?? null, pageErrors: (health?.pageErrors ?? []).slice(-3).map((e) => ({ kind: e.kind, message: e.message })),
    verdict: await verdictOf(site, health, answering),
  };
}

/** A same-root site of an ended session or another process, known only through its proof file. */
function orphanSite(root: string, p: SiteProof): Site {
  return {
    port: p.port, root, rootId: rootIdOf(root), lan: p.lan, base: p.base === "/" ? null : p.base, child: null, pid: p.pid, owned: false, startedAt: p.startedAt || Date.now(),
    stage: "ready", status: "up", ready: Promise.resolve({ ok: false, error: "" }), launcher: "", config: "", generated: "", baseFlag: null, forceFlag: null, lockFlag: null,
    abortReservation: () => {}, aborted: false, expectExit: false, exited: false, tail: "", progressAt: Date.now(), restarts: 0, reuseCount: 0,
    lanIp: p.lan ? lanIp() : null, lanStale: false, warm: "skipped", failedProbes: 0,
  };
}

/** The report text: one block per site and a closing verdict line (the worst one). */
function statusText(out: SiteStatus[], root: string | undefined, port: number | undefined): string {
  if (out.length === 0) return `No mock site is known${root ? ` for ${root}` : ""}${port !== undefined ? ` on port ${port}` : ""}. Nothing to check; start one with serve_mock_site{}.`;
  const worst = out.reduce((a, b) => (rank(b.verdict) > rank(a.verdict) ? b : a)).verdict;
  const stageNote = worst === "starting" ? ` (stage ${out.find((s) => s.verdict === "starting")?.stage})` : "";
  const lines = out.flatMap((s, i) => [...(i ? [""] : []), ...describe(s)]);
  lines.push("", `verdict: ${worst}${stageNote}`);
  return lines.join("\n");
}

/** @param opts.dir project root filter; opts.port port filter. */
export async function mockSiteStatus(opts: { dir?: string; port?: number } = {}): Promise<{ sites: SiteStatus[]; text: string }> {
  const root = opts.dir ? path.resolve(opts.dir) : undefined;
  const rootId = root ? rootIdOf(root) : undefined;
  const known: Site[] = [...sites.values()].filter((s) => (opts.port === undefined || s.port === opts.port) && (rootId === undefined || s.rootId === rootId));
  const out: SiteStatus[] = [];
  for (const site of known) out.push(await statusOf(site));
  if (root) {
    for (const p of readProofs(root)) {
      if ((opts.port !== undefined && p.port !== opts.port) || sites.has(p.port)) continue;
      out.push(await statusOf(orphanSite(root, p)));
    }
  }
  return { sites: out, text: statusText(out, root, opts.port) };
}

/** One heartbeat check of an owned site; two consecutive failed probes restart it once (cap 3 per site). */
async function checkSite(site: Site, resumed: boolean): Promise<void> {
  if (!site.owned || site.aborted || site.status === "starting") return;
  if (resumed && site.lan) site.lanStale = lanIp() !== site.lanIp; // re-resolve the LAN address
  if (!resumed && site.failedProbes === 0) return;
  const alive = !site.exited && (await probe(site.port, site.base ?? "/"));
  if (alive) { site.failedProbes = 0; return; }
  site.failedProbes++;
  if (site.failedProbes >= 2 && site.restarts < MAX_RESTARTS_PER_SITE) {
    // A failed restart ends the recovery episode (the site stays `down` with its reason); the next resume starts a new one.
    if (!(await restartOwnedSite(site))) site.failedProbes = 0;
  }
}

/**
 * Notice a suspended process: an unref'd interval whose tick gap exceeds 20 s marks a resume (a gap can also be event-loop
 * starvation, so ONE failed probe is never enough). Every owned site is probed on the gap tick and again on the next; two
 * consecutive failures restart it once (cap 3 per site). Returns the stop function (called on `session_shutdown`).
 */
export function startMockSiteHeartbeat(opts: { intervalMs?: number; gapMs?: number } = {}): () => void {
  const gapMs = opts.gapMs ?? RESUME_GAP_MS;
  let last = Date.now();
  let busy = false;
  const tick = async () => {
    const now = Date.now();
    const resumed = now - last > gapMs;
    last = now;
    if (busy) return;
    busy = true;
    try {
      for (const site of [...sites.values()]) await checkSite(site, resumed);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => { void tick(); }, opts.intervalMs ?? HEARTBEAT_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
