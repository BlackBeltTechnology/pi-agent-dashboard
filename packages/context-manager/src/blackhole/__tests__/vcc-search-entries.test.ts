// Forked from pi-blackhole v0.6.0 tests/vcc-search-entries.test.ts (MIT, © 2026 k0valik).
// @ts-nocheck -- ported upstream test; pi 1.8 / vitest 4 typings are stricter than upstream's pinned pi 1.6.1 (see FORK.md "Test port")
/**
 * Ported from upstream pi-vcc
 * Changes: bun:test → vitest, added .js import extensions
 */

import type { Message } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import type { RenderedEntry } from "../core/render-entries.js";
import { searchEntries, searchEntriesDetailed } from "../core/search-entries.js";

const entries: RenderedEntry[] = [
  { index: 0, role: "user", summary: "Fix login bug" },
  { index: 1, role: "assistant", summary: "Reading auth.ts" },
  { index: 2, role: "tool_result", summary: "[Read] code here" },
  {
    index: 3,
    role: "assistant",
    summary: "Found the root cause in auth module",
  },
];

const messages: Message[] = [
  { role: "user", content: "Fix login bug" } as any,
  {
    role: "assistant",
    content: [{ type: "text", text: "Reading auth.ts" }],
  } as any,
  {
    role: "toolResult",
    content: [{ type: "text", text: "[Read] code here" }],
  } as any,
  {
    role: "assistant",
    content: [{ type: "text", text: "Found the root cause in auth module" }],
  } as any,
];

