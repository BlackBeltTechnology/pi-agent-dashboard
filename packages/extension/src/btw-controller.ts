/**
 * Side-thread (`/btw`) controller — the bridge half of the feature.
 *
 * One continuing, session-scoped thread that runs in parallel with the main
 * agent. Each question is ONE streamed completion through pi's model registry
 * (`streamSimple`, no tools, an `AbortSignal` for Stop); nothing touches the
 * main session except the persisted `dashboard.btw` records appended with
 * `pi.appendEntry` (never `pi.sendMessage`, so never LLM context, never a chat
 * row). The thread is rebuilt from ALL session entries at `session_start`, and
 * the `btw` capability is reported only after that rebuild.
 *
 * Pure of bridge wiring: every effect (model call, persistence, transport,
 * follow-up delivery, clock, ids, logger) is injected, so the controller is
 * unit-testable with a faux provider. At most one model call (a question or a
 * summary draft) is in flight per session; a second is refused with `busy`.
 *
 * Logs one start line and one outcome line per turn / hand-off with session id,
 * thread id, duration and outcome (error class for errors) — never question or
 * answer text.
 *
 * See change: add-btw-side-thread (design D1–D8).
 */
import { randomUUID } from "node:crypto";
import {
  applyBtwRecord,
  BTW_ENTRY_TYPE,
  type BtwDelivery,
  type BtwHandoffDraft,
  type BtwHandoffMode,
  type BtwNotice,
  type BtwNoticeCode,
  type BtwRecord,
  type BtwStateSnapshot,
  type BtwThread,
  computeBtwStaleness,
  foldBtwEntries,
  type ParsedBtwCommand,
  toBtwThreadView,
  turnsSinceLastHandoff,
} from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import type {
  BtwCommandFields,
  BtwDeltaMessage,
  BtwStateMessage,
  SessionCapabilities,
} from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import type { StreamSimpleFn } from "./auto-session-namer.js";
import {
  answerReserveTokens,
  BTW_SUMMARY_SYSTEM_PROMPT,
  type BtwExchange,
  buildBtwRequest,
  requestBoundTokens,
  serializeSeed,
  unfinishedTailStart,
} from "./btw-seed.js";

/** The session's current model, resolved through pi's registry. */
export type BtwModelResolution =
  | {
      ok: true;
      /** Opaque registry model handed to `streamSimple`. */
      model: unknown;
      /** `provider/id`. */
      ref: string;
      provider: string;
      id: string;
      api?: string;
      contextWindow?: number;
      maxTokens?: number;
    }
  | { ok: false; message: string };

/** Delivery of a hand-off text to the main agent (follow-up path, design D6). */
export interface BtwHandoffDelivery {
  /** `"queued"` when the agent streams or the follow-up buffer holds entries. */
  predict(): BtwDelivery;
  deliver(text: string): { ok: true; delivery: BtwDelivery } | { ok: false; message: string };
}

export interface BtwControllerDeps {
  sessionId: () => string;
  /** ALL session entries, file order (hydration; never only the active branch). */
  getEntries: () => readonly unknown[];
  /** Active branch, root → leaf (copy point + staleness). */
  getBranch: () => readonly unknown[];
  /** `ctx.sessionManager.buildSessionContext().messages`. */
  getContextMessages: () => readonly unknown[];
  /** The bridge's own streaming state (`mainTurnInProgress`). */
  isMainStreaming: () => boolean;
  resolveModel: () => BtwModelResolution;
  loadStreamSimple: () => Promise<StreamSimpleFn | undefined>;
  /** Credentials for the model; absent → none passed. A throw refuses the question. */
  getAuth?: (model: unknown) => Promise<{ apiKey?: string; headers?: Record<string, string | null> }>;
  /** `pi.appendEntry`. */
  appendEntry: (customType: string, data: unknown) => void;
  delivery: BtwHandoffDelivery;
  send: (msg: BtwStateMessage | BtwDeltaMessage) => void;
  /**
   * False while the dashboard socket is down: frames are then NOT buffered by the
   * transport (a flushed old delta could precede the reconnect snapshot) — the
   * authoritative `btw_state` sent on reconnect carries everything (design D8).
   */
  isConnected?: () => boolean;
  /** `command_feedback` for send_prompt-originated commands. */
  feedback: (status: "completed" | "error", message: string) => void;
  teamConfined?: () => boolean;
  now?: () => number;
  newId?: () => string;
  log?: (line: string) => void;
}

