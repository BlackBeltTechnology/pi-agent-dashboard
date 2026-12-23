/** `tix`: parse, open the tree, call the command, print, exit code (design D2). */
import { TicketError, type TicketErrorCode, type TicketWarning } from "@blackbelt-technology/tix-api/api";
import { type Args, absolute, BASE_FLAG, type Flags, GLOBAL_FLAGS, given, parseLine, usage } from "./args.js";
import { COMMANDS, type Command } from "./commands.js";
import { type Context, systemContext } from "./context.js";
import { errorLines, warningLine } from "./output.js";
import { outdatedWarning } from "./update.js";

const EXIT: Partial<Record<TicketErrorCode, number>> = { usage: 2, "lock-busy": 3, "external-tool": 4, io: 5 };
export const exitCodeOf = (code: TicketErrorCode): number => EXIT[code] ?? 1;

// ── help ─────────────────────────────────────────────────────────────────────

const flagLines = (flags: Flags): string[] => {
  const left = Object.entries(flags).map(([name, { value, pair }]) => `--${name}${value ? ` <${value}>` : ""}${pair ? " <id>" : ""}`);
  const width = Math.max(0, ...left.map((l) => l.length));
  return Object.values(flags).map(({ help, many }, i) => `  ${left[i].padEnd(width)}  ${help}${many ? " (repeatable)" : ""}`);
};

const synopsis = (name: string, { takes, flags }: Command): string =>
  ["tix", name, ...takes.map((t) => (t.startsWith("[") ? `[<${t.slice(1, -1)}>]` : `<${t}>`)), ...(Object.keys(flags).length > 0 ? ["[flags]"] : [])].join(" ");

export function helpText(name?: string): string {
  if (name !== undefined) {
    const command = COMMANDS[name];
    const own = flagLines(command.flags);
    return [`${synopsis(name, command)}`, "", command.summary, ...(own.length > 0 ? ["", ...own] : []), "", "Every command:", ...flagLines(GLOBAL_FLAGS)].join("\n");
  }
  const width = Math.max(...Object.keys(COMMANDS).map((c) => c.length));
  return ["tix <command> [flags]", "", ...Object.entries(COMMANDS).map(([c, { summary }]) => `  ${c.padEnd(width)}  ${summary}`), "", "Every command (`tix <command> --help` shows its own flags):", ...flagLines(GLOBAL_FLAGS)].join("\n");
}

// ── the tree ─────────────────────────────────────────────────────────────────

/** Time limits, by the environment variable that sets them. */
function limit({ env }: Context, name: string, minimum: number): number | undefined {
  const text = env[name];
  if (text === undefined) return undefined;
  const value = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  // The longest time a Node timer can wait.
  if (!(value >= minimum && value <= 2 ** 31 - 1)) throw usage(`${name} must be a whole number of milliseconds from ${minimum}, not ${JSON.stringify(text)}`);
  return value;
}

/** Where a tree without git was named. */
interface RootMode {
  directory: string;
  source: "--root" | "TIX_ROOT";
}

function rootMode(ctx: Context, args: Args): RootMode | undefined {
  const flag = args.text("root");
  if (flag === "") throw usage("--root needs a directory");
  if (flag !== undefined) return { directory: absolute(ctx, flag), source: "--root" };
  return ctx.env.TIX_ROOT ? { directory: absolute(ctx, ctx.env.TIX_ROOT), source: "TIX_ROOT" } : undefined;
}

function identityOf({ env, platform }: Context, args: Args) {
  const session = env.PI_SESSION_ID?.toLowerCase() ?? "";
  return given({
    person: args.text("as") ?? (env.TIX_PERSON || undefined),
    login: platform === "win32" ? env.USER || env.USERNAME : env.USER,
    sessionId: /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(session) ? session : undefined,
  });
}

function openOptions(ctx: Context, command: Command, args: Args, root: RootMode | undefined) {
  const baseRef = command.base && !root && args.text("base") === undefined ? ctx.env.TIX_BASE || undefined : undefined;
  return given({
    root: root?.directory ?? ctx.cwd,
    mode: root ? ("tree" as const) : undefined,
    identity: identityOf(ctx, args),
    baseRef,
    lockTimeoutMs: command.locks ? limit(ctx, "TIX_LOCK_TIMEOUT_MS", 0) : undefined,
    lockedGitTimeoutMs: command.locks ? limit(ctx, "TIX_LOCKED_GIT_TIMEOUT_MS", 1) : undefined,
  });
}

// ── one run ──────────────────────────────────────────────────────────────────

interface Outcome {
  result: unknown;
  text: string;
}

