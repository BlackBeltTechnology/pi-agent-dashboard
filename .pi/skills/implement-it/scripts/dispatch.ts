/**
 * implement-it I/O CLI — the dashboard's "start work" handshake, scripted:
 * `POST /api/git/worktree` (REST, the only creation path) then `BusClient.spawn`
 * (typed bus, carries `gitWorktreeBase` for `.meta.json` parity with the UI).
 * Every verb prints ONE JSON line on stdout; exit 0 = ok, 1 = refused/failed.
 * Host/port discovery is shared by every verb (`DASHBOARD_PORT` → config.json → 8000).
 *
 *   npx tsx dispatch.ts health
 *   npx tsx dispatch.ts create  --change <c> --base <ref> [--existing-branch]
 *   npx tsx dispatch.ts orphan-cleanup --change <c>
 *   npx tsx dispatch.ts prompt-file --change <c>     (prints a fresh private 0600 prompt file path)
 *   npx tsx dispatch.ts spawn   --change <c> --cwd <path> --base <ref> --prompt-file <file> [--delete-prompt-file] [--model <ref|@role>] [--spawn-timeout <ms>]
 *   npx tsx dispatch.ts reconcile --change <c> --cwd <path>   (clears a pending marker; human-confirmed only)
 *   npx tsx dispatch.ts report  --change <c> --session <id>
 *
 * The prompt file is read byte-for-byte (verbatim); `--delete-prompt-file` removes it right after the read.
 * `health` also requires the headless spawn strategy (tmux never echoes the spawn correlation id).
 * Decisions live in `decide.ts` (unit-tested). See change: implement-it.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { BusClient } from "../../../../packages/bus-client/src/client.ts";
import { discoverPort } from "../../../../packages/bus-client/src/port-discovery.ts";
import { dialHost, proofHeaders } from "../../../../packages/extension/.pi/skills/pi-dashboard/scripts/local-proof.ts";
import {
  classifyCreate,
  conventionFor,
  createBody,
  isChangeName,
  liveSessionsIn,
  preflightDecision,
  reuseCheck,
  summarizeSessionDiff,
} from "./decide.ts";
import { acquireLock, clearPending, lockFileFor } from "./lock.ts";
import { newPromptFile, readPrompt } from "./prompt.ts";

/** A create may run 120 s server-side plus a queued holder on the repo lock (see ship-batch adapters). */
const WORKTREE_TIMEOUT_MS = 290_000;
const QUICK_TIMEOUT_MS = 30_000;
const SPAWN_TIMEOUT_MS = 120_000;

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : undefined;
  return v === undefined || v.startsWith("--") ? undefined : v;
}

let release: (() => void) | null = null;

/** Unwinds to `main` after `out` scheduled the (flushed) exit. */
class Exit extends Error {}

/** Print one JSON line and exit only after stdout flushed (a large line exceeds a pipe buffer). */
let emitted = false;

function emit(obj: Record<string, unknown>, code: 0 | 1): void {
  if (emitted) return; // one outcome per run
  emitted = true;
  release?.();
  process.exitCode = code;
  process.stdout.write(`${JSON.stringify(obj)}\n`, () => process.exit(code));
}

function out(obj: Record<string, unknown>, code: 0 | 1): never {
  emit(obj, code);
  throw new Exit();
}

function git(args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8" });
}

/** The repository's main checkout = first entry of `git worktree list --porcelain`. */
function mainRoot(): string {
  const first = git(["worktree", "list", "--porcelain"])
    .split("\n")
    .find((l) => l.startsWith("worktree "));
  if (!first) out({ ok: false, code: "not_a_repo", message: "no main checkout found" }, 1);
  return first.slice("worktree ".length);
}

