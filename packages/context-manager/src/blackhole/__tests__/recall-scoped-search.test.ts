// Forked from pi-blackhole v0.6.0 tests/recall-scoped-search.test.ts (MIT, © 2026 k0valik).

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type RecallServiceContext, runRecall } from "../core/recall-service.js";
import type { Entry } from "../om/ledger/types.js";

const observation = {
  id: "a1b2c3d4e5f6",
  timestamp: "2026-01-01 12:00",
  relevance: "high" as const,
  content: "sticky memory observation",
  sourceEntryIds: ["m0"],
  tokenCount: 4,
};

function sessionFile(entries: Entry[]): { dir: string; file: string } {
  const dir = mkdtempSync(join(tmpdir(), "pi-recall-service-"));
  const file = join(dir, "session.jsonl");
  writeFileSync(file, `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`, "utf8");
  return { dir, file };
}

function message(id: string, role: "user" | "assistant", content: unknown): Entry {
  return { type: "message", id, message: { role, content } };
}

function context(file: string, branchEntries: Entry[], lineageIds: string[]): RecallServiceContext {
  return {
    sessionFile: file,
    branchEntries,
    lineageEntryIds: new Set(lineageIds),
    maxChars: 48_000,
  };
}

function liveContext(
  file: string,
  branchEntries: Entry[],
  lineageIds: string[],
  liveIds: string[],
): RecallServiceContext {
  return {
    ...context(file, branchEntries, lineageIds),
    contextWindow: { status: "available", entryIds: new Set(liveIds) },
  };
}

async function recall(
  request: Parameters<typeof runRecall>[0],
  ctx: RecallServiceContext,
): Promise<string> {
  return await runRecall(request, ctx);
}

