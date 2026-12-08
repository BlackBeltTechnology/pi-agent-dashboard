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
 *   npx tsx dispatch.ts spawn   --change <c> --cwd <path> --base <ref> --prompt-file <file|-> [--model <ref|@role>]
 *   npx tsx dispatch.ts report  --change <c> --session <id>
 *
 * `--prompt-file -` reads the prompt from stdin (no temp file holding the user's text).
 * Decisions live in `decide.ts` (unit-tested). See change: implement-it.
 */
import { execFileSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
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
  lockDecision,
  reuseCheck,
  summarizeSessionDiff,
} from "./decide.ts";

/** A create may run 120 s server-side plus a queued holder on the repo lock (see ship-batch adapters). */
const WORKTREE_TIMEOUT_MS = 290_000;
const QUICK_TIMEOUT_MS = 30_000;
const SPAWN_TIMEOUT_MS = 120_000;

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : undefined;
  return v === undefined || (v.startsWith("--") && v !== "-") ? undefined : v;
}

let release: (() => void) | null = null;

function out(obj: Record<string, unknown>, code: 0 | 1): never {
  release?.();
  console.log(JSON.stringify(obj));
  process.exit(code);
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

/** Per-worktree dispatch lock under the common git dir; held until `spawn` resolves. */
function acquireLock(change: string): void {
  const dir = join(git(["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim(), "implement-it");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${change}.lock`);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(file, "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      release = () => {
        release = null;
        try {
          unlinkSync(file);
        } catch {
          /* already gone */
        }
      };
      return;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      let holder: string | null;
      try {
        holder = readFileSync(file, "utf8");
      } catch {
        holder = null; // released between our open and read — retry
      }
      const d = holder === null ? "acquire" : lockDecision(holder, isAlive);
      if (d === "busy") out({ ok: false, code: "dispatch_in_progress", message: `another dispatch of ${change} holds ${file}` }, 1);
      if (d === "stale") unlinkSync(file);
    }
  }
  out({ ok: false, code: "lock_failed", message: `could not take ${file}` }, 1);
}

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2);

  if (cmd === "health") {
    const { status, json } = await call("GET", "/api/health").catch((e) =>
      out({ ok: false, code: "unreachable", message: String((e as Error)?.message ?? e), port: discoverPort() }, 1),
    );
    const ok = status === 200 && (json as { ok?: boolean } | null)?.ok === true;
    out({ ok, status, host: dialHost(), port: discoverPort() }, ok ? 0 : 1);
  }

  const change = flag(args, "change") ?? "";
  if (!isChangeName(change)) out({ ok: false, code: "bad_change", message: `invalid change name "${change}"` }, 1);
  const root = mainRoot();
  const convention = conventionFor(root, change);

  switch (cmd) {
    case "create": {
      const base = flag(args, "base") ?? "origin/develop";
      const body = createBody({ mainRoot: root, change, base, existingBranch: args.includes("--existing-branch") });
      const { status, json } = await call("POST", "/api/git/worktree", body, WORKTREE_TIMEOUT_MS);
      const outcome = classifyCreate(status, json);
      const reuse =
        outcome.kind === "registered"
          ? reuseCheck(git(["worktree", "list", "--porcelain"]), convention.path, convention.branch)
          : undefined;
      out({ ok: outcome.kind === "created", ...outcome, ...(reuse ? { reuse } : {}), convention }, outcome.kind === "created" ? 0 : 1);
    }
    case "orphan-cleanup": {
      const { status, json } = await call("POST", "/api/git/worktree/orphan-cleanup", { cwd: root, path: convention.path }, WORKTREE_TIMEOUT_MS);
      const r = (json ?? {}) as { ok?: boolean; success?: boolean; code?: string; error?: string };
      const ok = status === 200 && (r.ok === true || r.success === true);
      out({ ok, status, code: r.code, message: r.error, path: convention.path }, ok ? 0 : 1);
    }
    case "spawn": {
      const cwd = flag(args, "cwd") ?? out({ ok: false, code: "usage", message: "spawn needs --cwd" }, 1);
      const promptFile = flag(args, "prompt-file") ?? out({ ok: false, code: "usage", message: "spawn needs --prompt-file" }, 1);
      const initialPrompt = readFileSync(promptFile === "-" ? 0 : promptFile, "utf8");
      if (initialPrompt.trim() === "") out({ ok: false, code: "empty_prompt", message: "the prompt is empty" }, 1);
      const base = flag(args, "base") ?? "origin/develop";
      const model = flag(args, "model");
      acquireLock(change);
      const warnings: string[] = [];
      const client = new BusClient({ host: dialHost(), proofHeaders });
      try {
        await client.connect();
        const live = liveSessionsIn(cwd, client.read.sessions());
        if (live.length > 0) {
          client.close();
          out({ ok: false, code: "session_live", message: `live session(s) already in ${cwd}: ${live.join(", ")}`, sessionIds: live }, 1);
        }
        // Resolves on `session_added`, i.e. after the server consumed this cwd's initial prompt.
        const id = await client.spawn({
          cwd,
          gitWorktreeBase: base,
          attachProposal: change,
          initialPrompt,
          ...(model ? { model } : {}),
          timeout: SPAWN_TIMEOUT_MS,
          onWarning: (w) => warnings.push(w),
        });
        client.close();
        out({ ok: true, sessionId: id, cwd, warnings }, 0);
      } catch (e) {
        client.close();
        out({ ok: false, code: "spawn_failed", message: String((e as Error)?.message ?? e), warnings }, 1);
      }
    }
    case "report": {
      const id = flag(args, "session") ?? out({ ok: false, code: "usage", message: "report needs --session" }, 1);
      const { json } = await call("GET", `/api/session-diff?sessionId=${encodeURIComponent(id)}`);
      const diff = summarizeSessionDiff(json);
      out({ ok: diff.ok, sessionId: id, diff }, diff.ok ? 0 : 1);
    }
    default:
      out({ ok: false, code: "usage", message: "dispatch.ts health|create|orphan-cleanup|spawn|report (see header)" }, 1);
  }
}

main().catch((e) => out({ ok: false, code: "error", message: String((e as Error)?.message ?? e) }, 1));
