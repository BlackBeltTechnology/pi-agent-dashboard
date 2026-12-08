/**
 * implement-it I/O CLI — the dashboard's "start work" handshake, scripted:
 * `POST /api/git/worktree` (REST, the only creation path) then `BusClient.spawn`
 * (typed bus, carries `gitWorktreeBase` for `.meta.json` parity with the UI).
 * Every verb prints ONE JSON line on stdout; exit 0 = ok, 1 = refused/failed.
 *
 *   npx tsx dispatch.ts create  --change <c> --base <ref> [--existing-branch]
 *   npx tsx dispatch.ts orphan-cleanup --change <c>
 *   npx tsx dispatch.ts spawn   --change <c> --cwd <path> --base <ref> --prompt-file <file> [--model <ref|@role>]
 *
 * Decisions live in `decide.ts` (unit-tested). See change: implement-it.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { BusClient } from "../../../../packages/bus-client/src/client.ts";
import { discoverPort } from "../../../../packages/bus-client/src/port-discovery.ts";
import { dialHost, proofHeaders } from "../../../../packages/extension/.pi/skills/pi-dashboard/scripts/local-proof.ts";
import { classifyCreate, conventionFor, createBody, isChangeName } from "./decide.ts";

/** A create may run 120 s server-side plus a queued holder on the repo lock (see ship-batch adapters). */
const WORKTREE_TIMEOUT_MS = 290_000;
const SPAWN_TIMEOUT_MS = 120_000;

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

function out(obj: Record<string, unknown>, code: 0 | 1): never {
  console.log(JSON.stringify(obj));
  process.exit(code);
}

/** The repository's main checkout = first entry of `git worktree list --porcelain`. */
function mainRoot(): string {
  const porcelain = execFileSync("git", ["worktree", "list", "--porcelain"], { encoding: "utf8" });
  const first = porcelain.split("\n").find((l) => l.startsWith("worktree "));
  if (!first) out({ ok: false, code: "not_a_repo", message: "no main checkout found" }, 1);
  return first.slice("worktree ".length);
}

async function rest(path: string, body: unknown): Promise<{ status: number; json: unknown }> {
  const url = `http://${dialHost()}:${discoverPort()}${path}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { ...proofHeaders("POST", url), "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(WORKTREE_TIMEOUT_MS),
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON body */
  }
  return { status: res.status, json };
}

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2);
  const change = flag(args, "change") ?? "";
  if (!isChangeName(change)) out({ ok: false, code: "bad_change", message: `invalid change name "${change}"` }, 1);
  const root = mainRoot();

  switch (cmd) {
    case "create": {
      const base = flag(args, "base") ?? "origin/develop";
      const body = createBody({ mainRoot: root, change, base, existingBranch: args.includes("--existing-branch") });
      const { status, json } = await rest("/api/git/worktree", body);
      const outcome = classifyCreate(status, json);
      out({ ok: outcome.kind === "created", ...outcome, convention: conventionFor(root, change) }, outcome.kind === "created" ? 0 : 1);
    }
    case "orphan-cleanup": {
      const { path } = conventionFor(root, change);
      const { status, json } = await rest("/api/git/worktree/orphan-cleanup", { cwd: root, path });
      const r = (json ?? {}) as { ok?: boolean; success?: boolean; code?: string; error?: string };
      const ok = status === 200 && (r.ok === true || r.success === true);
      out({ ok, status, code: r.code, message: r.error, path }, ok ? 0 : 1);
    }
    case "spawn": {
      const cwd = flag(args, "cwd") ?? out({ ok: false, code: "usage", message: "spawn needs --cwd" }, 1);
      const promptFile = flag(args, "prompt-file") ?? out({ ok: false, code: "usage", message: "spawn needs --prompt-file" }, 1);
      const base = flag(args, "base") ?? "origin/develop";
      const model = flag(args, "model");
      const warnings: string[] = [];
      const client = new BusClient({ host: dialHost(), proofHeaders });
      try {
        await client.connect();
        const id = await client.spawn({
          cwd,
          gitWorktreeBase: base,
          attachProposal: change,
          initialPrompt: readFileSync(promptFile, "utf8"),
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
    default:
      out({ ok: false, code: "usage", message: "dispatch.ts create|orphan-cleanup|spawn (see header)" }, 1);
  }
}

main().catch((e) => out({ ok: false, code: "error", message: String((e as Error)?.message ?? e) }, 1));
