// Forked from pi-blackhole v0.6.0 tests/vcc-recall-drilldown.test.ts (MIT, © 2026 k0valik).
/**
 * Phase 3 tests: #N:path drill-down for tool call file content.
 *
 * Tests the expandEntryFile() function that resolves #42:auth.ts
 * to the file content of the matching tool call in entry 42.
 */

import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";

describe("parseDrillDown", () => {
  it("parses #N:path", async () => {
    const { parseDrillDown } = await import("../core/drill-down.js");
    const r = parseDrillDown("#42:auth.ts");
    expect(r).toEqual({ index: 42, pathPattern: "auth.ts", full: false });
  });

  it("parses #N:path:full", async () => {
    const { parseDrillDown } = await import("../core/drill-down.js");
    const r = parseDrillDown("#42:auth.ts:full");
    expect(r).toEqual({ index: 42, pathPattern: "auth.ts", full: true });
  });

  it("parses #N:file (keyword)", async () => {
    const { parseDrillDown } = await import("../core/drill-down.js");
    const r = parseDrillDown("#42:file");
    expect(r).toEqual({ index: 42, pathPattern: "file", full: false });
  });

  it("returns null for non-matching queries", async () => {
    const { parseDrillDown } = await import("../core/drill-down.js");
    expect(parseDrillDown("#42")).toBeNull(); // no colon = plain expand, not drill-down
    expect(parseDrillDown("hello")).toBeNull();
    expect(parseDrillDown("#abc:file")).toBeNull(); // non-numeric index
  });

  it("does NOT match plain #N (no colon) — leaves that for VCC_ENTRY_PATTERN", async () => {
    const { parseDrillDown } = await import("../core/drill-down.js");
    // Plain #42 should NOT match drill-down (no colon)
    expect(parseDrillDown("#42")).toBeNull();
    // But #42:anything should
    expect(parseDrillDown("#42:x")).not.toBeNull();
  });
});

