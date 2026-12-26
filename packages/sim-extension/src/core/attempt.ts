/**
 * `createAttempt()` — the ONE creation path for attempts (`sim record`, plugin
 * link, `pi-sim link`). Applies every D5 validation and the D8 write-time
 * screen; provenance and outcomes are never accepted from the caller.
 */
import path from "node:path";
import { classifyFile } from "./classify.js";
import { gitHead, gitInfo, projectNameOf, realpathOr } from "./env.js";
import { newAttemptId, PROBLEM_ID_RE, problemIdOf } from "./ids.js";
import { writeOrigin } from "./origin.js";
import { capsViolation } from "./problems.js";
import { type ScreenContext, screenFields } from "./screen.js";
import { mergeEdges, readScope, resolveProblemId, writeAttempt } from "./store.js";
import { type Attempt, type Prediction, type Provenance, SCHEMA, type Scope, type Trust } from "./types.js";

export class SimError extends Error {}

export interface RecordInput {
  problem?: { name?: unknown; description?: unknown; id?: unknown };
  what?: unknown;
  files?: unknown;
  rationale?: unknown;
  predicted?: unknown;
  [k: string]: unknown;
}

export interface CreateContext {
  cwd: string;
  agentDir: string;
  homeDir?: string;
  trust: Trust;
  /**
   * System-derived provenance facts (model, provider, sessionId, piVersion).
   * `headSha` / `branch` / `cwdRel` override the cwd's current git facts — a
   * linked draft keeps the facts of the session that made the edit (S7).
   */
  provenance: Pick<Provenance, "model" | "provider" | "sessionId" | "piVersion" | "headSha" | "branch" | "cwdRel">;
  /** Record-time signature frequency: seen in `seen` of the last `of` cached sessions; undefined = no cache. */
  signatureFrequency?: (signature: string) => { seen: number; of: number } | undefined;
  now?: Date;
}

export interface CreateResult {
  attempt: Attempt;
  scope: Scope;
  scopeRoot: string;
  file: string;
  warnings: string[];
}

const ALLOWED_KEYS = new Set(["problem", "what", "files", "rationale", "predicted"]);
export const SIGNATURE_RE = /^err:[A-Za-z0-9_.-]+:[a-z0-9-]{1,48}$/;

const str = (v: unknown, name: string): string => {
  if (typeof v !== "string" || !v.trim()) throw new SimError(`${name} must be a non-empty string`);
  return v.trim();
};

function parsePredictions(v: unknown): Prediction[] {
  if (!Array.isArray(v) || v.length === 0)
    throw new SimError("predicted must list at least one prediction ({kind:'signature'|'oracle', value})");
  return v.map((p, i) => {
    const kind = (p as { kind?: unknown })?.kind;
    const value = (p as { value?: unknown })?.value;
    if (kind !== "signature" && kind !== "oracle") throw new SimError(`predicted[${i}].kind must be 'signature' or 'oracle'`);
    const val = str(value, `predicted[${i}].value`);
    if (kind === "signature" && !SIGNATURE_RE.test(val))
      throw new SimError(`predicted[${i}].value must look like err:<tool>:<class> (got ${val})`);
    return { kind, value: val };
  });
}

/** Remember that this machine recorded a project note; returns a warning when that failed. */
function storeOrigin(agent: string, scope: Scope, scopeRoot: string, attempt: Attempt): string[] {
  // The scope root's own repository, which can differ from the cwd's.
  const own = scope === "project" ? gitInfo(path.dirname(path.dirname(scopeRoot))) : null;
  try {
    if (own) writeOrigin(agent, own.commonDir, attempt);
    return [];
  } catch {
    return ["the note's origin could not be stored; the dashboard will ask before an agent works on it"];
  }
}