export type BtwOrigin = "browser" | "prompt";

export interface BtwController {
  /** Rebuild the thread from session entries; the capability is reported after this. */
  hydrate(): void;
  /** Session switch / shutdown: stop any in-flight call without persisting, forget the thread. */
  reset(): void;
  capabilities(): SessionCapabilities | undefined;
  snapshot(): BtwStateSnapshot;
  /**
   * Send the authoritative `btw_state` (after register, on every (re)connect).
   * `buffered` = send even while the socket is down (the transport buffers it
   * with the register that precedes it — session start, nothing in flight).
   */
  sendState(buffered?: boolean): void;
  /** Resolves when the operation (incl. a whole streamed turn) has finished. */
  handleCommand(cmd: BtwCommandFields, origin?: BtwOrigin): Promise<void>;
  /** A parsed `/btw…` prompt routed by command-routing step 8b (`open` / `unknown` are the handler's). */
  handlePrompt(cmd: ParsedBtwCommand): Promise<void>;
  /** Surface a refusal decided outside the controller (rate bound). */
  noteRefusal(code: BtwNoticeCode, message: string): void;
  /** Resolves when no model call is in flight. */
  whenIdle(): Promise<void>;
}

const NOTHING_NEW = "nothing new to send";
const THREAD_CHANGED = "thread changed, review again";
const THREAD_TOO_LONG = "thread too long; start a new thread";
const UNAVAILABLE = "side thread unavailable";

const INJECT_HEADING = "Context from my side thread (/btw) — exchanges since the last hand-off:";
const SUMMARY_HEADING = "Summary of my side thread (/btw):";

/**
 * Run a side-thread operation WITHOUT awaiting it. The bridge's inbound pump is
 * serialized (connection.ts), so awaiting a whole model call there would hold
 * every later message — main `abort`, `send_prompt`, side Stop — until the
 * answer ends. The controller reserves its in-flight slot synchronously, so a
 * later command still sees it (busy / abort). Logs the error class only.
 * See change: add-btw-side-thread (design D1, D8).
 */
export function detachBtwOp(op: Promise<void>): void {
  op.catch((err: unknown) => {
    console.error(`[dashboard] side thread: operation failed (${err instanceof Error ? err.name : "error"})`);
  });
}

/** Whether a `btw_command` spends one token of the prompt allowance (design D2 "Rate bound"). */
export function btwOpDrawsAllowance(cmd: { op?: unknown; text?: unknown; mode?: unknown }): boolean {
  switch (cmd.op) {
    case "ask":
    case "handoff_confirm":
      return true;
    case "new":
      return typeof cmd.text === "string" && cmd.text.trim() !== "";
    case "handoff_prepare":
      return cmd.mode === "summarize";
    default:
      return false;
  }
}

/**
 * Hand-off delivery on the dashboard follow-up path: appended to the bridge
 * buffer when the agent streams OR the buffer already holds entries (FIFO kept,
 * a full buffer refuses), else `pi.sendUserMessage(text, {deliverAs:"followUp"})`.
 */
export function createBtwHandoffDelivery(deps: {
  buffer: { readonly length: number; push(entry: { text: string }): { ok: true } | { ok: false; message: string } };
  isStreaming: () => boolean;
  sendUserMessage: (text: string, opts: { deliverAs: "followUp" }) => void;
  emitQueueUpdate: () => void;
}): BtwHandoffDelivery {
  const queued = (): boolean => deps.isStreaming() || deps.buffer.length > 0;
  return {
    predict: () => (queued() ? "queued" : "sent"),
    deliver(text) {
      if (queued()) {
        const admitted = deps.buffer.push({ text });
        if (!admitted.ok) return { ok: false, message: admitted.message };
        deps.emitQueueUpdate();
        return { ok: true, delivery: "queued" };
      }
      try {
        deps.sendUserMessage(text, { deliverAs: "followUp" });
      } catch (err) {
        return { ok: false, message: `could not send to the main agent (${errorClass(err)})` };
      }
      return { ok: true, delivery: "sent" };
    },
  };
}

/** Error CLASS only — provider text may carry content. */
export function errorClass(err: unknown): string {
  const e = err as { code?: unknown; name?: unknown } | null | undefined;
  if (e && typeof e.code === "string" && e.code) return e.code;
  if (e && typeof e.name === "string" && e.name) return e.name;
  return "Error";
}

