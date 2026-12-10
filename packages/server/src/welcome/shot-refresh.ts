/**
 * Runtime "Refresh screenshots" / "Reset to shipped" for the first-party welcome tutorial (welcome-capture-builder
 * spec, "Runtime screenshot refresh").
 *
 * Refresh runs the SAME capture builder the shipped shots come from (`welcome/capture/run.mjs`, bundled by
 * `build:welcome`) as a CHILD PROCESS against this server, writing `~/.pi/dashboard/welcome/shots/{lang}/…`:
 * the server process never loads a browser driver, a hung browser is killed on a timeout, stdout/stderr are
 * bounded, and the child gets an allowlisted environment (no dashboard secrets). The runner detects its own driver
 * (Playwright + Chromium) and answers a structured `no-driver` result (never a crash) when it is missing, in which
 * case the shipped figures simply stay. Under the default `requireLocalProof` posture the caller passes a mint thunk
 * (`mintLocalProofCode`, called only once the child will really spawn); the single-use code reaches the child through
 * its env (`WELCOME_LOCAL_PROOF_ENV`, never argv) and the runner redeems it before its first
 * navigation; a refused / missing proof is the typed `auth-refused` result, never a silent `produced: 0`. Masks are enforced by the runner for every capture; the results stay in the
 * user's own welcome dir (served only through the guarded `/api/home/:dirId/*` route).
 *
 * Reset replaces `shots/` with the shipped copy (tmp sibling + rename; no shipped shots → `shots/` removed, figures
 * fall back to their placeholder). One operation at a time (single flight).
 *
 * See change: add-welcome-tutorial (task 5.8).
 */
import { cpSync, existsSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { HOME_MARKER_LANGS } from "@blackbelt-technology/pi-dashboard-shared/home-marker.js";
import { spawn } from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import { electronAsNodeRequired } from "@blackbelt-technology/pi-dashboard-shared/platform/runner.js";
import {
  WELCOME_LOCAL_PROOF_ENV,
  type WelcomeLang,
  type WelcomeShotsRefreshResult,
  type WelcomeShotsResetResult,
} from "@blackbelt-technology/pi-dashboard-shared/welcome-shots.js";
import { getWelcomeDir, resolveShippedWelcomeDir, swapIn } from "./welcome-seed.js";

export type { WelcomeLang };
export const isWelcomeLang = (v: unknown): v is WelcomeLang => (HOME_MARKER_LANGS as readonly string[]).includes(v as string);

/** A whole refresh (browser start + ~12 shots × light/dark) must finish within this. */
const REFRESH_TIMEOUT_MS = 5 * 60_000;
/** Bound on the child's stdout kept for the JSON summary; more is a runaway child and is killed. */
const REFRESH_OUTPUT_MAX_BYTES = 256 * 1024;
const STDERR_TAIL_BYTES = 2000;

/** Environment variables a runner may inherit: PATH/HOME and the browser / Node module lookup hints, nothing else. */
const ENV_ALLOWLIST = [
  "PATH", "HOME", "USERPROFILE", "TMPDIR", "TEMP", "TMP", "SystemRoot", "APPDATA", "LOCALAPPDATA", "XDG_CACHE_HOME", "LANG",
  "NODE_PATH", "PW_CHANNEL", "PLAYWRIGHT_BROWSERS_PATH", "PLAYWRIGHT_DOWNLOAD_HOST", "DISPLAY",
] as const;

export type RefreshResult = WelcomeShotsRefreshResult;
export type ResetResult = WelcomeShotsResetResult;

export interface ShotDirs {
  /** `packages/server/welcome` (shipped, trusted). */
  shippedDir: string;
  /** `~/.pi/dashboard/welcome`. */
  welcomeDir: string;
}

const defaultShotDirs = (): ShotDirs => ({ shippedDir: resolveShippedWelcomeDir(), welcomeDir: getWelcomeDir() });

let busy = false;

/** Test seam: forget a stuck single-flight flag. */
export function resetShotRefreshState(): void {
  busy = false;
}

/**
 * The allowlisted env of the one child. Under Electron `process.execPath` is the Electron binary, which only
 * behaves as `node` with `ELECTRON_RUN_AS_NODE=1`. The local-proof code (single child, single use) rides here,
 * not on argv; nothing else secret is ever copied.
 */
function childEnv(localProofCode?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const k of ENV_ALLOWLIST) if (process.env[k] !== undefined) env[k] = process.env[k];
  if (electronAsNodeRequired(process.execPath)) env.ELECTRON_RUN_AS_NODE = "1";
  if (localProofCode) env[WELCOME_LOCAL_PROOF_ENV] = localProofCode;
  return env;
}

interface ChildOutcome {
  code: number | null;
  stdout: string;
  stderrTail: string;
  timedOut: boolean;
  overflow: boolean;
}

function runChild(runner: string, args: string[], cwd: string, timeoutMs: number, env: NodeJS.ProcessEnv): Promise<ChildOutcome> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [runner, ...args], { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const out: Buffer[] = [];
    let outBytes = 0;
    let stderrTail = "";
    let timedOut = false;
    let overflow = false;
    const kill = (): void => {
      if (!child.killed) child.kill("SIGKILL");
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    child.stdout?.on("data", (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes > REFRESH_OUTPUT_MAX_BYTES) {
        overflow = true;
        kill();
        return;
      }
      out.push(chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString("utf8")).slice(-STDERR_TAIL_BYTES);
    });
    const done = (code: number | null): void => {
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(out).toString("utf8"), stderrTail, timedOut, overflow });
    };
    child.on("error", (err) => {
      stderrTail += `\n${err.message}`;
      done(null);
    });
    child.on("close", done);
  });
}

