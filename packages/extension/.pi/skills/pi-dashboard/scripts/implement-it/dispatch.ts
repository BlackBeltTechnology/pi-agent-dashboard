/**
 * implement-it I/O CLI — the dashboard's "start work" handshake, scripted with the
 * same primitives the UI uses: `POST /api/git/worktree` (REST) then `BusClient.spawn`
 * (typed bus, carries `gitWorktreeBase`). One dispatcher per worktree is an accepted
 * limit: nothing here serializes two dispatchers racing on one worktree.
 * Every verb prints ONE JSON line on stdout; exit 0 = ok, 1 = refused/failed.
 * Host/port discovery is shared by every verb (`DASHBOARD_PORT` → config.json → 8000).
 *
 *   npx tsx dispatch.ts health
 *   npx tsx dispatch.ts create  --change <c> --base <ref> [--existing-branch]
 *   npx tsx dispatch.ts orphan-cleanup --change <c>
 *   npx tsx dispatch.ts prompt-file --change <c>     (prints a fresh private 0600 prompt file path)
 *   npx tsx dispatch.ts spawn   --change <c> --cwd <path> --base <ref> --prompt-file <file> [--delete-prompt-file] [--model <ref|@role>] [--spawn-timeout <ms>]
 *     (--spawn-timeout bounds the bus connect and the spawn wait; capped at 55000 ms, below the
 *      server's 60 s initial-prompt TTL, so a child that registers without its prompt is never `ok`)
 *   npx tsx dispatch.ts report  --change <c> --session <id>
 *
 * The prompt file is read byte-for-byte (verbatim); `--delete-prompt-file` removes it right after the read.
 * `health` also requires the headless spawn strategy (a support policy: the only strategy verified).
 * `create` first checks that the ref to check out holds `openspec/changes/<c>/proposal.md`
 * (git run in the main checkout the request names) — a missing-file check, not a revision check.
 * Decisions live in `decide.ts` (unit-tested). See change: implement-it.
 */
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { BusClient, discoverPort } from "@blackbelt-technology/pi-dashboard-bus-client";
import { dialHost, proofHeaders } from "../local-proof.ts";
import {
  classifyCreate,
  conventionFor,
  createBody,
  isChangeName,
  liveSessionsIn,
  preflightDecision,
  reuseCheck,
  spawnTimeoutFor,
  summarizeSessionDiff,
} from "./decide.ts";
import { newPromptFile, readPrompt } from "./prompt.ts";

/** A create may run 120 s server-side plus a queued holder on the repo lock (see ship-batch adapters). */
const WORKTREE_TIMEOUT_MS = 290_000;
const QUICK_TIMEOUT_MS = 30_000;

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : undefined;
  return v === undefined || v.startsWith("--") ? undefined : v;
}

/** Unwinds to `main` after `out` scheduled the (flushed) exit. */
class Exit extends Error {}

/** Print one JSON line and exit only after stdout flushed (a large line exceeds a pipe buffer). */
let emitted = false;

function emit(obj: Record<string, unknown>, code: 0 | 1): void {
  if (emitted) return; // one outcome per run
  emitted = true;
  process.exitCode = code;
  process.stdout.write(`${JSON.stringify(obj)}\n`, () => process.exit(code));
}

function out(obj: Record<string, unknown>, code: 0 | 1): never {
  emit(obj, code);
  throw new Exit();
}

function git(args: string[], cwd?: string): string {
  return execFileSync("git", args, { encoding: "utf8", ...(cwd ? { cwd } : {}) });
}

