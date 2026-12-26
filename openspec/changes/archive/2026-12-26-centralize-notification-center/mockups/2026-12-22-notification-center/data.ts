// Fixtures in server shapes for the notification center mock.
import type { QuestionRow } from "@blackbelt-technology/pi-dashboard-shared/question-types.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { Fixtures } from "mock-site/kit";

const min = (n: number) => Date.now() - n * 60_000;
export const DASH = "/Users/robson/Project/pi-agent-dashboard";
export const SHOP = "/Users/robson/Project/shop-web";

const mk = (id: string, name: string, cwd: string, extra: Partial<DashboardSession> = {}): DashboardSession =>
  ({ id, name, cwd, source: "tui", status: "idle", startedAt: min(95), tokensIn: 52_000, tokensOut: 6_100, cost: 0.84, model: "anthropic/claude-opus-5-6", ...extra }) as DashboardSession;

export const SESSIONS: DashboardSession[] = [
  mk("s-bump", "plan-pi-core-bump", DASH, { status: "streaming", currentTool: "ask_user" }),
  mk("s-deploy", "Deploy staging proxy", DASH, { status: "streaming" }),
  mk("s-ntfy", "ship-batch #3", DASH, { unread: true, unreadAt: min(9), unreadReason: "turn_end" } as Partial<DashboardSession>),
  mk("s-cart", "Fix flaky cart test", SHOP, { unread: true, unreadAt: min(14), unreadReason: "crash" } as Partial<DashboardSession>),
];

export const QUESTIONS: QuestionRow[] = [{
  id: "q-7f3a", sessionId: "s-bump", sessionLabel: "plan-pi-core-bump", changeName: "bump-pi-core",
  preview: "Which pi-core version should the lockfile pin: 0.81.2 (latest) or 0.81.0 (the one CI tested)?",
  type: "select", askedAt: min(3), briefStatus: "provided",
}];

export const RUNS = [
  { cwd: `${DASH}/.worktrees/notification-center`, phase: "running" as const, startedAt: Date.now() - 48_000, lastLine: "pnpm install: resolved 2,114 packages" },
  { cwd: `${SHOP}/.worktrees/cart-totals`, phase: "running" as const, startedAt: Date.now() - 21_000, lastLine: "Copying .env.local" },
];
export const FAILED_RUN = { cwd: `${SHOP}/.worktrees/checkout-copy`, code: "HOOK_FAILED", message: "npm ci stopped: lock file out of date", stderr: "npm error code EUSAGE" };

/** The sudo password cache of one session, as `sudo_credential_cache` reports it. */
export const ACCESS = { sessionId: "s-deploy", name: "Deploy staging proxy", expiresAt: Date.now() + 4 * 60_000 };

export type Severity = "error" | "warning" | "success" | "info";
export interface HistoryEntry { id: number; variant: Severity; text: string; detail?: string; at: number }
export const RECENT: HistoryEntry[] = [
  { id: 4, variant: "error", text: "Setup of checkout-copy failed", detail: "npm ci stopped: lock file out of date", at: min(1) },
  { id: 3, variant: "success", text: "Committed 3f9a1c2 to develop", at: min(6) },
  { id: 2, variant: "warning", text: "Preview server restarted twice", at: min(22) },
  { id: 1, variant: "info", text: "Plugin flows updated to 0.13.0", at: min(41) },
];

export const fixtures = (): Fixtures => ({
  http: {
    "GET /api/git/worktree/init-status": () => ({ success: true, data: { hasHook: false, configured: true } }),
    "GET /api/git/status": () => ({ success: true, data: { dirtyCount: 0, unstaged: 0, staged: 0, untracked: 0 } }),
  },
});
