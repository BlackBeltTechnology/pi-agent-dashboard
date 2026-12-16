/**
 * Capture orchestration — pure / injectable functions. The Playwright driver
 * (capture.spec.ts) and the runner (run.mjs) stay thin around these.
 * Seam: "capture orchestration functions". See change: add-end-user-docs (Decision 4).
 */

import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { FeatureNode, Loc, ShotTarget, Step, StillMock, ThemeId, ViewportId } from "../src/docs-registry.js";
import { type Box, type FrameEntry, type FrameManifest, sortFrameManifest, type ViewportEntry } from "../src/frames-manifest.ts";
import type { Boot, CapturePlan } from "./plan.js";

// ── Route placeholders ───────────────────────────────────────────────────

const FIXTURE_BOARD = "/fixtures/openspec-board";

function folderRoute(cwd: string, sub: string): string {
  return `/folder/${Buffer.from(cwd).toString("base64url")}/${sub}`;
}

/** Expand `{fixtureGit}`, `{fixtureBoard}` and `{folder:<abs>:<sub>}`. */
export function resolveRoute(route: string, fixtureGit = "/fixtures/sample-git"): string {
  return route
    .replace(/\{folder:([^:}]+):([^}]*)\}/g, (_, cwd: string, sub: string) => folderRoute(cwd, sub))
    .replace(/\{fixtureGit\}/g, fixtureGit)
    .replace(/\{fixtureBoard\}/g, FIXTURE_BOARD);
}

// ── Target runner over an injected driver ────────────────────────────────

/** The browser operations a target needs; implemented over Playwright in capture.spec.ts. */
export interface Driver {
  goto(url: string): Promise<void>;
  waitVisible(loc: Loc, timeoutMs: number): Promise<void>;
  isVisible(loc: Loc): Promise<boolean>;
  click(loc: Loc): Promise<void>;
  fill(loc: Loc, text: string): Promise<void>;
  type(loc: Loc, text: string): Promise<void>;
  press(key: string): Promise<void>;
  waitText(loc: Loc, pattern: RegExp, timeoutMs: number): Promise<void>;
  scrollIntoView(loc: Loc): Promise<void>;
  settle(ms: number): Promise<void>;
  dirty(relPath: string): Promise<void>;
  /** Bounding box of `loc` in the page's CSS pixels, or null when it is not on screen. */
  box(loc: Loc): Promise<Box | null>;
  /**
   * Record the CURRENT page state as a dark + light frame pair (one application
   * state, theme flipped by colour-scheme emulation) and return the files it wrote
   * (relative to `frames/`). `req.crop` marks a cutout region.
   */
  recordFrame(req: RecordRequest): Promise<RecordedFrame>;
  /** True when the shell rendered its empty state (dead route). */
  isDeadRoute(): Promise<boolean>;
  /**
   * Still targets only (`ShotTarget.still`): write the CURRENT page state as `<theme>/<target>.webp` light + dark
   * (element screenshot when `req.crop`) and return the screenshot size.
   */
  recordStill?(req: StillRequest): Promise<{ width: number; height: number }>;
}

interface StillRequest {
  target: string;
  crop?: Loc;
}

export interface RecordRequest {
  target: string;
  viewport: ViewportId;
  /** 1-based frame number within the target and viewport. */
  n: number;
  /** Cutout region of a component/dialog target. */
  crop?: Loc;
}

export interface RecordedFrame {
  files: Record<ThemeId, string>;
  /** Recorded layout size (the iframe is laid out at exactly this size). */
  width: number;
  height: number;
  crop?: Box;
}

const STEP_TIMEOUT = 8_000;

export interface TargetResult {
  status: "ok" | "missing";
  reason?: string;
  /** Manifest entry for this target and viewport; present only when `ok`. */
  entry?: ViewportEntry;
}

async function runStep(d: Driver, step: Step, timeoutMs: number): Promise<void> {
  if ("goto" in step) return d.goto(resolveRoute(step.goto));
  if ("click" in step) return d.click(step.click);
  if ("fill" in step) return d.fill(step.fill, step.text);
  if ("type" in step) return d.type(step.type, step.text);
  if ("press" in step) return d.press(step.press);
  if ("waitFor" in step) return d.waitVisible(step.waitFor, step.timeout ?? timeoutMs);
  if ("waitForText" in step) return d.waitText(step.waitForText, new RegExp(step.pattern), timeoutMs);
  if ("ensureOpen" in step) {
    if (!(await d.isVisible(step.ensureOpen))) await d.click(step.open);
    return d.waitVisible(step.ensureOpen, timeoutMs);
  }
  if ("scrollIntoView" in step) return d.scrollIntoView(step.scrollIntoView);
  if ("settle" in step) return d.settle(step.settle);
  if ("dirty" in step) return d.dirty(step.dirty);
  throw new Error(`unknown step ${JSON.stringify(step)}`);
}

