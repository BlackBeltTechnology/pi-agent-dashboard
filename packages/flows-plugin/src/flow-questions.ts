/**
 * Pure helpers over a run's parent-mailbox questions (`FlowState.questions`):
 * which questions are open / closed on a card, the nearest expiry, the
 * remaining-time format, the close line of a closed question, and the run's
 * waiting state. React-free so the reducer tests, the panel and the FLOWS
 * badge share one definition. See change: adopt-flow-parent-mailbox (D1).
 */
import type { FlowQuestionState, FlowState } from "./types.js";

/** Optional translator (`t(key, vars, fallback)`); English fallback when absent. */
type T = (key: string, vars: Record<string, string | number> | undefined, fallback: string) => string;
const en: T = (_k, _v, fallback) => fallback;

const all = (state: FlowState | null | undefined): FlowQuestionState[] => Object.values(state?.questions ?? {});

/** Does `q` belong to the card of `stepId` (item card when `itemIndex` is set,
 *  else the step's own card — item questions land on their item card)? */
function onCard(q: FlowQuestionState, stepId: string, itemIndex?: number): boolean {
  if (q.stepId !== stepId) return false;
  return itemIndex === undefined ? q.item === undefined : q.item?.index === itemIndex;
}

/** Open questions on one card. */
export function openQuestionsFor(state: FlowState | null | undefined, stepId: string, itemIndex?: number): FlowQuestionState[] {
  return all(state).filter((q) => !q.closed && onCard(q, stepId, itemIndex));
}

/** Closed questions on one card, in ask order. */
export function questionHistoryFor(state: FlowState | null | undefined, stepId: string, itemIndex?: number): FlowQuestionState[] {
  return all(state).filter((q) => q.closed && onCard(q, stepId, itemIndex));
}

/** Every open question of the run. */
export function openQuestions(state: FlowState | null | undefined): FlowQuestionState[] {
  return all(state).filter((q) => !q.closed);
}

/** Does step `stepId` (itself or any of its fan-out items) have an open question? */
export function stepAsks(state: FlowState | null | undefined, stepId: string): boolean {
  return all(state).some((q) => !q.closed && q.stepId === stepId);
}

/** Smallest `expiresAt` among open questions, or undefined. */
export function nearestExpiry(state: FlowState | null | undefined): number | undefined {
  let min: number | undefined;
  for (const q of openQuestions(state)) {
    if (typeof q.expiresAt === "number" && (min === undefined || q.expiresAt < min)) min = q.expiresAt;
  }
  return min;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Remaining time `expiresAt - now`: `<1m`, `Nm`, `Nh Mm`, `Nd Nh`, or `due` once passed. */
export function formatRemaining(expiresAt: number, now: number, t: T = en): string {
  const ms = expiresAt - now;
  if (ms < 0) return t("remainingDue", undefined, "due");
  if (ms < MIN) return t("remainingUnderMinute", undefined, "<1m");
  if (ms < HOUR) {
    const m = Math.floor(ms / MIN);
    return t("remainingMinutes", { m }, `${m}m`);
  }
  if (ms < DAY) {
    const h = Math.floor(ms / HOUR);
    const m = Math.floor((ms % HOUR) / MIN);
    return t("remainingHours", { h, m }, `${h}h ${m}m`);
  }
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / HOUR);
  return t("remainingDays", { d, h }, `${d}d ${h}h`);
}

const answerText = (a: string | string[] | undefined): string => (Array.isArray(a) ? a.join(", ") : (a ?? ""));

/** One-line close line of a closed question (spec table); "" while open. */
export function closeLine(q: FlowQuestionState, t: T = en): string {
  const c = q.closed;
  if (!c) return "";
  if (c.via === "cancel") return t("closeCancelled", undefined, "cancelled");
  const text = answerText(c.answer);
  if (c.via === "timeout") {
    return text
      ? t("closeTimedOutDefault", { answer: text }, `timed out, took default: ${text}`)
      : t("closeTimedOut", undefined, "timed out");
  }
  if (c.decide) return t("closeDecider", undefined, "sent to the fork decider");
  return text ? t("closeAnswered", { answer: text }, `answered: ${text}`) : t("closeAnsweredBare", undefined, "answered");
}

/** Options summary for the collapsed Question block. */
export function optionsSummary(options: string[] | undefined, t: T = en): string {
  if (!options || options.length === 0) return t("freeAnswer", undefined, "free answer");
  if (options.length <= 4 && options.every((o) => o.length <= 16)) return options.join(" · ");
  return t("nOptions", { n: options.length }, `${options.length} options`);
}

export interface WaitingState {
  /** `waiting`: every running card waits on a question; `mixed`: some still work. */
  kind: "waiting" | "mixed";
  /** Number of waiting cards (a step card, or a fan-out item card). */
  n: number;
}

/**
 * Whole-run waiting state. The unit is a card: a step card, or each item of a
 * fan-out group (the group parent counts through its items). A card waits
 * while it has an open question. With no open question → null; every running
 * card waits → `waiting`; else `mixed`. Only a running run can wait.
 */
export function waitingState(state: FlowState | null | undefined): WaitingState | null {
  if (state?.status !== "running") return null;
  const open = openQuestions(state);
  if (open.length === 0) return null;
  const waiting = new Set(open.map((q) => cardKey(q.stepId, q.item?.index)));
  const busy = runningCardKeys(state).filter((k) => !waiting.has(k)).length;
  return { kind: busy === 0 ? "waiting" : "mixed", n: waiting.size };
}

/** Card key: `<stepId>` or the fan-out item `<stepId>[<i>]`. */
const cardKey = (stepId: string | undefined, index?: number): string =>
  index === undefined ? `${stepId}` : `${stepId}[${index}]`;

/** Keys of every running card (a group parent counts through its items). */
function runningCardKeys(state: FlowState): string[] {
  const keys: string[] = [];
  for (const a of state.agents.values()) {
    const stepId = a.stepId || a.agentName;
    const items = state.groups?.[stepId];
    if (items && items.length > 0) {
      for (const i of items) if (i?.status === "running") keys.push(cardKey(stepId, i.itemIndex));
    } else if (a.status === "running") {
      keys.push(cardKey(stepId));
    }
  }
  return keys;
}