interface ActiveCall {
  kind: "turn" | "summary";
  turnId: string;
  threadId: string;
  question: string;
  partial: string;
  seq: number;
  startedAt: number;
  ac: AbortController;
  /** Why the call was aborted (a shutdown never persists). */
  abortReason?: "user" | "clear" | "shutdown";
  done: Promise<void>;
  finish: () => void;
}

type RunResult = { outcome: "done" | "stopped" | "error"; errorClass?: string; inputTokens?: number };

function collectText(message: unknown): string {
  const content = (message as { content?: unknown } | null | undefined)?.content;
  if (!Array.isArray(content)) return "";
  let out = "";
  for (const part of content) {
    const p = part as { type?: unknown; text?: unknown };
    if (p?.type === "text" && typeof p.text === "string") out += p.text;
  }
  return out;
}

function inputTokensOf(message: unknown): number | undefined {
  const u = (message as { usage?: { input?: unknown; cacheRead?: unknown; cacheWrite?: unknown } } | null | undefined)?.usage;
  if (!u) return undefined;
  const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const total = n(u.input) + n(u.cacheRead) + n(u.cacheWrite);
  return total > 0 ? total : undefined;
}

export function createBtwController(deps: BtwControllerDeps): BtwController {
  const now = deps.now ?? Date.now;
  const newId = deps.newId ?? (() => randomUUID());
  const log = deps.log ?? ((line: string) => console.log(line));
  const teamConfined = deps.teamConfined ?? (() => typeof process.env.PI_EXT_TEAM_TOOLS === "string");

  let ready = false;
  let thread: BtwThread | null = null;
  let unknownVersion = false;
  /** Seed truncated at a later request (the persisted seed record is immutable). */
  let truncatedAtRequest = false;
  let call: ActiveCall | null = null;
  let draft: BtwHandoffDraft | null = null;
  let notice: BtwNotice | null = null;
  let noticeSeq = 0;

  const iso = (): string => new Date(now()).toISOString();

  // ── state ──────────────────────────────────────────────────────────

  function snapshot(): BtwStateSnapshot {
    const view = toBtwThreadView(thread);
    if (view && truncatedAtRequest && !view.seed.truncated) view.seed = { ...view.seed, truncated: true };
    let staleness: BtwStateSnapshot["staleness"] = null;
    if (thread) {
      try {
        staleness = computeBtwStaleness(thread.seed, deps.getBranch());
      } catch {
        staleness = null;
      }
    }
    return {
      thread: view,
      inFlight: call
        ? { turnId: call.turnId, kind: call.kind, question: call.question, partial: call.partial, seq: call.seq, startedAt: call.startedAt }
        : null,
      draft,
      busy: call !== null,
      staleness,
      ...(notice ? { notice } : {}),
      ...(unknownVersion ? { unknownVersion: true } : {}),
    };
  }

  function transmit(msg: BtwStateMessage | BtwDeltaMessage, buffered = false): void {
    if (!buffered && deps.isConnected && !deps.isConnected()) return;
    deps.send(msg);
  }

  function sendState(buffered = false): void {
    if (!ready || teamConfined()) return;
    transmit({ type: "btw_state", sessionId: deps.sessionId(), state: snapshot() }, buffered);
  }

  /** Refuse: a notice in `btw_state` (one-shot), plus command_feedback for prompt-originated commands. */
  function refuse(code: BtwNoticeCode, message: string, origin: BtwOrigin = "browser"): void {
    notice = { code, message, id: ++noticeSeq };
    sendState();
    notice = null;
    if (origin === "prompt") deps.feedback("error", message);
  }

  function persist(rec: BtwRecord): void {
    thread = applyBtwRecord(thread, rec);
    try {
      deps.appendEntry(BTW_ENTRY_TYPE, rec);
    } catch (err) {
      log(`[dashboard] btw persist failed session=${deps.sessionId()} thread=${rec.threadId} error=${errorClass(err)}`);
    }
  }

  function logLine(event: string, f: { threadId?: string; turnId?: string; outcome?: string; startedAt?: number; error?: string }): void {
    const parts = [`[dashboard] btw ${event}`, `session=${deps.sessionId()}`, `thread=${f.threadId ?? "-"}`];
    if (f.turnId) parts.push(`turn=${f.turnId}`);
    if (f.outcome) parts.push(`outcome=${f.outcome}`);
    if (f.startedAt !== undefined) parts.push(`durationMs=${Math.max(0, now() - f.startedAt)}`);
    if (f.error) parts.push(`error=${f.error}`);
    log(parts.join(" "));
  }

  function usable(origin: BtwOrigin): boolean {
    if (teamConfined() || !ready) {
      refuse("unavailable", UNAVAILABLE, origin);
      return false;
    }
    return true;
  }

  function refuseBusy(origin: BtwOrigin, what: string): void {
    logLine(`${what} end`, { threadId: thread?.threadId, outcome: "refused_busy", startedAt: now() });
    refuse("busy", "a side-thread answer is already in progress", origin);
  }

  function reserve(kind: ActiveCall["kind"], threadId: string, question: string): ActiveCall {
    let finish!: () => void;
    const done = new Promise<void>((res) => {
      finish = res;
    });
    const c: ActiveCall = {
      kind,
      turnId: newId(),
      threadId,
      question,
      partial: "",
      seq: 0,
      startedAt: now(),
      ac: new AbortController(),
      done,
      finish,
    };
    call = c;
    return c;
  }

  function release(c: ActiveCall): void {
    if (call === c) call = null;
    c.finish();
  }

  function exchangesOf(t: BtwThread): BtwExchange[] {
    return t.turns.filter((x) => x.status !== "error" && x.answer !== "").map((x) => ({ question: x.question, answer: x.answer }));
  }

  // ── streaming ──────────────────────────────────────────────────────

  async function run(
    c: ActiveCall,
    streamFn: StreamSimpleFn,
    resolved: Extract<BtwModelResolution, { ok: true }>,
    auth: { apiKey?: string; headers?: Record<string, string | null> },
    systemPrompt: string,
    messages: unknown[],
  ): Promise<RunResult> {
    const signal = c.ac.signal;
    const aborted = new Promise<"aborted">((res) => {
      if (signal.aborted) res("aborted");
      else signal.addEventListener("abort", () => res("aborted"), { once: true });
    });
    const addDelta = (delta: string): void => {
      if (!delta) return;
      c.seq += 1;
      c.partial += delta;
      transmit({ type: "btw_delta", sessionId: deps.sessionId(), threadId: c.threadId, turnId: c.turnId, seq: c.seq, delta });
    };
    let inputTokens: number | undefined;
    let it: AsyncIterator<any> | undefined;
    try {
      // No `tools`: the side thread answers from text only (design D1).
      const stream = streamFn(
        resolved.model,
        { systemPrompt, messages },
        { apiKey: auth.apiKey, headers: auth.headers, maxTokens: answerReserveTokens(resolved.maxTokens, resolved.contextWindow), signal },
      );
      it = stream[Symbol.asyncIterator]();
      for (;;) {
        const nextP = it.next();
        nextP.catch(() => {});
        const r = await Promise.race([nextP, aborted]);
        if (r === "aborted" || signal.aborted) {
          void Promise.resolve(it.return?.()).catch(() => {});
          return { outcome: "stopped", inputTokens };
        }
        if (r.done) break;
        const ev = r.value;
        if (ev?.type === "text_delta" && typeof ev.delta === "string") {
          addDelta(ev.delta);
        } else if (ev?.type === "done") {
          inputTokens = inputTokensOf(ev.message);
          if (!c.partial) addDelta(collectText(ev.message));
        } else if (ev?.type === "error") {
          return { outcome: signal.aborted ? "stopped" : "error", errorClass: "StreamError", inputTokens };
        }
      }
      return { outcome: "done", inputTokens };
    } catch (err) {
      if (signal.aborted) return { outcome: "stopped", inputTokens };
      return { outcome: "error", errorClass: errorClass(err), inputTokens };
    }
  }

  // ── ask ────────────────────────────────────────────────────────────

  async function ask(question: string, o: { fresh: boolean; origin: BtwOrigin }): Promise<void> {
    const origin = o.origin;
    if (!usable(origin)) return;
    const q = question.trim();
    if (!q) return refuse("unknown_command", "a question is required", origin);
    if (call) return refuseBusy(origin, "turn");

    const resolvedModel = deps.resolveModel();
    if (!resolvedModel.ok) {
      logLine("turn end", { threadId: thread?.threadId, outcome: "refused_model", startedAt: now() });
      return refuse("model_unavailable", resolvedModel.message, origin);
    }
    const fresh = o.fresh || thread === null;
    const threadId = fresh ? newId() : (thread as BtwThread).threadId;
    const c = reserve("turn", threadId, q);
    const startedAt = c.startedAt;
    const refuseAndRelease = (code: BtwNoticeCode, message: string, outcome: string): void => {
      release(c);
      logLine("turn end", { threadId, turnId: c.turnId, outcome, startedAt });
      refuse(code, message, origin);
    };
    let started = false;
    try {
      const streamFn = await deps.loadStreamSimple();
      if (!streamFn) return refuseAndRelease("model_unavailable", "model streaming is not available", "refused_model");
      let auth: { apiKey?: string; headers?: Record<string, string | null> } = {};
      if (deps.getAuth) {
        try {
          auth = await deps.getAuth(resolvedModel.model);
        } catch (err) {
          return refuseAndRelease("model_unavailable", err instanceof Error ? err.message : "cannot authenticate the session model", "refused_model");
        }
      }

      const bound = requestBoundTokens(resolvedModel.contextWindow, resolvedModel.maxTokens);
      const modelInfo = { api: resolvedModel.api, provider: resolvedModel.provider, id: resolvedModel.id };
      const prior = fresh ? null : (thread as BtwThread);
      const transcript = prior ? prior.transcript : serializeSeed(deps.getContextMessages());
      const built = buildBtwRequest({
        transcript,
        thread: prior ? exchangesOf(prior) : [],
        question: q,
        model: modelInfo,
        boundTokens: bound,
        priorTruncated: prior?.seed.truncated === true,
        now: now(),
      });
      if (!built.ok) return refuseAndRelease("thread_too_long", THREAD_TOO_LONG, "refused_too_long");

      // ── committed: nothing below refuses ──
      if (fresh) {
        if (thread) persist({ v: 1, threadId: thread.threadId, at: iso(), kind: "cleared" });
        draft = null;
        truncatedAtRequest = false;
        const branch = deps.getBranch();
        persist({
          v: 1,
          threadId,
          at: iso(),
          kind: "seed",
          copiedAtEntryId: copyPointId(branch),
          copiedUserTurns: countUserTurns(branch),
          mainTurnInProgress: deps.isMainStreaming(),
          truncated: built.truncated,
          transcript: built.seedBody,
        });
      } else if (built.truncated && !prior?.seed.truncated) {
        truncatedAtRequest = true;
      }
      if (origin === "prompt") deps.feedback("completed", "sent to the side thread — the answer streams in the dashboard's Side thread lane");
      logLine("turn start", { threadId, turnId: c.turnId });
      started = true;
      sendState();

      const result = await run(c, streamFn, resolvedModel, auth, built.systemPrompt, built.messages);
      if (c.abortReason !== "shutdown") {
        persist({
          v: 1,
          threadId,
          at: iso(),
          kind: "turn",
          turnId: c.turnId,
          question: q,
          answer: c.partial,
          status: result.outcome,
          ...(result.errorClass ? { error: result.errorClass } : {}),
          model: resolvedModel.ref,
          ...(result.inputTokens !== undefined ? { inputTokens: result.inputTokens } : {}),
        });
      }
      logLine("turn end", { threadId, turnId: c.turnId, outcome: result.outcome, startedAt, error: result.errorClass });
    } catch (err) {
      // Defensive: a bug here must never leave the thread busy forever.
      logLine("turn end", { threadId, turnId: c.turnId, outcome: "error", startedAt, error: errorClass(err) });
    } finally {
      release(c);
      if (started && c.abortReason !== "shutdown") sendState();
    }
  }

  /**
   * Last MAIN-session branch entry the copy covers: an unfinished assistant tail
   * is excluded and the side thread's own records are skipped (they are not main
   * context, so a re-sync copy point is the main entry, never our own marker).
   */
  function copyPointId(branch: readonly unknown[]): string | null {
    let i = unfinishedTailStart(branch, (e: any) => (e?.type === "message" ? e.message : null)) - 1;
    while (i >= 0 && (branch[i] as { type?: unknown; customType?: unknown })?.type === "custom" && (branch[i] as { customType?: unknown }).customType === BTW_ENTRY_TYPE) i--;
    const entry = branch[i] as { id?: unknown } | undefined;
    return entry && typeof entry.id === "string" ? entry.id : null;
  }

  function countUserTurns(branch: readonly unknown[]): number {
    let n = 0;
    for (const e of branch as any[]) if (e?.type === "message" && e.message?.role === "user") n++;
    return n;
  }

  // ── abort / clear / new ────────────────────────────────────────────

  async function stopCall(reason: "user" | "clear"): Promise<void> {
    const c = call;
    if (!c) return;
    c.abortReason = reason;
    c.ac.abort();
    await c.done;
  }

  async function clearThread(origin: BtwOrigin): Promise<void> {
    if (!usable(origin)) return;
    await stopCall("clear");
    if (thread) persist({ v: 1, threadId: thread.threadId, at: iso(), kind: "cleared" });
    draft = null;
    truncatedAtRequest = false;
    if (origin === "prompt") deps.feedback("completed", "side thread cleared");
    sendState();
  }

  async function newThread(question: string, origin: BtwOrigin): Promise<void> {
    if (question.trim()) return ask(question, { fresh: true, origin });
    if (!usable(origin)) return;
    if (call) return refuseBusy(origin, "turn");
    return clearThread(origin);
  }

  async function abortCall(origin: BtwOrigin): Promise<void> {
    if (!usable(origin)) return;
    await stopCall("user");
  }

  // ── hand-off ───────────────────────────────────────────────────────

  function injectText(turns: ReadonlyArray<{ question: string; answer: string }>, instructions: string): string {
    const blocks = turns.map((t) => `User: ${t.question}\n\nAssistant: ${t.answer}`);
    const tail = instructions.trim() ? `\n\n${instructions.trim()}` : "";
    return `${INJECT_HEADING}\n\n${blocks.join("\n\n")}${tail}`;
  }

  async function prepare(mode: BtwHandoffMode, instructions: string, origin: BtwOrigin): Promise<void> {
    if (!usable(origin)) return;
    if (call) return refuseBusy(origin, "handoff");
    if (!thread) return refuse("no_thread", "there is no side thread", origin);
    const since = turnsSinceLastHandoff(thread.turns).filter((t) => t.status !== "error" && t.answer !== "");
    if (since.length === 0) return refuse("nothing_new", NOTHING_NEW, origin);
    const upToTurnId = thread.turns[thread.turns.length - 1].turnId;
    const threadId = thread.threadId;
    draft = null;

    if (mode === "inject") {
      const text = injectText(since, instructions);
      draft = { handoffId: newId(), mode, text, upToTurnId, delivery: deps.delivery.predict() };
      logLine("handoff prepared", { threadId, outcome: "inject" });
      sendState();
      return;
    }

    // summarize: one no-tools completion over the exchanges; counts as the in-flight turn (D8).
    const resolved = deps.resolveModel();
    if (!resolved.ok) return refuse("model_unavailable", resolved.message, origin);
    const c = reserve("summary", threadId, "");
    const startedAt = c.startedAt;
    try {
      const streamFn = await deps.loadStreamSimple();
      if (!streamFn) {
        release(c);
        return refuse("model_unavailable", "model streaming is not available", origin);
      }
      let auth: { apiKey?: string; headers?: Record<string, string | null> } = {};
      if (deps.getAuth) {
        try {
          auth = await deps.getAuth(resolved.model);
        } catch (err) {
          release(c);
          return refuse("model_unavailable", err instanceof Error ? err.message : "cannot authenticate the session model", origin);
        }
      }
      const material = since.map((t) => `User: ${t.question}\n\nAssistant: ${t.answer}`).join("\n\n");
      const prompt = `Side-thread exchanges to summarize:\n\n${material}${instructions.trim() ? `\n\nInstructions: ${instructions.trim()}` : ""}`;
      const bound = requestBoundTokens(resolved.contextWindow, resolved.maxTokens);
      if (Math.ceil((prompt.length + BTW_SUMMARY_SYSTEM_PROMPT.length) / 4) > bound) {
        release(c);
        return refuse("thread_too_long", THREAD_TOO_LONG, origin);
      }
      logLine("summary start", { threadId, turnId: c.turnId });
      sendState();
      const result = await run(c, streamFn, resolved, auth, BTW_SUMMARY_SYSTEM_PROMPT, [{ role: "user", content: prompt, timestamp: now() }]);
      logLine("summary end", { threadId, turnId: c.turnId, outcome: result.outcome, startedAt, error: result.errorClass });
      const summary = c.partial.trim();
      release(c);
      if (result.outcome === "stopped") {
        sendState();
        return;
      }
      if (result.outcome === "error" || !summary) {
        return refuse("summary_failed", "could not generate the summary; nothing was sent", origin);
      }
      // The thread may have changed while summarizing (cleared / replaced).
      if (!thread || thread.threadId !== threadId) {
        sendState();
        return;
      }
      draft = { handoffId: newId(), mode, text: `${SUMMARY_HEADING}\n\n${summary}`, upToTurnId, delivery: deps.delivery.predict() };
      sendState();
    } catch (err) {
      logLine("summary end", { threadId, turnId: c.turnId, outcome: "error", startedAt, error: errorClass(err) });
      release(c);
      refuse("summary_failed", "could not generate the summary; nothing was sent", origin);
    }
  }

  async function confirm(handoffId: string | undefined, origin: BtwOrigin): Promise<void> {
    if (!usable(origin)) return;
    if (call) return refuseBusy(origin, "handoff");
    if (!draft || draft.handoffId !== handoffId) return refuse("no_draft", "no hand-off is prepared; start it again", origin);
    const d = draft;
    const startedAt = now();
    const latest = thread?.turns[thread.turns.length - 1]?.turnId;
    if (!thread || latest !== d.upToTurnId) {
      draft = null;
      logLine("handoff end", { threadId: thread?.threadId, outcome: "refused_changed", startedAt });
      return refuse("thread_changed", THREAD_CHANGED, origin);
    }
    const threadId = thread.threadId;
    logLine("handoff start", { threadId, outcome: d.mode });
    const delivered = deps.delivery.deliver(d.text);
    if (!delivered.ok) {
      logLine("handoff end", { threadId, outcome: "refused_queue_full", startedAt });
      return refuse("queue_full", delivered.message, origin);
    }
    persist({
      v: 1,
      threadId,
      at: iso(),
      kind: "handoff",
      handoffId: d.handoffId,
      mode: d.mode,
      upToTurnId: d.upToTurnId,
      text: d.text,
      delivery: delivered.delivery,
    });
    draft = null;
    logLine("handoff end", { threadId, outcome: delivered.delivery, startedAt });
    if (origin === "prompt") deps.feedback("completed", delivered.delivery === "queued" ? "side thread hand-off queued for the main agent" : "side thread hand-off sent to the main agent");
    sendState();
  }

  /** Non-browser `/btw:inject|summarize`: prepare and confirm in one call, no preview. */
  async function handoffNow(mode: BtwHandoffMode, instructions: string): Promise<void> {
    const before = draft;
    await prepare(mode, instructions, "prompt");
    if (draft && draft !== before) await confirm(draft.handoffId, "prompt");
  }

  // ── public ─────────────────────────────────────────────────────────

  return {
    hydrate() {
      const folded = foldBtwEntries(deps.getEntries());
      thread = folded.thread;
      unknownVersion = folded.unknownVersion;
      draft = null;
      notice = null;
      truncatedAtRequest = false;
      ready = true;
    },

    reset() {
      const c = call;
      if (c) {
        c.abortReason = "shutdown";
        c.ac.abort();
      }
      ready = false;
      thread = null;
      draft = null;
      notice = null;
      unknownVersion = false;
      truncatedAtRequest = false;
    },

    capabilities() {
      return ready && !teamConfined() ? { btw: 1 } : undefined;
    },

    snapshot,
    sendState,

    async handleCommand(cmd, origin = "browser") {
      switch (cmd.op) {
        case "ask":
          return ask(cmd.text ?? "", { fresh: false, origin });
        case "new":
          return newThread(cmd.text ?? "", origin);
        case "clear":
          return clearThread(origin);
        case "abort":
          return abortCall(origin);
        case "handoff_prepare":
          return prepare(cmd.mode === "summarize" ? "summarize" : "inject", cmd.instructions ?? "", origin);
        case "handoff_confirm":
          return confirm(cmd.handoffId, origin);
        default:
          return refuse("unknown_command", "unknown side-thread command", origin);
      }
    },

    async handlePrompt(cmd) {
      switch (cmd.kind) {
        case "ask":
          return ask(cmd.question, { fresh: false, origin: "prompt" });
        case "new":
          return newThread(cmd.question, "prompt");
        case "clear":
          return clearThread("prompt");
        case "handoff":
          return handoffNow(cmd.mode, cmd.instructions);
        default:
          return;
      }
    },

    noteRefusal(code, message) {
      refuse(code, message);
    },

    async whenIdle() {
      while (call) await call.done;
    },
  };
}
