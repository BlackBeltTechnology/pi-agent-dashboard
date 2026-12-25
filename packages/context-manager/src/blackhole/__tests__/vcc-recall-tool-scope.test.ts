// Forked from pi-blackhole v0.6.0 tests/vcc-recall-tool-scope.test.ts (MIT, © 2026 k0valik).

import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { registerRecallTool } from "../tools/recall.js";

const makeSession = () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-vcc-recall-surface-"));
  const file = join(dir, "session.jsonl");
  const lines = [
    JSON.stringify({
      type: "message",
      id: "m1",
      message: { role: "user", content: "active lineage token" },
    }),
    JSON.stringify({
      type: "message",
      id: "m2",
      message: { role: "user", content: "off lineage secret" },
    }),
  ];
  writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
  return { dir, file };
};

const register = () => {
  let tool: any;
  registerRecallTool({
    registerTool: (t: any) => {
      tool = t;
    },
  } as any);
  return tool;
};

const invoke = async (
  tool: any,
  file: string,
  params: Record<string, unknown>,
  lineageEntryIds?: string[],
) => {
  return await tool
    .execute("tool-call", params, undefined, undefined, {
      sessionManager: {
        getSessionFile: () => file,
        getBranch: () => (lineageEntryIds ? lineageEntryIds.map((id) => ({ id })) : [{ id: "m1" }]),
        getEntries: () => [{ id: "m1" }, { id: "m2" }],
      },
    })
    .then((r: any) => r.content[0].text as string);
};

describe("recall tool schema", () => {
  it("exposes only query, refs, source, and page", () => {
    const tool = register();
    expect(Object.keys(tool.parameters.properties).sort()).toEqual([
      "page",
      "query",
      "refs",
      "source",
    ]);
  });

  it("declares source as a case-insensitive string", () => {
    const tool = register();
    expect(tool.parameters.properties.source).toMatchObject({ type: "string" });
    expect(tool.parameters.properties.source.description.toLowerCase()).toContain(
      "case-insensitive",
    );
  });

  it("declares refs as a string or string array", () => {
    const tool = register();
    expect(tool.parameters.properties.refs).toBeDefined();
  });
});

describe("recall scope is implicit lineage", () => {
  it("does not leak off-lineage entries into a global search", async () => {
    const { dir, file } = makeSession();
    try {
      const tool = register();
      const lineage = await invoke(tool, file, { query: "secret" });
      expect(lineage).toContain("No matches");
      expect(lineage).not.toContain("off lineage secret");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("opens refs and searches within them", async () => {
    const { dir, file } = makeSession();
    try {
      const tool = register();
      const opened = await invoke(tool, file, { refs: ["#0"] });
      expect(opened).toContain("#0 [user] active lineage token");

      const scoped = await invoke(tool, file, { refs: "#0", query: "token" });
      expect(scoped).toContain("Scope: #0 (1 entry)");
      expect(scoped).toContain("active lineage token");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("accepts a refs array and a comma-separated string", async () => {
    const { dir, file } = makeSession();
    try {
      const tool = register();
      const array = await invoke(tool, file, { refs: ["#0", "#1"] }, ["m1"]);
      expect(array).toContain("Invalid refs ignored: #1 (not on active lineage)");
      expect(array).toContain("#0 [user] active lineage token");

      const string = await invoke(tool, file, { refs: "#0" });
      expect(string).toContain("#0 [user] active lineage token");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("normalizes source casing and rejects unknown values", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-vcc-recall-source-case-"));
    const file = join(dir, "session.jsonl");
    writeFileSync(
      file,
      `${JSON.stringify({
        type: "message",
        id: "m1",
        message: {
          role: "assistant",
          content: [
            {
              type: "toolCall",
              id: "tc1",
              name: "write",
              arguments: { path: "a.ts", content: "file token" },
            },
          ],
        },
      })}\n`,
      "utf8",
    );
    try {
      const tool = register();
      const upper = await invoke(tool, file, { query: "file token", source: "FILE" });
      expect(upper).toContain("file token");
      const all = await invoke(tool, file, { query: "file token", source: "ALL" });
      expect(all).toContain("file token");
      const invalid = await invoke(tool, file, { query: "file token", source: "everything" });
      expect(invalid).toContain('source accepts only "all" or "file"');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("parses leading refs from query", async () => {
    const { dir, file } = makeSession();
    try {
      const tool = register();
      const out = await invoke(tool, file, { query: "#0 token" });
      expect(out).toContain("Scope: #0 (1 entry)");
      expect(out).toContain("active lineage token");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("drill-down refs", () => {
  it("rejects an off-lineage drill-down and accepts an on-lineage one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-vcc-drilldown-scope-"));
    const file = join(dir, "session.jsonl");
    const lines = [
      JSON.stringify({
        type: "message",
        id: "m0",
        message: {
          role: "assistant",
          content: [
            {
              type: "toolCall",
              id: "tc0",
              name: "edit",
              arguments: { path: "src/on.ts", oldText: "x", newText: "y" },
            },
          ],
        },
      }),
      JSON.stringify({
        type: "message",
        id: "m1",
        message: {
          role: "assistant",
          content: [
            {
              type: "toolCall",
              id: "tc1",
              name: "edit",
              arguments: {
                path: "src/off.ts",
                oldText: "secret-old",
                newText: "secret-new",
              },
            },
          ],
        },
      }),
      JSON.stringify({
        type: "message",
        id: "m2",
        message: {
          role: "assistant",
          content: [
            {
              type: "toolCall",
              id: "tc2",
              name: "edit",
              arguments: { path: "src/on.ts", oldText: "a", newText: "b" },
            },
          ],
        },
      }),
    ];
    writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
    try {
      const tool = register();
      const lineage = ["m0", "m2"];

      const blocked = await invoke(tool, file, { query: "#1:off.ts" }, lineage);
      expect(blocked).toContain("No valid references.");
      expect(blocked).not.toContain("secret-old");

      const onOut = await invoke(tool, file, { query: "#0:on.ts" }, lineage);
      expect(onOut).toContain("src/on.ts");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
