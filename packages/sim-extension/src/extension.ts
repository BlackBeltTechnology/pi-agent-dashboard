/**
 * pi extension: Self-Improvement Memory (SIM).
 *
 * - Registers `sim` (actions `record`, `view`) INACTIVE (`defaultActive:false`,
 *   no promptSnippet): sessions that never edit the harness see no tool and
 *   get no injection.
 * - On a successful harness edit (`edit`/`write` on a harness path,
 *   `skill_manage` writes): activate `sim` (+ durable `sim-active` entry),
 *   write a machine-local unlinked draft, and deliver the scope's SIM once per
 *   scope per epoch as one `sim-context` steer.
 * - State is derived from the session, never a state file (design D4):
 *   delivered = scope keys in `sim-context` entries of `buildContextEntries()`
 *   plus sends still queued in this process (reconciled at `agent_end`);
 *   active = a `sim-active` entry on `getBranch()`; webSeen = a web-tool call
 *   on `getBranch()`.
 *
 * - A session started from the SIM page to check or retry one fix has `sim_job` (`job-tool.ts`). While a
 *   check runs, `sim` stays inactive and nothing is delivered; a retry's first record joins the job's problem.
 *
 * See change: add-self-improvement-memory, redesign-sim-page-and-agent-checks.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { createAttempt, type RecordInput, SimError } from "./core/attempt.js";
import { type Classified, classifyFile, classifyHarnessEdit } from "./core/classify.js";
import { loadGlobalConfig } from "./core/config.js";
import { buildDelivery } from "./core/delivery.js";
import { draftKey, resolveDrafts, writeDraft } from "./core/drafts.js";
import { agentDir, gitHead, gitInfo, projectKey, projectNameOf, realpathOr } from "./core/env.js";
import { loadScope } from "./core/scope.js";
import { loadContentScanner } from "./core/screen.js";
import { signatureFrequency } from "./core/signature-index.js";
import type { Provenance, Scope } from "./core/types.js";
import { renderView } from "./core/view.js";
import { createJobSession } from "./job-tool.js";

export const SIM_CONTEXT = "sim-context";
export const SIM_ACTIVE = "sim-active";
export const TOOL_NAME = "sim";

type Entry = {
  type: string;
  customType?: string;
  details?: unknown;
  data?: unknown;
  message?: { role?: string; content?: unknown };
};
type Ctx = {
  cwd: string;
  model?: { id?: string; provider?: string };
  sessionManager: {
    getBranch(): Entry[];
    buildContextEntries(): Entry[];
    getSessionId?(): string;
  };
};

let piVersionCache: string | null | undefined;
function piVersion(): string | undefined {
  if (piVersionCache !== undefined) return piVersionCache ?? undefined;
  try {
    const req = createRequire(import.meta.url);
    const main = req.resolve("@earendil-works/pi-coding-agent");
    let dir = path.dirname(main);
    for (let i = 0; i < 5; i++) {
      try {
        const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
        if (pkg.name === "@earendil-works/pi-coding-agent") {
          piVersionCache = String(pkg.version);
          return piVersionCache;
        }
      } catch {
        /* keep walking */
      }
      dir = path.dirname(dir);
    }
  } catch {
    /* not resolvable */
  }
  piVersionCache = null;
  return undefined;
}

/** Scope keys named by `sim-context` entries in the given entry list. */
export function deliveredKeys(entries: readonly Entry[]): Set<string> {
  const out = new Set<string>();
  for (const e of entries) {
    if (e.type !== "custom_message" || e.customType !== SIM_CONTEXT) continue;
    const k = (e.details as { scopeKey?: unknown } | undefined)?.scopeKey;
    if (typeof k === "string") out.add(k);
  }
  return out;
}

export function branchActive(entries: readonly Entry[]): boolean {
  return entries.some((e) => e.type === "custom" && e.customType === SIM_ACTIVE);
}