export interface RunTargetOpts {
  /** Staging root of `frames/`; frames written by a failed run are removed from it. */
  stagingDir: string;
  timeoutMs?: number;
}

async function reachReady(d: Driver, target: ShotTarget, timeoutMs: number): Promise<void> {
  await d.goto(resolveRoute(target.route));
  for (const step of target.setup ?? []) await runStep(d, step, timeoutMs);
  for (const step of target.openVia ?? []) await runStep(d, step, timeoutMs);
  try {
    await d.waitVisible(target.ready, timeoutMs);
  } catch (err) {
    if (await d.isDeadRoute()) throw new Error(`route resolved to the shell empty state (${target.route})`);
    throw new Error(`ready locator never appeared: ${JSON.stringify(target.ready)} (${(err as Error).message.split("\n")[0]})`);
  }
  if (target.kind !== "view") await d.waitVisible({ testid: target.testid! }, timeoutMs);
}

/** Record-then-act (design D2): frame k is taken BEFORE step k's `do`; the outcome frame closes the walk. */
async function recordWalk(d: Driver, target: ShotTarget, viewport: ViewportId, timeoutMs: number, written: string[]): Promise<ViewportEntry> {
  const walk = target.walk!;
  const frames: FrameEntry[] = [];
  let size = { width: 0, height: 0 };
  for (const [i, step] of walk.steps.entries()) {
    try {
      await d.waitVisible(step.target, timeoutMs);
    } catch (err) {
      throw new Error(`walk step ${i + 1} target never appeared: ${JSON.stringify(step.target)} (${(err as Error).message.split("\n")[0]})`);
    }
    const focus = (await d.box(step.target)) ?? undefined;
    const rec = await d.recordFrame({ target: target.name, viewport, n: i + 1 });
    written.push(...Object.values(rec.files));
    size = { width: rec.width, height: rec.height };
    frames.push({ files: rec.files, caption: step.caption, ...(focus ? { focus } : {}) });
    try {
      for (const act of step.do) await runStep(d, act, timeoutMs);
    } catch (err) {
      throw new Error(`walk step ${i + 1} action failed: ${(err as Error).message.replace(/\u001b\[[0-9;]*m/g, "").split("\n")[0]}`);
    }
  }
  const outcome = await d.recordFrame({ target: target.name, viewport, n: walk.steps.length + 1 });
  written.push(...Object.values(outcome.files));
  frames.push({ files: outcome.files, caption: walk.outcome });
  return { width: outcome.width || size.width, height: outcome.height || size.height, frames };
}

/**
 * Best-effort `cleanup` after a successful record: a failure keeps the frame (it is already good) but is
 * reported on stderr, because a cleanup that silently fails leaves state that breaks the boot's later targets.
 */
async function runCleanup(d: Driver, target: ShotTarget, timeoutMs: number): Promise<void> {
  try {
    for (const step of target.cleanup ?? []) await runStep(d, step, timeoutMs);
  } catch (err) {
    console.error(`capture: cleanup of ${target.name} failed: ${(err as Error).message.split("\n")[0]}`);
  }
}

/**
 * Reach one target and record it as frames. Never writes a frame for a target it
 * could not prove is on screen: a failure removes what it wrote and is MISSING with a reason.
 * A walk target records the animated walk on desktop; its other viewports are plain stills.
 */
