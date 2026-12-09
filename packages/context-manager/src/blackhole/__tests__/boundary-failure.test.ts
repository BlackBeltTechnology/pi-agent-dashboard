// Part of the pi-blackhole fork; not upstream code.
/**
 * Failure handling of the boundary compaction consumer (design B5, task 4.23; test-plan #X1): a
 * throwing summary builder leaves the run uncompacted, arms the retry backoff, writes one
 * `compaction.boundary.failed` debug record and logs one `[context-manager]` warning per session
 * per cause (K11), so one cause cannot silence another.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCompactionResult } from "../hooks/before-compact.js";
import { DEBUG_LOG_RELATIVE_PATH, flushDebugLog } from "../om/debug-log.js";
import { BranchBuilder, draftOf, triggerRig } from "./helpers/trigger-rig.js";

vi.mock("../hooks/before-compact.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../hooks/before-compact.js")>();
  return { ...actual, buildCompactionResult: vi.fn(actual.buildCompactionResult) };
});

let warn: { mock: { calls: unknown[][] } };
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

const warnings = (): string[] => warn.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("[context-manager]"));

/** The `compaction.boundary.failed` records of the pinned agent dir's `debug.ndjson`. */
function failedRecords(): { event: string; data: Record<string, unknown> }[] {
  flushDebugLog();
  const file = join(process.env.PI_CODING_AGENT_DIR!, DEBUG_LOG_RELATIVE_PATH);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { event: string; data: Record<string, unknown> })
    .filter((r) => r.event === "compaction.boundary.failed");
}

describe("X1: a throwing summary builder", () => {
  it("no draft, backoff armed, one debug record with the error class, one builder_failed warning; a second cause still warns", async () => {
    const rig = triggerRig({ config: { debugLog: true } });
    rig.setBranch(new BranchBuilder().exchanges(4).entries);
    rig.agentStart();
    const before = failedRecords().length;
    const explode = (): never => {
      throw new TypeError("summary exploded");
    };
    vi.mocked(buildCompactionResult).mockImplementationOnce(explode).mockImplementationOnce(explode);

    expect(await rig.settle()).toBeUndefined(); // no draft; the run is not interrupted
    expect(rig.runtime.midRunCompactionRetry.failures).toBe(1);
    expect(rig.runtime.midRunCompactionRetry.retryAfter).toBeGreaterThan(Date.now());
    const records = failedRecords().slice(before);
    expect(records).toHaveLength(1);
    expect(records[0]?.data.class).toBe("TypeError");
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toContain("compaction skipped: builder_failed");

    // the same cause again (after the backoff) logs the record but warns no more
    rig.runtime.midRunCompactionRetry = { failures: 1, retryAfter: 0 };
    expect(await rig.settle()).toBeUndefined();
    expect(failedRecords().slice(before)).toHaveLength(2);
    expect(warnings()).toHaveLength(1);

    // another cause in the same session still warns once
    rig.runtime.midRunCompactionRetry = { failures: 0, retryAfter: 0 };
    rig.pi.getSettings.mockReturnValue({ compaction: { reserveTokens: -5 } });
    expect(await rig.settle()).toBeUndefined();
    expect(await rig.settle()).toBeUndefined();
    expect(warnings()).toHaveLength(2);
    expect(warnings()[1]).toContain("invalid_settings");
  });

  it("control: after the failure clears, the next boundary compacts", async () => {
    const rig = triggerRig();
    rig.setBranch(new BranchBuilder().exchanges(4).entries);
    rig.agentStart();
    vi.mocked(buildCompactionResult).mockImplementationOnce(() => {
      throw new TypeError("once");
    });
    expect(await rig.turnEnd()).toBeUndefined();
    rig.runtime.midRunCompactionRetry = { failures: 1, retryAfter: 0 };
    expect(draftOf(await rig.turnEnd())).toBeDefined();
  });
});
