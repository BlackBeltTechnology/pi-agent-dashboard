/**
 * `makeSession` — a minimal `DashboardSession` fixture with overrides, shared by the blocking
 * `session-status-visuals.test.ts` and the nightly `session-status-visuals.budget.test.ts`.
 *
 * See change: migrate-budget-assertions (B-client-06).
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";

export function makeSession(overrides: Partial<DashboardSession> = {}): DashboardSession {
  return {
    id: "s1",
    cwd: "/tmp",
    source: "dashboard",
    status: "idle",
    startedAt: 0,
    ...overrides,
  } as DashboardSession;
}