describe("expandEntryFile", () => {
  it("returns content from a write tool call matching the given path pattern", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-tc-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc1",
                name: "write",
                arguments: {
                  path: "auth.ts",
                  content: "function login() {\n  return true;\n}\n",
                },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${lines.join("\n")}\n`, "utf8");

      const result = expandEntryFile(file, 0, "auth.ts");
      expect(result).toContain("auth.ts");
      expect(result).toContain("function login()");
      expect(result).toContain("return true");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns full content with :full suffix", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-full-"));
    const file = join(dir, "session.jsonl");
    try {
      const longContent = Array.from({ length: 50 }, (_, i) => `line ${i + 1}: some content`).join(
        "\n",
      );
      const lines = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc1",
                name: "write",
                arguments: {
                  path: "long.ts",
                  content: longContent,
                },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${lines.join("\n")}\n`, "utf8");

      const result = expandEntryFile(file, 0, "long.ts", true);
      expect(result).toContain("line 50: some content");
      expect(result.split("\n").length).toBeGreaterThan(50);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns error message when entry index is out of range", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-empty-"));
    const file = join(dir, "session.jsonl");
    try {
      writeFileSync(file, "\n", "utf8");
      const result = expandEntryFile(file, 42, "auth.ts");
      expect(result).toContain("not found");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns error message when no matching tool call is found", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-no-tc-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "user",
            content: "hello",
          },
        }),
      ];
      writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
      const result = expandEntryFile(file, 0, "auth.ts");
      expect(result).toContain("No file content found");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("names read operations when no write/edit content matches", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-read-only-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc1",
                name: "read",
                arguments: { path: "src/auth.ts", offset: 1, limit: 20 },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
      const result = expandEntryFile(file, 0, "auth.ts");
      expect(result).toContain("has no write/edit content");
      expect(result).toContain("read(src/auth.ts)");
      expect(result).not.toContain("[#0:src/auth.ts]");
      expect(result).toContain("Read calls do not store drillable content");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lists read operations for #N:file when no content-bearing calls exist", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-file-read-only-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc1",
                name: "read",
                arguments: { path: "src/auth.ts" },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
      const result = expandEntryFile(file, 0, "file");
      expect(result).toContain("has no write/edit content");
      expect(result).toContain("read(src/auth.ts)");
      expect(result).not.toContain("[#0:src/auth.ts]");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("points a bash entry at its text drill-down", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-bash-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: { role: "bashExecution", command: "git status", output: "clean" },
        }),
      ];
      writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
      const result = expandEntryFile(file, 0, "file");
      expect(result).toContain("bash command");
      expect(result).toContain("#0:text");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("handles #42:file keyword with single content-bearing call", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-filekw-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc1",
                name: "write",
                arguments: {
                  path: "config.json",
                  content: '{"key": "value"}',
                },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
      const result = expandEntryFile(file, 0, "file");
      expect(result).toContain("has 1 file operation");
      expect(result).toContain("config.json");
      expect(result).toContain('"key": "value"');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lists options when #42:file matches multiple content-bearing calls", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-multi-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc1",
                name: "write",
                arguments: {
                  path: "a.ts",
                  content: "// a",
                },
              },
              {
                type: "toolCall",
                id: "tc2",
                name: "write",
                arguments: {
                  path: "b.ts",
                  content: "// b",
                },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
      const result = expandEntryFile(file, 0, "file");
      expect(result).toContain("2 file operations");
      expect(result).toContain("a.ts");
      expect(result).toContain("b.ts");
      expect(result).toContain("#0:a.ts");
      expect(result).toContain("#0:b.ts");
      expect(result).toContain("#0:<path>");
      expect(result).not.toContain("Use #0:path");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("handles edit tool calls with edits[] array", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-edit-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = [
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
                  path: "main.go",
                  edits: [{ oldText: "func old() {}", newText: "func new() {}" }],
                },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
      const result = expandEntryFile(file, 0, "main.go");
      expect(result).toContain("main.go");
      expect(result).toContain("func old()");
      expect(result).toContain("func new()");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("recognizes filePath, file_path, and file as path keys", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");

    // Test filePath key (used by read tool)
    const dir = mkdtempSync(join(tmpdir(), "drilldown-fp-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc1",
                name: "read",
                arguments: {
                  filePath: "README.md",
                },
              },
              {
                type: "toolCall",
                id: "tc2",
                name: "write",
                arguments: {
                  file_path: "config.yaml",
                  content: "key: value\n",
                },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
      // filePath key should be recognized but "read" calls aren't content-bearing
      // (no content field), so it won't appear as a content-bearing call.
      const result = expandEntryFile(file, 0, "config.yaml");
      expect(result).toContain("config.yaml");
      expect(result).toContain("key: value");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("matches path substrings", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-substr-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc1",
                name: "write",
                arguments: {
                  path: "src/middleware/auth.ts",
                  content: "export function authorize() {}",
                },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
      const result = expandEntryFile(file, 0, "auth.ts");
      expect(result).toContain("export function authorize()");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("parseDrillDown with offset/limit", () => {
  it("parses #N:path:offset", async () => {
    const { parseDrillDown } = await import("../core/drill-down.js");
    const r = parseDrillDown("#42:auth.ts:30");
    expect(r).toEqual({
      index: 42,
      pathPattern: "auth.ts",
      full: false,
      offset: 30,
      limit: undefined,
    });
  });

  it("parses #N:path:offset:limit", async () => {
    const { parseDrillDown } = await import("../core/drill-down.js");
    const r = parseDrillDown("#42:auth.ts:30:20");
    expect(r).toEqual({
      index: 42,
      pathPattern: "auth.ts",
      full: false,
      offset: 30,
      limit: 20,
    });
  });

  it("parses #N:path:full still works", async () => {
    const { parseDrillDown } = await import("../core/drill-down.js");
    const r = parseDrillDown("#42:auth.ts:full");
    expect(r).toEqual({
      index: 42,
      pathPattern: "auth.ts",
      full: true,
      offset: undefined,
      limit: undefined,
    });
  });

  it("parses plain #N:path still works", async () => {
    const { parseDrillDown } = await import("../core/drill-down.js");
    const r = parseDrillDown("#42:auth.ts");
    expect(r).toEqual({
      index: 42,
      pathPattern: "auth.ts",
      full: false,
      offset: undefined,
      limit: undefined,
    });
  });

  it("parses #N:file:0 — offset 0 from start", async () => {
    const { parseDrillDown } = await import("../core/drill-down.js");
    const r = parseDrillDown("#42:file:0");
    expect(r).toEqual({
      index: 42,
      pathPattern: "file",
      full: false,
      offset: 0,
      limit: undefined,
    });
  });
});

describe("expandEntryFile with offset/limit", () => {
  it("shows content from offset with default limit", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-offset-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n");
      const session = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc1",
                name: "write",
                arguments: {
                  path: "long.txt",
                  content: lines,
                },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${session.join("\n")}\n`, "utf8");

      // offset 20 → shows lines 21-50 (30 lines default)
      const result = expandEntryFile(file, 0, "long.txt", false, 20);
      expect(result).toContain("line 21");
      expect(result).toContain("line 50");
      expect(result).not.toContain("line 1");
      expect(result).toContain("Lines 21-50");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("shows content window from offset with custom limit", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-win-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join("\n");
      const session = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc1",
                name: "write",
                arguments: {
                  path: "big.txt",
                  content: lines,
                },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${session.join("\n")}\n`, "utf8");

      // offset 40, limit 10 → shows lines 41-50
      const result = expandEntryFile(file, 0, "big.txt", false, 40, 10);
      expect(result).toContain("line 41");
      expect(result).toContain("line 50");
      expect(result).not.toContain("line 40");
      expect(result).not.toContain("line 51");
      expect(result).toContain("Lines 41-50");
      expect(result).toContain("#0:big.txt:50");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("full overrides offset/limit", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-full-over-"));
    const file = join(dir, "session.jsonl");
    try {
      const lines = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n");
      const session = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc1",
                name: "write",
                arguments: {
                  path: "full.txt",
                  content: lines,
                },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${session.join("\n")}\n`, "utf8");

      // full=true with offset=20 — full wins
      const result = expandEntryFile(file, 0, "full.txt", true, 20);
      expect(result).toContain("line 1");
      expect(result).toContain("line 50");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("handles offset beyond content length gracefully", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const dir = mkdtempSync(join(tmpdir(), "drilldown-beyond-"));
    const file = join(dir, "session.jsonl");
    try {
      const session = [
        JSON.stringify({
          type: "message",
          id: "m1",
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "tc1",
                name: "write",
                arguments: {
                  path: "short.txt",
                  content: "line 1\nline 2\n",
                },
              },
            ],
          },
        }),
      ];
      writeFileSync(file, `${session.join("\n")}\n`, "utf8");

      const result = expandEntryFile(file, 0, "short.txt", false, 100);
      expect(result).toContain("beyond file length");
      expect(result).toContain("#0:short.txt");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("expandEntryFile read/bash guidance", () => {
  const writeSession = (messages: Array<Record<string, unknown>>) => {
    const dir = mkdtempSync(join(tmpdir(), "drilldown-guidance-"));
    const file = join(dir, "session.jsonl");
    writeFileSync(
      file,
      `${messages
        .map((message, i) => JSON.stringify({ type: "message", id: `m${i}`, message }))
        .join("\n")}\n`,
      "utf8",
    );
    return { dir, file };
  };

  const readSession = () =>
    writeSession([
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc1",
            name: "read",
            arguments: { path: "/abs/.pi/skills/git-ops/SKILL.md" },
          },
        ],
      },
      {
        role: "toolResult",
        toolCallId: "tc1",
        toolName: "read",
        content: [{ type: "text", text: "--- name: git-ops ---\nbody" }],
      },
    ]);

  it("points a read call at the following result", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = readSession();
    try {
      const result = expandEntryFile(file, 0, ".pi/skills/git-ops/SKILL.md");
      expect(result).toContain("read(/abs/.pi/skills/git-ops/SKILL.md)");
      expect(result).toContain("#1:text");
      expect(result).toContain("Read calls do not store drillable content");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("points #N:text on a read call at the result", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = readSession();
    try {
      const result = expandEntryFile(file, 0, "text");
      expect(result).toContain("#1:text");
      expect(result).not.toContain("has no message text");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resolves a relative path on a read result and points at #N:text", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = readSession();
    try {
      const result = expandEntryFile(file, 1, ".pi/skills/git-ops/SKILL.md");
      expect(result).toContain("is a read result for /abs/.pi/skills/git-ops/SKILL.md");
      expect(result).toContain("use #1:text");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("falls back to the text hint when a read-result path does not match", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = readSession();
    try {
      const result = expandEntryFile(file, 1, "bogus");
      expect(result).toContain('No file content found in entry #1 for "bogus"');
      expect(result).toContain("use #1:text for the message body");
      expect(result).not.toContain("is a read result for");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("renders a read result through #N:text", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = readSession();
    try {
      const result = expandEntryFile(file, 1, "text");
      expect(result).toContain("--- name: git-ops ---");
      expect(result).toContain("Entry #1 message text (2 lines");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const bashSession = () =>
    writeSession([
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc1",
            name: "bash",
            arguments: { command: "git status" },
          },
        ],
      },
      {
        role: "toolResult",
        toolCallId: "tc1",
        toolName: "bash",
        content: [{ type: "text", text: "clean" }],
      },
    ]);

  it("points a bash tool call at its result", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = bashSession();
    try {
      const result = expandEntryFile(file, 0, "file");
      expect(result).toContain("is a bash command");
      expect(result).toContain("#1:text");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("shows a bash command for #N:text on the call", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = bashSession();
    try {
      const result = expandEntryFile(file, 0, "text");
      expect(result).toContain("$ git status");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("shows command and output for #N:text on a bash result", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = bashSession();
    try {
      const result = expandEntryFile(file, 1, "text");
      expect(result).toContain("$ git status\nclean");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("points a bash result at #N:text", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = bashSession();
    try {
      const result = expandEntryFile(file, 1, "file");
      expect(result).toContain("is a bash result");
      expect(result).toContain("use #1:text");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("points a text-only entry at #N:text", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = writeSession([
      { role: "user", content: [{ type: "text", text: "hello" }] },
    ]);
    try {
      const result = expandEntryFile(file, 0, "file");
      expect(result).toContain("use #0:text for the message body");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("points a tool result with text at #N:text", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = writeSession([
      {
        role: "toolResult",
        toolName: "grep",
        content: [{ type: "text", text: "match" }],
      },
    ]);
    try {
      const result = expandEntryFile(file, 0, "file");
      expect(result).toContain("use #0:text for the message body");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("says an empty entry has nothing to drill", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = writeSession([{ role: "assistant", content: [] }]);
    try {
      const result = expandEntryFile(file, 0, "file");
      expect(result).toContain("is empty; nothing to drill");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("adds a size preflight to file and text drill-downs", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = writeSession([
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc1",
            name: "write",
            arguments: { path: "small.txt", content: "one\ntwo\n" },
          },
        ],
      },
      { role: "user", content: [{ type: "text", text: "one\ntwo\n" }] },
    ]);
    try {
      const fileResult = expandEntryFile(file, 0, "small.txt");
      expect(fileResult).toContain("Tool: write (3 lines");
      const textResult = expandEntryFile(file, 1, "text");
      expect(textResult).toContain("Entry #1 message text (3 lines");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("expandEntryFile #N:text disambiguation", () => {
  const writeSession = (message: Record<string, unknown>) => {
    const dir = mkdtempSync(join(tmpdir(), "drilldown-text-"));
    const file = join(dir, "session.jsonl");
    writeFileSync(file, `${JSON.stringify({ type: "message", id: "m1", message })}\n`, "utf8");
    return { dir, file };
  };

  it('prefers message text but names file ops matching "text"', async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = writeSession({
      role: "assistant",
      content: [
        { type: "text", text: "hello world" },
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "context.txt", content: "file body\n" },
        },
      ],
    });
    try {
      const result = expandEntryFile(file, 0, "text");
      expect(result).toContain("hello world");
      expect(result).toContain('also has 1 file operation(s) matching "text"');
      expect(result).toContain("#0:file");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("falls back to legacy file matching when the entry has no message text", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = writeSession({
      role: "assistant",
      content: [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "context.txt", content: "file body\n" },
        },
      ],
    });
    try {
      const result = expandEntryFile(file, 0, "text");
      expect(result).toContain("file body");
      expect(result).not.toContain("has no message text");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports no message text when the entry has neither text nor files", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = writeSession({ role: "assistant", content: [] });
    try {
      const result = expandEntryFile(file, 0, "text");
      expect(result).toContain("is empty (no message text)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("expandEntryFile thinking and lineage guidance", () => {
  const writeSession = (messages: Array<Record<string, unknown>>) => {
    const dir = mkdtempSync(join(tmpdir(), "drilldown-thinking-"));
    const file = join(dir, "session.jsonl");
    writeFileSync(
      file,
      `${messages
        .map((message, i) => JSON.stringify({ type: "message", id: `m${i}`, message }))
        .join("\n")}\n`,
      "utf8",
    );
    return { dir, file };
  };

  it("opens a non-redacted thinking body through #N:text", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = writeSession([
      {
        role: "assistant",
        content: [{ type: "thinking", thinking: "hidden reasoning needle" }],
      },
    ]);
    try {
      const result = expandEntryFile(file, 0, "text");
      expect(result).toContain("hidden reasoning needle");
      expect(result).not.toContain("is empty (no message text)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("excludes redacted thinking from #N:text", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = writeSession([
      {
        role: "assistant",
        content: [{ type: "thinking", thinking: "secret thought", redacted: true }],
      },
    ]);
    try {
      const result = expandEntryFile(file, 0, "text");
      expect(result).toContain("is empty (no message text)");
      expect(result).not.toContain("secret thought");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("preserves a matching write body before returning read guidance", async () => {
    const { expandEntryFile } = await import("../core/drill-down.js");
    const { dir, file } = writeSession([
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc-read",
            name: "read",
            arguments: { path: "a.ts" },
          },
          {
            type: "toolCall",
            id: "tc-write",
            name: "write",
            arguments: { path: "context.txt", content: "written body needle\n" },
          },
        ],
      },
    ]);
    try {
      const result = expandEntryFile(file, 0, "text");
      expect(result).toContain("written body needle");
      expect(result).not.toContain("has no write/edit content");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does not link a read result that is off the active lineage", async () => {
    const { expandEntryFileDetailed } = await import("../core/drill-down.js");
    const { dir, file } = writeSession([
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc1",
            name: "read",
            arguments: { path: "a.ts" },
          },
        ],
      },
      {
        role: "toolResult",
        toolCallId: "tc1",
        toolName: "read",
        content: [{ type: "text", text: "off-lineage result body" }],
      },
      { role: "user", content: "active branch continues without the result" },
    ]);
    try {
      const result = expandEntryFileDetailed(
        file,
        0,
        "a.ts",
        false,
        undefined,
        undefined,
        new Set([0, 2]),
      ).text;
      expect(result).not.toContain("#1:text");
      expect(result).toContain("result not on active lineage");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("still links a read result on the active lineage", async () => {
    const { expandEntryFileDetailed } = await import("../core/drill-down.js");
    const { dir, file } = writeSession([
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc1",
            name: "read",
            arguments: { path: "a.ts" },
          },
        ],
      },
      {
        role: "toolResult",
        toolCallId: "tc1",
        toolName: "read",
        content: [{ type: "text", text: "active result body" }],
      },
      { role: "user", content: "next" },
    ]);
    try {
      const result = expandEntryFileDetailed(
        file,
        0,
        "a.ts",
        false,
        undefined,
        undefined,
        new Set([0, 1, 2]),
      ).text;
      expect(result).toContain("#1:text");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
