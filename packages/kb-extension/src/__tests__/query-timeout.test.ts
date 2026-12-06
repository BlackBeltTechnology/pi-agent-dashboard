// resolveQueryTimeoutMs stayed in kb-extension when the query-worker host moved to
// packages/kb (task 8.0); this is test-plan #W7 of bound-kb-proximity-search, verbatim.
// See change: context-manager-kernel.
import { describe, expect, it } from "vitest";
import { resolveQueryTimeoutMs } from "../reindex.js";

describe("KB_QUERY_TIMEOUT_MS", () => {
  it("W7: resolveQueryTimeoutMs parses strictly and clamps to [1000, 600000]", () => {
    const cases: Array<[string | undefined, number]> = [
      [undefined, 60000], ["", 60000], ["  ", 60000], ["abc", 60000], ["1.5", 60000], ["1e3", 60000], ["10ms", 60000],
      ["500", 1000], ["1000", 1000], ["90000", 90000], ["600000", 600000], ["700000", 600000],
    ];
    for (const [raw, want] of cases) expect(resolveQueryTimeoutMs(raw)).toBe(want);
  });
});
