/**
 * Side thread (`/btw`) — shared types, persisted payload, fold and command
 * parsing. Pure: no I/O. Used by bridge (controller + hydration), server
 * (gate + relay + replay) and client (lane + composer interception).
 *
 * The persisted record type `dashboard.btw` is core-reserved: never LLM
 * context, never a chat row. See change: add-btw-side-thread (design D3).
 */

/** Core-reserved custom entry type for side-thread records. */
export const BTW_ENTRY_TYPE = "dashboard.btw";

/** Prefix that makes a custom entry type core-reserved (plugins may not declare it). */
export const CORE_RESERVED_ENTRY_PREFIX = "dashboard.";

/** True for a custom type no plugin may declare in `replayEntryTypes`. */
export function isCoreReservedEntryType(customType: unknown): boolean {
  return typeof customType === "string" && customType.startsWith(CORE_RESERVED_ENTRY_PREFIX);
}

export type BtwOp = "ask" | "new" | "clear" | "abort" | "handoff_prepare" | "handoff_confirm";
export type BtwHandoffMode = "inject" | "summarize";
export type BtwTurnStatus = "done" | "stopped" | "error";
export type BtwDelivery = "queued" | "sent";

// ── Persisted payload v1 ─────────────────────────────────────────────

interface BtwRecordBase {
  v: 1;
  threadId: string;
  /** ISO time. */
  at: string;
}

export interface BtwSeedRecord extends BtwRecordBase {
  kind: "seed";
  /** Entry id the copy was taken at (`null` for an empty session). */
  copiedAtEntryId: string | null;
  /** Main-session user-message count on the active branch at copy time. */
  copiedUserTurns: number;
  mainTurnInProgress: boolean;
  truncated: boolean;
  /** Serialized seed transcript (design D4). */
  transcript: string;
}

export interface BtwTurnRecord extends BtwRecordBase {
  kind: "turn";
  turnId: string;
  question: string;
  answer: string;
  status: BtwTurnStatus;
  /** Error class only, never provider text with content. */
  error?: string;
  /** `provider/id`. */
  model: string;
  /** Input tokens the provider reported for this turn (lane display only). */
  inputTokens?: number;
}

export interface BtwHandoffRecord extends BtwRecordBase {
  kind: "handoff";
  handoffId: string;
  mode: BtwHandoffMode;
  /** Last exchange included. */
  upToTurnId: string;
  /** Exactly the text sent to the main agent. */
  text: string;
  delivery: BtwDelivery;
}

export interface BtwClearedRecord extends BtwRecordBase {
  kind: "cleared";
}

export type BtwRecord = BtwSeedRecord | BtwTurnRecord | BtwHandoffRecord | BtwClearedRecord;

// ── Folded thread ────────────────────────────────────────────────────

export interface BtwSeed {
  copiedAtEntryId: string | null;
  copiedUserTurns: number;
  mainTurnInProgress: boolean;
  truncated: boolean;
  at: string;
}

export interface BtwTurn {
  turnId: string;
  question: string;
  answer: string;
  status: BtwTurnStatus;
  error?: string;
  model: string;
  inputTokens?: number;
  at: string;
  /** True once a hand-off marker covers this exchange. */
  sentToMain: boolean;
}

export interface BtwHandoffMarker {
  handoffId: string;
  mode: BtwHandoffMode;
  upToTurnId: string;
  delivery: BtwDelivery;
  at: string;
}

/** Browser-facing thread (no seed transcript — it can be large). */
export interface BtwThreadView {
  threadId: string;
  seed: BtwSeed;
  turns: BtwTurn[];
  handoffs: BtwHandoffMarker[];
}

/** Bridge-side thread: the view plus the seed transcript and hand-off texts. */
export interface BtwThread extends BtwThreadView {
  transcript: string;
}

export interface BtwFoldResult {
  thread: BtwThread | null;
  /** True when at least one record had an unknown `v` (ignored). */
  unknownVersion: boolean;
}

function isObj(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object";
}

