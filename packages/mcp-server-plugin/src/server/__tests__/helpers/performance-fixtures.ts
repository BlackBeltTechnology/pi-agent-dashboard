/**
 * Fixtures shared by `performance.test.ts` (blocking cases) and `performance.budget.test.ts` (timed cases).
 * See change: migrate-budget-assertions (B-mcps-02..08).
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { McpCaller } from "../../tokens.js";

export const caller: McpCaller = { kind: "device", deviceId: "d1", tier: "operate" };

/** Production-weight rows: `notifyLog` + `sessionFile` dominate the payload. */
export function realisticRows(n: number): DashboardSession[] {
  return Array.from({ length: n }, (_, i) =>
    ({
      id: `session-${i}`,
      source: "tui",
      status: i % 20 === 0 ? "active" : "ended",
      startedAt: 1_700_000_000_000 + i,
      endedAt: i % 20 === 0 ? undefined : 1_700_000_000_000 + i,
      hidden: false,
      cwd: `/Users/operator/Project/app-${i % 7}`,
      sessionFile: `/Users/operator/.pi/sessions/${"x".repeat(70)}-${i}.jsonl`,
      notifyLog: Array.from({ length: 20 }, (_, k) => ({
        notifyId: `n-${i}-${k}`,
        message: "assistant output line ".repeat(3),
      })),
    }) as DashboardSession,
  );
}
