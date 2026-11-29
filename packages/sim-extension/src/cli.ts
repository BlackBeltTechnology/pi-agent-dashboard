/**
 * `pi-sim` — every SIM review action without the dashboard plugin (design D1).
 *
 *   pi-sim observe [--redo]
 *   pi-sim view [--scope project|global] [--query q] [id]
 *   pi-sim drafts
 *   pi-sim link <draft-id> --problem <name|p-id> [--description d] --rationale r [--what w] --predict <err:…|oracle:cmd>…
 *   pi-sim dismiss <draft-id>
 *   pi-sim mark <attempt-id> <prediction-index> <fixed|reduced|missed|inconclusive>
 *
 * Global options: --cwd <dir> (default: process cwd). The agent dir follows
 * PI_CODING_AGENT_DIR. See change: add-self-improvement-memory.
 */
import { homedir } from "node:os";
import path from "node:path";
import { SimError } from "./core/attempt.js";
import { loadGlobalConfig } from "./core/config.js";
import { agentDir, gitInfo, globalScopeRoot, projectScopeRoot } from "./core/env.js";
import { PROBLEM_ID_RE } from "./core/ids.js";
import { dismissDraft, linkDraft, listDraftsFor, parsePrediction } from "./core/link.js";
import { runObservation } from "./core/observe/run.js";
import { loadScope } from "./core/scope.js";
import { readScope, writeEvent } from "./core/store.js";
import { OUTCOME_RESULTS, type OutcomeResult, type Scope } from "./core/types.js";
import { renderView } from "./core/view.js";

interface Parsed {
  positional: string[];
  flags: Map<string, string[]>;
}

const BOOL_FLAGS = new Set(["redo", "help"]);

function parse(argv: string[]): Parsed {
  const out: Parsed = { positional: [], flags: new Map() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const [k, inline] = a.slice(2).split("=", 2);
      const v = inline ?? (BOOL_FLAGS.has(k) ? "true" : argv[++i]);
      if (v === undefined) throw new SimError(`--${k} needs a value`);
      out.flags.set(k, [...(out.flags.get(k) ?? []), v]);
    } else out.positional.push(a);
  }
  return out;
}

const one = (p: Parsed, k: string): string | undefined => p.flags.get(k)?.at(-1);

function attemptRoot(agent: string, cwd: string, aid: string): string {
  const g = gitInfo(cwd);
  const roots = [...(g ? [projectScopeRoot(g.toplevel)] : []), globalScopeRoot(agent)];
  for (const r of roots) if (readScope(r).attempts.some((a) => a.id === aid)) return r;
  throw new SimError(`unknown attempt ${aid}`);
}

export async function main(argv: string[], out: (s: string) => void = (s) => process.stdout.write(`${s}\n`)): Promise<number> {
  const p = parse(argv);
  const [cmd, ...rest] = p.positional;
  const cwd = path.resolve(one(p, "cwd") ?? process.cwd());
  const agent = agentDir();
  switch (cmd) {
    case "observe": {
      const res = await runObservation({ agentDir: agent, redo: one(p, "redo") === "true", windowN: loadGlobalConfig(agent).windowN });
      const counts = Object.entries(res.counts).map(([k, v]) => `${k} ${v}`).join(", ") || "none";
      out(`observed ${res.sessions} sessions (${res.filesRead} read), ${res.attempts} attempts; ${res.changed} prediction${res.changed === 1 ? "" : "s"} changed state (${counts}) in ${res.durationMs} ms`);
      return 0;
    }
    case "view": {
      const g = gitInfo(cwd);
      const scopes: Scope[] = one(p, "scope") ? [one(p, "scope") as Scope] : g ? ["project", "global"] : ["global"];
      for (const s of scopes) {
        if (s === "project" && !g) throw new SimError("project scope: not inside a git repository");
        const l = loadScope(s, { agentDir: agent, toplevel: g?.toplevel, homeDir: homedir() });
        out(renderView(l.label, l.problems, { id: rest[0], query: one(p, "query"), unreadable: l.data.malformed.length }));
      }
      return 0;
    }
    case "drafts": {
      const ds = listDraftsFor(agent, cwd);
      if (!ds.length) out("no unlinked drafts");
      for (const d of ds) out(`${d.id}  ${d.at.slice(0, 19)}  ${d.scope}  ${d.tool}  ${d.path}${d.provenance.model ? `  [${d.provenance.model}]` : ""}`);
      return 0;
    }
    case "link": {
      const id = rest[0];
      if (!id) throw new SimError("usage: pi-sim link <draft-id> --problem <name|p-id> --rationale <text> --predict <spec>…");
      const problemArg = one(p, "problem");
      if (!problemArg) throw new SimError("--problem is required");
      const problem = PROBLEM_ID_RE.test(problemArg) ? { id: problemArg } : { name: problemArg, description: one(p, "description") };
      const res = linkDraft(agent, cwd, id, {
        problem,
        rationale: one(p, "rationale") ?? "",
        what: one(p, "what"),
        predicted: (p.flags.get("predict") ?? []).map(parsePrediction),
      }, { homeDir: homedir() });
      out(`linked ${id} → ${res.attempt.id} (problem ${res.attempt.problemId}, ${res.scope} scope)`);
      return 0;
    }
    case "dismiss": {
      if (!rest[0]) throw new SimError("usage: pi-sim dismiss <draft-id>");
      if (!dismissDraft(agent, cwd, rest[0])) throw new SimError(`unknown draft ${rest[0]}`);
      out(`dismissed ${rest[0]}`);
      return 0;
    }
    case "mark": {
      const [aid, idx, result] = rest;
      if (!aid || idx === undefined || !OUTCOME_RESULTS.includes(result as OutcomeResult))
        throw new SimError(`usage: pi-sim mark <attempt-id> <prediction-index> <${OUTCOME_RESULTS.join("|")}>`);
      const e = writeEvent(attemptRoot(agent, cwd, aid), { type: "manual-outcome", attempt: aid, prediction: Number(idx), result: result as OutcomeResult });
      out(`marked ${aid} prediction ${idx} ${result} (${e.id})`);
      return 0;
    }
    default:
      out("usage: pi-sim <observe|view|drafts|link|dismiss|mark> … (see packages/sim-extension/README.md)");
      return cmd ? 2 : 0;
  }
}

const isMain = process.argv[1] && /cli\.(ts|js|mjs)$/.test(process.argv[1]);
if (isMain) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      process.stderr.write(`pi-sim: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    },
  );
}
