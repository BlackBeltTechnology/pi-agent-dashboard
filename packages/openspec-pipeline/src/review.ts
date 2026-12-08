/**
 * `openspec-pipeline review --subprocess` — the dashboard-independent reviewer path of ship-it
 * step 4.5 (design D6). Used when no subagent tool exists or the packaged `CodeReviewer` type does
 * not resolve.
 *
 *   review --subprocess --change <c> --round <n> [--prior <review-r<n-1>.md> --since <sha>]
 *          [--ledger <fix-ledger-r<n-1>.json>] [--run <runDir>]
 *
 * One `pi` subprocess reviews the generated prompt (the same text `review-prompt` prints):
 *   pi -p --no-session --model <m> --tools read,grep,find,ls,bash      (flags: `pi --help`)
 * with the prompt on stdin and the isolation root (`git rev-parse --show-toplevel`) as cwd.
 *   - `<m>` is `review.local.model`; a `@role[:level]` alias is resolved HERE from
 *     `~/.pi/agent/providers.json#roles` (`model-ref.ts`) — an alias never reaches `pi`, and an
 *     unresolved model fails before any spawn (no fallback to the session default: that is self-review).
 *   - The deadline `review.local.timeoutMs` is enforced by this process (no `timeout(1)`): SIGTERM to
 *     the child's process group, SIGKILL 2000 ms later; the group is also reaped when `pi` exits.
 *   - `git status` (+ a content fingerprint of every listed path) and HEAD are compared before/after:
 *     any difference fails the round and the reply is NOT parsed. A pre-existing dirty tree is fine.
 *   - The reply goes through the gate's own `parseReviewReply`. With `--run <dir>` a well-formed reply
 *     is recorded as `review-r<N>.md`, a malformed one as `review-r<N>.attempt-<k>.md` (never a round);
 *     the run record `run.json` must be complete (mode / configHash / packageVersion).
 *
 * Exit codes: 0 well-formed `VERDICT: pass` · 1 well-formed `VERDICT: block` (reply on stdout) ·
 * 2 usage / config / model error, nothing spawned · 3 reviewer timeout · 4 reviewer fault (spawn
 * failure, non-zero exit, tree or HEAD changed) · 5 malformed reply. Only 0 is a pass.
 *
 * See change: add-portable-openspec-pipeline.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resolveReviewerModel } from "./model-ref.ts";
import { parseReviewReply } from "./review-gate.ts";
import { CliExit, generatePrompt, loadConfig, loadPromptContext } from "./review-prompt.ts";
import { readRunRecord } from "./review-state.ts";

export const EXIT = { pass: 0, block: 1, usage: 2, timeout: 3, fault: 4, malformed: 5 } as const;
/** Allowlist of the packaged `CodeReviewer` definition — read-only. */
export const PI_TOOLS = "read,grep,find,ls,bash";
/** SIGTERM → SIGKILL grace after the deadline. */
export const KILL_GRACE_MS = 2000;
/**
 * After the reply's closing `VERDICT:` line has arrived, `pi` gets this long to exit on its own; a
 * process that lingers (observed: `pi -p` settles and keeps running) is then killed and the round
 * judged on the reply it already delivered. Env override is for tests.
 */
export const SETTLE_GRACE_MS = Number(process.env.OPENSPEC_PIPELINE_REVIEW_SETTLE_MS) || 15_000;
const VERDICT_LINE = /^VERDICT:\s*(pass|block)\s*$/m;
const MAX_REPLY_BYTES = 8 * 1024 * 1024;
const STDERR_TAIL = 2000;

function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

const gitOut = (cwd: string, args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });

// ─── tree snapshot ───────────────────────────────────────────────────────────────────────────

interface TreeSnapshot {
  head: string;
  /** Path → `<XY status> <content fingerprint>`; a path edited again after it was already dirty changes its entry. */
  entries: Map<string, string>;
}

function fingerprint(file: string): string {
  try {
    return createHash("sha1").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return "-"; // deleted, a directory (nested repo) or unreadable
  }
}

/** `git status --porcelain=v1 -z` parsed (renames carry a second NUL-separated path, which is skipped). */
export function snapshotTree(root: string): TreeSnapshot {
  const head = gitOut(root, ["rev-parse", "HEAD"]).trim();
  const tokens = gitOut(root, ["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=all"]).split("\0");
  const entries = new Map<string, string>();
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.length < 4) continue;
    const status = t.slice(0, 2);
    const file = t.slice(3);
    if (status[0] === "R" || status[0] === "C") i++; // original path
    entries.set(file, `${status} ${fingerprint(path.join(root, file))}`);
  }
  return { head, entries };
}