/** Validate + screen + write one attempt. Throws `SimError` with no file written on any refusal. */
export function createAttempt(input: RecordInput, ctx: CreateContext): CreateResult {
  if (!input || typeof input !== "object") throw new SimError("record input must be an object");
  for (const k of ["provenance", "outcomes", "outcome", "trust", "backfilled", "id", "at", "status"]) {
    if (k in input) throw new SimError(`${k} is set by the system, not the caller — remove it`);
  }
  const unknown = Object.keys(input).filter((k) => !ALLOWED_KEYS.has(k));
  if (unknown.length) throw new SimError(`unknown field(s): ${unknown.join(", ")}`);

  const what = str(input.what, "what");
  const rationale = str(input.rationale, "rationale");
  const predicted = parsePredictions(input.predicted);
  if (!Array.isArray(input.files) || input.files.length === 0) throw new SimError("files must list the harness files edited");
  const rawFiles = input.files.map((f, i) => str(f, `files[${i}]`));

  // Scope = scope of files[].
  const classified = rawFiles.map((f) => ({ f, c: classifyFile(f, ctx.cwd, ctx.agentDir) }));
  const notHarness = classified.filter((x) => !x.c).map((x) => x.f);
  if (notHarness.length) throw new SimError(`not harness files (no harness glob matches): ${notHarness.join(", ")}`);
  const scopes = new Set(classified.map((x) => x.c?.scope));
  if (scopes.size > 1) throw new SimError("files span project and global scope — record one attempt per scope (split the record)");
  const scope = [...scopes][0] as Scope;
  const roots = new Set(classified.map((x) => x.c?.scopeRoot));
  if (scope === "project" && roots.has(null))
    throw new SimError("project-scope harness files must be inside a git repository (no git checkout found for the cwd)");
  if (roots.size > 1) throw new SimError("files span several repositories — record one attempt per repository");
  const scopeRoot = [...roots][0] as string;
  const files = [...new Set(classified.map((x) => (x.c as { key: string }).key))];
  if (scope === "global" && predicted.some((p) => p.kind === "oracle"))
    throw new SimError("oracle predictions are project-scope only (a global harness edit has no single project to run them)");

  // Problem.
  const pin = input.problem ?? {};
  let problemId: string;
  let problemName: string;
  let problemDescription: string | undefined;
  if (pin.id !== undefined) {
    const id = str(pin.id, "problem.id");
    if (!PROBLEM_ID_RE.test(id)) throw new SimError(`problem.id must look like p-<12 hex> (got ${id})`);
    const data = readScope(scopeRoot);
    const edges = mergeEdges(data.events);
    const target = resolveProblemId(id, edges);
    const member = data.attempts.find((a) => resolveProblemId(a.problemId, edges) === target);
    if (!member) throw new SimError(`unknown problem ${id} in ${scope} scope — pass {name, description} to create it`);
    problemId = target;
    problemName = data.attempts.find((a) => a.problemId === target)?.problemName ?? member.problemName;
  } else {
    problemName = str(pin.name, "problem.name");
    problemId = problemIdOf(problemName);
    if (pin.description !== undefined) problemDescription = str(pin.description, "problem.description");
  }

  // Length caps first (keeps the screen linear), then the write-time screen (D8).
  const cap = capsViolation({ problemName, problemDescription, what, rationale, files, predicted });
  if (cap) throw new SimError(`${cap} — keep records short`);
  const git = gitInfo(ctx.cwd);
  const screenCtx: ScreenContext = { homeDir: ctx.homeDir, agentDir: ctx.agentDir, toplevel: git?.toplevel };
  const screened = screenFields(
    [
      ["problem.name", problemName],
      ["problem.description", problemDescription],
      ["what", what],
      ["rationale", rationale],
      ...files.map((f, i): [string, string] => [`files[${i}]`, f]),
      ...predicted.map((p, i): [string, string] => [`predicted[${i}].value`, p.value]),
    ],
    screenCtx,
  );
  if (!screened.ok) throw new SimError(`refused by content screen — ${screened.reason}`);

  // Provenance (system-derived; no absolute paths).
  const provenance: Provenance = {
    projectName: projectNameOf(ctx.cwd),
    ...(git ? { cwdRel: path.relative(git.toplevel, realpathOr(ctx.cwd)).split(path.sep).join("/") || "." } : {}),
    ...(git ? gitHead(ctx.cwd) : {}),
    ...strip(ctx.provenance),
  };

  const warnings: string[] = [];
  for (const p of predicted) {
    if (p.kind !== "signature") continue;
    const f = ctx.signatureFrequency?.(p.value);
    if (f && f.seen < 2)
      warnings.push(
        `signature ${p.value} was seen in only ${f.seen} of the last ${f.of} sessions of this project — recurrence will likely be inconclusive; consider an oracle prediction`,
      );
  }

  const attempt: Attempt = {
    schema: SCHEMA,
    id: newAttemptId(),
    problemId,
    problemName,
    ...(problemDescription ? { problemDescription } : {}),
    at: (ctx.now ?? new Date()).toISOString(),
    what,
    files,
    rationale,
    predicted,
    provenance,
    trust: ctx.trust,
    backfilled: false,
  };
  const file = writeAttempt(scopeRoot, attempt);
  warnings.push(...storeOrigin(ctx.agentDir, scope, scopeRoot, attempt));
  return { attempt, scope, scopeRoot, file, warnings };
}

function strip<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as Partial<T>;
}
