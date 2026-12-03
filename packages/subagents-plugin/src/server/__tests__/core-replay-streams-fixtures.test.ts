// @vitest-environment node
/**
 * Moved from the core server suite (same assertions, subagents-specific blocks only): these assert the REAL
 * subagents store / delivery / replay-carry policies, which core suites no longer register (they use the
 * fixture plugin). Core keeps the generic remainder. See change: externalize-flows-and-subagents (task 5.2).
 */
/**
 * Task 1.2 — the fixtures are only trustworthy as an equivalence baseline if the
 * CURRENT (uncompacted) client reducer already turns each of them into a sane
 * `SessionState`. Asserted here once, so a failure in
 * `replay-compaction-equivalence.test.ts` can only mean the compaction is wrong.
 *
 * See change: compact-warm-replay-stream.
 */
import { describe, expect, it } from "vitest";
import { createInitialState, reduceEvent, type SessionState } from "../../../../client/src/lib/chat/event-reducer.js";
import "../../test-support/client-reducer-slice.js"; // the reducer's subagent_* arms are a plugin slice now (decouple-plugins-from-core)
import {
  plainMessageWindow,
  streamingTailWindow,
  subagentInterleavedWindow,
  textToolTextWindow,
  thinkingMessageWindow,
} from "../../../../server/src/__tests__/fixtures/replay-streams.js";
import type { StoredEvent } from "../../../../server/src/persistence/memory-event-store.js";

export function reduceAll(stored: StoredEvent[]): SessionState {
  return stored.reduce((s, e) => reduceEvent(s, e.event), createInitialState());
}

const roles = (s: SessionState) => s.messages.map((m) => m.role);
const contentOf = (s: SessionState, role: string) =>
  s.messages.filter((m) => m.role === role).map((m) => m.content);

describe("replay-stream fixtures reduce sanely with the current reducer", () => {

  it("subagent-interleaved → subagent state tracked, parent message finalized", () => {
    const s = reduceAll(subagentInterleavedWindow());
    expect(contentOf(s, "assistant")[0]).toBe("Delegating to a subagent, then summarizing.");
    expect(s.messages.some((m) => m.toolCallId === "call-sa")).toBe(true);
  });
});