describe("searchEntries", () => {
  it("returns all for empty query", () => {
    expect(searchEntries(entries, messages)).toEqual(entries);
    expect(searchEntries(entries, messages, "")).toEqual(entries);
  });

  it("filters by single term", () => {
    const r = searchEntries(entries, messages, "login");
    expect(r).toHaveLength(1);
    expect(r[0].index).toBe(0);
  });

  it("returns empty for no match", () => {
    expect(searchEntries(entries, messages, "xyz123")).toEqual([]);
  });

  it("finds content beyond the old 2000-char tool-arg clip in default mode", () => {
    const longEntries: RenderedEntry[] = [
      { index: 0, role: "assistant", summary: "write path=a.ts" },
    ];
    const longMsgs: Message[] = [
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc1",
            name: "write",
            arguments: { path: "a.ts", content: `${"A".repeat(5000)}\nhidden_needle` },
          },
        ],
      } as any,
    ];
    expect(searchEntries(longEntries, longMsgs, "hidden_needle")).toHaveLength(1);
  });

  it("finds keyword beyond clip boundary in full content", () => {
    const longText = `${"A".repeat(400)} hidden_keyword here`;
    const longEntries: RenderedEntry[] = [{ index: 0, role: "user", summary: "A".repeat(300) }];
    const longMsgs: Message[] = [{ role: "user", content: longText } as any];
    const r = searchEntries(longEntries, longMsgs, "hidden_keyword");
    expect(r).toHaveLength(1);
    expect(r[0].snippet).toContain("hidden_keyword");
  });

  it("returns snippet around matched term", () => {
    const r = searchEntries(entries, messages, "root");
    expect(r).toHaveLength(1);
    expect(r[0].snippet).toBeDefined();
    expect(r[0].snippet).toContain("root");
  });

  // ── regex support ──

  it("supports regex pattern: alternation", () => {
    const r = searchEntries(entries, messages, "login|auth");
    expect(r).toHaveLength(3); // "login bug", "auth.ts", "auth module"
    expect(r.map((h) => h.index).sort()).toEqual([0, 1, 3]);
  });

  it("supports regex pattern: wildcard", () => {
    const r = searchEntries(entries, messages, "Read.*auth");
    expect(r).toHaveLength(1);
    expect(r[0].index).toBe(1);
  });

  it("falls back to escaped literal for invalid regex", () => {
    const extraEntries: RenderedEntry[] = [
      { index: 0, role: "user", summary: "test (foo" },
      { index: 1, role: "assistant", summary: "no match here" },
    ];
    const extraMsgs: Message[] = [
      { role: "user", content: "error with (foo pattern" } as any,
      {
        role: "assistant",
        content: [{ type: "text", text: "no match here" }],
      } as any,
    ];
    const r = searchEntries(extraEntries, extraMsgs, "(foo");
    expect(r).toHaveLength(1);
    expect(r[0].index).toBe(0);
  });

  it("regex is case-insensitive", () => {
    const r = searchEntries(entries, messages, "FIX|ROOT");
    expect(r).toHaveLength(2);
  });

  it("natural sentence mentioning a filename reaches BM25 instead of whole-query regex", () => {
    const fileEntries: RenderedEntry[] = [
      { index: 0, role: "assistant", summary: "Reading observer.ts" },
      { index: 1, role: "user", summary: "unrelated chatter" },
    ];
    const fileMsgs: Message[] = [
      { role: "assistant", content: [{ type: "text", text: "Reading observer.ts" }] } as any,
      { role: "user", content: "unrelated chatter" } as any,
    ];
    const r = searchEntries(fileEntries, fileMsgs, "let me check what observer.ts does");
    expect(r).toHaveLength(1);
    expect(r[0].index).toBe(0);
    expect(r[0].snippet).toContain("observer.ts");
  });

  it("dot in a search term matches literally, not as a wildcard", () => {
    const dotEntries: RenderedEntry[] = [
      { index: 0, role: "assistant", summary: "Reading observer.ts" },
      { index: 1, role: "assistant", summary: "Reading observerXts" },
    ];
    const dotMsgs: Message[] = [
      { role: "assistant", content: [{ type: "text", text: "Reading observer.ts" }] } as any,
      { role: "assistant", content: [{ type: "text", text: "Reading observerXts" }] } as any,
    ];
    const r = searchEntries(dotEntries, dotMsgs, "observer.ts");
    expect(r).toHaveLength(1);
    expect(r[0].index).toBe(0);
  });

  it("mixes literal and regex terms within one query", () => {
    const mixedEntries: RenderedEntry[] = [
      { index: 0, role: "assistant", summary: "Reading observer.ts" },
      { index: 1, role: "assistant", summary: "handling logout flow" },
      { index: 2, role: "user", summary: "unrelated chatter" },
    ];
    const mixedMsgs: Message[] = [
      { role: "assistant", content: [{ type: "text", text: "Reading observer.ts" }] } as any,
      { role: "assistant", content: [{ type: "text", text: "handling logout flow" }] } as any,
      { role: "user", content: "unrelated chatter" } as any,
    ];
    // "observer.ts" matches literally, "login|logout" stays a pattern.
    const r = searchEntries(mixedEntries, mixedMsgs, "observer.ts login|logout");
    expect(r.map((h) => h.index).sort()).toEqual([0, 1]);
  });

  // ── natural language queries (OR logic + ranking) ──

  it("natural language query uses OR logic", () => {
    // "root cause auth" -- matches entries containing ANY of these terms
    const r = searchEntries(entries, messages, "root cause auth");
    expect(r.length).toBeGreaterThanOrEqual(2); // #3 has all 3, #1 has auth
    // Best match (highest BM25) should come first
    expect(r[0].index).toBe(3); // "Found the root cause in auth module" matches all 3
  });

  it("natural language ranks by BM25 score", () => {
    const r = searchEntries(entries, messages, "root cause auth");
    // Top result has more terms matched = higher BM25 score
    expect(r[0].matchCount!).toBeGreaterThanOrEqual(r[r.length - 1].matchCount!);
  });

  it("reports per-hit term coverage for multi-term queries", () => {
    const r = searchEntries(entries, messages, "root cause auth");
    const partial = r.find((hit) => hit.index === 1);
    const full = r.find((hit) => hit.index === 3);
    expect(partial?.matchCount).toBe(1);
    expect(partial?.termCount).toBe(3);
    expect(full?.matchCount).toBe(3);
    expect(full?.termCount).toBe(3);
  });

  it("reports how many entries were scanned", () => {
    const result = searchEntriesDetailed(entries, messages, "root");
    expect(result.scanned).toBe(entries.length);
  });

  it("filters stopwords from queries", () => {
    // "the root cause of it" → stopwords: the, of, it → meaningful: root, cause
    const r = searchEntries(entries, messages, "the root cause of it");
    expect(r).toHaveLength(1);
    expect(r[0].index).toBe(3);
  });

  it("keeps all terms if all are stopwords", () => {
    // When all terms are stopwords, keep them (don't drop everything)
    // "the" appears in "Found the root cause" so it matches
    const r = searchEntries(entries, messages, "the");
    expect(r.length).toBeGreaterThan(0);
  });

  // ── line-based snippet ──

  it("snippet shows context lines around match", () => {
    const multiline = "line 0\nline 1\nline 2 TARGET\nline 3\nline 4\nline 5";
    const e: RenderedEntry[] = [{ index: 0, role: "user", summary: "test" }];
    const m: Message[] = [{ role: "user", content: multiline } as any];
    const r = searchEntries(e, m, "TARGET");
    expect(r).toHaveLength(1);
    const snip = r[0].snippet!;
    expect(snip).toContain("line 2 TARGET");
    expect(snip).toContain("line 0");
    expect(snip).toContain("line 4");
    expect(snip).not.toContain("line 5");
  });

  it("snippet handles match at beginning", () => {
    const multiline = "TARGET here\nline 1\nline 2\nline 3";
    const e: RenderedEntry[] = [{ index: 0, role: "user", summary: "test" }];
    const m: Message[] = [{ role: "user", content: multiline } as any];
    const r = searchEntries(e, m, "TARGET");
    const snip = r[0].snippet!;
    expect(snip).toContain("TARGET here");
    expect(snip).toContain("line 2");
    expect(snip).not.toContain("line 3");
  });

  // ── file content searchability (Phase 1) ──

  it("finds text written via tool call content field", () => {
    const e: RenderedEntry[] = [{ index: 0, role: "assistant", summary: "write path=a.ts" }];
    const m: Message[] = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "Let me write the file" },
          {
            type: "toolCall",
            id: "tc1",
            name: "write",
            arguments: {
              path: "auth.ts",
              content: "function rateLimitExceeded() { return true; }",
            },
          },
        ],
      } as any,
    ];
    const r = searchEntries(e, m, "rateLimitExceeded");
    expect(r).toHaveLength(1);
    expect(r[0].index).toBe(0);
  });

  it("finds text from edit tool call edits array", () => {
    const e: RenderedEntry[] = [{ index: 0, role: "assistant", summary: "edit path=main.go" }];
    const m: Message[] = [
      {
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
      } as any,
    ];
    const r = searchEntries(e, m, "func new()");
    expect(r).toHaveLength(1);
    expect(r[0].index).toBe(0);
  });

  it("finds text from hex_edit tool call oldText", () => {
    const e: RenderedEntry[] = [
      { index: 0, role: "assistant", summary: "hex_edit path=config.yaml" },
    ];
    const m: Message[] = [
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc1",
            name: "hex_edit",
            arguments: {
              path: "config.yaml",
              oldText: "debug: false",
              newText: "debug: true",
            },
          },
        ],
      } as any,
    ];
    const r = searchEntries(e, m, "debug: false");
    expect(r).toHaveLength(1);
    expect(r[0].index).toBe(0);
  });

  // ── mode filtering (Phase 4) ──

  it("mode:'file' only searches tool call args, not transcript text", () => {
    const e: RenderedEntry[] = [{ index: 0, role: "assistant", summary: "summary" }];
    const m: Message[] = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "The user wants login fix" },
          {
            type: "toolCall",
            id: "tc1",
            name: "write",
            arguments: {
              path: "auth.ts",
              content: "function login() { return true; }",
            },
          },
        ],
      } as any,
    ];
    // "login" appears in both transcript + file content — should match both
    const hybrid = searchEntries(e, m, "login");
    expect(hybrid).toHaveLength(1);

    // "login" in file mode should match (from tool call content)
    const fileMode = searchEntries(e, m, "login", undefined, "file");
    expect(fileMode).toHaveLength(1);

    // "user wants" in file mode should NOT match (only in transcript)
    const noMatch = searchEntries(e, m, "user wants", undefined, "file");
    expect(noMatch).toHaveLength(0);
  });

  it("mode:'file' populates fileMatches correctly", () => {
    const e: RenderedEntry[] = [{ index: 0, role: "assistant", summary: "write step" }];
    const m: Message[] = [
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc1",
            name: "write",
            arguments: {
              path: "auth.ts",
              content: "function login() { return true; }",
            },
          },
        ],
      } as any,
    ];
    const r = searchEntries(e, m, "login", undefined, "file");
    expect(r).toHaveLength(1);
    expect(r[0].fileMatches).toBeDefined();
    expect(r[0].fileMatches![0].toolName).toBe("write");
    expect(r[0].fileMatches![0].path).toBe("auth.ts");
  });

  it("mode field works with regex queries", () => {
    const e: RenderedEntry[] = [{ index: 0, role: "assistant", summary: "editing" }];
    const m: Message[] = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "let me fix" },
          {
            type: "toolCall",
            id: "tc1",
            name: "edit",
            arguments: {
              path: "main.go",
              edits: [{ oldText: "old version", newText: "new version" }],
            },
          },
        ],
      } as any,
    ];
    // regex in file mode should match edit content (same line)
    const r = searchEntries(e, m, "old.*version", undefined, "file");
    expect(r).toHaveLength(1);
  });

  it("mode:'file' does not include bash command output", () => {
    const e: RenderedEntry[] = [{ index: 0, role: "assistant", summary: "ran bash" }];
    const m: Message[] = [
      {
        role: "bashExecution" as any,
        command: "echo secret_api_key",
        output: "secret_api_key",
      } as any,
    ];
    // In mode:'file', bash output should NOT be searchable
    const r = searchEntries(e, m, "secret_api_key", undefined, "file");
    expect(r).toHaveLength(0);
    // In hybrid mode, bash output should still be searchable (existing behavior)
    const hybrid = searchEntries(e, m, "secret_api_key");
    expect(hybrid).toHaveLength(1);
  });

  it("indexes generic tool-call arguments but excludes recall self-search", () => {
    const e: RenderedEntry[] = [
      { index: 0, role: "assistant", summary: "called a tool" },
      { index: 1, role: "assistant", summary: "searched history" },
      { index: 2, role: "tool_result", summary: "1 matches for secret-marker" },
    ];
    const m: Message[] = [
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc-generic",
            name: "custom_tool",
            arguments: { query: "secret-marker" },
          },
        ],
      } as any,
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "tc-recall",
            name: "recall",
            arguments: { query: "secret-marker" },
          },
        ],
      } as any,
      {
        role: "toolResult",
        toolName: "recall",
        content: "secret-marker",
      } as any,
    ];

    expect(searchEntries(e, m, "secret-marker").map((hit) => hit.index)).toEqual([0]);
  });

  it("caps broad results and reports the uncapped count", () => {
    const e = Array.from({ length: 60 }, (_, index) => ({
      index,
      role: "user" as const,
      summary: `common-marker entry ${index}`,
    }));
    const m = e.map((entry) => ({ role: "user", content: entry.summary }) as any);
    const result = searchEntriesDetailed(e, m, "common-marker", {
      relativeFloor: 0,
    });
    expect(result.hits).toHaveLength(50);
    expect(result.totalBeforeCap).toBe(60);
    expect(result.truncated).toBe(true);
    expect(result.scanned).toBe(60);
  });

  it("filters the low-score tail only for distinct multi-term queries", () => {
    const texts = [
      "alpha beta gamma delta ".repeat(3),
      "alpha mentioned once in an unrelated paragraph",
    ];
    const e = texts.map((summary, index) => ({
      index,
      role: "user" as const,
      summary,
    }));
    const m = texts.map((content) => ({ role: "user", content }) as any);

    expect(searchEntriesDetailed(e, m, "alpha beta gamma delta").hits.map((h) => h.index)).toEqual([
      0,
    ]);
    expect(searchEntriesDetailed(e, m, "alpha alpha", { relativeFloor: 0.9 }).hits).toHaveLength(2);
  });
});

