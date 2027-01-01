/**
 * Review list for `session-card-badge` claims: every in-repo claim needs a row
 * saying why its badge is about ONE session. Machine-wide state repeats on every
 * card there; it belongs in `app-bar-status`. Checked by
 * `__tests__/session-card-badge-review.test.ts`.
 * See change: add-app-bar-status-slot (D7).
 */
export interface CardBadgeReviewRow {
  pluginId: string;
  component: string;
  /** Why the badge is per-session. */
  reason: string;
}

export const SESSION_CARD_BADGE_REVIEW: readonly CardBadgeReviewRow[] = [
  { pluginId: "agent-teams", component: "TeamBadge", reason: "shows the session's own role in its team (lead or member)" },
  { pluginId: "automation", component: "AutomationBadge", reason: "marks a session that an automation started" },
  { pluginId: "goal", component: "GoalChip", reason: "shows the goal set in this session, derived from its events" },
];

type Claim = Pick<CardBadgeReviewRow, "pluginId" | "component">;

const same = (a: Claim) => (b: Claim) => a.pluginId === b.pluginId && a.component === b.component;

/** One message per unreviewed claim and per row without a claim; empty = reviewed. */
export function cardBadgeReviewProblems(claims: readonly Claim[], rows: readonly CardBadgeReviewRow[]): string[] {
  return [
    ...claims
      .filter((c) => !rows.some(same(c)))
      .map(
        (c) =>
          `${c.pluginId}: "${c.component}" claims session-card-badge without a row in SESSION_CARD_BADGE_REVIEW. ` +
          "Add one saying why it is per-session, or claim app-bar-status for machine-wide state.",
      ),
    ...rows
      .filter((r) => !claims.some(same(r)))
      .map((r) => `SESSION_CARD_BADGE_REVIEW row ${r.pluginId} / ${r.component} matches no session-card-badge claim; remove it.`),
  ];
}
