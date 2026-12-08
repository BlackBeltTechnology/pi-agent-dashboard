/**
 * Functional cases of the performance suite (test-plan P1-P4). The timed budgets (p95 / amortized / heap-growth
 * bounds, thresholds from design.md Decision 12) live in `performance.budget.test.ts`; this file keeps the
 * soak canary, the re-mint churn and the default-page payload size (byte size, not a time budget).
 * See change: migrate-budget-assertions (B-mcps-02..08).
 *
 * Each test asserts the work ACTUALLY HAPPENED (delivered events, 25 real weighted rows), so none passes
 * vacuously.
 */

import { describe, expect, it } from "vitest";
import { listSessions } from "../list-sessions.js";
import { type EventSource, type StreamSink, SubscriptionRegistry } from "../streaming.js";
import { McpTokenRegistry } from "../tokens.js";
import { caller, realisticRows } from "./helpers/performance-fixtures.js";

describe("P4 — soak leaves no growth (listener count back to baseline)", () => {
  it("returns to baseline after sustained churn under continuous events", () => {
    const handlers = new Set<(sessionId: string, payload: unknown) => void>();
    const source: EventSource = {
      onEvent(handler) {
        handlers.add(handler);
        return () => handlers.delete(handler);
      },
    };
    const registry = new SubscriptionRegistry();
    const baseline = handlers.size;

    let delivered = 0;
    for (let cycle = 0; cycle < 500; cycle += 1) {
      const sink: StreamSink = {
        write: () => {
          delivered += 1;
          return true;
        },
        end: () => {},
      };
      const sub = registry.open(source, ["session-soak"], sink, caller);
      for (let e = 0; e < 20; e += 1) {
        for (const h of handlers) h("session-soak", { e });
      }
      sub.close();
    }

    // Non-vacuous: events really flowed during the soak.
    expect(delivered).toBe(500 * 20);
    // The leak canary.
    expect(handlers.size).toBe(baseline);
    expect(registry.size).toBe(0);
  });
});

describe("P2 — the registry stays bounded under re-mint churn and resolve stays cheap", () => {
  it("200 re-mints for one session leave exactly ONE row (D4 replacement)", () => {
    const tokens = new McpTokenRegistry();
    let live = "";
    for (let i = 0; i < 200; i += 1) live = tokens.mintForSession("session-a");
    expect(tokens.size).toBe(1);
    // The registry honours exactly the freshest token.
    expect(tokens.resolve(live)).toEqual({ kind: "session", sessionId: "session-a", tier: "control" });
  });
});

// ── list_sessions payload budget (change: paginate-mcp-list-sessions, test-plan P1) ──
// A default page < 64 KB (byte size). The 10x-store latency budget is in `performance.budget.test.ts`.

describe("P1 — the default page stays within its payload budget (< 64 KB)", () => {
  it("serializes a 538-row store's default page under 64 KB", () => {
    const envelope = listSessions(realisticRows(538));
    const bytes = Buffer.byteLength(JSON.stringify(envelope), "utf8");

    // Non-vacuous: 25 DISTINCT real rows were serialized, not an empty page.
    // No payload floor: this is a budget (`< 64 KB`), and a floor would fail a
    // future row-weight trim (the documented non-goal follow-up) rather than a
    // regression.
    expect(envelope.sessions).toHaveLength(25);
    expect(envelope.total).toBe(538);
    expect(new Set(envelope.sessions.map((s) => s.id)).size).toBe(25);
    expect(bytes).toBeLessThan(64 * 1024);
  });
});