/** The runner prints its JSON summary as the last non-empty stdout line. */
function lastJsonLine(stdout: string): Record<string, unknown> | null {
  const line = stdout.trim().split("\n").filter(Boolean).pop();
  if (!line) return null;
  try {
    const v = JSON.parse(line) as unknown;
    return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Turn the child's outcome into a result the UI can show; every returned string passes through `scrub`. */
function interpretOutcome(r: ChildOutcome, lang: WelcomeLang, scrub: (text: string) => string): RefreshResult {
  if (r.timedOut) return { ok: false, code: "timeout", message: "Capturing took too long and was stopped; the shipped figures are unchanged where no new file was written." };
  if (r.overflow) return { ok: false, code: "failed", message: "The capture runner produced runaway output and was stopped." };
  const json = lastJsonLine(r.stdout);
  if (json?.ok === false && json.code === "no-driver") {
    return { ok: false, code: "no-driver", message: scrub(String(json.message ?? "No browser driver is available.")), agentBrowser: json.agentBrowser === true };
  }
  if (json?.ok === false && json.code === "auth-refused") {
    return { ok: false, code: "auth-refused", message: scrub(String(json.message ?? "The dashboard refused the capture browser.")).slice(0, 300) };
  }
  if (json?.ok === true && Array.isArray(json.results)) {
    const results = json.results as Array<Record<string, unknown>>;
    const failures = results
      .filter((x) => x.status === "failed")
      .slice(0, 5)
      .map((x) => ({ id: String(x.id), mode: String(x.mode), error: scrub(String(x.error ?? "")).slice(0, 200) }));
    const count = (s: string) => results.filter((x) => x.status === s).length;
    return { ok: true, lang, produced: count("produced"), skipped: count("skipped"), failed: count("failed"), failures };
  }
  const detail = scrub(r.stderrTail).trim().split("\n").pop() ?? "";
  return { ok: false, code: "failed", message: `The capture runner failed${r.code === null ? "" : ` (exit ${r.code})`}${detail ? `: ${detail.slice(0, 300)}` : ""}.` };
}

/**
 * Capture the tutorial's screenshots from this server for one language (light + dark).
 * Never throws; every outcome is a result the UI can show.
 */
export async function refreshWelcomeShots(
  opts: {
    lang: WelcomeLang;
    port: number;
    timeoutMs?: number;
    /** Mints the single-use local-proof code; called only once the child will really be spawned (a refused call mints nothing). */
    mintLocalProofCode?: () => string;
  } & Partial<ShotDirs>,
): Promise<RefreshResult> {
  const { shippedDir, welcomeDir } = { ...defaultShotDirs(), ...opts };
  if (busy) return { ok: false, code: "busy", message: "A screenshot refresh or reset is already running." };
  if (!existsSync(welcomeDir)) return { ok: false, code: "not-installed", message: "The welcome tutorial is not installed in this dashboard." };
  const runner = path.join(shippedDir, "capture", "run.mjs");
  if (!existsSync(runner)) {
    return { ok: false, code: "runner-missing", message: "This build has no screenshot capture runner (run `npm run build:welcome`)." };
  }
  busy = true;
  try {
    const args = ["--runtime", "--json", "--port", String(opts.port), "--out", path.join(welcomeDir, "shots"), "--langs", opts.lang];
    // A single-use local-proof code (60 s TTL) so the capture browser is admitted under `requireLocalProof`. Via the
    // child's env, never argv (`ps` shows argv to other users); minted here, after every refusal check above.
    let localProofCode: string | undefined;
    try {
      localProofCode = opts.mintLocalProofCode?.();
    } catch {
      return { ok: false, code: "failed", message: "Could not prepare the capture session (no local-proof code)." };
    }
    // Defence in depth: the code never reaches a returned message, failure line or log, whatever the child echoed.
    const scrub = (text: string): string => (localProofCode ? text.split(localProofCode).join("[redacted]") : text);
    const r = await runChild(runner, args, welcomeDir, opts.timeoutMs ?? REFRESH_TIMEOUT_MS, childEnv(localProofCode));
    return interpretOutcome(r, opts.lang, scrub);
  } finally {
    busy = false;
  }
}

function countFiles(dir: string): number {
  let n = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) n += countFiles(path.join(dir, e.name));
    else if (e.isFile()) n += 1;
  }
  return n;
}

/** Replace the user's `shots/` with the shipped copy (or remove it when nothing ships). Never throws. */
export function resetWelcomeShots(opts: Partial<ShotDirs> = {}): ResetResult {
  const { shippedDir, welcomeDir } = { ...defaultShotDirs(), ...opts };
  if (busy) return { ok: false, code: "busy", message: "A screenshot refresh or reset is already running." };
  if (!existsSync(welcomeDir)) return { ok: false, code: "not-installed", message: "The welcome tutorial is not installed in this dashboard." };
  busy = true;
  const target = path.join(welcomeDir, "shots");
  const tmp = path.join(welcomeDir, `shots.tmp-${process.pid}`);
  try {
    const shipped = path.join(shippedDir, "shots");
    rmSync(tmp, { recursive: true, force: true });
    if (existsSync(shipped) && statSync(shipped).isDirectory()) {
      cpSync(shipped, tmp, { recursive: true });
      swapIn(tmp, target, path.join(welcomeDir, `shots.old-${process.pid}`));
      return { ok: true, restored: true, files: countFiles(target) };
    }
    rmSync(target, { recursive: true, force: true });
    return { ok: true, restored: false, files: 0 };
  } catch (err) {
    rmSync(tmp, { recursive: true, force: true });
    return { ok: false, code: "failed", message: `Could not restore the shipped screenshots: ${(err as Error).message}` };
  } finally {
    busy = false;
  }
}
