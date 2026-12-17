/**
 * Trust store + `exec` for the pipeline config (design D4).
 *
 * The config carries shell strings, so before any of them runs the resolved `commandsHash`
 * must be trusted on this machine: `~/.pi/openspec-pipeline-trust.json`, a map of
 * `<mainRoot>\0<commandsHash>` → true (same TOFU shape as the dashboard's
 * `worktree-init-trust.ts`). `mainRoot` is the main worktree root (`mainRootFrom`: the parent of
 * the git common dir when it is named `.git`, else the submodule / `--separate-git-dir` checkout)
 * — so every worktree of a repository shares one grant while the hash still covers the config content.
 *
 * - `trust --check` → prints `{trusted, mainRoot, commandsHash}`; exit 0 trusted, 4 not.
 * - `trust --grant` → human only (TTY on stdin AND stdout), lists every value, typed phrase.
 * - `trust --request` → asks the LOCAL dashboard for a human approval and waits (design D4): host from
 *   `PI_DASHBOARD_HOST` / `~/.pi/dashboard/config.json` `bindHost`, never from the untrusted config;
 *   exit 0 only once the hash is trusted, 4 on every other outcome; never writes the store itself.
 * - `exec <configKey> [--change <name>]` → re-verifies the hash, then runs the config string
 *   through the user's shell. Exit codes: trust refusal 4 (`exec: untrusted`); the child's
 *   code passes through except 3 and 4, remapped to 1 with `exec: child exited N`.
 * An unreadable / corrupt trust file is "nothing trusted" (never a stack trace).
 * See change: add-portable-openspec-pipeline, dashboard-grant-pipeline-trust.
 */