/** True when `git -C cwd <args>` exits 0 (stderr discarded). */
function gitOk(cwd: string, args: string[]): boolean {
  try {
    execFileSync("git", args, { cwd, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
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

/** `<git-common-dir>/implement-it/` — private prompt files. */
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
  const existingBranch = args.includes("--existing-branch");
  const body = createBody({ mainRoot: root, change, base, existingBranch });
  // Check the ref the server will check out, in the checkout it forks from (body.cwd).
  const ref = body.base ?? base;
  if (!gitOk(body.cwd ?? root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])) {
    return out({ ok: false, code: "base_not_found", message: `ref "${ref}" does not resolve to a commit`, convention }, 1);
  }
  if (!gitOk(body.cwd ?? root, ["cat-file", "-e", `${ref}:openspec/changes/${change}/proposal.md`])) {
    return out(
      {
        ok: false,
        code: "change_not_in_base",
        message: `ref "${ref}" has no openspec/changes/${change}/proposal.md; pick a ref that holds the intended planning revision`,
        convention,
      },
      1,
    );
  }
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
  const initialPrompt = readPrompt(promptFile, { delete: args.includes("--delete-prompt-file") });
  if (initialPrompt.trim() === "") out({ ok: false, code: "empty_prompt", message: "the prompt is empty" }, 1);
  const warnings: string[] = [];
  const timeout = spawnTimeoutFor(flag(args, "spawn-timeout"));
  const client = new BusClient({ host: dialHost(), proofHeaders });
  let sent = false;
  let connectTimer: NodeJS.Timeout | undefined;
  try {
    // BusClient awaits the first `sessions_snapshot` without a timer: bound it here.
    // The losing `connect()` may reject after close(); observe it so it never ends the run.
    const connecting = client.connect();
    connecting.catch(() => {});
    await Promise.race([
      connecting,
      new Promise<never>((_, reject) => {
        connectTimer = setTimeout(() => reject(new Error(`bus connect timed out after ${timeout} ms`)), timeout);
      }),
    ]);
    clearTimeout(connectTimer);
    const live = liveSessionsIn(cwd, client.read.sessions(), canon);
    if (live.length > 0) {
      client.close();
      return out({ ok: false, code: "session_live", message: `live session(s) already in ${cwd}: ${live.join(", ")}`, sessionIds: live }, 1);
    }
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
      timeout,
      onWarning: (w) => warnings.push(w),
    });
    client.close();
    return out({ ok: true, sessionId: id, cwd, warnings }, 0);
  } catch (e) {
    if (e instanceof Exit) throw e;
    clearTimeout(connectTimer);
    client.close();
    const message = String((e as Error)?.message ?? e);
    // Sent but neither confirmed nor refused: the child may still register (see SKILL.md).
    const unsure = sent && !message.startsWith("session start failed"); // BusClient's spawn_result refusal
    return out({ ok: false, code: unsure ? "spawn_unconfirmed" : "spawn_failed", message, warnings }, 1);
  }
}

async function promptFile({ change }: Ctx): Promise<never> {
  return out({ ok: true, path: newPromptFile(stateDir(), change) }, 0);
}

async function report({ args }: Ctx): Promise<never> {
  const id = flag(args, "session") ?? out({ ok: false, code: "usage", message: "report needs --session" }, 1);
  const { status, json } = await call("GET", `/api/session-diff?sessionId=${encodeURIComponent(id)}`);
  const diff = status >= 200 && status < 300 ? summarizeSessionDiff(json) : { ok: false as const, message: `session diff unavailable (HTTP ${status})` };
  return out({ ok: diff.ok, sessionId: id, diff }, diff.ok ? 0 : 1);
}

const VERBS: Record<string, (ctx: Ctx) => Promise<never>> = { create, "orphan-cleanup": orphanCleanup, "prompt-file": promptFile, spawn, report };

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "health") await health();
  const verb = VERBS[cmd ?? ""] ?? out({ ok: false, code: "usage", message: "dispatch.ts health|create|orphan-cleanup|prompt-file|spawn|report (see header)" }, 1);
  const change = flag(args, "change") ?? "";
  if (!isChangeName(change)) out({ ok: false, code: "bad_change", message: `invalid change name "${change}"` }, 1);
  const root = mainRoot();
  await verb({ args, change, root, convention: conventionFor(root, change) });
}

main().catch((e) => {
  if (!(e instanceof Exit)) emit({ ok: false, code: "error", message: String((e as Error)?.message ?? e) }, 1);
});
