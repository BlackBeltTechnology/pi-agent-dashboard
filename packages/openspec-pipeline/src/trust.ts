/**
 * Trust store + `exec` for the pipeline config (design D4).
 *
 * The config carries shell strings, so before any of them runs the resolved `commandsHash`
 * must be trusted on this machine: `~/.pi/openspec-pipeline-trust.json`, a map of
 * `<mainRoot>\0<commandsHash>` → true (same TOFU shape as the dashboard's
 * `worktree-init-trust.ts`). `mainRoot` is the main worktree root — the parent of
 * `git rev-parse --path-format=absolute --git-common-dir` — so every worktree of a
 * repository shares one grant while the hash still covers the config content.
 *
 * - `trust --check` → prints `{trusted, mainRoot, commandsHash}`; exit 0 trusted, 4 not.
 * - `trust --grant` → human only (TTY on stdin AND stdout), lists every value, typed phrase.
 * - `exec <configKey> [--change <name>]` → re-verifies the hash, then runs the config string
 *   through the user's shell. Exit codes: trust refusal 4 (`exec: untrusted`); the child's
 *   code passes through except 3 and 4, remapped to 1 with `exec: child exited N`.
 * An unreadable / corrupt trust file is "nothing trusted" (never a stack trace).
 * See change: add-portable-openspec-pipeline.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import {
  ConfigError,
  IN_PLACE_BASE_REF_MARKER,
  type Resolved,
  commandsHashInput,
  expandString,
  readEntryStartRef,
  resolveConfig,
  validateChangeName,
} from "./config.ts";

const EXIT_UNTRUSTED = 4;

function homeDir(): string {
  return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

export function trustFilePath(home: string = homeDir()): string {
  return path.join(home, ".pi", "openspec-pipeline-trust.json");
}

export function trustKey(mainRoot: string, commandsHash: string): string {
  return `${path.resolve(mainRoot)}\u0000${commandsHash}`;
}

/** The trust map; a missing, empty, corrupt or unreadable file reads as empty. */
export function loadTrust(home?: string): Record<string, true> {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(trustFilePath(home), "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, true>;
  } catch {
    /* missing / empty / corrupt / unreadable → untrusted */
  }
  return {};
}

export function isTrusted(mainRoot: string, commandsHash: string, home?: string): boolean {
  return loadTrust(home)[trustKey(mainRoot, commandsHash)] === true;
}

export function recordTrust(mainRoot: string, commandsHash: string, home?: string): void {
  const file = trustFilePath(home);
  const map = { ...loadTrust(home), [trustKey(mainRoot, commandsHash)]: true };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(map, null, 2)}\n`, { mode: 0o600 });
}

/** Parent of the git common dir (the main worktree root); falls back to `fallback` outside a repo. */
export function findMainRoot(cwd: string, fallback: string): string {
  const r = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, encoding: "utf8" });
  const out = r.status === 0 ? r.stdout.trim() : "";
  if (!out) return path.resolve(fallback);
  return path.dirname(path.resolve(cwd, out));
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

function resolveOrReport(cwd: string): Resolved | number {
  try {
    return resolveConfig({ cwd });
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
  recordTrust(mainRoot, resolved.commandsHash);
  process.stdout.write("\ntrusted\n");
  return 0;
}

export async function main(argv: string[]): Promise<number> {
  const mode = argv[0];
  if ((mode !== "--check" && mode !== "--grant") || argv.length > 1) {
    process.stderr.write("usage: openspec-pipeline trust --check | --grant\n");
    return 2;
  }
  // Refuse before reading the config: nothing a non-interactive caller does may reach the store.
  const refused = mode === "--grant" ? refuseNonInteractive() : null;
  if (refused !== null) return refused;
  const resolved = resolveOrReport(process.cwd());
  if (typeof resolved === "number") return resolved;
  const mainRoot = findMainRoot(resolved.projectRoot, resolved.projectRoot);
  if (mode === "--grant") return grant(resolved, mainRoot);
  const trusted = isTrusted(mainRoot, resolved.commandsHash);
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
