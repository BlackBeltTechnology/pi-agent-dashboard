/**
 * `CraftRunner` (design D2–D11): run one shipped craft script on an explicit backend. Shared by the MCP tool
 * `blender_craft` and `pi-blender craft`.
 *
 * Order: script lookup → backend capabilities → arguments, specs and inputs → `.blend` provenance → backend. All
 * of it happens before a Supervisor call is queued or a native child is spawned. Outputs are committed
 * all-or-nothing and only after the script reported success.
 *
 * See change: port-blender-craft-skills.
 */
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { ToolError } from "../errors.js";
import type { ToolErrorCode } from "../host/protocol.js";
import type { Cancelled } from "../host/supervisor.js";
import type { SupervisorLike } from "../mcp/tools.js";
import { commitOutputs, confineOutput, type Limits, normaliseRelative, type OutputFile } from "../mcp/workspace.js";
import { defaultRenderDeps, type RenderDeps } from "../render/render.js";
import { CRAFT_ARCHIVE } from "./loader.js";
import { type CraftBackend, type CraftNeed, checkClosureSize, type ResolvedScript, resolveScript, type ScriptEntry, skillsDir } from "./manifest.js";
import { findNativeBlender, runNative } from "./native.js";
import { type PreparedArgs, prepareArgs } from "./prepare.js";
import { checkSidecars, withSidecars } from "./sidecar.js";
import { writeZip } from "./zip.js";

export interface CraftRequest {
  skill: string;
  script: string;
  args: string[];
  inputs: string[];
  outputDir: string;
  backend: CraftBackend;
  reset: boolean;
  timeoutSec: number;
}

export interface CraftDeps {
  root: string;
  limits: Limits;
  supervisor: SupervisorLike;
  /** Spawn, kill, discovery, environment and child registry of the native backend. */
  render?: RenderDeps;
  /** Skills directory override (tests). */
  skillsDir?: string;
}

interface OutcomeBase {
  sessionReset: boolean;
  durationMs: number;
  /** The script's own report, without `ok`, `code` and `message`. */
  report?: Record<string, unknown>;
  output?: string;
  outputTruncated?: boolean;
}
export type CraftOutcome =
  | (OutcomeBase & { ok: true; outputs: { path: string; bytes: number }[] })
  | (OutcomeBase & { ok: false; code: ToolErrorCode; message: string });

export interface CraftRun {
  promise: Promise<CraftOutcome | Cancelled>;
  cancel(): void;
}

const SCRIPT_CODES = ["spec-invalid", "gate-failed", "script-failed"] as const;

/** Whether the call would clear the open scene. */
export function wipes(entry: ScriptEntry, flags: ReadonlySet<string>): boolean {
  return typeof entry.wipesScene === "boolean" ? entry.wipesScene : !entry.wipesScene.unless.some((f) => flags.has(f));
}

function checkBackend(s: ResolvedScript, backend: CraftBackend, flags: ReadonlySet<string>): void {
  const label = `${s.skill}/${s.script}`;
  if (!s.entry.backends.includes(backend)) {
    const reason = s.entry.needs.length > 0 ? `it needs ${s.entry.needs.join(", ")}` : s.entry.nativeReason;
    const why = reason && backend === "wasm" ? ` (${reason})` : "";
    throw new ToolError("backend-unsupported", `${label} does not run on the ${backend} backend${why}; use backend "${s.entry.backends[0]}"`);
  }
  if (backend === "native") return;
  const missing: [string, CraftNeed[]][] = Object.entries(s.entry.needsWhen ?? {}).filter(([flag]) => flags.has(flag));
  if (missing.length > 0) {
    throw new ToolError("backend-unsupported", `${label}: ${missing.map(([f, n]) => `${f} needs ${n.join(", ")}`).join(", ")}, which the wasm backend lacks; use backend "native"`);
  }
}

function archiveOf(dir: string, s: ResolvedScript): Uint8Array {
  const files = s.closure.map((name) => ({ name, bytes: new Uint8Array(fs.readFileSync(path.join(dir, name))) }));
  checkClosureSize(
    files.reduce((n, f) => n + f.bytes.byteLength, 0),
    `${s.skill}/${s.script}`,
  );
  return writeZip(files);
}

type Verdict = { ok: true; report: Record<string, unknown> } | { ok: false; code: ToolErrorCode; message: string; report?: Record<string, unknown> };

/** Map the bootstrap's envelope to a verdict. Script output is never consulted. */
export function readEnvelope(text: string | undefined, how: string): Verdict {
  if (text === undefined) return { ok: false, code: "script-failed", message: `the script left no result: Blender ${how}` };
  let env: Record<string, unknown>;
  try {
    env = JSON.parse(text) as Record<string, unknown>;
    if (env === null || typeof env !== "object") throw new Error("not an object");
  } catch {
    return { ok: false, code: "script-failed", message: "unreadable result: the script's result file is not valid JSON" };
  }
  const { ok: _ok, code: _code, message: _message, ...report } = (env.result ?? {}) as Record<string, unknown>;
  if (env.status === "ok") return { ok: true, report };
  if (env.status === "reset-required") {
    return { ok: false, code: "reset-required", message: "the script clears the scene, and the live session holds work; pass reset: true (or save the scene first with blender_export)" };
  }
  const code = SCRIPT_CODES.find((c) => env.status === "failed" && c === env.code) ?? "script-failed";
  const message = typeof env.message === "string" && env.message ? env.message : "the script failed";
  return { ok: false, code, message, ...(env.result === undefined ? {} : { report }) };
}

