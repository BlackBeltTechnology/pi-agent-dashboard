/**
 * Capture orchestration — pure / injectable functions. The Playwright driver
 * (capture.spec.ts) and the runner (run.mjs) stay thin around these.
 * Seam: "capture orchestration functions". See change: add-end-user-docs (Decision 4).
 */

import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Loc, ShotTarget, Step } from "../src/docs-registry.js";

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
  /** Screenshot the element (loc) or the viewport (null) to `file`. */
  screenshot(file: string, loc: Loc | null): Promise<void>;
  /** True when the shell rendered its empty state (dead route). */
  isDeadRoute(): Promise<boolean>;
}

const STEP_TIMEOUT = 8_000;

export interface TargetResult {
  status: "ok" | "missing";
  reason?: string;
}

async function runStep(d: Driver, step: Step, timeoutMs: number): Promise<void> {
  if ("goto" in step) return d.goto(resolveRoute(step.goto));
  if ("click" in step) return d.click(step.click);
  if ("fill" in step) return d.fill(step.fill, step.text);
  if ("type" in step) return d.type(step.type, step.text);
  if ("press" in step) return d.press(step.press);
  if ("waitFor" in step) return d.waitVisible(step.waitFor, timeoutMs);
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

/**
 * Reach one target and screenshot it to `file`. Never writes an image for a
 * target it could not prove is on screen: a failure is MISSING with a reason.
 */
export async function runTarget(d: Driver, target: ShotTarget, file: string, timeoutMs = STEP_TIMEOUT): Promise<TargetResult> {
  try {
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
    mkdirSync(dirname(file), { recursive: true });
    await d.screenshot(file, target.kind === "view" ? null : { testid: target.testid! });
    return { status: "ok" };
  } catch (err) {
    return { status: "missing", reason: (err as Error).message.split("\n")[0].slice(0, 200) };
  }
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

export interface ShotManifest {
  images: Record<string, { width: number; height: number; sha256: string }>;
}

export interface PromoteArgs {
  stagingDir: string;
  stagedManifest: ShotManifest;
  liveDir: string;
  liveManifestPath: string;
  /** Runs the shot check against the staged tree; returns violations. */
  check: (dir: string, manifest: ShotManifest) => string[];
}

/** Promote only when the staged tree passes the check; otherwise leave live outputs untouched. */
export function promoteStaged(a: PromoteArgs): { promoted: boolean; errors: string[] } {
  const errors = a.check(a.stagingDir, a.stagedManifest);
  if (errors.length) return { promoted: false, errors };
  const old = `${a.liveDir}.old-${process.pid}`;
  if (existsSync(a.liveDir)) renameSync(a.liveDir, old);
  try {
    mkdirSync(dirname(a.liveDir), { recursive: true });
    cpSync(a.stagingDir, a.liveDir, { recursive: true });
    writeFileSync(a.liveManifestPath, `${JSON.stringify(sortManifest(a.stagedManifest), null, 2)}\n`);
  } catch (err) {
    rmSync(a.liveDir, { recursive: true, force: true });
    if (existsSync(old)) renameSync(old, a.liveDir);
    throw err;
  }
  rmSync(old, { recursive: true, force: true });
  return { promoted: true, errors: [] };
}

export function sortManifest(m: ShotManifest): ShotManifest {
  return { images: Object.fromEntries(Object.entries(m.images).sort(([a], [b]) => a.localeCompare(b))) };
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
export function launcherInvocation(pkgDir: string, env: NodeJS.ProcessEnv): LauncherInvocation {
  const repo = resolve(pkgDir, "..", "..");
  const cwd = resolve(pkgDir, "capture", ".harness");
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined && !(HARNESS_OVERRIDE_VARS as readonly string[]).includes(k)) clean[k] = v;
  }
  clean.PI_E2E_SEED = "1";
  return {
    cwd,
    env: clean,
    up: [join(repo, "docker", "test-up.sh"), "-d", "--build"],
    down: [join(repo, "docker", "test-down.sh")],
    stateFile: join(cwd, ".pi-test-harness.json"),
  };
}

export interface CaptureDeps {
  up(): { status: number; output: string };
  seed(): void;
  capture(): number;
  down(): void;
}

/** Up → seed → capture, with teardown always. A refused launch seeds nothing. */
export function orchestrate(deps: CaptureDeps): { status: number; message: string } {
  const up = deps.up();
  if (up.status !== 0) {
    deps.down();
    return { status: up.status || 1, message: `harness launch refused: ${up.output.trim()}` };
  }
  try {
    deps.seed();
    const status = deps.capture();
    return { status, message: status === 0 ? "capture complete" : `capture failed (${status})` };
  } finally {
    deps.down();
  }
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

