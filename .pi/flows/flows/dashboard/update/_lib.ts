// Shared helpers for the dashboard:update flow's code nodes.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CodeNodeContext } from "@blackbelt-technology/pi-flows";

/** Flow-owned state (gitignored `.pi/flows/state/`). Nothing is written to the automation dir. */
export const stateDir = (cwd: string) => join(cwd, ".pi/flows/state/update-dashboard");
export const errorLog = (cwd: string) => join(stateDir(cwd), "last-error.log");
export const statusFile = (cwd: string) => join(stateDir(cwd), "status.json");
export const restartLog = (cwd: string) => join(stateDir(cwd), "restart.log");

export interface RunResult {
  ok: boolean;
  out: string;
}

const SH_ENV = { GIT_EDITOR: "true", GIT_TERMINAL_PROMPT: "0", CI: "1" };

/** Git repository-location overrides that would redirect git away from `cwd`. */
const GIT_LOCATION_VARS = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_NAMESPACE",
];

/** `env` without inherited git repository-location overrides. */
export function withoutGitLocation(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = { ...env };
  for (const k of GIT_LOCATION_VARS) delete out[k];
  return out;
}

interface FlowToolsLike {
  shell(
    script: string,
    opts: { cwd?: string; env?: Record<string, string>; timeoutMs?: number; signal?: AbortSignal },
  ): Promise<{ ok: boolean; out: string }>;
}

/**
 * Run a shell command in the repo; capture combined output; never throws.
 * Under the dashboard: the flow-tools facade (registry bash, dashboard spawn PATH, no
 * login profile, async, killed with its process group on timeout/abort).
 * Elsewhere (plain pi-flows): login bash via spawnSync, as before.
 */
export async function sh(cmd: string, ctx: CodeNodeContext, timeoutMs = 600_000): Promise<RunResult> {
  ctx.logger(`$ ${cmd}`);
  const tools = (globalThis as Record<symbol, unknown>)[Symbol.for("pi-dashboard.flow-tools")] as
    | FlowToolsLike
    | undefined;
  if (tools) {
    const r = await tools.shell(cmd, { cwd: ctx.cwd, env: SH_ENV, timeoutMs, signal: ctx.signal });
    return { ok: r.ok, out: r.out };
  }
  const r = spawnSync("bash", ["-lc", cmd], {
    cwd: ctx.cwd,
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...withoutGitLocation(process.env), ...SH_ENV },
  });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? `\n${r.error.message}` : ""}`;
  return { ok: r.status === 0 && !r.error, out };
}

/** Record a failure for the resolver agent to read. */
export function logFailure(ctx: CodeNodeContext, step: string, cmd: string, out: string): void {
  mkdirSync(stateDir(ctx.cwd), { recursive: true });
  const tail = out.split("\n").slice(-300).join("\n");
  appendFileSync(errorLog(ctx.cwd), `\n=== [${new Date().toISOString()}] step=${step} cmd=${cmd}\n${tail}\n`);
}

export function resetState(cwd: string): void {
  mkdirSync(stateDir(cwd), { recursive: true });
  rmSync(errorLog(cwd), { force: true });
  rmSync(statusFile(cwd), { force: true });
}

export interface Status {
  built?: boolean;
  launched?: boolean;
  at?: string;
  detail?: string;
  reportedAt?: string;
}

/** Single `status.json` writer: creates the dir, merges into the existing keys. */
function writeStatus(cwd: string, patch: Status): void {
  mkdirSync(stateDir(cwd), { recursive: true });
  writeFileSync(statusFile(cwd), JSON.stringify({ ...readStatus(cwd), ...patch }, null, 2));
}

/** `build` succeeded in this run; `launch` refuses without it. */
export function markBuilt(cwd: string): void {
  writeStatus(cwd, { built: true });
}

export function markLaunched(cwd: string, detail: string): void {
  writeStatus(cwd, { launched: true, at: new Date().toISOString(), detail });
}

/** Human-readable reason `report` shows in its failure message. */
export function setDetail(cwd: string, detail: string): void {
  writeStatus(cwd, { detail });
}

/** Signal the deferred-restart watcher that the flow reached its final step. */
export function markReported(cwd: string): void {
  writeStatus(cwd, { reportedAt: new Date().toISOString() });
}

export const DASHBOARD_PKG = "@blackbelt-technology/pi-agent-dashboard";

/** Throws unless `cwd` is a pi-agent-dashboard source checkout (root package name). */
export function assertDashboardCheckout(cwd: string): void {
  let name: unknown;
  try {
    name = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")).name;
  } catch {
    name = undefined;
  }
  if (name !== DASHBOARD_PKG) throw new Error(`not a pi-agent-dashboard checkout: ${cwd}`);
}

export function readStatus(cwd: string): Status {
  if (!existsSync(statusFile(cwd))) return {};
  try {
    return JSON.parse(readFileSync(statusFile(cwd), "utf8"));
  } catch {
    return {};
  }
}

/** True when the index holds unmerged paths (e.g. an autostash restore that conflicted). */
export async function hasUnmergedPaths(ctx: CodeNodeContext): Promise<boolean> {
  return (await sh("git diff --name-only --diff-filter=U", ctx, 10_000)).out.trim() !== "";
}

export async function rebaseInProgress(ctx: CodeNodeContext): Promise<boolean> {
  return (await sh(
    'test -d "$(git rev-parse --git-path rebase-merge)" || test -d "$(git rev-parse --git-path rebase-apply)"',
    ctx,
    10_000,
  )).ok;
}
