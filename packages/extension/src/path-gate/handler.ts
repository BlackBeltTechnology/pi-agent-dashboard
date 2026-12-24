/**
 * Agent path gate `tool_call` handler (D1/D4/D5/D7/D8).
 *
 * Gated tools: `read` / `write` / `edit` only. In-root calls return immediately
 * (no round-trip). Out-of-root calls ask in the session's own conversation via
 * PromptBus (dashboard card or TUI), under ONE time budget, per-session mutex,
 * repeat suppression and a fail-closed settlement table. A live YOLO session is
 * asked first (grantable, non-sensitive paths): its verdict precedes the
 * recent-denial short-circuit, which still applies when YOLO is skipped or
 * declines. A call whose path pi 1.11.0 and an older pi read differently has two
 * targets: each is decided, prompted, suppressed and logged on its own, all prompts
 * share one mutex slot and one time budget, and the call runs only when both pass
 * (change: update-pi-core-1-11-adopt-apis, D8). Any internal error
 * blocks — this handler is deliberately NOT wrapped in the fail-open `safe()`.
 *
 * Not OS confinement: `bash` and custom/MCP tools are out of scope.
 * See change: ask-agent-file-access-in-chat.
 */
import type { AgentPathGateConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import {
  buildOptions,
  type Decision,
  decidePathTargets,
  type GateRoots,
  OPT_ALLOW_ONCE,
  OPT_DENY,
  type PathAccess,
} from "./decide.js";
import { defaultResolveEnv, isPathWithinRoots, type ResolveEnv } from "./resolve.js";
import { Suppression } from "./suppression.js";

export type GateOutcome =
  | "asked"
  | "allowed-once"
  | "allowed-always"
  | "denied"
  | "recently-denied"
  | "timeout"
  | "no-ui"
  | "yolo-allowed"
  | "yolo-refused"
  | "error";

export type GateResult = { block: true; reason: string } | undefined;

const GATED_TOOLS = ["read", "write", "edit"] as const;
const KIND_SELECT = "agent-path-gate";
const KIND_CONFIRM = "agent-path-gate-confirm";

export interface GatePrompter {
  select(args: { id: string; title: string; options: string[]; metadata: Record<string, unknown> }): Promise<string | undefined>;
  confirm(args: { id: string; title: string; message: string; metadata: Record<string, unknown> }): Promise<boolean>;
  cancel(id: string): void;
}

export interface PathGateDeps {
  /** Resolved (env override applied) config; read fresh on every call. */
  getConfig: () => AgentPathGateConfig;
  getRoots: (grants: readonly string[], needsCheckout: boolean, cwd: string) => Promise<GateRoots>;
  getGrants: () => readonly string[];
  getSensitiveDirs: () => readonly string[];
  isUngrantable: (subject: string) => boolean;
  prompter: GatePrompter;
  /** Server announced a grant-store id equal to the local token file. */
  grantStoreMatch: () => boolean;
  requestGrant: (req: { promptId: string; path: string; subject: string }) => Promise<{ ok: boolean; error?: string }>;
  notify?: (message: string) => void;
  log: (line: string) => void;
  counters?: { inRoot: number; asked: number; blocked: number; yoloAllowed?: number };
  /**
   * YOLO link (change: yolo-covers-agent-path-gate). `yoloSupported` = the server
   * advertised `path-yolo`; `yoloDecide` asks it (never rejects; `decline` on any
   * failure); `reportRefusal` tells it about an operator Deny (fire-and-forget).
   * All optional: absent → the gate behaves exactly as before.
   */
  yoloSupported?: () => boolean;
  yoloDecide?: (req: { path: string; access: "r" | "w"; tool: string }) => Promise<"auto-allow" | "refused" | "decline">;
  reportRefusal?: (req: { promptId: string; path: string; subject: string }) => void;
  sessionId: () => string;
  env?: ResolveEnv;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
  newId?: () => string;
  suppression?: Suppression;
}

export interface GateCtx {
  hasUI: boolean;
  cwd: string;
}

type AskDecision = Extract<Decision, { verdict: "ask" }>;

/** The facts of one gated call that every one of its targets shares. */
interface GatedCall {
  tool: string;
  access: PathAccess;
  input: Record<string, unknown>;
  toolCallId: string | undefined;
  cwd: string;
  sid: string;
}

/** One time budget for all prompts and confirmations of a call. */
interface Budget {
  timeoutMs: number;
  expired: boolean;
  /** Settles with "expired" when the budget has run out. */
  expiry: Promise<"expired">;
  /** The prompt to cancel on expiry. */
  openId: string | null;
  close: () => void;
}

function block(code: string, detail?: string): GateResult {
  return { block: true, reason: `path-gate: ${code}${detail ? ` — ${detail}` : ""}` };
}

export function createPathGateHandler(deps: PathGateDeps) {
  const env = deps.env ?? defaultResolveEnv();
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const suppression = deps.suppression ?? new Suppression(now);
  const chains = new Map<string, Promise<unknown>>();

  // Every dynamic field of an audit line is agent- or error-controlled: strip control
  // characters from the WHOLE line at the single emission point so no site can forge a record.
  const emit = (line: string): void => deps.log(line.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, "?"));
  const log = (outcome: GateOutcome, tool: string, access: PathAccess, canonical: string, sensitive: boolean, sid: string): void => {
    emit(
      `[path-gate] ${outcome} tool=${tool} access=${access === "read" ? "r" : "w"} path=${canonical} session=${sid} sensitive=${sensitive}`,
    );
  };

  // Suppression is scoped to the session that was ASKED (captured at call start): an
  // outstanding prompt of session S that settles after T started still denies under S.
  const supKeyOf = (call: GatedCall, d: AskDecision): string => `${call.sid}\u0000${d.suppressionKey}`;
  const logCall = (outcome: GateOutcome, call: GatedCall, d: AskDecision): void =>
    log(outcome, call.tool, call.access, d.canonical, d.sensitive, call.sid);

  function recentDenial(call: GatedCall, d: AskDecision): GateResult {
    if (!suppression.isSuppressed(supKeyOf(call, d))) return undefined;
    logCall("recently-denied", call, d);
    return block("recently-denied", `access under ${d.suppressionKey} was denied moments ago`);
  }

  /** The grants as they are now (plus those this call just saved) cover the target. */
  const grantedMeanwhile = (d: AskDecision, saved: readonly string[]): boolean =>
    !d.sensitive && isPathWithinRoots(d.canonical, [...deps.getGrants(), ...saved], { env });

  function openBudget(timeoutMs: number): Budget {
    let onExpire: () => void = () => {};
    const budget: Budget = {
      timeoutMs,
      expired: false,
      expiry: new Promise<"expired">((resolve) => {
        onExpire = () => resolve("expired");
      }),
      openId: null,
      close: () => clearTimer(timer),
    };
    const timer = setTimer(() => {
      budget.expired = true;
      if (budget.openId) deps.prompter.cancel(budget.openId);
      onExpire();
    }, timeoutMs);
    return budget;
  }

  /** Asks about every target in order, inside ONE mutex slot and ONE time budget. */
  async function askAll(call: GatedCall, targets: readonly AskDecision[]): Promise<GateResult> {
    // Re-check inside the mutex: an earlier sibling may have been denied meanwhile.
    const denied = targets.find((d) => suppression.isSuppressed(supKeyOf(call, d)));
    if (denied) return recentDenial(call, denied);
    const budget = openBudget(Math.max(1, deps.getConfig().timeoutSeconds) * 1000);
    const saved: string[] = [];
    try {
      for (const [i, d] of targets.entries()) {
        if (i > 0 && grantedMeanwhile(d, saved)) continue;
        if (budget.expired) {
          // Never shown to the operator, so nothing is remembered as refused.
          logCall("timeout", call, d);
          return block("timeout", `no answer within ${Math.round(budget.timeoutMs / 1000)}s`);
        }
        const result = await ask(call, d, budget, saved);
        if (result) return result;
      }
      return undefined;
    } finally {
      budget.close();
    }
  }

  async function ask(call: GatedCall, d: AskDecision, budget: Budget, saved: string[]): Promise<GateResult> {
    const { tool, access, input, toolCallId, cwd, sid } = call;
    const { timeoutMs, expiry } = budget;
    const supKey = supKeyOf(call, d);
    const settleDeny = (): GateResult => {
      suppression.deny(supKey);
      log("denied", tool, access, d.canonical, d.sensitive, sid);
      return block("denied", `operator declined ${access} access to ${d.canonical}`);
    };
    const settleTimeout = (): GateResult => {
      suppression.deny(supKey);
      log("timeout", tool, access, d.canonical, d.sensitive, sid);
      return block("timeout", `no answer within ${Math.round(timeoutMs / 1000)}s`);
    };
    const offer = buildOptions({
      grantable: d.grantable,
      sensitive: d.sensitive,
      storeMatch: deps.grantStoreMatch(),
      subject: d.subject,
    });
    const detail =
      access === "write" && tool === "edit"
        ? `${Array.isArray(input.edits) ? input.edits.length : 0} edit(s)`
        : access === "write" && typeof input.content === "string"
          ? `${Buffer.byteLength(input.content)} bytes`
          : undefined;
    const message = [
      `Path: \`${d.canonical}\``,
      `Tool: ${tool}${detail ? ` (${detail})` : ""}`,
      `Session cwd: \`${cwd}\``,
      d.sensitive ? "⚠ **Sensitive location** (credentials or the agent's own control plane)." : "",
      offer.note ?? "",
    ]
      .filter(Boolean)
      .join("\n\n");
    // Plain-text twin of `message` for a terminal (no markdown) — see tui-prompt-adapter.
    const plainMessage = [
      `Path: ${d.canonical}`,
      `Tool: ${tool}${detail ? ` (${detail})` : ""}`,
      `Session cwd: ${cwd}`,
      d.sensitive ? "⚠ Sensitive location (credentials or the agent's own control plane)." : "",
      offer.note ?? "",
    ]
      .filter(Boolean)
      .join("\n")
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029]/g, "?");
    const id1 = newId();
    budget.openId = id1;
    deps.counters && deps.counters.asked++;
    log("asked", tool, access, d.canonical, d.sensitive, sid);
    const answer = await Promise.race([
      deps.prompter.select({
        id: id1,
        // The TUI shows only title + options (metadata is dashboard-card detail),
        // so the title itself names the target and flags a sensitive location.
        title: `Agent wants to ${tool} outside its workspace: ${d.canonical.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, "?")}${d.sensitive ? "  ⚠ sensitive location" : ""}`,
        options: offer.options,
        metadata: {
          kind: KIND_SELECT,
          path: d.canonical,
          subject: d.subject,
          access,
          sensitive: d.sensitive,
          tool,
          message,
          plainMessage,
          ...(offer.note ? { note: offer.note } : {}),
          ...(toolCallId ? { toolCallId } : {}),
        },
      }),
      expiry,
    ]);
    budget.openId = null;
    if (answer === "expired" || budget.expired) return settleTimeout();
    if (answer === undefined || answer === OPT_DENY) {
      // Remember the operator's Deny / dismiss (select step only), best effort.
      if (deps.reportRefusal && deps.yoloSupported?.() && deps.grantStoreMatch()) {
        try {
          deps.reportRefusal({ promptId: id1, path: d.canonical, subject: d.subject });
        } catch {
          /* never changes the outcome */
        }
      }
      return settleDeny();
    }
    if (answer === OPT_ALLOW_ONCE) {
      log("allowed-once", tool, access, d.canonical, d.sensitive, sid);
      return undefined;
    }
    if (answer !== offer.alwaysLabel) return settleDeny(); // unknown answer fails closed
    // Always allow → confirm naming the exact directory.
    const id2 = newId();
    budget.openId = id2;
    const confirmed = await Promise.race([
      deps.prompter.confirm({
        id: id2,
        title: `Always allow the agent to access ${d.subject}?`,
        message: `This persists for the directory ${d.subject} (and everything inside it). Revoke it any time in Settings ▸ Access.`,
        metadata: { kind: KIND_CONFIRM, path: d.canonical, subject: d.subject, message: `Directory: ${d.subject}`, ...(toolCallId ? { toolCallId } : {}) },
      }),
      expiry,
    ]);
    const confirmId = id2;
    budget.openId = null;
    if (confirmed === "expired" || budget.expired) return settleTimeout();
    if (confirmed !== true) return settleDeny();
    let result: { ok: boolean; error?: string };
    try {
      result = await Promise.race([
        deps.requestGrant({ promptId: confirmId, path: d.canonical, subject: d.subject }),
        expiry.then(() => ({ ok: false, error: "timeout" })),
      ]);
    } catch (err) {
      result = { ok: false, error: err instanceof Error ? err.message : "error" };
    }
    log("allowed-always", tool, access, d.canonical, d.sensitive, sid);
    if (result.ok) {
      saved.push(d.subject);
    } else {
      emit(`[path-gate] grant-not-saved error=${result.error ?? "unknown"} path=${d.canonical}`);
      deps.notify?.(`Path access allowed once — not saved: ${result.error ?? "unknown error"}`);
    }
    return undefined; // operator approved this call either way
  }

  /**
   * The server's YOLO verdict for one target; `decline` when YOLO does not apply. Asked only for a
   * grantable, non-sensitive path, against a server that advertised `path-yolo` AND writes the same
   * grant store (same host).
   */
  async function yoloVerdict(call: GatedCall, d: AskDecision): Promise<"auto-allow" | "refused" | "decline"> {
    const applies = !d.sensitive && d.grantable && deps.yoloSupported?.() && deps.grantStoreMatch();
    if (!deps.yoloDecide || !applies) return "decline";
    try {
      return await deps.yoloDecide({ path: d.canonical, access: call.access === "read" ? "r" : "w", tool: call.tool });
    } catch {
      return "decline";
    }
  }

  /**
   * YOLO, then the recent-denial short-circuit, for one target. `undefined` = YOLO admitted it, "ask" =
   * the operator must be asked, anything else = refused.
   *
   * YOLO is asked before the mutex so in-scope calls never queue behind an open out-of-scope prompt,
   * and BEFORE the recent-denial short-circuit: a live YOLO session overrides a Deny/timeout that left
   * no remembered refusal, while a remembered refusal still answers `refused`.
   * See change: harden-path-and-process-guards (#1115).
   */
  async function settleWithoutPrompt(call: GatedCall, d: AskDecision): Promise<GateResult | "ask"> {
    const verdict = await yoloVerdict(call, d);
    if (verdict === "auto-allow") {
      logCall("yolo-allowed", call, d);
      if (deps.counters) deps.counters.yoloAllowed = (deps.counters.yoloAllowed ?? 0) + 1;
      return undefined;
    }
    if (verdict === "refused") {
      logCall("yolo-refused", call, d);
      return block("yolo-refused", `${d.subject} was denied earlier; clear it in Settings ▸ Access`);
    }
    // Reached when YOLO was skipped or declined: the recent denial still applies unconditionally there.
    return recentDenial(call, d) ?? "ask";
  }

  return async function onToolCall(
    event: { toolName?: string; toolCallId?: string; input?: unknown },
    ctx: GateCtx,
  ): Promise<GateResult> {
    // Cheapest checks first: no fs / no cwd access when disabled or non-gated.
    const tool = event?.toolName;
    if (!tool || !(GATED_TOOLS as readonly string[]).includes(tool)) return undefined;
    let cfg: AgentPathGateConfig;
    try {
      cfg = deps.getConfig();
    } catch {
      cfg = { enabled: true, timeoutSeconds: 120 };
    }
    if (!cfg.enabled) return undefined;
    try {
      const input = (event.input ?? {}) as Record<string, unknown>;
      const rawPath = input.path;
      if (typeof rawPath !== "string" || rawPath === "") return undefined; // pi rejects it itself
      const access: PathAccess = tool === "read" ? "read" : "write";
      const cwd = ctx.cwd;
      const grants = deps.getGrants();
      const sensitiveDirs = deps.getSensitiveDirs();
      const decide = (roots: GateRoots): Decision[] =>
        decidePathTargets({ access, tool, rawPath, cwd, roots, sensitiveDirs, isUngrantable: deps.isUngrantable, env });
      const outside = (all: Decision[]): AskDecision[] => all.filter((d) => d.verdict === "ask");
      let targets = outside(decide(await deps.getRoots(grants, false, cwd)));
      if (targets.length > 0) targets = outside(decide(await deps.getRoots(grants, true, cwd)));
      if (targets.length === 0) {
        if (deps.counters) deps.counters.inRoot++;
        return undefined;
      }
      const sid = deps.sessionId();
      const call: GatedCall = { tool, access, input, toolCallId: event.toolCallId, cwd, sid };
      if (!ctx.hasUI) {
        logCall("no-ui", call, targets[0]);
        if (deps.counters) deps.counters.blocked++;
        return block("no-ui", "no interactive UI is attached to approve out-of-workspace access");
      }
      const toAsk: AskDecision[] = [];
      for (const d of targets) {
        const settled = await settleWithoutPrompt(call, d);
        if (settled === "ask") toAsk.push(d);
        else if (settled) {
          if (deps.counters) deps.counters.blocked++;
          return settled;
        }
      }
      if (toAsk.length === 0) return undefined;
      // Per-session mutex: at most one gate prompt open per session; another session of
      // the same pi process is never queued behind it.
      const prior = chains.get(sid) ?? Promise.resolve();
      const run = prior.then(() => askAll(call, toAsk));
      const tail = run.catch(() => undefined);
      chains.set(sid, tail);
      void tail.catch(() => undefined).then(() => {
        if (chains.get(sid) === tail) chains.delete(sid);
      });
      const result = await run;
      if (result && deps.counters) deps.counters.blocked++;
      return result;
    } catch (err) {
      emit(`[path-gate] error tool=${tool} session=${safeSession(deps)} ${err instanceof Error ? err.message : String(err)}`);
      if (deps.counters) deps.counters.blocked++;
      return block("error", "the path gate failed and fails closed");
    }
  };
}

function safeSession(deps: PathGateDeps): string {
  try {
    return deps.sessionId();
  } catch {
    return "unknown";
  }
}
