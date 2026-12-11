/**
 * Session fixtures typed from the shared `DashboardSession`. The card is rendered at a fixed instant
 * (`now`), so relative times never drift. Paths, names and ids are invented.
 * See change: add-welcome-tutorial (task 5.3).
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";

export interface SessionCardFixture {
  session: DashboardSession;
  /** Epoch ms the card treats as "now" (elapsed / relative-time labels). */
  now: number;
  contextUsage?: { tokens: number; contextWindow: number };
}

const NOW = Date.UTC(2026, 0, 15, 10, 0, 0);
const CWD = "/Users/you/projects/acme-shop";

const base: DashboardSession = {
  id: "specimen-session-1",
  cwd: CWD,
  source: "dashboard",
  status: "idle",
  startedAt: NOW - 42 * 60_000,
  lastActivityAt: NOW - 3 * 60_000,
  name: "Add a coupon field to checkout",
  model: "anthropic/claude-sonnet-4",
  gitBranch: "feat/coupon-field",
  tokensIn: 48_200,
  tokensOut: 9_400,
  cost: 0.31,
  contextTokens: 61_000,
  contextWindow: 200_000,
};

export const SESSION_CARD_FIXTURES = {
  /** Agent finished; waiting for the next prompt. */
  idle: { session: base, now: NOW },
  /** Agent mid-turn with a tool running. */
  working: {
    session: { ...base, status: "streaming", currentTool: "bash", lastActivityAt: NOW - 2_000 },
    now: NOW,
  },
  /** Finished in the background; unread dot. */
  unread: { session: { ...base, unread: true, name: "Fix flaky cart test" }, now: NOW },
  /** Process exited; can be resumed. */
  ended: { session: { ...base, status: "ended", endedAt: NOW - 10 * 60_000, closedReason: "manual" }, now: NOW },
} satisfies Record<string, SessionCardFixture>;