/** Validate one record's shape. Returns null for malformed or unknown-version data. */
export function parseBtwRecord(data: unknown): BtwRecord | null {
  if (!isObj(data) || data.v !== 1 || typeof data.threadId !== "string") return null;
  const at = typeof data.at === "string" ? data.at : "";
  switch (data.kind) {
    case "seed":
      if (typeof data.transcript !== "string") return null;
      return {
        v: 1, threadId: data.threadId, at, kind: "seed",
        copiedAtEntryId: typeof data.copiedAtEntryId === "string" ? data.copiedAtEntryId : null,
        copiedUserTurns: typeof data.copiedUserTurns === "number" ? data.copiedUserTurns : 0,
        mainTurnInProgress: data.mainTurnInProgress === true,
        truncated: data.truncated === true,
        transcript: data.transcript,
      };
    case "turn":
      if (typeof data.turnId !== "string" || typeof data.question !== "string" || typeof data.answer !== "string") return null;
      if (data.status !== "done" && data.status !== "stopped" && data.status !== "error") return null;
      return {
        v: 1, threadId: data.threadId, at, kind: "turn",
        turnId: data.turnId, question: data.question, answer: data.answer, status: data.status,
        ...(typeof data.error === "string" ? { error: data.error } : {}),
        model: typeof data.model === "string" ? data.model : "",
        ...(typeof data.inputTokens === "number" ? { inputTokens: data.inputTokens } : {}),
      };
    case "handoff":
      if (typeof data.handoffId !== "string" || typeof data.upToTurnId !== "string" || typeof data.text !== "string") return null;
      if (data.mode !== "inject" && data.mode !== "summarize") return null;
      return {
        v: 1, threadId: data.threadId, at, kind: "handoff",
        handoffId: data.handoffId, mode: data.mode, upToTurnId: data.upToTurnId, text: data.text,
        delivery: data.delivery === "sent" ? "sent" : "queued",
      };
    case "cleared":
      return { v: 1, threadId: data.threadId, at, kind: "cleared" };
    default:
      return null;
  }
}

/**
 * Fold every `dashboard.btw` custom entry, in session-file order, into the
 * current thread. Session-scoped: pass ALL session entries (not only the
 * active branch). The latest `seed` starts a thread; `turn` / `handoff`
 * records with its `threadId` extend it; `cleared` ends it. Unknown `v` and
 * malformed records are ignored.
 */
export function foldBtwEntries(entries: readonly unknown[]): BtwFoldResult {
  let thread: BtwThread | null = null;
  let unknownVersion = false;
  for (const e of entries) {
    if (!isObj(e) || e.type !== "custom" || e.customType !== BTW_ENTRY_TYPE) continue;
    const rec = parseBtwRecord(e.data);
    if (!rec) {
      if (isObj(e.data) && e.data.v !== 1) unknownVersion = true;
      continue;
    }
    thread = applyBtwRecord(thread, rec);
  }
  return { thread, unknownVersion };
}

/** Apply one record to a thread (pure; returns a new object when changed). */
export function applyBtwRecord(thread: BtwThread | null, rec: BtwRecord): BtwThread | null {
  if (rec.kind === "seed") {
    return {
      threadId: rec.threadId,
      transcript: rec.transcript,
      seed: {
        copiedAtEntryId: rec.copiedAtEntryId,
        copiedUserTurns: rec.copiedUserTurns,
        mainTurnInProgress: rec.mainTurnInProgress,
        truncated: rec.truncated,
        at: rec.at,
      },
      turns: [],
      handoffs: [],
    };
  }
  if (!thread || thread.threadId !== rec.threadId) return thread;
  if (rec.kind === "cleared") return null;
  if (rec.kind === "turn") {
    const turn: BtwTurn = {
      turnId: rec.turnId, question: rec.question, answer: rec.answer, status: rec.status,
      ...(rec.error !== undefined ? { error: rec.error } : {}),
      model: rec.model,
      ...(rec.inputTokens !== undefined ? { inputTokens: rec.inputTokens } : {}),
      at: rec.at, sentToMain: false,
    };
    return { ...thread, turns: [...thread.turns, turn] };
  }
  // handoff marker: mark every turn up to upToTurnId as sent.
  const idx = thread.turns.findIndex((t) => t.turnId === rec.upToTurnId);
  const turns = idx < 0 ? thread.turns : thread.turns.map((t, i) => (i <= idx ? { ...t, sentToMain: true } : t));
  return {
    ...thread,
    turns,
    handoffs: [...thread.handoffs, {
      handoffId: rec.handoffId, mode: rec.mode, upToTurnId: rec.upToTurnId, delivery: rec.delivery, at: rec.at,
    }],
  };
}

/** Strip the seed transcript for the browser. */
export function toBtwThreadView(thread: BtwThread | null): BtwThreadView | null {
  if (!thread) return null;
  const { transcript: _t, ...view } = thread;
  return view;
}

/** Turns after the last hand-off marker (what `inject` / `summarize` would send). */
export function turnsSinceLastHandoff<T extends { sentToMain: boolean }>(turns: readonly T[]): T[] {
  let last = -1;
  for (let i = 0; i < turns.length; i++) if (turns[i].sentToMain) last = i;
  return turns.slice(last + 1);
}

