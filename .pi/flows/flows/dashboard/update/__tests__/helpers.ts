// Shared test helpers: fake flow-tools facade, fake CodeNodeContext, mkdtemp checkouts.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CodeNodeContext } from "@blackbelt-technology/pi-flows";
import { GIT_LOCATION_VARS } from "../_lib.ts";

/** `env` without inherited git repository-location overrides (GIT_DIR, GIT_INDEX_FILE, ...). */
function withoutGitLocation(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = { ...env };
  for (const k of GIT_LOCATION_VARS) delete out[k];
  return out;
}

const FACADE = Symbol.for("pi-dashboard.flow-tools");
const tmpDirs: string[] = [];

export function tmpDir(prefix = "dash-update-"): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(d);
  return d;
}

export function cleanup(): void {
  delete (globalThis as Record<symbol, unknown>)[FACADE];
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
}

/** A temp dir whose package.json names the dashboard (passes the cwd guard). */
export function dashboardCheckout(): string {
  const d = tmpDir();
  fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: "@blackbelt-technology/pi-agent-dashboard" }));
  return d;
}

export interface FakeCtx extends CodeNodeContext {
  logs: string[];
  summaries: string[];
}

export function fakeCtx(cwd: string, over: Partial<CodeNodeContext> = {}): FakeCtx {
  const logs: string[] = [];
  const summaries: string[] = [];
  return {
    signal: new AbortController().signal,
    cwd,
    logger: (m: string) => void logs.push(m),
    setSummary: (t: string) => void summaries.push(t),
    flowName: "dashboard:update",
    stepId: "test",
    task: "",
    context: { get: () => undefined, set: () => {} },
    parent: { ask: async () => ({}) as never, tell: () => true },
    logs,
    summaries,
    ...over,
  } as FakeCtx;
}

export type Script = (cmd: string) => { ok: boolean; out: string } | undefined;

/**
 * Install a fake facade. `script` answers a command (undefined → run it for real
 * with `bash -c` in the given cwd when `real` is set, else `{ok:true,out:""}`).
 */
export function installFacade(script: Script = () => undefined, real = false): string[] {
  const calls: string[] = [];
  (globalThis as Record<symbol, unknown>)[FACADE] = {
    async shell(cmd: string, opts: { cwd?: string; env?: Record<string, string> }) {
      // Record/match the bare command: `sh` prefixes every script with `unset GIT_...;`.
      const bare = cmd.replace(/^unset [^;]*; /, "");
      calls.push(bare);
      const s = script(bare);
      if (s) return s;
      if (!real) return { ok: true, out: "" };
      const r = spawnSync("bash", ["-c", cmd], {
        cwd: opts.cwd,
        encoding: "utf8",
        env: { ...withoutGitLocation(process.env), ...opts.env },
      });
      return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
    },
  };
  return calls;
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    // Never inherit GIT_DIR / GIT_INDEX_FILE etc. from the invoking checkout.
    env: {
      ...withoutGitLocation(process.env),
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
      GIT_EDITOR: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** A dashboard-named git repo with one commit on `main`, no upstream. */
export function gitCheckout(): string {
  const d = dashboardCheckout();
  git(d, "init", "-q", "-b", "main");
  git(d, "config", "commit.gpgsign", "false");
  fs.writeFileSync(path.join(d, "f.txt"), "base\n");
  git(d, "add", ".");
  git(d, "commit", "-q", "-m", "base");
  return d;
}

export const rebaseMergeDir = (repo: string) =>
  path.resolve(repo, git(repo, "rev-parse", "--git-path", "rebase-merge").trim());
