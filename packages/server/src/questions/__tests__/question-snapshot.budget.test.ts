/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * The snapshot builder caps assistant text / tool summary input before redacting (linear on hostile input):
 * < 500 ms. The blocking copy in `question-snapshot.test.ts` keeps the size cap without the bound.
 * `store`, `assistantEnd` and `tool` are copied from that file (three 8-line event-store fixtures).
 *
 * Split from `question-snapshot.test.ts`. See change: migrate-budget-assertions (add-pending-question-stack).
 */
import { describe, expect, it } from "vitest";
import { createMemoryEventStore } from "../../persistence/memory-event-store.js";
import { buildQuestionSnapshot, SNAPSHOT_ASSISTANT_TEXT_MAX } from "../question-snapshot.js";

// String/data caps raised: the production default truncates a field at 4000 chars.
const store = () => createMemoryEventStore(() => false, 32, 20000, 100_000, 1_000_000);

function assistantEnd(es: ReturnType<typeof store>, sid: string, text: string) {
  es.insertEvent(sid, {
    eventType: "message_end",
    timestamp: Date.now(),
    data: { message: { role: "assistant", content: text } },
  });
}
function tool(es: ReturnType<typeof store>, sid: string, name: string, args: unknown) {
  es.insertEvent(sid, {
    eventType: "tool_execution_start",
    timestamp: Date.now(),
    data: { toolCallId: `${name}-${Math.random()}`, toolName: name, args },
  });
}

describe("buildQuestionSnapshot — hostile input", () => {
  it("caps assistant text / tool summary input before redacting (linear on hostile input)", () => {
    const es = store();
    const hostile = "-----BEGIN PRIVATE KEY-----\n".repeat(200_000);
    assistantEnd(es, "s1", hostile);
    tool(es, "s1", "bash", { command: hostile });
    const t0 = performance.now();
    const snap = buildQuestionSnapshot({ eventStore: es, sessionId: "s1" });
    expect(performance.now() - t0).toBeLessThan(500);
    expect(snap.assistantText!.length).toBeLessThanOrEqual(SNAPSHOT_ASSISTANT_TEXT_MAX);
  });
});