interface Plan {
  s: ResolvedScript;
  prepared: PreparedArgs;
  archive: Uint8Array;
  outputDir: string;
}

function plan(req: CraftRequest, deps: CraftDeps): Plan {
  const dir = deps.skillsDir ?? skillsDir();
  const s = resolveScript(dir, req.skill, req.script);
  checkBackend(s, req.backend, new Set(req.args.filter((a) => a.startsWith("--")).map((a) => a.split("=")[0])));
  const outputDir = normaliseRelative(req.outputDir);
  confineOutput(deps.root, outputDir);
  const prepared = prepareArgs({ root: deps.root, entry: s.entry, args: req.args, inputs: req.inputs, limits: deps.limits });
  checkSidecars(deps.root, prepared.inputs, req.backend);
  return { s, prepared, archive: archiveOf(dir, s), outputDir };
}

/** Commit the outputs of a successful script; the sidecars do not count against the output limit. */
function finish(verdict: Verdict, files: OutputFile[], p: Plan, req: CraftRequest, deps: CraftDeps, base: OutcomeBase): CraftOutcome {
  if (!verdict.ok) return { ...base, ...verdict };
  const total = files.reduce((n, f) => n + f.bytes.byteLength, 0);
  if (total > deps.limits.outputBytes) throw new ToolError("limit-exceeded", `outputs total ${total} bytes, over the ${deps.limits.outputBytes}-byte limit`);
  const all = withSidecars(files, req.backend);
  return { ...base, ok: true, report: verdict.report, outputs: commitOutputs(deps.root, p.outputDir, all, Number.POSITIVE_INFINITY) };
}

const failure = (e: unknown, base: OutcomeBase): CraftOutcome => {
  if (e instanceof ToolError) return { ...base, ok: false, code: e.code, message: e.message };
  throw e;
};

function startWasm(p: Plan, req: CraftRequest, deps: CraftDeps): CraftRun {
  const m = p.prepared.materialise({ in: "/in", out: "/out" });
  const files: Record<string, Uint8Array> = { [`/in/${CRAFT_ARCHIVE}`]: p.archive };
  for (const [rel, bytes] of Object.entries(m.files)) files[`/in/${rel}`] = bytes;
  const call = deps.supervisor.enqueue({
    op: "craft",
    args: {
      script: p.s.file,
      path: p.s.pythonPath,
      argv: m.argv,
      dirs: m.dirs,
      guardScene: !req.reset && wipes(p.s.entry, p.prepared.flags),
      reset: req.reset,
      outputLabel: p.outputDir,
    } as never,
    timeoutSec: req.timeoutSec,
    outputLimit: deps.limits.outputBytes,
    stage: async () => ({ files }),
  });
  const promise = call.promise.then((o): CraftOutcome | Cancelled => {
    if ("cancelled" in o) return o;
    const base: OutcomeBase = { sessionReset: o.sessionReset, durationMs: o.durationMs, output: o.output, outputTruncated: o.outputTruncated };
    if (!o.ok) return { ...base, ok: false, code: o.code, message: o.message };
    try {
      const outputs = Object.entries(o.files).map(([key, bytes]) => ({ key, bytes }));
      return finish(readEnvelope(o.craftResult, "returned none"), outputs, p, req, deps, base);
    } catch (e) {
      return failure(e, base);
    }
  });
  return { promise, cancel: () => call.cancel() };
}

function startNative(p: Plan, req: CraftRequest, deps: CraftDeps): CraftRun {
  const render = deps.render ?? defaultRenderDeps();
  const abort = new AbortController();
  const run = async (): Promise<CraftOutcome | Cancelled> => {
    const started = render.now();
    const base = (extra: Partial<OutcomeBase> = {}): OutcomeBase => ({ sessionReset: false, durationMs: render.now() - started, ...extra });
    try {
      const r = await runNative(
        findNativeBlender(render),
        {
          script: p.s.file,
          pythonPath: p.s.pythonPath,
          archive: p.archive,
          materialise: p.prepared.materialise,
          needsMpfb: p.s.entry.needs.includes("mpfb"),
          outputLabel: p.outputDir,
          outputLimit: deps.limits.outputBytes,
          timeoutSec: req.timeoutSec,
          nonce: randomBytes(16).toString("hex"),
          signal: abort.signal,
        },
        render,
      );
      if (r.kind === "cancelled" || abort.signal.aborted) return { cancelled: true };
      const tail = { output: r.output, outputTruncated: r.outputTruncated };
      if (r.kind === "timeout") return { ...base(tail), ok: false, code: "timeout", message: `the script exceeded ${req.timeoutSec} s; the native Blender was stopped` };
      return finish(readEnvelope(r.envelope, r.how), r.files, p, req, deps, base(tail));
    } catch (e) {
      return failure(e, base());
    }
  };
  return { promise: run(), cancel: () => abort.abort() };
}

/** Start one craft call. Never throws for a bad request: failures are outcomes. */
export function startCraft(req: CraftRequest, deps: CraftDeps): CraftRun {
  let p: Plan;
  try {
    p = plan(req, deps);
  } catch (e) {
    const sessionReset = req.backend === "wasm" && e instanceof ToolError ? deps.supervisor.takeReset() : false;
    const outcome = failure(e, { sessionReset, durationMs: 0 });
    return { promise: Promise.resolve(outcome), cancel() {} };
  }
  return req.backend === "wasm" ? startWasm(p, req, deps) : startNative(p, req, deps);
}