describe("recall service search", () => {
  it("searches the active lineage globally when no refs are supplied", async () => {
    const branch = [
      message("m0", "user", "apple red"),
      message("m1", "assistant", "banana yellow"),
      message("m2", "user", "apple green"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ query: "apple" }, context(file, branch, ["m0", "m1", "m2"]));
      expect(out).toContain("2 matches");
      expect(out).toContain("#0 [user] apple red");
      expect(out).not.toContain("banana yellow");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns recent active-lineage entries for an empty call", async () => {
    const branch = [message("m0", "user", "first"), message("m1", "assistant", "second")];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({}, context(file, branch, ["m0", "m1"]));
      expect(out).toContain("Session history (2 entries)");
      expect(out).toContain("#0 [user] first");
      expect(out).toContain("#1 [assistant] second");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("omits recall tool results and recall-only assistant calls from the recent list", async () => {
    const branch: Entry[] = [
      message("m0", "user", "hello"),
      message("m1", "assistant", [
        { type: "toolCall", id: "tc1", name: "recall", arguments: { query: "hello" } },
      ]),
      {
        type: "message",
        id: "m2",
        message: { role: "toolResult", toolName: "recall", content: "[recall] hello result" },
      },
      message("m3", "user", "world"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({}, context(file, branch, ["m0", "m1", "m2", "m3"]));
      expect(out).toContain("Session history (2 entries)");
      expect(out).toContain("#0 [user] hello");
      expect(out).toContain("#3 [user] world");
      expect(out).not.toContain("[recall]");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("pages the recent list and rejects a page past the oldest entry", async () => {
    const branch = Array.from({ length: 30 }, (_, i) =>
      message(`m${i}`, "user", `recent item ${i}`),
    );
    const { dir, file } = sessionFile(branch);
    try {
      const ctx = context(
        file,
        branch,
        branch.map((entry) => entry.id),
      );
      const page2 = await recall({ page: 2 }, ctx);
      expect(page2).toContain("#0 [user] recent item 0");
      expect(page2).toContain("#4 [user] recent item 4");
      expect(page2).not.toContain("#5 [user] recent item 5");
      const page3 = await recall({ page: 3 }, ctx);
      expect(page3).toContain("outside the available range 1-2");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("paginates past the 50-hit search cap", async () => {
    const branch = Array.from({ length: 60 }, (_, i) =>
      message(`m${i}`, "user", `needle item ${i}`),
    );
    const { dir, file } = sessionFile(branch);
    try {
      const ctx = context(
        file,
        branch,
        branch.map((entry) => entry.id),
      );
      const out = await recall({ query: "needle", page: 11 }, ctx);
      expect(out).toContain("Page 11/12");
      expect(out).toContain("#50 [user] needle item 50");
      expect(out).not.toContain("showing 50 of 60");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("opens refs-only entries sorted ascending and deduped", async () => {
    const branch = [
      message("m0", "user", "zero"),
      message("m1", "assistant", "one"),
      message("m2", "user", "two"),
      message("m3", "assistant", "three"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#3", "#1", "#2-4"] },
        context(file, branch, ["m0", "m1", "m2", "m3"]),
      );
      expect(out).toContain("Refs (3 items):");
      expect(out.indexOf("#1 [assistant] one")).toBeLessThan(out.indexOf("#2 [user] two"));
      expect(out.indexOf("#2 [user] two")).toBeLessThan(out.indexOf("#3 [assistant] three"));
      expect(out).not.toContain("#0 [user] zero");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("searches only within refs when the scope has a hit", async () => {
    const branch = [
      message("m0", "user", "apple red"),
      message("m1", "assistant", "apple green"),
      message("m2", "user", "banana apple"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0"], query: "apple" },
        context(file, branch, ["m0", "m1", "m2"]),
      );
      expect(out).toContain("Scope: #0 (1 entry)");
      expect(out).toContain("1 match within refs");
      expect(out).toContain("#0 [user] apple red");
      expect(out).not.toContain("banana apple");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("falls back to a global search when the scope has zero hits", async () => {
    const branch = [
      message("m0", "user", "apple red"),
      message("m1", "assistant", "apple green"),
      message("m2", "user", "banana"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#2"], query: "apple" },
        context(file, branch, ["m0", "m1", "m2"]),
      );
      expect(out).toContain("Scope: #2 (1 entry)");
      expect(out).toContain("No matches within the referenced scope; showing global results.");
      expect(out).toContain("apple red");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("paginates scoped hits and rejects a page beyond the scoped range", async () => {
    const branch = Array.from({ length: 12 }, (_, i) => message(`m${i}`, "user", `needle ${i}`));
    const { dir, file } = sessionFile(branch);
    try {
      const ctx = context(
        file,
        branch,
        branch.map((entry) => entry.id),
      );
      const page2 = await recall({ refs: ["#0-11"], query: "needle", page: 2 }, ctx);
      expect(page2).toContain("Page 2/3");
      expect(page2).not.toContain("Scope:");
      const page4 = await recall({ refs: ["#0-11"], query: "needle", page: 4 }, ctx);
      expect(page4).toContain("Page 4 exceeds 3 scoped pages; drop refs to search globally.");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports invalid refs but still searches the valid scope", async () => {
    const branch = [message("m0", "user", "alpha"), message("m1", "assistant", "beta")];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0", "#999"], query: "alpha" },
        context(file, branch, ["m0", "m1"]),
      );
      expect(out).toContain("Invalid refs ignored: #999 (not on active lineage)");
      expect(out).toContain("#0 [user] alpha");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns a teaching error when every ref is invalid", async () => {
    const branch = [message("m0", "user", "alpha")];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: ["#999"] }, context(file, branch, ["m0"]));
      expect(out).toContain("No valid references.");
      expect(out).toContain("#999 (not on active lineage)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports explicitly when the session has no sticky aliases", async () => {
    const branch = [message("m0", "user", "alpha")];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: ["m1"] }, context(file, branch, ["m0"]));
      expect(out).toContain("No valid references.");
      expect(out).toContain("m1 (no sticky memory aliases exist in this session)");
      expect(out).not.toContain("mN");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports the missing-alias detail while still opening valid refs", async () => {
    const branch = [message("m0", "user", "alpha")];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: ["#0", "m1"] }, context(file, branch, ["m0"]));
      expect(out).toContain("#0 [user] alpha");
      expect(out).toContain(
        "Invalid refs ignored: m1 (no sticky memory aliases exist in this session)",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resolves a sticky alias from a compaction and shows source anchors", async () => {
    const compaction: Entry = {
      type: "compaction",
      id: "c1",
      details: {
        type: "om.folded",
        version: 1,
        fullFold: false,
        reflections: [],
        observations: [observation],
      },
    };
    const branch = [
      {
        id: "om",
        type: "custom",
        customType: "om.observations.recorded",
        data: { observations: [observation], coversUpToId: "m0" },
      } as Entry,
      message("m0", "user", "source"),
      compaction,
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: ["m1"] }, context(file, branch, ["m0"]));
      expect(out).toContain("[m1] 2026-01-01 12:00 [high] sticky memory observation");
      expect(out).toContain("Sources:");
      expect(out).toContain("source");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lists touched files for source:file without a query", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "src/a.ts", content: "hello\nworld" },
        },
      ]),
      message("m1", "user", "ok"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ source: "file" }, context(file, branch, ["m0", "m1"]));
      expect(out).toContain("1 file touched");
      expect(out).toContain("src/a.ts");
      expect(out).toContain("Search again with an additional query term");
      expect(out).toContain("Only write/edit tool calls are tracked");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("searches file content when source:file has a query", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "src/a.ts", content: "draft-max implementation" },
        },
      ]),
      message("m1", "user", "unrelated"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { source: "file", query: "draft-max" },
        context(file, branch, ["m0", "m1"]),
      );
      expect(out).toContain("1 match");
      expect(out).toContain("draft-max implementation");
      expect(out).not.toContain("files touched");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("recall service refs details", () => {
  it("shows a large-range teaching note without capping the range", async () => {
    const branch = Array.from({ length: 105 }, (_, i) =>
      message(`m${i}`, "user", `range item ${i}`),
    );
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0-104"] },
        context(
          file,
          branch,
          branch.map((entry) => entry.id),
        ),
      );
      expect(out).toContain("Large source range: 105 entries");
      expect(out).toContain("#0 [user] range item 0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("pages refs-only entries 10 at a time", async () => {
    const branch = Array.from({ length: 15 }, (_, i) => message(`m${i}`, "user", `item ${i}`));
    const { dir, file } = sessionFile(branch);
    try {
      const ctx = context(
        file,
        branch,
        branch.map((entry) => entry.id),
      );
      const page1 = await recall({ refs: ["#0-14"] }, ctx);
      expect(page1).toContain("Refs (page 1/2, 15 items):");
      expect(page1).toContain("#9 [user] item 9");
      expect(page1).not.toContain("#10 [user] item 10");
      const page2 = await recall({ refs: ["#0-14"], page: 2 }, ctx);
      expect(page2).toContain("Refs (page 2/2, 15 items):");
      expect(page2).toContain("#10 [user] item 10");
      expect(page2).not.toContain("#9 [user] item 9");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("renders a drill-down plus the rest of a comma-separated ref list", async () => {
    const branch = [message("m0", "user", "plain body"), message("m1", "user", "second entry")];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: "#0:text,#1" }, context(file, branch, ["m0", "m1"]));
      expect(out).toContain("Entry #0 message text");
      expect(out).toContain("#1 [user] second entry");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("accepts a JSON-array string for refs", async () => {
    const branch = [message("m0", "user", "zero"), message("m1", "user", "one")];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: '["#1"]' }, context(file, branch, ["m0", "m1"]));
      expect(out).toContain("#1 [user] one");
      expect(out).not.toContain("#0 [user] zero");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("renders a drill-down instead of the plain entry when both are requested", async () => {
    const branch = [message("m0", "user", "plain body")];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: ["#0", "#0:text"] }, context(file, branch, ["m0"]));
      expect(out).toContain("Entry #0 message text");
      expect(out).not.toContain("#0 [user] plain body");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("shows the drill-down body together with scoped hits", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "src/feature.ts", content: "draft-max marker" },
        },
      ]),
      message("m1", "user", "elsewhere"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0:src/feature.ts"], query: "draft-max" },
        context(file, branch, ["m0", "m1"]),
      );
      expect(out).toContain("File: src/feature.ts");
      expect(out.match(/draft-max marker/g)).toHaveLength(1);
      expect(out).toContain("1 match within refs");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps the drill-down body when the scoped query falls back globally", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "src/feature.ts", content: "draft-max marker" },
        },
      ]),
      message("m1", "user", "apple global"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0:src/feature.ts"], query: "apple" },
        context(file, branch, ["m0", "m1"]),
      );
      expect(out).toContain("No matches within the referenced scope; showing global results.");
      expect(out).toContain("File: src/feature.ts");
      expect(out).toContain("apple global");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("marks records that are not in the current summary and dropped records", async () => {
    const current = { ...observation, id: "111111111111", sourceEntryIds: ["m0"] };
    const omitted = { ...observation, id: "222222222222", sourceEntryIds: ["m0"] };
    const compaction: Entry = {
      type: "compaction",
      id: "c1",
      details: {
        type: "om.folded",
        version: 1,
        fullFold: false,
        reflections: [],
        observations: [current],
      },
    };
    const branch = [
      {
        id: "om",
        type: "custom",
        customType: "om.observations.recorded",
        data: { observations: [current, omitted], coversUpToId: "m0" },
      } as Entry,
      {
        id: "drop",
        type: "custom",
        customType: "om.observations.dropped",
        data: { observationIds: [omitted.id], coversUpToId: "m0" },
      } as Entry,
      message("m0", "user", "source"),
      compaction,
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: [omitted.id] }, context(file, branch, ["m0"]));
      expect(out).toContain("[222222222222] [dropped] [not in current summary]");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("marks a superseded reflection as retired", async () => {
    const oldReflection = {
      id: "333333333333",
      content: "old reflection",
      supportingObservationIds: [observation.id],
      tokenCount: 4,
    };
    const newReflection = {
      id: "444444444444",
      content: "new reflection",
      supportingObservationIds: [observation.id],
      supersedes: [oldReflection.id],
      tokenCount: 4,
    };
    const branch = [
      {
        id: "om",
        type: "custom",
        customType: "om.observations.recorded",
        data: { observations: [observation], coversUpToId: "m0" },
      } as Entry,
      {
        id: "refs",
        type: "custom",
        customType: "om.reflections.recorded",
        data: { reflections: [oldReflection, newReflection], coversUpToId: "m0" },
      } as Entry,
      message("m0", "user", "source"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: [oldReflection.id] }, context(file, branch, ["m0"]));
      expect(out).toContain("[333333333333] [retired] old reflection");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("uses the source:file aggregate scope when refs are supplied", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "src/a.ts", content: "hello" },
        },
      ]),
      message("m1", "user", "ok"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0"], source: "file" },
        context(file, branch, ["m0", "m1"]),
      );
      expect(out).toContain("Scope: #0 (1 entry)");
      expect(out).toContain("1 file touched");
      expect(out).toContain("src/a.ts");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does not leak global files into a scoped source:file aggregate", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "src/a.ts", content: "hello" },
        },
      ]),
      message("m1", "user", "ok"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#1"], source: "file" },
        context(file, branch, ["m0", "m1"]),
      );
      expect(out).toContain("Scope: #1 (1 entry)");
      expect(out).toContain("No file operations found in the referenced scope.");
      expect(out).not.toContain("src/a.ts");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("marks partial term coverage and reports OR terms in the search header", async () => {
    const branch = [
      message("m0", "user", "apple red"),
      message("m1", "assistant", "banana apple"),
      message("m2", "user", "cherry"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { query: "apple banana" },
        context(file, branch, ["m0", "m1", "m2"]),
      );
      expect(out).toContain("OR terms: apple, banana");
      expect(out).toContain("3 entries");
      expect(out).toContain("#0 [user] (1/2 terms) apple red");
      expect(out).toContain("#1 [assistant] banana apple");
      expect(out).not.toContain("#1 [assistant] (2/2 terms)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps valid refs and reports invalid tokens in the same string", async () => {
    const branch = [message("m0", "user", "zero"), message("m1", "user", "one")];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: "#0,bogus,#1" }, context(file, branch, ["m0", "m1"]));
      expect(out).toContain("#0 [user] zero");
      expect(out).toContain("#1 [user] one");
      expect(out).toContain("Invalid refs ignored: bogus");
      expect(out).toContain("Refs accepts only refs; pass search text in query");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("teaches that trailing refs text belongs in query", async () => {
    const branch = [message("m0", "user", "zero")];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: "#0 please" }, context(file, branch, ["m0"]));
      expect(out).toContain("#0 [user] zero");
      expect(out).toContain("Invalid refs ignored: please");
      expect(out).toContain("pass search text in query");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports how much of a range is on the active lineage", async () => {
    const branch = Array.from({ length: 5 }, (_, i) => message(`m${i}`, "user", `item ${i}`));
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0-#9"] },
        context(
          file,
          branch,
          branch.map((entry) => entry.id),
        ),
      );
      expect(out).toContain("5 of 10 entries on the active lineage");
      expect(out).toContain("5 entries skipped (off-lineage)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects non-positive and fractional pages instead of silently clamping", async () => {
    const branch = [message("m0", "user", "zero")];
    const { dir, file } = sessionFile(branch);
    try {
      const zero = await recall({ page: 0 }, context(file, branch, ["m0"]));
      expect(zero).toContain("page must be a positive integer");
      expect(zero).toContain("got 0");
      const fractional = await recall({ page: 2.5 }, context(file, branch, ["m0"]));
      expect(fractional).toContain("page must be a positive integer");
      expect(fractional).toContain("got 2.5");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps a search hit when the drill-down errors", async () => {
    const branch = [message("m0", "user", "alpha red")];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0:file"], query: "alpha" },
        context(file, branch, ["m0"]),
      );
      expect(out).toContain("No file content found in entry #0");
      expect(out).toContain("#0 [user] alpha red");
      expect(out).not.toContain("shown as drill-down above");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps a search hit when the drill-down is a partial window", async () => {
    const body = Array.from({ length: 50 }, (_, i) =>
      i === 40 ? "needle at line 41" : `line ${i + 1}`,
    ).join("\n");
    const branch = [message("m0", "user", body)];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0:text:0:5"], query: "needle" },
        context(file, branch, ["m0"]),
      );
      expect(out).toContain("needle at line 41");
      expect(out).toContain("#0 [user]");
      expect(out).not.toContain("shown as drill-down above");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("parses a partial-window drill-down from query and keeps the hit", async () => {
    const body = Array.from({ length: 50 }, (_, i) =>
      i === 40 ? "needle at line 41" : `line ${i + 1}`,
    ).join("\n");
    const branch = [message("m0", "user", body)];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ query: "#0:text:0:5 needle" }, context(file, branch, ["m0"]));
      expect(out).not.toContain("Invalid refs ignored");
      expect(out).toContain("needle at line 41");
      expect(out).not.toContain("shown as drill-down above");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("caps a multi-entry refs page below the host display cap", async () => {
    const branch = Array.from({ length: 10 }, (_, i) =>
      message(`m${i}`, "user", `entry-${i} ${"x".repeat(5_000)}`),
    );
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0-9"] },
        context(
          file,
          branch,
          branch.map((entry) => entry.id),
        ),
      );
      expect(out.length).toBeLessThan(30_000);
      for (let i = 0; i < 10; i++) expect(out).toContain(`#${i} [user]`);
      expect(out).toContain("truncated — use recall");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("points at the first omitted ref instead of the next page when capped", async () => {
    const branch = Array.from({ length: 10 }, (_, i) =>
      message(`m${i}`, "user", `entry-${i} ${"x".repeat(500)}`),
    );
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0-9"] },
        {
          ...context(
            file,
            branch,
            branch.map((entry) => entry.id),
          ),
          maxChars: 2_000,
        },
      );
      expect(out).toContain("recall response capped");
      expect(out).toContain('Use refs:"#');
      expect(out).not.toContain("Use page:2 for more refs");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("names the file count in a source:file page error", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "src/a.ts", content: "hello" },
        },
      ]),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ source: "file", page: 2 }, context(file, branch, ["m0"]));
      expect(out).toContain("outside the available range 1-1 (1 file touched)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("names write/edit content when source:file has no matches", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "src/a.ts", content: "hello" },
        },
      ]),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { source: "file", query: "zzzznotfound" },
        context(file, branch, ["m0"]),
      );
      expect(out).toContain('No matches for "zzzznotfound" in write/edit content.');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("recall current-context guard", () => {
  const liveBranch = () => [
    message("m0", "user", "older content"),
    message("m1", "assistant", "live content"),
  ];

  it("rejects a ref that is already in the current window", async () => {
    const branch = liveBranch();
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: ["#1"] }, liveContext(file, branch, ["m0", "m1"], ["m1"]));
      expect(out).toContain("This context is already in the current window (#1)");
      expect(out).toContain("Open an older entry");
      expect(out).not.toContain("#1 [assistant] live content");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("shows older refs and names omitted live refs", async () => {
    const branch = liveBranch();
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0", "#1"] },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("#0 [user] older content");
      expect(out).toContain("1 entry already in the current window (omitted)");
      expect(out).not.toContain("omitted): #1");
      expect(out).not.toContain("#1 [assistant] live content");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("filters live entries out of a range", async () => {
    const branch = liveBranch();
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0-#1"] },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("#0 [user] older content");
      expect(out).toContain("1 entry already in the current window (omitted)");
      expect(out).not.toContain("omitted): #1");
      expect(out).not.toContain("#1 [assistant] live content");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a range made entirely of live entries", async () => {
    const branch = liveBranch();
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#1-#1"] },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("This context is already in the current window (#1)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("filters live search hits and keeps older matches", async () => {
    const branch = [
      message("m0", "user", "needle older"),
      message("m1", "assistant", "needle live"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { query: "needle" },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("#0 [user] needle older");
      expect(out).toContain("1 match already in the current window (omitted)");
      expect(out).not.toContain("omitted): #1");
      expect(out).not.toContain("#1 [assistant] needle live");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a search whose matches are all live", async () => {
    const branch = [
      message("m0", "user", "older content"),
      message("m1", "assistant", "needle live"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { query: "needle" },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("All matches are already in the current window (#1)");
      expect(out).toContain("Refine the query");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a scoped search whose only hits are live", async () => {
    const branch = [
      message("m0", "user", "older content"),
      message("m1", "assistant", "needle live"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0-#1"], query: "needle" },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("All matches are already in the current window (#1)");
      expect(out).not.toContain("showing global results");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("searches the older refs when the live ref is omitted from the scope", async () => {
    const branch = [
      message("m0", "user", "needle older"),
      message("m1", "assistant", "needle live"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0", "#1"], query: "needle" },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("#0 [user] needle older");
      expect(out).toContain("1 entry already in the current window (omitted)");
      expect(out).not.toContain("omitted): #1");
      expect(out).not.toContain("#1 [assistant] needle live");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a refs+query call whose refs are all live", async () => {
    const branch = [
      message("m0", "user", "older content"),
      message("m1", "assistant", "live content"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#1"], query: "live" },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("This context is already in the current window (#1)");
      expect(out).not.toContain("Scope:");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("counts only older matches when live hits are filtered", async () => {
    const branch = [
      ...Array.from({ length: 6 }, (_, i) => message(`m${i}`, "user", `needle older ${i}`)),
      message("m6", "assistant", "needle live"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { query: "needle" },
        liveContext(
          file,
          branch,
          branch.map((entry) => entry.id),
          ["m6"],
        ),
      );
      expect(out).toContain("Page 1/2 (6 matches");
      expect(out).toContain("1 match already in the current window (omitted)");
      expect(out).not.toContain("omitted): #6");
      expect(out).not.toContain("#6 [assistant] needle live");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does not return a live global hit after a scoped fallback", async () => {
    const branch = [
      message("m0", "user", "older content"),
      message("m1", "assistant", "needle live"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0"], query: "needle" },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("All matches are already in the current window (#1)");
      expect(out).not.toContain("showing global results");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a drill-down targeting a live entry", async () => {
    const branch = liveBranch();
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#1:text"] },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("This context is already in the current window (#1)");
      expect(out).not.toContain("Entry #1 message text");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps an older drill-down and omits the live one", async () => {
    const branch = liveBranch();
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0:text", "#1"] },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("Entry #0 message text");
      expect(out).toContain("older content");
      expect(out).toContain("1 entry already in the current window (omitted)");
      expect(out).not.toContain("omitted): #1");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("leaves the no-arg recent orientation unfiltered", async () => {
    const branch = liveBranch();
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({}, liveContext(file, branch, ["m0", "m1"], ["m1"]));
      expect(out).toContain("#1 [assistant] live content");
      expect(out).not.toContain("already in the current window");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("filters live source:file hits", async () => {
    const branch = [
      message("m0", "user", "older content"),
      message("m1", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "live.txt", content: "needle live" },
        },
      ]),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { source: "file", query: "needle" },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("All matches are already in the current window (#1)");
      expect(out).not.toContain("live.txt");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does not reject a summarized entry that is not live", async () => {
    const branch = liveBranch();
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall({ refs: ["#0"] }, liveContext(file, branch, ["m0", "m1"], ["m1"]));
      expect(out).toContain("#0 [user] older content");
      expect(out).not.toContain("already in the current window");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("falls back to unguarded recall when detection is unavailable", async () => {
    const branch = liveBranch();
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#1"] },
        {
          ...context(file, branch, ["m0", "m1"]),
          contextWindow: { status: "unavailable", reason: "no projection" },
        },
      );
      expect(out).toContain("#1 [assistant] live content");
      expect(out).not.toContain("already in the current window");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("recall service review fixes", () => {
  it("runs a scoped query instead of returning a live note when all refs are live", async () => {
    const branch = [
      message("m0", "user", "needle older"),
      message("m1", "assistant", "live content"),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#1"], query: "needle" },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("No matches within the referenced scope; showing global results.");
      expect(out).toContain("#0 [user] needle older");
      expect(out).toContain("1 entry already in the current window (omitted)");
      expect(out).not.toContain("This context is already in the current window (#1)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("filters each touched file's entries to the referenced scope", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "src/a.ts", content: "first" },
        },
      ]),
      message("m1", "assistant", [
        {
          type: "toolCall",
          id: "tc2",
          name: "write",
          arguments: { path: "src/a.ts", content: "second" },
        },
      ]),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0"], source: "file" },
        context(file, branch, ["m0", "m1"]),
      );
      expect(out).toContain("#0 (write)");
      expect(out).not.toContain("#1 (write)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does not advertise a file page that cannot fit", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "src/a.ts", content: "hello" },
        },
      ]),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { source: "file" },
        { ...context(file, branch, ["m0"]), maxChars: 25 },
      );
      expect(out).not.toContain("page:2");
      expect(out).toContain("recallResponseMaxChars");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports an oversized next file row instead of advertising its page", async () => {
    const branch: Entry[] = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "small",
          name: "write",
          arguments: { path: "small.ts", content: "x" },
        },
      ]),
      ...Array.from({ length: 30 }, (_, i) =>
        message(`m${i + 1}`, "assistant", [
          {
            type: "toolCall",
            id: `huge${i}`,
            name: "write",
            arguments: { path: "huge.ts", content: `content ${i}` },
          },
        ]),
      ),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { source: "file" },
        {
          ...context(
            file,
            branch,
            branch.map((entry) => entry.id),
          ),
          maxChars: 300,
        },
      );
      expect(out).not.toContain("page:2");
      expect(out).toContain("recallResponseMaxChars");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("preserves exact omitted refs in the refs-only continuation", async () => {
    const branch = Array.from({ length: 9 }, (_, i) =>
      message(`m${i}`, "user", `entry-${i} ${"x".repeat(300)}`),
    );
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0", "#2", "#8"] },
        {
          ...context(
            file,
            branch,
            branch.map((entry) => entry.id),
          ),
          maxChars: 400,
        },
      );
      expect(out).toContain('Use refs:"#2,#8" to open the omitted entries');
      expect(out).not.toContain("#2-#8");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("continues global search from the omitted hits on the page", async () => {
    const branch = Array.from({ length: 6 }, (_, i) =>
      message(`m${i}`, "user", `needle-${i} ${"x".repeat(200)}`),
    );
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { query: "needle" },
        {
          ...context(
            file,
            branch,
            branch.map((entry) => entry.id),
          ),
          maxChars: 600,
        },
      );
      expect(out).toContain('Use refs:"#2-4" to open the omitted hits');
      expect(out).not.toContain("Use page:2 for more results");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("continues scoped search from the omitted hits on the page", async () => {
    const branch = Array.from({ length: 6 }, (_, i) =>
      message(`m${i}`, "user", `needle-${i} ${"x".repeat(200)}`),
    );
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0-#5"], query: "needle" },
        {
          ...context(
            file,
            branch,
            branch.map((entry) => entry.id),
          ),
          maxChars: 600,
        },
      );
      expect(out).toContain('Use refs:"#2-4" to open the omitted hits');
      expect(out).not.toContain("Use page:2 for more scoped results");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("names omitted recent entries instead of skipping them with page:2", async () => {
    const branch = Array.from({ length: 30 }, (_, i) =>
      message(`m${i}`, "user", `entry-${i} ${"x".repeat(50)}`),
    );
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        {},
        {
          ...context(
            file,
            branch,
            branch.map((entry) => entry.id),
          ),
          maxChars: 400,
        },
      );
      expect(out).toContain('Use refs:"#10-29" to open the omitted entries');
      expect(out).not.toContain("Use page:2 for older entries");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps memory text when its source evidence exceeds the response budget", async () => {
    const memory = { ...observation, content: "short memory body", sourceEntryIds: ["m0"] };
    const branch = [
      message("m0", "user", `source evidence ${"s".repeat(5000)}`),
      {
        id: "om",
        type: "custom",
        customType: "om.observations.recorded",
        data: { observations: [memory], coversUpToId: "m0" },
      } as Entry,
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: [memory.id] },
        { ...context(file, branch, ["m0"]), maxChars: 500 },
      );
      expect(out).toContain("short memory body");
      expect(out).not.toContain("source evidence");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("applies the relative score floor only to recallable search hits", async () => {
    const branch = [
      message("m0", "user", `alpha ${"filler ".repeat(400)}`),
      message("m1", "assistant", `alpha ${"beta ".repeat(20)}`),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { query: "alpha beta" },
        liveContext(file, branch, ["m0", "m1"], ["m1"]),
      );
      expect(out).toContain("#0 [user]");
      expect(out).toContain("1 match already in the current window (omitted)");
      expect(out).not.toContain("All matches are already in the current window");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps a hit when the drill-down renders a different file from the same entry", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "a.ts", content: "ordinary body\n" },
        },
        {
          type: "toolCall",
          id: "tc2",
          name: "write",
          arguments: { path: "b.ts", content: "needle content\n" },
        },
      ]),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0:a.ts"], query: "needle" },
        context(file, branch, ["m0"]),
      );
      expect(out).toContain("File: a.ts");
      expect(out).toContain("needle content");
      expect(out).not.toContain("shown as drill-down above");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("suppresses a hit when the complete matching drill-down is shown", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "a.ts", content: "needle content\n" },
        },
      ]),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0:a.ts"], query: "needle" },
        context(file, branch, ["m0"]),
      );
      expect(out).toContain("File: a.ts");
      expect(out).toContain("1 hit shown as drill-down above: #0");
      expect(out.match(/needle content/g)).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("budgets the search header and drill-down together and keeps a clipped hit", async () => {
    const body = Array.from({ length: 500 }, (_, i) =>
      i === 499 ? "needle" : `padding line ${i} ${"x".repeat(20)}`,
    ).join("\n");
    const branch = [message("m0", "user", body)];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0:text:full"], query: "needle" },
        { ...context(file, branch, ["m0"]), maxChars: 2000 },
      );
      expect(out).toContain("Entry #0 message text");
      expect(out).toContain("recall response capped at");
      expect(out).toContain("#0:text:");
      expect(out).not.toContain("shown as drill-down above");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("pages multiple drill-down-only refs through the shared ref pager", async () => {
    const branch = Array.from({ length: 11 }, (_, i) => message(`m${i}`, "user", `body ${i}`));
    const { dir, file } = sessionFile(branch);
    try {
      const refs = branch.map((_, i) => `#${i}:text`);
      const ctx = context(
        file,
        branch,
        branch.map((entry) => entry.id),
      );
      const page1 = await recall({ refs }, ctx);
      expect(page1).toContain("Refs (page 1/2, 11 items):");
      expect(page1).not.toContain("Entry #10 message text");
      const page2 = await recall({ refs, page: 2 }, ctx);
      expect(page2).toContain("Entry #10 message text");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("applies one shared budget across multiple drill-down-only refs", async () => {
    const huge = Array.from({ length: 500 }, (_, i) => `line ${i} ${"y".repeat(40)}`).join("\n");
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "big.ts", content: huge },
        },
      ]),
      message("m1", "assistant", [
        {
          type: "toolCall",
          id: "tc2",
          name: "write",
          arguments: { path: "big.ts", content: huge },
        },
      ]),
    ];
    const { dir, file } = sessionFile(branch);
    try {
      const out = await recall(
        { refs: ["#0:big.ts", "#1:big.ts"] },
        { ...context(file, branch, ["m0", "m1"]), maxChars: 500 },
      );
      expect(out).toContain("recall response capped at");
      expect(out.length).toBeLessThanOrEqual(700);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