/** Human-readable differences; empty when the reviewer left the tree and HEAD as it found them. */
export function treeDifferences(before: TreeSnapshot, after: TreeSnapshot): string[] {
  const out: string[] = [];
  if (before.head !== after.head) out.push(`reviewer changed HEAD (${before.head.slice(0, 12)} → ${after.head.slice(0, 12)})`);
  const changed = [...new Set([...before.entries.keys(), ...after.entries.keys()])]
    .filter((f) => before.entries.get(f) !== after.entries.get(f))
    .sort();
  if (changed.length) {
    const shown = changed.slice(0, 20).join(", ");
    out.push(`reviewer changed the working tree: ${shown}${changed.length > 20 ? `, … (+${changed.length - 20} more)` : ""}`);
  }
  return out;
}

// ─── subprocess ──────────────────────────────────────────────────────────────────────────────

export interface PiResult {
  stdout: string;
  stderrTail: string;
  code: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  /** The reply was complete but `pi` lingered, so it was killed after `SETTLE_GRACE_MS`. */
  lingered: boolean;
  /** `pi` could not be started (e.g. ENOENT). */
  spawnError?: NodeJS.ErrnoException;
  overflow: boolean;
}

/** Run `pi` with `prompt` on stdin; the deadline kills its whole process group. Never rejects. */
export function runPi(args: string[], prompt: string, cwd: string, timeoutMs: number): Promise<PiResult> {
  return new Promise((resolve) => {
    const posix = process.platform !== "win32";
    const child = spawn("pi", args, { cwd, detached: posix, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let bytes = 0;
    let overflow = false;
    let timedOut = false;
    let lingered = false;
    let settleTimer: NodeJS.Timeout | undefined;
    let spawnError: NodeJS.ErrnoException | undefined;
    let killTimer: NodeJS.Timeout | undefined;
    let done = false;

    const killGroup = (signal: NodeJS.Signals): void => {
      try {
        if (posix && child.pid !== undefined) process.kill(-child.pid, signal);
        else child.kill(signal);
      } catch {
        // already gone (ESRCH)
      }
    };
    const onSignal = (): void => {
      killGroup("SIGKILL");
      process.exit(130);
    };
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);

    const deadline = setTimeout(() => {
      timedOut = true;
      killGroup("SIGTERM");
      killTimer = setTimeout(() => killGroup("SIGKILL"), KILL_GRACE_MS);
    }, timeoutMs);

    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      if (killTimer) clearTimeout(killTimer);
      if (settleTimer) clearTimeout(settleTimer);
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      resolve({ stdout, stderrTail: stderr.slice(-STDERR_TAIL), code, signal, timedOut, lingered, spawnError, overflow });
    };

    child.stdout.setEncoding("utf8").on("data", (d: string) => {
      bytes += Buffer.byteLength(d);
      if (bytes > MAX_REPLY_BYTES) overflow = true;
      else stdout += d;
      if (!settleTimer && !timedOut && VERDICT_LINE.test(stdout)) {
        settleTimer = setTimeout(() => {
          lingered = true;
          killGroup("SIGTERM");
          killTimer ??= setTimeout(() => killGroup("SIGKILL"), KILL_GRACE_MS);
        }, SETTLE_GRACE_MS);
      }
    });
    child.stderr.setEncoding("utf8").on("data", (d: string) => {
      stderr = (stderr + d).slice(-STDERR_TAIL * 2);
    });
    child.stdin.on("error", () => {}); // the reviewer may exit without reading its stdin
    child.stdin.end(prompt);
    child.on("error", (e: NodeJS.ErrnoException) => {
      spawnError = e;
      finish(null, null);
    });
    // `pi` is done: reap anything it left in the group (they would hold our pipes open).
    child.on("exit", () => killGroup("SIGKILL"));
    child.on("close", finish);
  });
}

// ─── CLI ─────────────────────────────────────────────────────────────────────────────────────

function recordMalformed(runDir: string, round: number, reply: string): string {
  const prefix = `review-r${round}.attempt-`;
  const k = fs.readdirSync(runDir).filter((n) => n.startsWith(prefix) && n.endsWith(".md")).length + 1;
  const file = path.join(runDir, `${prefix}${k}.md`);
  fs.writeFileSync(file, reply);
  return file;
}

/** Why a finished `pi` run is not a usable reply (`null` = it is). Order matters: a timeout outranks a tree change. */
function piFault(res: PiResult, problems: string[], timeoutMs: number): { code: number; message: string } | null {
  if (res.spawnError) {
    const why = res.spawnError.code === "ENOENT" ? "`pi` was not found on PATH" : `could not start \`pi\`: ${res.spawnError.message}`;
    return { code: EXIT.fault, message: `${why} — the round is not a pass` };
  }
  if (res.timedOut) {
    return { code: EXIT.timeout, message: `timeout: \`pi\` exceeded review.local.timeoutMs (${timeoutMs} ms) and was killed — not a pass, not a blocking finding` };
  }
  if (problems.length) return { code: EXIT.fault, message: "the reviewer must be read-only — the round fails and its reply is not parsed" };
  if (res.code !== 0 && !res.lingered) {
    const how = res.signal ? `was killed by ${res.signal}` : `exited with code ${res.code}`;
    const tail = res.stderrTail.trim();
    return { code: EXIT.fault, message: `\`pi\` ${how}${tail ? `\n  pi stderr: ${tail.split("\n").slice(-5).join("\n  ")}` : ""}` };
  }
  if (res.overflow) return { code: EXIT.fault, message: `\`pi\` reply exceeded ${MAX_REPLY_BYTES} bytes` };
  return null;
}