/** Web-tool list entry `x` matches `x` and `*__x`; an entry with `*` is a name glob. */
export function isWebTool(name: string, list: readonly string[]): boolean {
  return list.some((x) => {
    if (x.includes("*")) {
      const re = new RegExp(`^${x.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
      return re.test(name);
    }
    return name === x || name.endsWith(`__${x}`);
  });
}

export function branchWebSeen(entries: readonly Entry[], list: readonly string[]): boolean {
  for (const e of entries) {
    if (e.type !== "message" || e.message?.role !== "assistant" || !Array.isArray(e.message.content)) continue;
    for (const b of e.message.content as Array<{ type?: string; name?: string }>) {
      if (b?.type === "toolCall" && typeof b.name === "string" && isWebTool(b.name, list)) return true;
    }
  }
  return false;
}

/** The slice of pi's ExtensionAPI this extension uses (its published d.ts is unresolvable under bundler resolution). */
interface PiLike {
  on(event: string, handler: (event: unknown, ctx: unknown) => unknown): void;
  registerTool(tool: unknown): void;
  sendMessage(message: unknown, options?: unknown): void;
  appendEntry(customType: string, data?: unknown): void;
  getActiveTools(): string[];
  setActiveTools(names: string[]): void;
}

/**
 * Opt-in lifecycle trace: `PI_SIM_TRACE=<file>` appends one JSON line per
 * delivery / reconcile. Used by the real-pi integration suite to observe the
 * extension's own handlers; off by default.
 */
function trace(ev: string, data: Record<string, unknown> = {}): void {
  const file = process.env.PI_SIM_TRACE;
  if (!file) return;
  try {
    appendFileSync(file, `${JSON.stringify({ ev, at: new Date().toISOString(), ...data })}\n`);
  } catch {
    /* tracing never breaks a session */
  }
}

export default function simExtension(piApi: ExtensionAPI): void {
  const pi = piApi as unknown as PiLike;
  const agent = agentDir();
  /** Delivered per the current context + sends queued in this process. */
  let delivered = new Set<string>();
  const pending = new Set<string>();
  void loadContentScanner();
  const jobs = createJobSession(pi, agent);

  const recompute = (ctx: Ctx): void => {
    try {
      delivered = deliveredKeys(ctx.sessionManager.buildContextEntries());
    } catch {
      delivered = new Set();
    }
  };

  const activate = (ctx: Ctx, scopeKey?: string): void => {
    const active = pi.getActiveTools();
    if (!active.includes(TOOL_NAME)) pi.setActiveTools([...active, TOOL_NAME]);
    if (scopeKey !== undefined && !branchActive(ctx.sessionManager.getBranch())) {
      pi.appendEntry(SIM_ACTIVE, { scopeKey });
    }
  };

  const sessionId = (ctx: Ctx): string | undefined => {
    try {
      return ctx.sessionManager.getSessionId?.();
    } catch {
      return undefined;
    }
  };

  const baseProvenance = (ctx: Ctx): Pick<Provenance, "model" | "provider" | "sessionId" | "piVersion"> => ({
    model: ctx.model?.id,
    provider: ctx.model?.provider,
    sessionId: sessionId(ctx),
    piVersion: piVersion(),
  });

  /** The job's problem for a retry's first record of files in the job's checkout (global files keep their own). */
  const retryProblem = (files: unknown, cwd: string): string | undefined => {
    const job = jobs.openFix();
    if (!job || !Array.isArray(files) || files.length === 0) return undefined;
    const own = files.every((f) => {
      const c = typeof f === "string" ? classifyFile(f.trim(), cwd, agent) : null;
      return c?.scope === "project" && c.toplevel === job.checkout;
    });
    return own ? job.problemId : undefined;
  };

  const onHarnessEdit = (c: Classified, toolName: string, ctx: Ctx): void => {
    if (jobs.openCheck()) return;
    const scopeKey = c.scope === "global" ? agent : (c as { toplevel: string }).toplevel;
    activate(ctx, scopeKey);
    const git = gitInfo(ctx.cwd);
    // Unlinked draft (D6) — machine-local, immediately.
    try {
      writeDraft(agent, draftKey(c.scope, c.scope === "project" ? scopeKey : null), {
        path: c.key,
        scope: c.scope,
        tool: toolName,
        sessionId: sessionId(ctx),
        provenance: {
          projectName: projectNameOf(ctx.cwd),
          ...baseProvenance(ctx),
          ...(git ? { ...gitHead(ctx.cwd), cwdRel: path.relative(git.toplevel, realpathOr(ctx.cwd)).split(path.sep).join("/") || "." } : {}),
        },
      });
    } catch {
      /* a draft failure must never break the edit */
    }
    if (delivered.has(scopeKey) || pending.has(scopeKey)) return;
    const scope = loadScope(c.scope, { agentDir: agent, toplevel: c.scope === "project" ? scopeKey : undefined, homeDir: homedir() });
    const cfg = loadGlobalConfig(agent);
    const d = buildDelivery({
      scopeLabel: scope.label,
      problems: scope.problems,
      editedKey: c.key,
      sessionProject: projectNameOf(ctx.cwd),
      budget: cfg.deliveryBudget,
      nudge: true,
    });
    pending.add(scopeKey);
    trace("deliver", { scopeKey, scope: c.scope, problems: scope.problems.length, bytes: Buffer.byteLength(d.text) });
    pi.sendMessage(
      {
        customType: SIM_CONTEXT,
        content: d.text,
        display: true,
        details: { scopeKey, scope: c.scope, problems: scope.problems.length, tier1: d.tier1, withheld: d.withheld },
      },
      { deliverAs: "steer", triggerTurn: true },
    );
  };

  pi.on("session_start", (e, ctx) => {
    trace("session_start", { reason: (e as { reason?: string })?.reason });
    pending.clear();
    recompute(ctx as unknown as Ctx);
    const c = ctx as unknown as Ctx;
    const branch = c.sessionManager.getBranch();
    jobs.start(c.cwd, sessionId(c), branch);
    if (branchActive(branch) && !jobs.openCheck()) activate(c);
  });
  pi.on("agent_start", () => jobs.release());
  pi.on("session_tree", (_e, ctx) => recompute(ctx as unknown as Ctx));
  pi.on("session_compact", (_e, ctx) => recompute(ctx as unknown as Ctx));
  pi.on("agent_end", (_e, ctx) => {
    // The run is over: a queued steer is now persisted or discarded.
    const dropped = [...pending];
    pending.clear();
    recompute(ctx as unknown as Ctx);
    trace("agent_end", { pendingDropped: dropped.filter((k) => !delivered.has(k)), delivered: [...delivered] });
  });

  pi.on("tool_result", (event, ctx) => {
    const e = event as unknown as { toolName: string; input?: Record<string, unknown>; isError?: boolean };
    const c = (ctx as unknown as Ctx);
    let classified: Classified | null = null;
    try {
      classified = classifyHarnessEdit({ toolName: e.toolName, input: e.input ?? {}, isError: !!e.isError, cwd: c.cwd }, agent);
    } catch {
      classified = null;
    }
    if (classified) onHarnessEdit(classified, e.toolName, c);
  });

  pi.registerTool({
    name: TOOL_NAME,
    label: "SIM",
    description:
      "Self-Improvement Memory for harness edits (AGENTS.md, skills, agents, prompts, settings). " +
      "`record`: after a harness edit, store the problem, what changed, the files, the root-cause rationale and >=1 falsifiable prediction " +
      "({kind:'signature', value:'err:<tool>:<class>'} — a failure that should stop recurring — or {kind:'oracle', value:'<command>'} that should pass; oracle is project scope only). " +
      "Provenance and outcomes are set by the system; outcomes come only from later sessions or the user. " +
      "`view`: read problems (optionally `scope`, an `id` of a problem/attempt, or a `query`).",
    defaultActive: false,
    parameters: Type.Object({
      action: Type.Union([Type.Literal("record"), Type.Literal("view")]),
      problem: Type.Optional(
        Type.Object({
          name: Type.Optional(Type.String()),
          description: Type.Optional(Type.String()),
          id: Type.Optional(Type.String()),
        }),
      ),
      what: Type.Optional(Type.String({ description: "What the edit changed" })),
      files: Type.Optional(Type.Array(Type.String(), { description: "Harness files edited (paths, or skill:<name>@<scope>)" })),
      rationale: Type.Optional(Type.String({ description: "Root cause the edit addresses" })),
      predicted: Type.Optional(
        Type.Array(
          Type.Object({ kind: Type.Union([Type.Literal("signature"), Type.Literal("oracle")]), value: Type.String() }),
        ),
      ),
      scope: Type.Optional(Type.Union([Type.Literal("project"), Type.Literal("global")])),
      id: Type.Optional(Type.String()),
      query: Type.Optional(Type.String()),
    }),
    async execute(_id: string, params: Record<string, unknown>, _signal: unknown, _onUpdate: unknown, ctx: unknown) {
      const c = ctx as Ctx;
      const { action, ...rest } = params as { action: string } & Record<string, unknown>;
      if (action === "view") return toolText(view(c, rest as { scope?: Scope; id?: string; query?: string }), {});
      if (action !== "record") throw new Error(`unknown action ${action}`);
      const { scope: _ignored, id: _i, query: _q, ...input } = rest;
      const branch = c.sessionManager.getBranch();
      const cfg = loadGlobalConfig(agent);
      const web = branchWebSeen(branch, cfg.webTools);
      const pkey = projectKey(c.cwd);
      const retryOf = retryProblem(input.files, c.cwd);
      try {
        const res = createAttempt({ ...input, ...(retryOf ? { problem: { id: retryOf } } : {}) } as RecordInput, {
          cwd: c.cwd,
          agentDir: agent,
          homeDir: homedir(),
          trust: web ? "web-derived" : "agent",
          provenance: baseProvenance(c),
          signatureFrequency: (sig) => signatureFrequency(agent, pkey, sig, cfg.windowN),
        });
        if (retryOf) jobs.recorded(res.attempt.id);
        const key = draftKey(res.scope, res.scope === "project" ? gitInfo(c.cwd)?.toplevel : null);
        const linked = resolveDrafts(agent, key, sessionId(c), res.attempt.files);
        const lines = [
          `Recorded ${res.attempt.id} under problem ${res.attempt.problemId} (${res.scope} scope)${web ? " — trust: web-derived (withheld until reviewed)" : ""}.`,
          ...(linked ? [`Linked ${linked} unlinked edit draft${linked === 1 ? "" : "s"}.`] : []),
          ...res.warnings.map((w) => `Warning: ${w}`),
        ];
        return toolText(lines.join("\n"), { attempt: res.attempt.id, problemId: res.attempt.problemId, scope: res.scope, trust: res.attempt.trust, warnings: res.warnings });
      } catch (err) {
        if (err instanceof SimError) throw new Error(`sim record refused: ${err.message}`);
        throw err;
      }
    },
  });

  function view(c: Ctx, opts: { scope?: Scope; id?: string; query?: string }): string {
    const git = gitInfo(c.cwd);
    const scopes: Scope[] = opts.scope ? [opts.scope] : git ? ["project", "global"] : ["global"];
    const parts: string[] = [];
    for (const s of scopes) {
      if (s === "project" && !git) {
        parts.push("project scope: unavailable (not inside a git repository)");
        continue;
      }
      const loaded = loadScope(s, { agentDir: agent, toplevel: git?.toplevel, homeDir: homedir() });
      parts.push(renderView(loaded.label, loaded.problems, { ...opts, unreadable: loaded.data.malformed.length }));
    }
    return parts.join("\n\n");
  }
}

function toolText(text: string, details: Record<string, unknown>) {
  return { content: [{ type: "text" as const, text }], details };
}
