/**
 * Runs the real sign-in runner against `qa/fixtures/fake-login-cli.mjs`, one
 * program that plays every supported tool. Each test gets its own folders, ports
 * and state; the developer's real tools, home and logins are never on its PATH.
 * See change: add-mid-turn-tool-oauth.
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import type { CliSignInStep } from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";
import { onTestFinished, vi } from "vitest";
import type { SignInRequest } from "../../cli-sign-in/entries.js";
import { type RunnerDeps, runCliSignIn, type SignInInput, type SignInResult, type StopReason } from "../../cli-sign-in/runner.js";

const FAKE = path.resolve(import.meta.dirname, "../../../../../qa/fixtures/fake-login-cli.mjs");
const TOOLS = ["gh", "gcloud", "npm", "npx", "rclone", "wrangler"];

export interface Call {
  tool: string;
  line: string;
  cwd: string;
  path: string;
  self: string;
  pid: number;
  env: string[];
}

export const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

export const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

export interface Running {
  result: Promise<SignInResult>;
  steps: CliSignInStep[];
  /** Waits for the n-th step (1-based). */
  step: (n: number) => Promise<CliSignInStep>;
  answer: (input: SignInInput) => void;
  value: (value: string) => void;
  stop: (reason: StopReason) => void;
  opened: number;
}

export async function signInKit(tools: string[] = TOOLS) {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "cli-sign-in-test-")));
  const dirs = { bin: path.join(root, "bin"), fake: path.join(root, "fake"), project: path.join(root, "project"), home: path.join(root, "home"), records: path.join(root, "records"), node: path.join(root, "node") };
  for (const d of Object.values(dirs)) mkdirSync(d);
  const install = (dir: string, names: string[]): void => {
    mkdirSync(dir, { recursive: true });
    const program = path.join(dir, "fake-login-cli.mjs");
    copyFileSync(FAKE, program);
    chmodSync(program, 0o755);
    for (const name of names) symlinkSync(program, path.join(dir, name));
  };
  install(dirs.bin, tools);
  const active: Running[] = [];
  // Also after a failed assertion: no fake login may outlive its test.
  onTestFinished(async () => {
    for (const r of active) r.stop("shutdown");
    await Promise.allSettled(active.map((r) => r.result));
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  symlinkSync(process.execPath, path.join(dirs.node, "node"));
  const rclonePort = await freePort();
  const wranglerPort = await freePort();
  const env: NodeJS.ProcessEnv = {
    // Only the fake tools and `node` itself: a real gh or npm could start a real login.
    PATH: [dirs.bin, dirs.node].join(path.delimiter),
    HOME: dirs.home,
    FAKE_LOGIN_DIR: dirs.fake,
    FAKE_RCLONE_PORT: String(rclonePort),
    FAKE_WRANGLER_PORT: String(wranglerPort),
  };
  const stateFile = path.join(dirs.fake, "state.json");
  const state = (): Record<string, any> => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : {});
  const calls = (): Call[] => {
    const f = path.join(dirs.fake, "calls.jsonl");
    return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Call) : [];
  };
  return {
    root,
    ...dirs,
    env,
    rclonePort,
    wranglerPort,
    install,
    state,
    setState: (s: Record<string, unknown>) => writeFileSync(stateFile, JSON.stringify(s)),
    /** The user approves on the provider's page. */
    approve: (tool: string) => writeFileSync(path.join(dirs.fake, `approve-${tool}`), ""),
    calls,
    logins: () => calls().filter((c) => /(^|auth |application-default |wrangler@4 )login|auth refresh|config update/.test(c.line)),
    childPid: () => vi.waitFor(() => Number(readFileSync(path.join(dirs.fake, "child.pid"), "utf8")), { timeout: 10_000 }),
    record: (tool: string) => path.join(dirs.records, `${tool}.json`),
    run(request: SignInRequest, over: Partial<RunnerDeps> & { answerable?: boolean } = {}): Running {
      const { answerable = true, ...deps } = over;
      const abort = new AbortController();
      let handler: (input: SignInInput) => void = () => {};
      const running: Running = {
        steps: [],
        opened: 0,
        step: (n) =>
          vi.waitFor(
            () => {
              const s = running.steps[n - 1];
              if (!s) throw new Error(`no step ${n}`);
              return s;
            },
            { timeout: 15_000, interval: 20 },
          ),
        answer: (input) => handler(input),
        value: (value) => handler({ step: running.steps.at(-1)?.step ?? 0, value }),
        stop: (reason) => abort.abort(reason),
        result: undefined as unknown as Promise<SignInResult>,
      };
      running.result = runCliSignIn(
        request,
        {
          open: async () => {
            running.opened++;
            return answerable;
          },
          showStep: (s) => running.steps.push(s),
          onInput: (h) => {
            handler = h;
          },
          signal: abort.signal,
        },
        { projectDir: dirs.project, home: dirs.home, instance: "bridge-1", env, recordDir: dirs.records, rclonePort, loginShell: () => null, ...deps },
      );
      active.push(running);
      return running;
    },
  };
}
export type SignInKit = Awaited<ReturnType<typeof signInKit>>;

/** The address a browser on another device ends on after the user approved. */
export function lastAddress(link: string, host = "localhost"): string {
  const shown = new URL(link);
  const redirect = new URL(shown.searchParams.get("redirect_uri") as string);
  return `http://${host}:${redirect.port}${redirect.pathname}?code=SECRET-ADDRESS-CODE&state=${shown.searchParams.get("state")}`;
}