async function call(method: "GET" | "POST", path: string, body?: unknown, timeout = QUICK_TIMEOUT_MS) {
  const url = `http://${dialHost()}:${discoverPort()}${path}`;
  const headers: Record<string, string> = { ...proofHeaders(method, url) };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON body */
  }
  return { status: res.status, json };
}

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** `<git-common-dir>/implement-it/` — locks and private prompt files. */
const stateDir = (): string => join(git(["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim(), "implement-it");

const canon = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return p.replace(/\/+$/, "");
  }
};

type Ctx = { args: string[]; change: string; root: string; convention: ReturnType<typeof conventionFor> };

async function health(): Promise<never> {
  const where = { host: dialHost(), port: discoverPort() };
  try {
    const d = preflightDecision(await call("GET", "/api/health"), await call("GET", "/api/config"));
    return out({ ...d, ...where }, d.ok ? 0 : 1);
  } catch (e) {
    if (e instanceof Exit) throw e;
    return out({ ok: false, code: "unreachable", message: String((e as Error)?.message ?? e), ...where }, 1);
  }
}

async function create({ args, change, root, convention }: Ctx): Promise<never> {
  const base = flag(args, "base") ?? "origin/develop";
  const body = createBody({ mainRoot: root, change, base, existingBranch: args.includes("--existing-branch") });
  const { status, json } = await call("POST", "/api/git/worktree", body, WORKTREE_TIMEOUT_MS);
  const outcome = classifyCreate(status, json);
  const reuse =
    outcome.kind === "registered"
      ? reuseCheck(git(["worktree", "list", "--porcelain"]), convention.path, convention.branch)
      : undefined;
  const ok = outcome.kind === "created";
  return out({ ok, ...outcome, ...(reuse ? { reuse } : {}), convention }, ok ? 0 : 1);
}

async function orphanCleanup({ root, convention }: Ctx): Promise<never> {
  const body = { cwd: root, path: convention.path };
  const { status, json } = await call("POST", "/api/git/worktree/orphan-cleanup", body, WORKTREE_TIMEOUT_MS);
  const r = (json ?? {}) as { ok?: boolean; success?: boolean; code?: string; error?: string };
  const ok = status === 200 && (r.ok === true || r.success === true);
  return out({ ok, status, code: r.code, message: r.error, path: convention.path }, ok ? 0 : 1);
}

async function spawn({ args, change }: Ctx): Promise<never> {
  const rawCwd = flag(args, "cwd") ?? out({ ok: false, code: "usage", message: "spawn needs --cwd" }, 1);
  const promptFile = flag(args, "prompt-file") ?? out({ ok: false, code: "usage", message: "spawn needs --prompt-file" }, 1);
  const cwd = canon(rawCwd);
  const model = flag(args, "model");
  const lockDir = stateDir();
  mkdirSync(lockDir, { recursive: true });
  const lock = acquireLock(lockFileFor(lockDir, cwd), { pid: process.pid, now: Date.now, isAlive });
  if (!lock.ok) return out({ ...lock }, 1); // prompt file kept for a retry
  release = lock.release;
  const initialPrompt = readPrompt(promptFile, { delete: args.includes("--delete-prompt-file") });
  if (initialPrompt.trim() === "") out({ ok: false, code: "empty_prompt", message: "the prompt is empty" }, 1);
  const warnings: string[] = [];
  const client = new BusClient({ host: dialHost(), proofHeaders });
  let sent = false;
  try {
    await client.connect();
    const live = liveSessionsIn(cwd, client.read.sessions(), canon);
    if (live.length > 0) {
      client.close();
      return out({ ok: false, code: "session_live", message: `live session(s) already in ${cwd}: ${live.join(", ")}`, sessionIds: live }, 1);
    }
    // Persist "in flight" BEFORE sending: a dispatcher killed or crashed from here on
    // leaves a pending marker (busy for the grace period), never a reclaimable PID.
    lock.markPending();
    sent = true;
    // BusClient arms its `session_added` waiter before awaiting `spawn_result`; when both
    // time out the former can reject unobserved. The `spawn` await below still rejects
    // with the same timeout, so its catch stays the single owner of the outcome.
    process.on("unhandledRejection", () => {});
    // Resolves on `session_added`, i.e. after the server consumed this cwd's initial prompt.
    const id = await client.spawn({
      cwd,
      gitWorktreeBase: flag(args, "base") ?? "origin/develop",
      attachProposal: change,
      initialPrompt,
      ...(model ? { model } : {}),
      timeout: Number(flag(args, "spawn-timeout") ?? SPAWN_TIMEOUT_MS),
      onWarning: (w) => warnings.push(w),
    });
    client.close();
    return out({ ok: true, sessionId: id, cwd, warnings }, 0);
  } catch (e) {
    if (e instanceof Exit) throw e;
    client.close();
    const message = String((e as Error)?.message ?? e);
    // A spawn that was sent but neither confirmed nor refused may still register:
    // keep the lock as a pending marker so a retry cannot queue a second prompt.
    const unsure = sent && !message.startsWith("session start failed"); // BusClient's spawn_result refusal
    if (unsure) release = null; // keep the pending marker written before the send
    return out({ ok: false, code: unsure ? "spawn_unconfirmed" : "spawn_failed", message, warnings }, 1);
  }
}

/** Explicit, human-confirmed reconcile of an unconfirmed spawn: clears only a `pending` record. */
async function reconcile({ args }: Ctx): Promise<never> {
  const cwd = canon(flag(args, "cwd") ?? out({ ok: false, code: "usage", message: "reconcile needs --cwd" }, 1));
  const file = lockFileFor(stateDir(), cwd);
  return out({ ok: true, cleared: clearPending(file), lock: file }, 0);
}

async function promptFile({ change }: Ctx): Promise<never> {
  return out({ ok: true, path: newPromptFile(stateDir(), change) }, 0);
}

async function report({ args }: Ctx): Promise<never> {
  const id = flag(args, "session") ?? out({ ok: false, code: "usage", message: "report needs --session" }, 1);
  const { json } = await call("GET", `/api/session-diff?sessionId=${encodeURIComponent(id)}`);
  const diff = summarizeSessionDiff(json);
  return out({ ok: diff.ok, sessionId: id, diff }, diff.ok ? 0 : 1);
}

const VERBS: Record<string, (ctx: Ctx) => Promise<never>> = { create, "orphan-cleanup": orphanCleanup, "prompt-file": promptFile, reconcile, spawn, report };

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "health") await health();
  const verb = VERBS[cmd ?? ""] ?? out({ ok: false, code: "usage", message: "dispatch.ts health|create|orphan-cleanup|prompt-file|spawn|reconcile|report (see header)" }, 1);
  const change = flag(args, "change") ?? "";
  if (!isChangeName(change)) out({ ok: false, code: "bad_change", message: `invalid change name "${change}"` }, 1);
  const root = mainRoot();
  await verb({ args, change, root, convention: conventionFor(root, change) });
}

main().catch((e) => {
  if (!(e instanceof Exit)) emit({ ok: false, code: "error", message: String((e as Error)?.message ?? e) }, 1);
});