describe("CJK query tokenization (#106)", () => {
  const zhTexts = [
    "为什么面板显示的数字不对",
    "面板数字已经修复好了",
    "completely unrelated english text",
  ];
  const zhEntries = zhTexts.map((summary, index) => ({
    index,
    role: "user" as const,
    summary,
  }));
  const zhMsgs = zhTexts.map((content) => ({ role: "user", content }) as any);

  it("ranks a Chinese natural-language query even when wording differs", () => {
    // Not a verbatim substring of any doc — the old whole-query literal pattern
    // matched nothing; segmented terms (为什么/面板/数字…) match doc 0.
    const r = searchEntries(zhEntries, zhMsgs, "为什么面板的数字不对");
    expect(r.map((h) => h.index)).toContain(0);
  });

  it("keeps matching a short verbatim Chinese substring", () => {
    const r = searchEntries(zhEntries, zhMsgs, "面板");
    expect(r.map((h) => h.index)).toEqual(expect.arrayContaining([0, 1]));
  });

  it("does not match docs that share no query terms", () => {
    const r = searchEntries(zhEntries, zhMsgs, "为什么面板的数字不对");
    expect(r.map((h) => h.index)).not.toContain(2);
  });

  it("handles a mixed English-CJK query", () => {
    // "the" is a stopword, "面板" survives segmentation, "bug" splits normally
    const r = searchEntries(zhEntries, zhMsgs, "the 面板 bug");
    expect(r.map((h) => h.index)).toContain(0);
  });

  it("keeps regex-intent terms intact", () => {
    const r = searchEntries(zhEntries, zhMsgs, "面板|english");
    expect(r.map((h) => h.index)).toEqual(expect.arrayContaining([0, 1, 2]));
  });

  it("segments CJK terms for file indicators too", () => {
    // computeFileMatches must use the same segmented terms as ranking —
    // an unsegmented whole-query literal never matches the file text
    const ents2 = [...zhEntries, { index: 3, role: "assistant" as const, summary: "面板相关" }];
    const msgs2 = [
      ...zhMsgs,
      {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            name: "write",
            id: "c1",
            arguments: { path: "panel.ts", content: "面板显示的数字" },
          },
        ],
      } as any,
    ];
    const r = searchEntriesDetailed(ents2, msgs2, "为什么面板的数字不对");
    const hit = r.hits.find((h) => h.index === 3);
    expect(hit).toBeDefined();
    expect(hit?.fileMatches?.length).toBeGreaterThan(0);
    expect(hit?.fileMatches?.[0]?.path).toBe("panel.ts");
  });
});
