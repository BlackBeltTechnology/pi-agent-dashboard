/**
 * Runs one sign-in from check to clean-up. The only place that starts a login.
 *
 * A login runs in an empty folder and a cleaned environment and never outlives this
 * call: whatever ends the sign-in, the login is stopped and the stop awaited before
 * the result is returned. The tool's raw output is never shown, returned or logged.
 *
 * See change: add-mid-turn-tool-oauth (D2, D5, D6, D7, D9).
 */
import { randomBytes } from "node:crypto";
import { promises as fsp } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CLI_SIGN_IN_TOTAL_MS, type CliSignInOutcome, type CliSignInRemoteType, type CliSignInStep } from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";
import { type HeldRecord, holdSignInRecord, readStart } from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in-record.js";
import { getDashboardConfigDir } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import { converse, Ended, end, type SignInInput, type SignInResult } from "./conversation.js";
import { ENTRIES, npxArgs, type RunTool, remoteTypeOf, type SignedIn, type SignInRequest, type ToolEntry } from "./entries.js";
import { findProgram, loginEnvironment } from "./environment.js";
import { after, startTool } from "./login-process.js";

export type { SignInInput, SignInResult } from "./conversation.js";

/** Why the sign-in was ended from outside; the abort reason of `SignInIo.signal`. */
export type StopReason = "cancelled" | "aborted" | "shutdown" | "lost";

export interface SignInIo {
  /** Can anybody answer? Asked once, before a login starts. */
  open(subject: { remoteType?: CliSignInRemoteType }): Promise<boolean>;
  showStep(step: CliSignInStep): void;
  /** Where the user's answers go; set once, when the login starts. */
  onInput(handler: (input: SignInInput) => void): void;
  signal: AbortSignal;
}

export interface RunnerDeps {
  projectDir: string;
  /** Random id of this bridge instance. */
  instance: string;
  env?: NodeJS.ProcessEnv;
  home?: string;
  recordDir?: string;
  loginShell?: (name: string) => string | null;
  limits?: Partial<typeof LIMITS>;
  rclonePort?: number;
  /** The bridge's process id; tests play a second bridge with it. */
  pid?: number;
}

export const LIMITS = {
  totalMs: CLI_SIGN_IN_TOTAL_MS,
  firstStepMs: 15_000,
  firstStepNpxMs: 60_000,
  checkMs: 30_000,
  checkNpxMs: 90_000,
  graceMs: 2_000,
  cleanupMs: 20_000,
  /** A stopped session is itself killed after 2 s. */
  shutdownGraceMs: 500,
  shutdownCleanupMs: 1_000,
};
const RCLONE_PORT = 53_682;

const OUTCOME_OF: Record<StopReason, CliSignInOutcome> = { cancelled: "cancelled", aborted: "aborted", shutdown: "aborted", lost: "failed" };

interface Tool {
  entry: ToolEntry;
  argv: string[];
  env: NodeJS.ProcessEnv;
  viaNpx: boolean;
}

/** The program and its environment, or why no login can run. */
function locate(request: SignInRequest, deps: RunnerDeps): Tool | "token_in_environment" | "tool_missing" {
  const entry = ENTRIES[request.tool];
  const given = deps.env ?? process.env;
  const tokens = entry.tokenVariables(request);
  if (Object.entries(given).some(([name, value]) => value && tokens.test(name))) return "token_in_environment";

  const where = { projectDir: deps.projectDir, ...(deps.home ? { home: deps.home } : {}) };
  const env = loginEnvironment({ env: given, ...where });
  const program = findProgram(entry.program, env, where, deps.loginShell);
  if (program) return { entry, argv: [program], env, viaNpx: false };
  const npx = entry.viaNpx ? findProgram("npx", env, where, deps.loginShell) : null;
  return npx ? { entry, argv: [npx, ...npxArgs(entry.viaNpx as string)], env, viaNpx: true } : "tool_missing";
}

/** Rejects with the outcome once the signal aborts. */
function whenStopped(signal: AbortSignal): Promise<never> {
  const stopped = new Promise<never>((_resolve, reject) => {
    const fail = (): void => reject(new Ended(OUTCOME_OF[signal.reason as StopReason] ?? "aborted"));
    if (signal.aborted) fail();
    else signal.addEventListener("abort", fail, { once: true });
  });
  stopped.catch(() => {}); // races only
  return stopped;
}

/** Empty when the configuration has no account. */
async function accountOf(run: RunTool, env: NodeJS.ProcessEnv): Promise<string> {
  const account = (await run(["config", "get", "account"], env)).stdout.trim();
  return account.includes("@") ? account : "";
}

