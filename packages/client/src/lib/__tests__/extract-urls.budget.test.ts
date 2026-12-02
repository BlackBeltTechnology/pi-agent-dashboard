/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `extractRecentUrls` stays linear on 60 000 trailing `!` (CodeQL js/polynomial-redos): < 500 ms. The same hostile
 * input is asserted without a bound in the blocking `extract-urls.test.ts` (a hang still fails there under the
 * 15 s testTimeout).
 *
 * Split from `extract-urls.test.ts` (node-listed source, so this file is node-listed too).
 * See change: migrate-budget-assertions (B-client-04).
 */
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../chat/event-reducer.js";
import { extractRecentUrls } from "../preview/extract-urls.js";

function msg(content: string, id = String(Math.random())): ChatMessage {
  return { id, role: "assistant", content, timestamp: 0 } as ChatMessage;
}

describe("extractRecentUrls budget", () => {
  it("stays linear on a long run of trailing-strip characters (CodeQL js/polynomial-redos)", () => {
    const hostile = `https://a.test/${"!".repeat(60_000)}x`;
    const t0 = performance.now();
    expect(extractRecentUrls([msg(hostile)])).toEqual([hostile]);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});