export async function runTarget(d: Driver, target: ShotTarget, viewport: ViewportId, opts: RunTargetOpts): Promise<TargetResult> {
  const timeoutMs = opts.timeoutMs ?? STEP_TIMEOUT;
  const written: string[] = [];
  try {
    await reachReady(d, target, timeoutMs);
    if (target.still) {
      if (!d.recordStill) throw new Error("driver cannot record stills");
      const { width, height } = await d.recordStill({ target: target.name, ...(target.still.crop ? { crop: target.still.crop } : {}) });
      return { status: "ok", entry: { width, height, frames: [] } };
    }
    if (target.walk && viewport === "desktop") {
      const entry = await recordWalk(d, target, viewport, timeoutMs, written);
      await runCleanup(d, target, timeoutMs);
      return { status: "ok", entry };
    }
    const rec = await d.recordFrame({ target: target.name, viewport, n: 1, ...(target.kind !== "view" ? { crop: { testid: target.testid! } } : {}) });
    written.push(...Object.values(rec.files));
    await runCleanup(d, target, timeoutMs);
    return { status: "ok", entry: { width: rec.width, height: rec.height, ...(rec.crop ? { crop: rec.crop } : {}), frames: [{ files: rec.files }] } };
  } catch (err) {
    for (const rel of written) rmSync(join(opts.stagingDir, rel), { force: true });
    // eslint-disable-next-line no-control-regex -- Playwright wraps assertion messages in ANSI colour codes
    const reason = (err as Error).message.replace(/\u001b\[[0-9;]*m/g, "").split("\n")[0].slice(0, 200);
    return { status: "missing", reason };
  }
}

// ── Stills (welcome tutorial set) ────────────────────────────────────────

const NOW_TOKEN = /^\$now(?:\+(\d+))?$/;

/** Deep-copy a mock body replacing `"$now"` / `"$now+<ms>"` strings with the fixture clock's epoch ms. */
function resolveMockBody(value: unknown, nowMs: number): unknown {
  if (typeof value === "string") {
    const m = NOW_TOKEN.exec(value);
    return m ? nowMs + Number(m[1] ?? 0) : value;
  }
  if (Array.isArray(value)) return value.map((v) => resolveMockBody(v, nowMs));
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveMockBody(v, nowMs)]));
  return value;
}

export const resolveMocks = (mocks: readonly StillMock[], nowMs: number): StillMock[] => mocks.map((m) => ({ url: m.url, json: resolveMockBody(m.json, nowMs) }));

/** Staged / shipped still path under the stills root: `<light|dark>/<id>.webp`. */
export const stillPath = (theme: ThemeId, id: string): string => `${theme}/${id}.webp`;

/** Largest accepted still: a bigger one means the capture grabbed something other than the intended crop. */
const MAX_STILL_BYTES = 600 * 1024;

const isWebp = (buf: Buffer): boolean => buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";

export interface PromoteStillsArgs {
  stagingDir: string;
  /** e.g. `packages/server/welcome/shots/en`; replaced atomically. */
  outDir: string;
  /** Every id the set must have produced, in both themes. */
  ids: string[];
}

/** Problems of one staged still: missing, not a WebP, over budget. */
function stillProblem(file: string, rel: string): string | null {
  if (!existsSync(file)) return `${rel}: not produced`;
  const buf = readFileSync(file);
  if (!isWebp(buf)) return `${rel}: not a WebP`;
  return buf.length > MAX_STILL_BYTES ? `${rel}: ${buf.length} bytes exceeds ${MAX_STILL_BYTES}` : null;
}

/** Promote the staged stills only when every id × theme exists, is a WebP and within the budget; otherwise leave `outDir` untouched. */
export function promoteStills(a: PromoteStillsArgs): { promoted: boolean; errors: string[] } {
  const expected = a.ids.flatMap((id) => (["light", "dark"] as const).map((theme) => stillPath(theme, id)));
  const errors = expected.flatMap((rel) => stillProblem(join(a.stagingDir, rel), rel) ?? []);
  const wanted = new Set(expected);
  const staged = existsSync(a.stagingDir) ? listFiles(a.stagingDir) : [];
  errors.push(...staged.filter((rel) => !wanted.has(rel)).map((rel) => `${rel}: unexpected file`));
  if (errors.length) return { promoted: false, errors };
  const next = `${a.outDir}.new-${process.pid}`;
  const old = `${a.outDir}.old-${process.pid}`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(dirname(next), { recursive: true });
  cpSync(a.stagingDir, next, { recursive: true });
  if (existsSync(a.outDir)) renameSync(a.outDir, old);
  renameSync(next, a.outDir);
  rmSync(old, { recursive: true, force: true });
  return { promoted: true, errors: [] };
}

// ── Session inventory ────────────────────────────────────────────────────

export interface InventoryResult {
  ok: boolean;
  /** In the store, not in the manifest. */
  unexpected: string[];
  /** In the manifest, not in the store. */
  missing: string[];
}

export function compareInventory(storeIds: Iterable<string>, manifestIds: Iterable<string>): InventoryResult {
  const store = new Set(storeIds);
  const manifest = new Set(manifestIds);
  const unexpected = [...store].filter((id) => !manifest.has(id)).sort();
  const missing = [...manifest].filter((id) => !store.has(id)).sort();
  return { ok: unexpected.length === 0 && missing.length === 0, unexpected, missing };
}

export function describeInventory(r: InventoryResult): string {
  const parts: string[] = [];
  if (r.unexpected.length) parts.push(`sessions not in the fixture manifest: ${r.unexpected.join(", ")}`);
  if (r.missing.length) parts.push(`fixture sessions absent from the store: ${r.missing.join(", ")}`);
  return parts.join("; ");
}