function checkPositionals(name: string, command: Command, { positionals }: Args): void {
  const needed = command.takes.filter((t) => !t.startsWith("[")).length;
  if (positionals.length >= needed && positionals.length <= command.takes.length) return;
  const wrong = positionals.length < needed ? `needs <${command.takes[positionals.length]}>` : `takes no argument ${JSON.stringify(positionals[command.takes.length])}; quote a text with spaces`;
  throw usage(`${name} ${wrong}: ${synopsis(name, command)}`);
}

async function runCommand(ctx: Context, name: string, line: readonly string[], json: boolean): Promise<Outcome> {
  const command = COMMANDS[name];
  const args = parseLine(line, { ...BASE_FLAG, ...command.flags });
  if (args.on("version")) return versionOf(ctx);
  if (args.on("help")) return { result: { help: helpText(name) }, text: helpText(name) };
  checkPositionals(name, command, args);
  const root = rootMode(ctx, args);
  if (root) {
    const refused = command.git ? name : args.text("base") !== undefined ? "--base" : undefined;
    if (refused !== undefined) throw usage(`${refused} needs git, so it does not work with ${root.source}`);
    if (ctx.env.TIX_BASE) ctx.stderr(`warning: TIX_BASE is ignored with ${root.source}\n`);
  }
  if (args.text("base") !== undefined && !command.flags.base) throw usage(`${name} does not take --base`);
  const result = await command.run({ ctx, args, json, tickets: () => ctx.openTickets(openOptions(ctx, command, args, root)) });
  return { result, text: command.text(result) };
}

const versionOf = ({ version }: Context): Outcome => ({ result: { version }, text: version });

/** Split off the flags that may stand before the command. */
function splitLine(line: readonly string[]): { name?: string; rest: string[] } {
  let at = 0;
  while (at < line.length && line[at].startsWith("-") && line[at] !== "--") at += GLOBAL_FLAGS[line[at].slice(2)]?.value ? 2 : 1;
  return { ...(line[at] === undefined ? {} : { name: line[at] }), rest: [...line.slice(0, at), ...line.slice(at + 1)] };
}

async function outcomeOf(ctx: Context, name: string | undefined, rest: readonly string[], json: boolean): Promise<Outcome> {
  if (name !== undefined && Object.hasOwn(COMMANDS, name)) return runCommand(ctx, name, rest, json);
  if (name !== undefined) throw usage(`there is no command ${JSON.stringify(name)}; \`tix --help\` lists them`);
  const args = parseLine(rest, {});
  if (args.on("version")) return versionOf(ctx);
  if (args.on("help")) return { result: { help: helpText() }, text: helpText() };
  throw usage("no command was given; `tix --help` lists them");
}

function asTicketError(ctx: Context, error: unknown): TicketError {
  if (error instanceof TicketError) return error;
  // A bug, or a file system error outside the API. The caller still gets one answer in the usual form.
  ctx.stderr(`${(error as Error).stack ?? String(error)}\n`);
  return new TicketError("io", `unexpected error: ${(error as Error).message}`);
}

/** The document of a failure (design D2). */
const failureOf = ({ code, message, details }: TicketError) => ({ code, message, ...(Object.keys(details).length > 0 ? { details } : {}) });

function warnOutdated(ctx: Context): void {
  try {
    const outdated = outdatedWarning(ctx);
    if (outdated) ctx.stderr(`${outdated}\n`);
  } catch {
    // The command has succeeded or failed already; a cache that cannot be used changes nothing about it.
  }
}

/** Run one command line and return the exit code. Nothing here ends the process. */
export async function main(line: readonly string[], ctx: Context = systemContext()): Promise<number> {
  const end = line.indexOf("--");
  const flags = end < 0 ? line : line.slice(0, end);
  const json = flags.includes("--json");
  const { name, rest } = splitLine(line);
  const isVersion = flags.includes("--version");
  // Names the schema of the result, which these two flags change.
  const command = isVersion ? "version" : flags.includes("--help") ? "help" : (name ?? "");
  let code = 0;
  try {
    const { result, text } = await outcomeOf(ctx, name, rest, json);
    const { warnings = [], notices = [] } = result as { warnings?: TicketWarning[]; notices?: TicketWarning[] };
    for (const warning of [...notices, ...warnings]) ctx.stderr(`${warningLine(warning)}\n`);
    ctx.stdout(`${json ? JSON.stringify({ v: 1, ok: true, command, result }) : text}\n`);
  } catch (thrown) {
    const error = asTicketError(ctx, thrown);
    if (json) ctx.stdout(`${JSON.stringify({ v: 1, ok: false, command, error: failureOf(error) })}\n`);
    else ctx.stderr(`${errorLines(error).join("\n")}\n`);
    code = exitCodeOf(error.code);
  }
  const rooted = Boolean(ctx.env.TIX_ROOT) || flags.some((flag) => flag === "--root" || flag.startsWith("--root="));
  if (!isVersion && !rooted) warnOutdated(ctx);
  return code;
}
