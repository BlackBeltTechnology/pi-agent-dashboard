/**
 * Quality filter = terminal-state success detector (research Part 4.6).
 * Reuses `episodeVerifiedGood`; this module only trims correction-terminated
 * tails first, keeps error->same-tool->fix recovery episodes and scores complexity.
 */

import { isCorrection } from "../segment.js";
import { episodeVerifiedGood } from "../signals.js";
import type { Episode, Turn } from "../types.js";
import type { SuccessLabel } from "./types.js";

export type DropReason = "no-prompt" | "correction-tail" | "unverified-terminal" | "low-score";

export interface QualityVerdict {
  keep: boolean;
  reason?: DropReason;
  /** Turns after the correction-tail trim. */
  turns: Turn[];
  label: SuccessLabel;
  score: number;
  taskType: string;
  /** Indices (into `turns`) of assistant turns a user immediately corrected: never a target. */
  badTargets: Set<number>;
}

/**
 * A user turn matching the correction lexicon right after the terminal assistant
 * action means that action was wrong: drop the correction and that action
 * (the last assistant turn plus its tool results).
 */
export function trimCorrectionTail(turns: Turn[]): { turns: Turn[]; trimmed: boolean } {
  const last = turns[turns.length - 1];
  if (!(last?.role === "user" && isCorrection(last.text))) return { turns, trimmed: false };
  let i = turns.length - 2;
  while (i >= 0 && turns[i].role === "toolResult") i--;
  const cut = i >= 0 && turns[i].role === "assistant" ? i : turns.length - 1;
  return { turns: turns.slice(0, cut), trimmed: true };
}

function callNames(turns: Turn[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const t of turns) for (const c of t.toolCalls) names.set(c.id, c.name);
  return names;
}

/** An error result for tool X followed later by a non-error result for the same tool. */
export function hasRecovery(turns: Turn[]): boolean {
  const names = callNames(turns);
  const failed = new Set<string>();
  for (const t of turns) {
    for (const r of t.toolResults) {
      const name = r.toolName ?? names.get(r.toolCallId);
      if (!name) continue; // unknown tool: never infer a recovery from it
      if (r.isError) failed.add(name);
      // `=== false`: a result with no `isError` flag is unknown, not a recovery. See change: add-session-step-table.
      else if (r.isError === false && failed.has(name)) return true;
    }
  }
  return false;
}

function toolCallCount(turns: Turn[]): number {
  return turns.reduce((n, t) => n + t.toolCalls.length, 0);
}

/** Deterministic complexity: tool calls (cap 10) + recovery (3) + reasoning depth (cap 3). */
export function complexityScore(turns: Turn[]): number {
  const thinking = turns.reduce((n, t) => n + (t.thinking?.length ?? 0), 0);
  return (
    Math.min(toolCallCount(turns), 10) +
    (hasRecovery(turns) ? 3 : 0) +
    Math.min(Math.floor(thinking / 1000), 3)
  );
}

/** Most-called tool name, or "chat" when the episode used no tools. */
export function taskTypeOf(turns: Turn[]): string {
  const counts = new Map<string, number>();
  for (const t of turns) for (const c of t.toolCalls) counts.set(c.name, (counts.get(c.name) ?? 0) + 1);
  let best = "chat";
  let bestN = 0;
  for (const [name, n] of [...counts].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (n > bestN) [best, bestN] = [name, n];
  }
  return best;
}

function correctedTargets(turns: Turn[]): Set<number> {
  const bad = new Set<number>();
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].role !== "assistant") continue;
    let j = i + 1;
    while (j < turns.length && turns[j].role === "toolResult") j++;
    if (j < turns.length && turns[j].role === "user" && isCorrection(turns[j].text)) bad.add(i);
  }
  return bad;
}

export function assessEpisode(ep: Episode, minScore = 0): QualityVerdict {
  const { turns, trimmed } = trimCorrectionTail(ep.turns);
  const base = {
    turns,
    label: "clean" as SuccessLabel,
    score: 0,
    taskType: taskTypeOf(turns),
    badTargets: correctedTargets(turns),
  };
  if (trimmed && !turns.some((t) => t.role === "assistant")) {
    return { ...base, keep: false, reason: "correction-tail" };
  }
  if (turns[0]?.role !== "user") return { ...base, keep: false, reason: "no-prompt" };
  if (!episodeVerifiedGood(turns)) return { ...base, keep: false, reason: "unverified-terminal" };

  const last = turns[turns.length - 1];
  const label: SuccessLabel = hasRecovery(turns)
    ? "recovery"
    : last.role === "user"
      ? "user-confirmed"
      : "clean";
  const score = complexityScore(turns);
  if (score < minScore) return { ...base, label, score, keep: false, reason: "low-score" };
  return { ...base, label, score, keep: true };
}