// ── Staging → live promotion ─────────────────────────────────────────────

const REF = /(?:css|assets)\/[\w./-]*\w/g;

function listFiles(root: string, rel = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(root, rel))) {
    const next = rel ? `${rel}/${entry}` : entry;
    if (statSync(join(root, next)).isDirectory()) out.push(...listFiles(root, next));
    else out.push(next);
  }
  return out;
}

const sha = (buf: Buffer): string => createHash("sha256").update(buf).digest("hex");

/**
 * Remove stylesheets and assets no frame reaches (frame → sheet → asset, design D8) and
 * return the manifest with `files` = exactly the kept files. `manifest.json` is not listed.
 */
function gcStaged(stagingDir: string, manifest: FrameManifest): FrameManifest {
  const all = listFiles(stagingDir).filter((f) => f !== "manifest.json");
  const present = new Set(all);
  const seen = new Set<string>();
  const queue = all.filter((f) => f.endsWith(".html"));
  while (queue.length) {
    const file = queue.pop()!;
    if (!/\.(?:html|css)$/.test(file)) continue;
    for (const m of readFileSync(join(stagingDir, file), "utf8").matchAll(REF)) {
      const ref = m[0];
      if (present.has(ref) && !seen.has(ref)) {
        seen.add(ref);
        queue.push(ref);
      }
    }
  }
  const files: Record<string, string> = {};
  for (const f of all) {
    if (/^(?:css|assets)\//.test(f) && !seen.has(f)) rmSync(join(stagingDir, f), { force: true });
    else files[f] = sha(readFileSync(join(stagingDir, f)));
  }
  return sortFrameManifest({ files, targets: manifest.targets });
}

export interface PromoteArgs {
  stagingDir: string;
  stagedManifest: FrameManifest;
  /** `packages/docs-site/frames`. */
  liveDir: string;
  /** `frames/manifest.json`. */
  liveManifestPath: string;
  /** Runs the frame check against the staged tree; returns violations. */
  check: (dir: string, manifest: FrameManifest) => string[];
}

/** Promote only when the staged tree passes the check; otherwise leave live outputs untouched. */
export function promoteStaged(a: PromoteArgs): { promoted: boolean; errors: string[] } {
  const manifest = gcStaged(a.stagingDir, a.stagedManifest);
  const errors = a.check(a.stagingDir, manifest);
  if (errors.length) return { promoted: false, errors };
  const old = `${a.liveDir}.old-${process.pid}`;
  if (existsSync(a.liveDir)) renameSync(a.liveDir, old);
  try {
    mkdirSync(dirname(a.liveDir), { recursive: true });
    cpSync(a.stagingDir, a.liveDir, { recursive: true });
    writeFileSync(a.liveManifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  } catch (err) {
    rmSync(a.liveDir, { recursive: true, force: true });
    if (existsSync(old)) renameSync(old, a.liveDir);
    throw err;
  }
  rmSync(old, { recursive: true, force: true });
  return { promoted: true, errors: [] };
}

/** Merge the per-boot manifest pieces (`targets` only) into one staged manifest. */
export function mergeBootManifests(pieces: FrameManifest["targets"][]): FrameManifest {
  const targets: FrameManifest["targets"] = {};
  for (const piece of pieces) {
    for (const [name, vps] of Object.entries(piece)) targets[name] = { ...targets[name], ...vps };
  }
  return sortFrameManifest({ files: {}, targets });
}

// ── Harness launcher ─────────────────────────────────────────────────────

/** Env vars that would pin or redirect the harness to another instance. */
const HARNESS_OVERRIDE_VARS = [
  "DASHBOARD_PORT", "PI_GATEWAY_PORT", "HOST_CWD", "COMPOSE_PROJECT_NAME", "TEST_IMAGE_TAG",
  "PW_E2E_PORT", "PW_GATEWAY_PORT", "PW_E2E_USE_RUNNING",
  // Would oversubscribe the daemon past test-up.sh's capacity refusal, or capture against a compose overlay.
  "PI_HARNESS_ALLOW_OVERSUBSCRIBE", "TEST_EXTRA_COMPOSE",
] as const;

export interface LauncherInvocation {
  cwd: string;
  env: Record<string, string>;
  up: string[];
  down: string[];
  stateFile: string;
}

/**
 * docker/test-up.sh derives project, ports and state from $PWD, so a dedicated
 * instance is selected by running it from a dedicated directory.
 */
export function launcherInvocation(pkgDir: string, env: NodeJS.ProcessEnv, bootEnv: Record<string, string> = {}): LauncherInvocation {
  const repo = resolve(pkgDir, "..", "..");
  const cwd = resolve(pkgDir, "capture", ".harness");
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined && !(HARNESS_OVERRIDE_VARS as readonly string[]).includes(k)) clean[k] = v;
  }
  clean.PI_E2E_SEED = "1";
  Object.assign(clean, bootEnv);
  return {
    cwd,
    env: clean,
    up: [join(repo, "docker", "test-up.sh"), "-d", "--build"],
    down: [join(repo, "docker", "test-down.sh")],
    stateFile: join(cwd, ".pi-test-harness.json"),
  };
}