// ── Staleness (design D5) ────────────────────────────────────────────

export type BtwStaleness = { turnsSince: number } | { otherBranch: true };

/**
 * Main-session user messages on the active branch after the copy point.
 * `branchEntries` = the active branch, root → leaf. A null copy point (empty
 * session at copy time) counts every user message on the branch.
 */
export function computeBtwStaleness(seed: Pick<BtwSeed, "copiedAtEntryId">, branchEntries: readonly unknown[]): BtwStaleness {
  let counting = seed.copiedAtEntryId === null;
  let n = 0;
  for (const e of branchEntries) {
    if (!isObj(e)) continue;
    if (!counting) {
      if (e.id === seed.copiedAtEntryId) counting = true;
      continue;
    }
    if (e.type === "message" && isObj(e.message) && e.message.role === "user") n++;
  }
  return counting ? { turnsSince: n } : { otherBranch: true };
}

// ── Live state snapshot (bridge → server → browser) ──────────────────

export interface BtwInFlight {
  /** Turn id (for a summary draft: the draft's pseudo turn id). */
  turnId: string;
  kind: "turn" | "summary";
  question: string;
  partial: string;
  /** Seq of the last delta folded into `partial` (0 = none yet). */
  seq: number;
  startedAt: number;
}

export interface BtwHandoffDraft {
  handoffId: string;
  mode: BtwHandoffMode;
  text: string;
  upToTurnId: string;
  /** Predicted delivery at prepare time. */
  delivery: BtwDelivery;
}

export type BtwNoticeCode =
  | "busy"
  | "thread_changed"
  | "nothing_new"
  | "queue_full"
  | "thread_too_long"
  | "rate_limited"
  | "model_unavailable"
  | "summary_failed"
  | "unavailable"
  | "unknown_command"
  | "text_only"
  | "no_thread"
  | "no_draft";

export interface BtwNotice {
  code: BtwNoticeCode;
  message: string;
  /** Monotonic id so a client shows each notice once. */
  id: number;
}

export interface BtwStateSnapshot {
  thread: BtwThreadView | null;
  inFlight: BtwInFlight | null;
  draft: BtwHandoffDraft | null;
  busy: boolean;
  staleness: BtwStaleness | null;
  notice?: BtwNotice | null;
  /** Set by the server when the bridge was lost mid-answer (design D8). */
  interrupted?: { turnId: string; partial: string } | null;
  /** A record with an unknown payload version was ignored. */
  unknownVersion?: boolean;
}

export function emptyBtwState(): BtwStateSnapshot {
  return { thread: null, inFlight: null, draft: null, busy: false, staleness: null };
}

/** Event type of the replay snapshot event (state-replay core path). */
export const BTW_STATE_EVENT = "btw_state";

// ── Command parsing ──────────────────────────────────────────────────

export type ParsedBtwCommand =
  | { kind: "ask"; question: string }
  | { kind: "open" }
  | { kind: "new"; question: string }
  | { kind: "clear" }
  | { kind: "handoff"; mode: BtwHandoffMode; instructions: string }
  | { kind: "unknown"; sub: string };

/** True for a command name `btw` or `btw:<anything>` (dashboard-native, filtered). */
export function isBtwCommandName(name: unknown): boolean {
  return typeof name === "string" && (name === "btw" || name.startsWith("btw:"));
}

/**
 * Parse `send_prompt` text whose first token is `/btw` or `/btw:<sub>`.
 * Returns null when the text is not a side-thread command (e.g. `/btwx`).
 * Whitespace after the first token (including newlines) separates the
 * argument; a multi-line question is kept verbatim (trimmed).
 */
export function parseBtwCommand(text: string): ParsedBtwCommand | null {
  if (typeof text !== "string") return null;
  const s = text.replace(/^\s+/, "");
  const m = /^\/btw(?::([^\s]*))?(?=\s|$)/.exec(s);
  if (!m) return null;
  const sub = m[1];
  const rest = s.slice(m[0].length).trim();
  if (sub === undefined) return rest ? { kind: "ask", question: rest } : { kind: "open" };
  switch (sub) {
    case "new": return { kind: "new", question: rest };
    case "clear": return { kind: "clear" };
    case "inject": return { kind: "handoff", mode: "inject", instructions: rest };
    case "summarize": return { kind: "handoff", mode: "summarize", instructions: rest };
    default: return { kind: "unknown", sub };
  }
}

/** True when `text` is a side-thread command (any form, incl. unknown subcommands). */
export function isBtwCommandText(text: unknown): boolean {
  return typeof text === "string" && parseBtwCommand(text) !== null;
}