import { execFile, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import {
  ConfigError,
  commandsHashInput,
  expandString,
  IN_PLACE_BASE_REF_MARKER,
  type Resolved,
  readEntryStartRef,
  resolveConfig,
  validateChangeName,
} from "./config.ts";
import { readDashboardFileConfig, resolveDashboardPorts } from "./ports.ts";
import { homeDir, loadTrust, recordTrust, sleepMs, trustFilePath, trustKey } from "./trust-store.ts";
import { httpProofHeaders, localDialHost } from "./vendored/local-credential-proof.ts";

export { loadTrust, recordTrust, trustFilePath, trustKey };

const EXIT_UNTRUSTED = 4;

export function isTrusted(mainRoot: string, commandsHash: string, home?: string): boolean {
  return loadTrust(home)[trustKey(mainRoot, commandsHash)] === true;
}

const DIRS_ARGS = ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"];
const TOPLEVEL_ARGS = ["rev-parse", "--path-format=absolute", "--show-toplevel"];
const coreWorktreeArgs = (commonDir: string): string[] => ["config", "--file", path.join(commonDir, "config"), "--get", "core.worktree"];

/** Parse `git rev-parse --git-dir --git-common-dir` output; `null` when it is not two lines. */
function parseDirs(cwd: string, out: string): { gitDir: string; commonDir: string } | null {
  const [gitDir, commonDir] = out.split(/\r?\n/).map((l) => l.trim());
  if (!gitDir || !commonDir) return null;
  return { gitDir: path.resolve(cwd, gitDir), commonDir: path.resolve(cwd, commonDir) };
}

/** Which follow-up probe `mainRootFrom` needs, or `null` when the dirs alone decide. */
function followUp(dirs: { gitDir: string; commonDir: string }): "toplevel" | "coreWorktree" | null {
  if (path.basename(dirs.commonDir) === ".git") return null;
  return dirs.gitDir === dirs.commonDir ? "toplevel" : "coreWorktree";
}

/**
 * Main worktree root from the git dirs (mirrors shared `resolveCheckoutRootsFrom`):
 * - common dir named `.git` → its parent (ordinary repo and its linked worktrees; unchanged key);
 * - otherwise (submodule `.git/modules/<path>`, `--separate-git-dir`): from the main checkout
 *   `--show-toplevel`, from a linked worktree the common dir's `core.worktree` resolved against it;
 * - no answer (bare hub) → the parent of the common dir, as before.
 * See change: fix-pipeline-trust-submodule-root.
 */
export function mainRootFrom(dirs: { gitDir: string; commonDir: string }, probe: string | null): string {
  const kind = followUp(dirs);
  if (kind === null || !probe) return path.dirname(dirs.commonDir);
  return kind === "toplevel" ? path.resolve(probe) : path.resolve(dirs.commonDir, probe);
}

/** Main worktree root (`mainRootFrom`); falls back to `fallback` outside a repo. */
export function findMainRoot(cwd: string, fallback: string): string {
  const run = (args: string[]): string => {
    const r = spawnSync("git", args, { cwd, encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() : "";
  };
  const dirs = parseDirs(cwd, run(DIRS_ARGS));
  if (!dirs) return path.resolve(fallback);
  const kind = followUp(dirs);
  const probe = kind === null ? null : run(kind === "toplevel" ? TOPLEVEL_ARGS : coreWorktreeArgs(dirs.commonDir)) || null;
  return mainRootFrom(dirs, probe);
}

/** `findMainRootAsync` could not read the git common dir (timeout, error, not a repository). Never a fallback. */
export class GitUnavailableError extends Error {
  readonly code = "git_unavailable";
  constructor(detail: string) {
    super(`git unavailable: ${detail}`);
    this.name = "GitUnavailableError";
  }
}

const GIT_TIMEOUT_MS = 5_000;

/**
 * Async, fail-closed twin of `findMainRoot` for the server: `execFile` with a 5 s deadline that is
 * also enforced by a timer (a `git` wrapper whose child keeps the pipe open cannot stall it). Any
 * error, timeout or empty answer rejects `GitUnavailableError` — it never falls back to `cwd`.
 */
export function findMainRootAsync(cwd: string, opts: { timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? GIT_TIMEOUT_MS;
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      fn();
    };
    let child: ReturnType<typeof execFile> | undefined;
    const run = (args: string[], done: (err: Error | null, out: string) => void): void => {
      child = execFile(
        "git",
        args,
        { cwd, env: opts.env, encoding: "utf8", timeout: timeoutMs, killSignal: "SIGKILL", windowsHide: true },
        (err, stdout) => done(err, err ? "" : stdout.trim()),
      );
    };
    run(DIRS_ARGS, (err, out) => {
      const dirs = out ? parseDirs(cwd, out) : null;
      if (!dirs) return settle(() => reject(new GitUnavailableError(err ? err.message : "empty answer")));
      const kind = followUp(dirs);
      if (kind === null) return settle(() => resolve(mainRootFrom(dirs, null)));
      // A failed follow-up is an answer (bare hub / unset core.worktree), not an outage.
      run(kind === "toplevel" ? TOPLEVEL_ARGS : coreWorktreeArgs(dirs.commonDir), (_e, probe) =>
        settle(() => resolve(mainRootFrom(dirs, probe || null))),
      );
    });
    timer = setTimeout(() => {
      child?.kill("SIGKILL");
      settle(() => reject(new GitUnavailableError(`timed out after ${timeoutMs} ms`)));
    }, timeoutMs + 100);
  });
}

/** `key = value` lines for every leaf the trust decision covers. */
export function describeTrusted(resolved: Resolved): string[] {
  const lines: string[] = [];
  const walk = (v: unknown, at: string): void => {
    if (Array.isArray(v)) {
      if (v.length === 0) lines.push(`${at} = []`);
      v.forEach((x, i) => walk(x, `${at}[${i}]`));
    } else if (v && typeof v === "object") {
      for (const k of Object.keys(v).sort()) walk((v as Record<string, unknown>)[k], at ? `${at}.${k}` : k);
    } else lines.push(`${at} = ${JSON.stringify(v)}`);
  };
  walk(commandsHashInput(resolved as unknown as Record<string, unknown>), "");
  return lines;
}

function resolveOrReport(cwd: string, home?: string): Resolved | number {
  try {
    return resolveConfig({ cwd, home });
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    process.stderr.write(`${e.lines.map((l) => `openspec-pipeline: ${l}`).join("\n")}\n`);
    return e.exitCode;
  }
}

// ---------------------------------------------------------------- trust

/** `4` (and a message) unless stdin and stdout are both a terminal — an agent's `bash` never is. */
function refuseNonInteractive(): number | null {
  if (process.stdin.isTTY && process.stdout.isTTY) return null;
  process.stderr.write(
    "openspec-pipeline trust: trust must be granted by a human in a terminal (stdin and stdout must be a TTY); nothing was granted\n",
  );
  return EXIT_UNTRUSTED;
}

async function grant(resolved: Resolved, mainRoot: string): Promise<number> {
  const phrase = `trust ${resolved.commandsHash.slice(0, 8)}`;
  process.stdout.write(
    [
      `Project: ${mainRoot}`,
      `commandsHash: ${resolved.commandsHash}`,
      "",
      "Trusting this config lets the pipeline run the following commands and use these values on this machine:",
      ...describeTrusted(resolved).map((l) => `  ${l}`),
      "",
    ].join("\n"),
  );
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise<string | null>((resolve) => {
    rl.once("close", () => resolve(null));
    rl.question(`Type "${phrase}" to trust these commands (anything else cancels): `, (a) => resolve(a));
  });
  rl.close();
  if (answer === null || answer.trim() !== phrase) {
    process.stderr.write("\nopenspec-pipeline trust: cancelled; nothing was granted\n");
    return EXIT_UNTRUSTED;
  }
  await recordTrust(mainRoot, resolved.commandsHash);
  process.stdout.write("\ntrusted\n");
  return 0;
}

// ---------------------------------------------------------------- trust --request

/** Seams of `trust --request` (the CLI passes none): an in-process test drives the same code the CLI runs. */
export interface RequestDeps {
  cwd?: string;
  home?: string;
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  stdout?: (s: string) => void;
  stderr?: (s: string) => void;
}

const REQUEST_TIMEOUT_MS = 5_000;
const POLL_INTERVAL_MS = 2_000;
const WAIT_DEADLINE_MS = 11 * 60_000;
const MAX_CONNECTION_ERRORS = 3;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const REFUSAL_CODE_RE = /^[a-z][a-z0-9_]{0,40}$/;
const TERMINAL_STATES = new Set(["denied", "expired", "superseded"]);

async function readJsonObject(res: Response): Promise<Record<string, unknown> | undefined> {
  try {
    const v: unknown = await res.json();
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

type Call = (method: "GET" | "POST", pathname: string, body?: unknown) => Promise<Response>;

/** The loopback dial base and a per-request proof minter, from the environment and `~/.pi/dashboard` only. */
function dashboardCaller(
  home: string,
  env: Record<string, string | undefined>,
  fetchFn: typeof fetch,
): { base: string; call: Call } | null {
  const fileConfig = readDashboardFileConfig(home);
  const host = env.PI_DASHBOARD_HOST?.trim() || fileConfig.bindHost;
  const base = `http://${localDialHost(host)}:${resolveDashboardPorts(env, fileConfig).port}`;
  let token = "";
  try {
    token = fs.readFileSync(path.join(home, ".pi", "dashboard", "local", "token"), "utf8").trim();
  } catch {
    /* no token: the dashboard never ran for this user */
  }
  if (!token) return null;
  const call: Call = async (method, pathname, body) => {
    const url = `${base}${pathname}`;
    const headers: Record<string, string> = httpProofHeaders(token, url, method);
    if (body !== undefined) headers["content-type"] = "application/json";
    return fetchFn(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  };
  return { base, call };
}

/** Create the request: its id, `"trusted"` when the server says so and the local store agrees, or the refusal text. */
async function createRequest(call: Call, body: unknown, trusted: () => boolean): Promise<{ id: string } | "trusted" | { refused: string }> {
  const res = await call("POST", "/api/pipeline-trust/requests", body);
  const answer = await readJsonObject(res);
  const rawCode = typeof answer?.code === "string" ? answer.code : undefined;
  const code = rawCode !== undefined && REFUSAL_CODE_RE.test(rawCode) ? rawCode : undefined;
  if (code === "already_trusted" && trusted()) return "trusted";
  if (!res.ok || typeof answer?.id !== "string" || !REQUEST_ID_RE.test(answer.id)) return { refused: code ?? `HTTP ${res.status}` };
  return { id: answer.id };
}

/**
 * Ask the local dashboard for a human approval of `resolved.commandsHash` and wait for it (D4).
 * Discovery uses only the environment and `~/.pi/dashboard`: the config under review is untrusted, so
 * none of its values (`dashboard.url` included) pick the endpoint. Server text is never printed except
 * a refusal `code` matching `[a-z][a-z0-9_]*`. Exit 0 only when the local store trusts the hash.
 */
async function requestTrust(resolved: Resolved, mainRoot: string, deps: RequestDeps): Promise<number> {
  const home = deps.home ?? homeDir();
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? sleepMs;
  const out = deps.stdout ?? ((s: string) => void process.stdout.write(s));
  const err = deps.stderr ?? ((s: string) => void process.stderr.write(s));
  const trusted = (): boolean => isTrusted(mainRoot, resolved.commandsHash, home);
  const fail = (why: string): number => {
    err(
      `openspec-pipeline trust --request: ${why}\nnothing was granted — a human must run \`openspec-pipeline trust --grant\` in a terminal\n`,
    );
    return EXIT_UNTRUSTED;
  };

  if (trusted()) {
    out("trusted\n");
    return 0;
  }
  const dashboard = dashboardCaller(home, deps.env ?? process.env, deps.fetch ?? globalThis.fetch);
  if (!dashboard) return fail("no local dashboard credential (is the dashboard installed and has it run?)");

  const started = now();
  let created: Awaited<ReturnType<typeof createRequest>>;
  try {
    created = await createRequest(
      dashboard.call,
      { cwd: resolved.projectRoot, commandsHash: resolved.commandsHash, trustFile: trustFilePath(home) },
      trusted,
    );
  } catch {
    return fail(`no dashboard answered on ${dashboard.base}`);
  }
  if (created === "trusted") {
    out("trusted\n");
    return 0;
  }
  if ("refused" in created) return fail(`the dashboard did not open a request (${created.refused})`);

  out(`Waiting for a human to approve ${resolved.commandsHash.slice(0, 8)} in the dashboard (request ${created.id}, up to 11 minutes)…\n`);
  return awaitDecision({ id: created.id, started, call: dashboard.call, trusted, now, sleep, out, fail });
}

interface WaitContext {
  id: string;
  started: number;
  call: Call;
  trusted: () => boolean;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  out: (s: string) => void;
  fail: (why: string) => number;
}

type Poll = { state: unknown } | "gone" | "error";

async function pollOnce(w: WaitContext): Promise<Poll> {
  try {
    const res = await w.call("GET", `/api/pipeline-trust/requests/${w.id}`);
    if (res.status === 404) return "gone";
    if (!res.ok) return "error";
    const body = await readJsonObject(res);
    return body ? { state: body.state } : "error";
  } catch {
    return "error";
  }
}

/** An exit code for a settled `state`, `undefined` while it is still pending. Anything unknown fails closed. */
function decide(state: unknown, w: WaitContext): number | undefined {
  if (state === "approved") {
    if (!w.trusted()) return w.fail("approved, but not in this machine's trust store");
    w.out("trusted\n");
    return 0;
  }
  if (typeof state === "string" && TERMINAL_STATES.has(state)) return w.fail(`the request was ${state}`);
  if (state !== "pending") return w.fail("the dashboard sent an answer this CLI does not understand");
  return undefined;
}

/** Trusted by any path (terminal, Electron, dashboard) → 0; past the deadline → 4; otherwise `undefined`. */
function settledLocally(w: WaitContext): number | undefined {
  if (w.trusted()) {
    w.out("trusted\n");
    return 0;
  }
  return w.now() - w.started >= WAIT_DEADLINE_MS ? w.fail("no decision within 11 minutes") : undefined;
}

/** Poll the local store and `GET /api/pipeline-trust/requests/:id` until a decision, a loss of the dashboard or the deadline. */
async function awaitDecision(w: WaitContext): Promise<number> {
  let connectionErrors = 0;
  for (;;) {
    const settled = settledLocally(w);
    if (settled !== undefined) return settled;
    const poll = await pollOnce(w);
    if (poll === "gone") return w.fail("the dashboard no longer knows this request (restarted or expired)");
    if (poll === "error") {
      if (++connectionErrors >= MAX_CONNECTION_ERRORS) return w.fail("lost contact with the dashboard");
    } else {
      connectionErrors = 0;
      const verdict = decide(poll.state, w);
      if (verdict !== undefined) return verdict;
    }
    await w.sleep(POLL_INTERVAL_MS);
  }
}

export async function main(argv: string[], deps: RequestDeps = {}): Promise<number> {
  const mode = argv[0];
  if ((mode !== "--check" && mode !== "--grant" && mode !== "--request") || argv.length > 1) {
    (deps.stderr ?? ((s: string) => void process.stderr.write(s)))("usage: openspec-pipeline trust --check | --grant | --request\n");
    return 2;
  }
  // Refuse before reading the config: nothing a non-interactive caller does may reach the store.
  const refused = mode === "--grant" ? refuseNonInteractive() : null;
  if (refused !== null) return refused;
  const resolved = resolveOrReport(deps.cwd ?? process.cwd(), deps.home);
  if (typeof resolved === "number") return resolved;
  const mainRoot = findMainRoot(resolved.projectRoot, resolved.projectRoot);
  if (mode === "--grant") return grant(resolved, mainRoot);
  if (mode === "--request") return requestTrust(resolved, mainRoot, deps);
  const trusted = isTrusted(mainRoot, resolved.commandsHash, deps.home);
  process.stdout.write(`${JSON.stringify({ trusted, mainRoot, commandsHash: resolved.commandsHash })}\n`);
  return trusted ? 0 : EXIT_UNTRUSTED;
}

// ---------------------------------------------------------------- exec

/** Config keys that hold a command string (a level's `cmd`, a list entry, …). */
const COMMAND_KEY_RES: RegExp[] = [
  /^tests\.levels\.[A-Za-z0-9_-]+\.cmd$/,
  /^harness\.(up|down)$/,
  /^verify\.(test|build)$/,
  /^gates\.codeql\.(cmd|script)$/,
  /^gates\.specCollateral$/,
  /^gates\.enforcers\.\d+$/,
  /^forge\.ciTools\.(listRuns|showFailedRun)$/,
  /^mockups\.cli$/,
  /^git\.conflictRecipes\.\d+\.then$/,
];

function lookup(obj: unknown, dotted: string): unknown {
  let cur: unknown = obj;
  for (const part of dotted.split(".")) {
    if (cur === null || typeof cur !== "object" || !Object.hasOwn(cur, part)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function fail(msg: string): number {
  process.stderr.write(`exec: ${msg}\n`);
  return 1;
}

/** POSIX single-quote escape. */
function shQuote(a: string): string {
  return `'${a.replace(/'/g, `'\\''`)}'`;
}

export async function execMain(argv: string[]): Promise<number> {
  let key: string | undefined;
  let change: string | undefined;
  let extra: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === "--") {
      extra = argv.slice(i + 1);
      break;
    }
    if (a === "--change") change = argv[++i];
    else if (key === undefined && !a.startsWith("-")) key = a;
    else {
      process.stderr.write("usage: openspec-pipeline exec <configKey> [--change <name>] [-- <args...>]\n");
      return 2;
    }
  }
  if (key === undefined || (argv.includes("--change") && change === undefined)) {
    process.stderr.write("usage: openspec-pipeline exec <configKey> [--change <name>] [-- <args...>]\n");
    return 2;
  }

  const resolved = resolveOrReport(process.cwd());
  if (typeof resolved === "number") return resolved;

  if (!COMMAND_KEY_RES.some((re) => re.test(key as string))) return fail(`'${key}' is not a config command key`);
  const template = lookup(resolved, key);
  if (typeof template !== "string") return fail(`config key '${key}' is ${template === null ? "not set (null)" : "not a command (no such key)"}`);

  const mainRoot = findMainRoot(resolved.projectRoot, resolved.projectRoot);
  if (!isTrusted(mainRoot, resolved.commandsHash)) {
    process.stderr.write(
      `exec: untrusted — the config's commandsHash is not trusted on this machine; a human must run \`openspec-pipeline trust --grant\` in a terminal (key '${key}')\n`,
    );
    return EXIT_UNTRUSTED;
  }

  // Expand templates only now: the hash covered the unexpanded text.
  if (change !== undefined) {
    const bad = validateChangeName(change);
    if (bad) return fail(`--change: ${bad}`);
  }
  if (template.includes("{change}") && change === undefined) return fail(`'${key}' uses {change}; pass --change <name>`);
  let baseRef: string | undefined;
  if (template.includes("{baseRef}")) {
    if (resolved.isolation.mode === "in-place") {
      baseRef = change === undefined ? undefined : (readEntryStartRef(change, process.cwd()) ?? undefined);
      if (baseRef === undefined && resolved.git.baseRef !== IN_PLACE_BASE_REF_MARKER) baseRef = resolved.git.baseRef;
      if (baseRef === undefined) return fail(`'${key}' uses {baseRef}; in-place mode needs --change and an entry record`);
    } else baseRef = resolved.git.baseRef;
  }
  // Args after `--` are appended single-quoted: they are data for the trusted command, never shell syntax.
  const command = [expandString(template, { change, baseRef }), ...extra.map(shQuote)].join(" ");

  return new Promise<number>((resolve) => {
    const child = spawn(command, { shell: true, stdio: "inherit", cwd: process.cwd() });
    child.on("error", (e) => resolve(fail(`cannot start command: ${e.message}`)));
    child.on("close", (code, signal) => {
      if (code === null) return resolve(fail(`child terminated by signal ${signal}`));
      if (code === 3 || code === 4) {
        process.stderr.write(`exec: child exited ${code}\n`);
        return resolve(1);
      }
      resolve(code);
    });
  });
}