type MaybePromise<T> = T | Promise<T>;

export interface CaptureDeps {
  up(boot: Boot): MaybePromise<{ status: number; output: string }>;
  seed(boot: Boot): MaybePromise<void>;
  capture(boot: Boot): MaybePromise<number>;
  down(boot: Boot): MaybePromise<void>;
}

export interface OrchestrateResult {
  status: number;
  message: string;
  /** Boots whose harness was started (launch accepted). */
  booted: number;
}

/**
 * Run the plan: a FRESH harness per boot (up → seed → capture), teardown always.
 * A refused launch stops the run before any seed; a failed capture is recorded and the
 * remaining boots still run so the MISSING report is complete. See design D3.
 */
export async function orchestrate(deps: CaptureDeps, plan: CapturePlan): Promise<OrchestrateResult> {
  let status = 0;
  let booted = 0;
  const failures: string[] = [];
  for (const [i, boot] of plan.boots.entries()) {
    const label = `${boot.kind} ${boot.profile}${boot.kind === "walk" ? ` ${boot.targets[0].name}` : ""} (#${i + 1})`;
    const up = await deps.up(boot);
    if (up.status !== 0) {
      await deps.down(boot);
      return { status: up.status || 1, message: `harness launch refused for ${label}: ${up.output.trim()}`, booted };
    }
    booted++;
    try {
      await deps.seed(boot);
      const code = await deps.capture(boot);
      if (code !== 0) {
        status ||= code;
        failures.push(`${label}: capture failed (${code})`);
      }
    } finally {
      await deps.down(boot);
    }
  }
  return { status, message: status === 0 ? "capture complete" : failures.join("; "), booted };
}

// ── Plugin activation gate (design D14) ──────────────────────────────────

export interface PluginGateDeps {
  /** Which of the expected plugins are not active right now. */
  inactive(): MaybePromise<string[]>;
  /** Restart the container (enablement is env-seeded, so it is re-applied on boot) and re-seed. */
  restartContainer(): MaybePromise<void>;
}

/** Check once; restart the container once when something is inactive; report what is still inactive. */
export async function ensurePluginsActive(deps: PluginGateDeps): Promise<{ ok: boolean; inactive: string[]; containerRestarts: number }> {
  let inactive = await deps.inactive();
  if (inactive.length === 0) return { ok: true, inactive, containerRestarts: 0 };
  await deps.restartContainer();
  inactive = await deps.inactive();
  return { ok: inactive.length === 0, inactive, containerRestarts: 1 };
}

/** MISSING rows for every registry target owned by a plugin that never became active. */
export function pluginMissingRows(registry: FeatureNode[], inactivePackages: string[]): Array<{ name: string; reason: string }> {
  const rows: Array<{ name: string; reason: string }> = [];
  const visit = (n: FeatureNode): void => {
    for (const t of n.shots) {
      if (t.plugin && inactivePackages.includes(t.plugin)) rows.push({ name: t.name, reason: `plugin ${t.plugin} stayed inactive after a container restart` });
    }
    for (const c of n.children ?? []) visit(c);
  };
  for (const n of registry) visit(n);
  return rows;
}

// ── Fixture clock anchor ─────────────────────────────────────────────────

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** Minute-rounded anchor and per-session mtimes (`anchor - offset`). */
export function seedMtimes(offsetsMs: Record<string, number>, now: Date): { anchor: number; mtimes: Record<string, number> } {
  const anchor = Math.floor(now.getTime() / 60_000) * 60_000;
  const mtimes: Record<string, number> = {};
  for (const [id, offset] of Object.entries(offsetsMs)) {
    if (!(offset >= 0 && offset < MAX_AGE_MS)) throw new Error(`fixture ${id}: age offset ${offset}ms must be in [0, 30 days)`);
    mtimes[id] = anchor - offset;
  }
  return { anchor, mtimes };
}

