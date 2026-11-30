/**
 * Ask session — per-session external store of the `flow.ask-session` requests
 * this page sent and the questions pi-flows confirmed it posted. Read with
 * `useSyncExternalStore`, so the panel, the agent cards and the FLOWS badge
 * (different trees) share one state, and collapsing the cards keeps it.
 *
 * A click records a request (`requestId` = `a-` + 12 `[a-z0-9]`), sends
 * `plugin_action flow.ask-session { questionId, requestId }` and disables the
 * button. A `flow_ask_session_result` for a known `requestId` marks its
 * `posted` ids sent (late results within 60 s count). No result after 5 s →
 * `no confirmation`; the button re-enables 30 s after the click (the server
 * throttle). Closed questions are pruned, a session is dropped once it has no
 * open question, and every timer is cleared on prune. Page-scoped: never
 * persisted. See change: adopt-flow-parent-mailbox (D5).
 */
import { usePluginSend, useSessionEvents } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { openQuestions } from "../flow-questions.js";
import type { FlowState } from "../types.js";

export const ASK_NO_CONFIRMATION_MS = 5_000;
export const ASK_RETRY_MS = 30_000;
export const ASK_REQUEST_TTL_MS = 60_000;

type Phase = "pending" | "unconfirmed" | "retry";

interface AskRequest {
  questionId: string;
  at: number;
  phase: Phase;
  timers: ReturnType<typeof setTimeout>[];
}

/** Immutable per-session snapshot (a new object on every change). */
export interface AskSnapshot {
  readonly sent: ReadonlySet<string>;
  /** Latest request phase per question id. */
  readonly phase: ReadonlyMap<string, Phase>;
}

export type AskNote = "unread" | "sent" | "no-confirmation";
export interface AskView {
  note: AskNote;
  disabled: boolean;
  sent: boolean;
}

interface SessionAsk {
  sent: Set<string>;
  requests: Map<string, AskRequest>;
  snapshot: AskSnapshot;
}

const EMPTY: AskSnapshot = Object.freeze({ sent: new Set<string>(), phase: new Map<string, Phase>() });
const sessions = new Map<string, SessionAsk>();
const listeners = new Map<string, Set<() => void>>();

function rebuild(sessionId: string, s: SessionAsk): void {
  const phase = new Map<string, Phase>();
  const latest = new Map<string, number>();
  for (const r of s.requests.values()) {
    if ((latest.get(r.questionId) ?? -1) <= r.at) {
      latest.set(r.questionId, r.at);
      phase.set(r.questionId, r.phase);
    }
  }
  s.snapshot = { sent: new Set(s.sent), phase };
  for (const l of listeners.get(sessionId) ?? []) l();
}

function sessionOf(sessionId: string): SessionAsk {
  let s = sessions.get(sessionId);
  if (!s) {
    s = { sent: new Set(), requests: new Map(), snapshot: EMPTY };
    sessions.set(sessionId, s);
  }
  return s;
}

function dropRequest(s: SessionAsk, requestId: string): void {
  const r = s.requests.get(requestId);
  if (!r) return;
  for (const t of r.timers) clearTimeout(t);
  s.requests.delete(requestId);
}

/** Fresh request id: `a-` + 12 lowercase letters / digits. */
export function newRequestId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let out = "a-";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

export function getAskSnapshot(sessionId: string): AskSnapshot {
  return sessions.get(sessionId)?.snapshot ?? EMPTY;
}