export async function runCliSignIn(request: SignInRequest, io: SignInIo, deps: RunnerDeps): Promise<SignInResult> {
  const tool = locate(request, deps);
  if (typeof tool === "string") return { outcome: tool };
  const { entry, argv, env, viaNpx } = tool;
  const limits = { ...LIMITS, ...deps.limits };
  const stopped = whenStopped(io.signal);
  const stopping = (): boolean => io.signal.reason === "shutdown";
  const graceMs = (): number => (stopping() ? limits.shutdownGraceMs : limits.graceMs);
  const cwd = await fsp.mkdtemp(path.join(os.tmpdir(), "pi-cli-signin-"));

  /** One short command, stopped after `ms` or when one of `unless` rejects. */
  const command = async (args: string[], runEnv: NodeJS.ProcessEnv, ms: number, unless: Promise<never>[] = []) => {
    const started = startTool({ argv: [...argv, ...args], env: runEnv, cwd, noInput: true });
    const limit = after(ms);
    try {
      const code = await Promise.race([started.exited, limit.done, ...unless]);
      return { code: code === "time" ? null : code, stdout: started.output().stdout };
    } finally {
      limit.clear();
      await started.stop(graceMs());
    }
  };
  const run: RunTool = (args, runEnv = env) => command(args, runEnv, viaNpx ? limits.checkNpxMs : limits.checkMs, [stopped]);
  const deleteConfiguration = (name: string) =>
    command(["config", "configurations", "delete", name, "--quiet"], env, stopping() ? limits.shutdownCleanupMs : limits.cleanupMs);

  let record: HeldRecord | null = null;
  let configuration: string | undefined;

  /** gcloud's own login says who signed in only through the configuration it ran under. */
  const signedInNow = async (loginEnv: NodeJS.ProcessEnv): Promise<SignedIn | null> => {
    if (!configuration) return entry.signedIn(run, request);
    const account = await accountOf(run, loginEnv);
    // Without an active account the session's next command would still be signed out.
    if (account && !(await accountOf(run, env)) && (await run(["config", "set", "account", account])).code !== 0) return null;
    return account ? { account } : null;
  };

  /** A new gcloud configuration for this login, and the environment that selects it. */
  const underTemporaryConfiguration = async (held: HeldRecord): Promise<NodeJS.ProcessEnv> => {
    configuration = `pi-cli-signin-${randomBytes(6).toString("hex")}`;
    await held.update({ gcloudConfiguration: configuration }); // before it exists, so that a crash cannot lose it
    if ((await run(["config", "configurations", "create", configuration, "--no-activate"])).code !== 0) end("failed");
    return { ...env, CLOUDSDK_ACTIVE_CONFIG_NAME: configuration };
  };

  const rememberLogin = async (held: HeldRecord, pid: number | undefined): Promise<void> => {
    if (pid === undefined ? stopping() : pid <= 1) return; // on shutdown the whole record goes, or stays for the next sign-in
    await held.update({ login: pid === undefined ? undefined : { pid, startedAt: await readStart(pid) } }).catch(() => {});
  };

  /** The login itself, once it is needed and this bridge holds the tool's record. */
  const signIn = async (held: HeldRecord, remoteType: CliSignInRemoteType | undefined): Promise<SignInResult> => {
    if (held.leftover) {
      await deleteConfiguration(held.leftover);
      await held.update({ gcloudConfiguration: undefined });
    }
    if (!(await Promise.race([io.open(remoteType ? { remoteType } : {}), stopped]))) return { outcome: "unanswerable" };

    const loginEnv = entry.temporaryConfiguration ? await underTemporaryConfiguration(held) : env;
    // gh alone can be signed in and still need a login, for more access.
    const existing = request.scopes ? await entry.signedIn(run, { tool: request.tool }) : null;
    await converse({
      entry,
      request,
      remoteType,
      login: { argv: [...argv, ...entry.loginArgs(request, existing)], env: loginEnv, cwd },
      totalMs: limits.totalMs,
      firstStepMs: viaNpx ? limits.firstStepNpxMs : limits.firstStepMs,
      rclonePort: deps.rclonePort ?? RCLONE_PORT,
      graceMs,
      showStep: io.showStep,
      onInput: io.onInput,
      stopped,
      onLogin: (pid) => rememberLogin(held, pid),
    });
    const result = await signedInNow(loginEnv);
    return result ? { outcome: "signed_in", ...result } : { outcome: "failed" };
  };

  try {
    const remoteType = request.remote ? await remoteTypeOf(run, request.remote) : undefined;
    if (request.remote && !remoteType) {
      end("refused", "No such rclone remote of type Dropbox, OneDrive, Box or Google Drive.");
    }
    const now = await entry.signedIn(run, request);
    if (now) return { outcome: "already_signed_in", ...now };
    record = await holdSignInRecord(request.tool, {
      dir: deps.recordDir ?? path.join(getDashboardConfigDir(), "cli-sign-in"),
      instance: deps.instance,
      ...(deps.pid ? { pid: deps.pid } : {}),
    });
    return record ? await signIn(record, remoteType) : { outcome: "in_progress" };
  } catch (e) {
    return e instanceof Ended ? e.result : { outcome: "failed" }; // never the error's text: it can quote a command line
  } finally {
    const deleted = !configuration || (await deleteConfiguration(configuration)).code === 0;
    await record?.release(!deleted).catch(() => {}); // an unfinished clean-up is left to the next sign-in
    await fsp.rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}
