// Part of the pi-blackhole fork; not upstream code.
/**
 * The boundary draft built from the shared builder (design B5, task 4.16; test-plan #E16): the
 * "compact everything" cut is the draft's `firstKeptEntryId: null` while the details keep upstream's
 * `""` sentinel, and the details carry the `context-manager.boundary` marker.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareCompaction } from "../pi-vendor/prepare-compaction.js";
import { BranchBuilder, draftOf, triggerRig } from "./helpers/trigger-rig.js";

vi.mock("../pi-vendor/prepare-compaction.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../pi-vendor/prepare-compaction.js")>();
  return { ...actual, prepareCompaction: vi.fn(actual.prepareCompaction) };
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** One user prompt followed by a tool chain: no user message after the first, so a cut at the first live message compacts everything. */
function toolChain(): BranchBuilder {
  const b = new BranchBuilder();
  b.user("the one prompt");
  for (let i = 0; i < 3; i++) {
    b.assistant(`step ${i} ${"s".repeat(300)}`, [`c${i}`]);
    b.toolResult(`c${i}`, `result ${i} ${"r".repeat(300)}`);
  }
  b.assistant("final words");
  return b;
}

describe("E16: compact everything", () => {
  for (const mode of ["default", "append"] as const) {
    it(`tailBehavior minimal, ${mode} summary mode: draft firstKeptEntryId null, marker set${mode === "append" ? ', coverage sentinel ""' : ""}`, async () => {
      const rig = triggerRig({ config: { tailBehavior: "minimal", compactionSummaryMode: mode } });
      const b = toolChain();
      rig.setBranch(b.entries);
      rig.agentStart();
      // the preparation's cut lands on the first live message: nothing is kept (the builder's compact-all)
      const actual = await vi.importActual<typeof import("../pi-vendor/prepare-compaction.js")>("../pi-vendor/prepare-compaction.js");
      vi.mocked(prepareCompaction).mockImplementationOnce((branch, settings) => {
        const prep = actual.prepareCompaction(branch, settings);
        return prep && { ...prep, firstKeptEntryId: b.entries[0]!.id };
      });

      const draft = draftOf(await rig.settle())!;
      expect(draft).toBeDefined();
      expect(draft.firstKeptEntryId).toBeNull(); // not the builder's ""
      expect(draft.details["context-manager.boundary"]).toBe(true);
      expect(draft.details.compactor).toBe("blackhole");
      if (mode === "append") expect(draft.details.segment.coverage.firstKeptEntryId).toBe(""); // upstream's validator wants a string
    });
  }

  it("a cut that keeps a tail keeps its entry id; the marker is on every boundary draft", async () => {
    const rig = triggerRig();
    rig.setBranch(new BranchBuilder().exchanges(4).entries);
    rig.agentStart();
    const draft = draftOf(await rig.settle())!;
    expect(typeof draft.firstKeptEntryId).toBe("string");
    expect(draft.details["context-manager.boundary"]).toBe(true);
  });
});
