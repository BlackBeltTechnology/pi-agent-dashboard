/**
 * "To review" entries for the notification center: unread, settled sessions.
 *
 * Pure derivation from session fields (design D2). The predicate is spelled
 * out (NOT `deriveStatusShape`, whose error precedence would admit a
 * retrying-with-error session) so a session this browser's card shows as
 * working or needing input is never listed.
 * See change: add-review-rows-to-question-stack.
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { getSessionDisplayName } from "../session/session-display-name.js";
import { filterSessions } from "../session/session-grouping.js";
import { isChatRoutedAskUser } from "../session/session-status-visuals.js";

export type ReviewReason = "turn_end" | "crash" | "input";

export interface ReviewEntry {
  sessionId: string;
  label: string;
  changeName?: string;
  reason: ReviewReason;
  /** Epoch ms of the latest trigger; `undefined` ⇒ no age shown. */
  at?: number;
}

export interface ReviewEntryOptions {
  /** Sessions that already have a question row (they sit in "Needs you"). */
  questionSessionIds: ReadonlySet<string>;
  /** Sessions in provider-retry backoff (the card shows them as working). */
  retrySessionIds: ReadonlySet<string>;
}

const REASONS: ReadonlySet<string> = new Set(["turn_end", "crash", "input"]);

/** True when the session belongs in "To review" (see module comment). */
function isReviewCandidate(s: DashboardSession, { questionSessionIds, retrySessionIds }: ReviewEntryOptions): boolean {
  if (s.unread !== true || s.status === "ended") return false;
  if (filterSessions([s], false, false).length !== 1) return false;
  if (s.status === "streaming" || s.resuming || s.compacting) return false;
  if (retrySessionIds.has(s.id) || questionSessionIds.has(s.id)) return false;
  if (isChatRoutedAskUser(s)) return false;
  // Any other tool name renders the card as working.
  if (s.currentTool) return false;
  return true;
}

/** First finite number: malformed persisted metadata must never render as "NaN". */
function firstFinite(...times: Array<number | undefined>): number | undefined {
  return times.find((t) => typeof t === "number" && Number.isFinite(t));
}

/** Newest first; entries without a time sort last. */
export function deriveReviewEntries(sessions: readonly DashboardSession[], opts: ReviewEntryOptions): ReviewEntry[] {
  const entries: ReviewEntry[] = [];
  for (const s of sessions) {
    if (!isReviewCandidate(s, opts)) continue;
    const change = s.openspecChange ?? s.attachedProposal ?? undefined;
    entries.push({
      sessionId: s.id,
      label: getSessionDisplayName(s),
      ...(change ? { changeName: change } : {}),
      reason: s.unreadReason && REASONS.has(s.unreadReason) ? s.unreadReason : "turn_end",
      at: firstFinite(s.unreadAt, s.lastSettledAt, s.lastActivityAt),
    });
  }
  // Two missing times compare equal (a bare `-Infinity - -Infinity` is NaN).
  return entries.sort((a, b) => (a.at === b.at ? 0 : a.at === undefined ? 1 : b.at === undefined ? -1 : b.at - a.at));
}