interface Prepared {
  model: string;
  prompt: string;
  round: number;
  runDir: string | undefined;
  timeoutMs: number;
}

/** Everything decided before a process is spawned; every refusal here is exit 2 and spawns nothing. */
function prepare(argv: string[]): Prepared {
  if (!argv.includes("--subprocess")) {
    throw new CliExit("only --subprocess is implemented here (the subagent path runs from the ship-it skill via the Agent tool)", EXIT.usage);
  }
  const change = arg(argv, "--change");
  const config = loadConfig(change);
  const local = config.review.local;
  if (!local.enabled) throw new CliExit("local review is disabled by config (review.local.enabled: false) — nothing was run", EXIT.usage);

  const model = resolveReviewerModel(local.model);
  if (!model.ok) throw new CliExit(model.error, EXIT.usage);

  const ctx = loadPromptContext(change, process.cwd(), config);
  const prompt = generatePrompt(argv, ctx);
  const round = Number(arg(argv, "--round"));

  const runDir = arg(argv, "--run");
  if (runDir !== undefined) {
    const rec = readRunRecord(runDir);
    if (!rec.ok) throw new CliExit(`run record rejected: ${rec.problems.join("; ")}`, EXIT.usage);
    if (fs.existsSync(path.join(runDir, `review-r${round}.md`))) {
      throw new CliExit(`round ${round} is already recorded in ${runDir} — a recorded round is never re-run`, EXIT.usage);
    }
  }
  return { model: model.model, prompt, round, runDir, timeoutMs: local.timeoutMs };
}

async function runReview(argv: string[]): Promise<number> {
  const { model, prompt, round, runDir, timeoutMs } = prepare(argv);

  let root: string;
  let before: TreeSnapshot;
  try {
    root = gitOut(process.cwd(), ["rev-parse", "--show-toplevel"]).trim();
    before = snapshotTree(root);
  } catch (e) {
    throw new CliExit(`cannot snapshot the working tree (is this a git repository?): ${(e as Error).message.split("\n")[0]}`, EXIT.usage);
  }

  const piArgs = ["-p", "--no-session", "--model", model, "--tools", PI_TOOLS];
  const res = await runPi(piArgs, prompt, root, timeoutMs);

  let after: TreeSnapshot | undefined;
  const problems: string[] = [];
  try {
    after = snapshotTree(root);
  } catch (e) {
    problems.push(`cannot re-snapshot the working tree: ${(e as Error).message.split("\n")[0]}`);
  }
  if (after) problems.push(...treeDifferences(before, after));

  const fault = piFault(res, problems, timeoutMs);
  const fail = (code: number, msg: string): number => {
    process.stderr.write(`review: ${[msg, ...problems].join("\n  ")}\n`);
    return code;
  };
  if (fault) return fail(fault.code, fault.message);

  const parsed = parseReviewReply(res.stdout);
  if (parsed.malformed) {
    const saved = runDir !== undefined ? ` (kept as ${recordMalformed(runDir, round, res.stdout)})` : "";
    return fail(
      EXIT.malformed,
      `malformed reviewer reply${saved}: BLOCKING_COUNT=${parsed.count ?? "?"} VERDICT=${parsed.verdict ?? "?"} blocking ids=[${parsed.blockingIds.join(",")}] — not a pass, not a round`,
    );
  }

  if (runDir !== undefined) fs.writeFileSync(path.join(runDir, `review-r${round}.md`), res.stdout);
  if (!parsed.hasConformanceBlock) process.stderr.write("review: note — reply has no `## Spec conformance` block\n");
  if (!parsed.hasSweepSummary) process.stderr.write("review: note — reply has no per-class sweep table\n");
  process.stdout.write(res.stdout.endsWith("\n") ? res.stdout : `${res.stdout}\n`);
  return parsed.verdict === "pass" ? EXIT.pass : EXIT.block;
}

/** CLI entry (`openspec-pipeline review`). */
export async function main(argv: string[]): Promise<number> {
  try {
    return await runReview(argv);
  } catch (e) {
    if (e instanceof CliExit) {
      process.stderr.write(`review: ${e.message}\n`);
      return EXIT.usage; // config / usage exit codes of review-prompt (1, 3) would collide with block / timeout
    }
    throw e;
  }
}