export function subscribeAsk(sessionId: string, fn: () => void): () => void {
  let set = listeners.get(sessionId);
  if (!set) {
    set = new Set();
    listeners.set(sessionId, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
  };
}

/** Button / note state of one question. */
export function askView(snap: AskSnapshot, questionId: string): AskView {
  if (snap.sent.has(questionId)) return { note: "sent", disabled: true, sent: true };
  const p = snap.phase.get(questionId);
  if (p === "pending") return { note: "unread", disabled: true, sent: false };
  if (p === "unconfirmed") return { note: "no-confirmation", disabled: true, sent: false };
  if (p === "retry") return { note: "no-confirmation", disabled: false, sent: false };
  return { note: "unread", disabled: false, sent: false };
}

/** Send one `flow.ask-session` per id (one request each). */
export function askSession(sessionId: string, questionIds: readonly string[], send: (msg: unknown) => unknown): void {
  if (questionIds.length === 0) return;
  const s = sessionOf(sessionId);
  for (const questionId of questionIds) {
    const requestId = newRequestId();
    const req: AskRequest = { questionId, at: Date.now(), phase: "pending", timers: [] };
    const setPhase = (phase: Phase) => () => {
      if (!s.requests.has(requestId)) return;
      req.phase = phase;
      rebuild(sessionId, s);
    };
    req.timers.push(
      setTimeout(setPhase("unconfirmed"), ASK_NO_CONFIRMATION_MS),
      setTimeout(setPhase("retry"), ASK_RETRY_MS),
      setTimeout(() => {
        dropRequest(s, requestId);
        rebuild(sessionId, s);
      }, ASK_REQUEST_TTL_MS),
    );
    s.requests.set(requestId, req);
    try {
      void Promise.resolve(
        send({ type: "plugin_action", pluginId: "flows", sessionId, action: "flow.ask-session", payload: { questionId, requestId } }),
      ).catch((err: unknown) => console.error("[flows-plugin] ask-session send failed:", err));
    } catch (err) {
      console.error("[flows-plugin] ask-session send failed:", err);
    }
  }
  rebuild(sessionId, s);
}

/** Fold a `flow_ask_session_result { posted, requestId }`; unknown ids are ignored. */
export function handleAskResult(sessionId: string, data: Record<string, unknown> | undefined): void {
  const s = sessions.get(sessionId);
  const requestId = data?.requestId;
  if (!s || typeof requestId !== "string" || !s.requests.has(requestId)) return;
  const posted = Array.isArray(data?.posted) ? data.posted.filter((x): x is string => typeof x === "string") : [];
  for (const id of posted) s.sent.add(id);
  if (posted.length > 0) dropRequest(s, requestId);
  rebuild(sessionId, s);
}

/** Keep only the still-open questions; none open → drop the session. */
export function pruneAsk(sessionId: string, openIds: ReadonlySet<string>): void {
  const s = sessions.get(sessionId);
  if (!s) return;
  if (openIds.size === 0) {
    for (const id of [...s.requests.keys()]) dropRequest(s, id);
    sessions.delete(sessionId);
    for (const l of listeners.get(sessionId) ?? []) l();
    return;
  }
  let changed = false;
  for (const [id, r] of [...s.requests]) {
    if (!openIds.has(r.questionId)) {
      dropRequest(s, id);
      changed = true;
    }
  }
  for (const q of [...s.sent]) {
    if (!openIds.has(q)) {
      s.sent.delete(q);
      changed = true;
    }
  }
  if (changed) rebuild(sessionId, s);
}

/** Open question ids across runs (deduped). */
export function openQuestionIds(states: Iterable<FlowState | null | undefined>): string[] {
  const ids = new Set<string>();
  for (const st of states) for (const q of openQuestions(st)) ids.add(q.id);
  return [...ids];
}

/** Tests: clear every session and timer. */
export function __resetAskStoreForTests(): void {
  for (const s of sessions.values()) for (const id of [...s.requests.keys()]) dropRequest(s, id);
  sessions.clear();
  listeners.clear();
}

/**
 * The session's Ask session state: the snapshot, `view(id)`, `ask(ids)` (sends
 * only ids that are neither sent nor pending) and `unsent(ids)`. Folds
 * `flow_ask_session_result` from the session stream and prunes closed
 * questions (`openIds`: the union of every shown run's open questions; see
 * `openQuestionIds`). The caller supplies them so no second flow reduction runs.
 */
export function useAskSession(sessionId: string | undefined, openIds: readonly string[]) {
  const sid = sessionId ?? "";
  const send = usePluginSend();
  const subscribe = useCallback((fn: () => void) => subscribeAsk(sid, fn), [sid]);
  const snap = useSyncExternalStore(subscribe, () => getAskSnapshot(sid), () => EMPTY);
  const events = useSessionEvents(sid);

  useEffect(() => {
    if (!sid) return;
    for (const e of events) {
      if (e.eventType === "flow_ask_session_result") handleAskResult(sid, e.data as Record<string, unknown>);
    }
  }, [sid, events]);

  const openKey = useMemo(() => [...new Set(openIds)].sort().join("\u0000"), [openIds]);
  useEffect(() => {
    if (!sid) return;
    pruneAsk(sid, new Set(openKey ? openKey.split("\u0000") : []));
  }, [sid, openKey]);

  const unsent = useCallback((ids: readonly string[]) => ids.filter((id) => !askView(snap, id).disabled), [snap]);
  const ask = useCallback(
    (ids: readonly string[]) => {
      if (!sid) return;
      askSession(sid, unsent(ids), send);
    },
    [sid, send, unsent],
  );
  const view = useCallback((id: string) => askView(snap, id), [snap]);
  return { snap, view, ask, unsent };
}
