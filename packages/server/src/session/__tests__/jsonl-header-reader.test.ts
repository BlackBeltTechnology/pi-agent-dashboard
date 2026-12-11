/**
 * See change: chunked-jsonl-header-scan.
 *
 * Verifies the shared bounded-chunk header reader: prefix-only reads, UTF-8 /
 * skill-envelope safety across chunk boundaries, long lines, EOF without a
 * trailing newline, and fault handling with no leaked file descriptors.
 */

import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { condenseForFirstMessage } from "@blackbelt-technology/pi-dashboard-shared/skill-block-parser.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    openSync: vi.fn(actual.openSync),
    readSync: vi.fn(actual.readSync),
    closeSync: vi.fn(actual.closeSync),
  };
});

import { readJsonlHeaderSync } from "../jsonl-header-reader.js";

const HEADER = { type: "session", id: "sess-1", cwd: "/some/cwd", timestamp: "2026-05-05T10:00:00.000Z" };

function userMsg(text: string) {
  return { type: "message", message: { role: "user", content: [{ type: "text", text }] } };
}
const jl = (...entries: unknown[]) => `${entries.map((e) => (typeof e === "string" ? e : JSON.stringify(e))).join("\n")}\n`;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "jsonl-header-"));
  vi.mocked(fs.openSync).mockClear();
  vi.mocked(fs.readSync).mockClear();
  vi.mocked(fs.closeSync).mockClear();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function write(name: string, content: string): string {
  mkdirSync(dir, { recursive: true });
  const p = join(dir, name);
  writeFileSync(p, content);
  return p;
}

function bytesRead(): number {
  return vi
    .mocked(fs.readSync)
    .mock.results.reduce((n, r) => n + (typeof r.value === "number" ? r.value : 0), 0);
}

describe("readJsonlHeaderSync", () => {
  it("S1: reads only the first chunk of a 3 MB transcript", () => {
    const filler = jl(...Array.from({ length: 3000 }, (_, i) => ({ type: "message", message: { role: "assistant", content: "x".repeat(1000) + i } })));
    const p = write("big.jsonl", jl(HEADER, { type: "session_info", name: "My name" }, userMsg("hello world")) + filler);
    const result = readJsonlHeaderSync(p);
    expect(result).toMatchObject({ id: "sess-1", cwd: "/some/cwd", name: "My name", firstMessage: "hello world", timestamp: HEADER.timestamp });
    expect(fs.statSync(p).size).toBeGreaterThan(3_000_000);
    expect(bytesRead()).toBeLessThanOrEqual(65536);
    expect(fs.readSync).toHaveBeenCalledTimes(1);
    expect(fs.closeSync).toHaveBeenCalledTimes(1);
  });

  it("S2: 4-byte UTF-8 char straddling a chunk boundary decodes without U+FFFD", () => {
    const text = "😀é".repeat(40);
    const p = write("utf8.jsonl", jl(HEADER, { type: "session_info", name: "Név 😀 ünïcode" }, userMsg(text)));
    // Sweep chunk sizes so some boundary falls inside every multi-byte char.
    for (let chunkSize = 7; chunkSize < 40; chunkSize++) {
      const r = readJsonlHeaderSync(p, { chunkSize });
      expect(r?.name).toBe("Név 😀 ünïcode");
      expect(r?.name).not.toContain("\uFFFD");
      expect(r?.firstMessage).toBe(condenseForFirstMessage(text, 200));
      expect(r?.firstMessage).not.toContain("\uFFFD");
    }
  });

  it("S2: <skill> envelope crossing the real 64 KB boundary condenses identically", () => {
    const wrapped = `<skill name="openspec-explore" location="/abs/SKILL.md">\nbody ${"é".repeat(300)}\n</skill>\n\ncontinue with X`;
    const padding = { type: "custom", data: "p".repeat(64 * 1024 - 200) };
    const p = write("skill.jsonl", jl(HEADER, padding, userMsg(wrapped)));
    const r = readJsonlHeaderSync(p);
    expect(r?.firstMessage).toBe(condenseForFirstMessage(wrapped, 200));
    expect(r?.firstMessage).toBe("/skill:openspec-explore continue with X");
    expect(fs.readSync).toHaveBeenCalledTimes(2);
  });

  it("S3: a 200 KB line before the first user message is handled across chunks", () => {
    const p = write("long.jsonl", jl(HEADER, { type: "custom", data: "z".repeat(200 * 1024) }, userMsg("after long line")));
    expect(readJsonlHeaderSync(p)).toMatchObject({ id: "sess-1", cwd: "/some/cwd", firstMessage: "after long line" });
    expect(fs.closeSync).toHaveBeenCalledTimes(1);
  });

  it("S3: a final line without a trailing newline is flushed at EOF", () => {
    const p = write("nonl.jsonl", `${JSON.stringify(HEADER)}\n${JSON.stringify(userMsg("last line"))}`);
    expect(readJsonlHeaderSync(p)).toMatchObject({ id: "sess-1", cwd: "/some/cwd", firstMessage: "last line" });
    // Also with tiny chunks so the tail is assembled from many fragments.
    expect(readJsonlHeaderSync(p, { chunkSize: 5 })).toMatchObject({ id: "sess-1", firstMessage: "last line" });
  });

  it("S3: header-only final line without newline still yields the header", () => {
    const p = write("hdr-nonl.jsonl", JSON.stringify(HEADER));
    expect(readJsonlHeaderSync(p)).toMatchObject({ id: "sess-1", cwd: "/some/cwd", firstMessage: undefined });
  });

  it("S4: malformed JSON lines are skipped without throwing", () => {
    const p = write("bad.jsonl", jl("{not json", HEADER, "}}}", "", userMsg("ok")));
    expect(readJsonlHeaderSync(p)).toMatchObject({ id: "sess-1", firstMessage: "ok" });
  });

  it("S4: a line whose extraction throws (non-string text content) is skipped, not fatal", () => {
    const bad = { type: "message", message: { role: "user", content: [{ type: "text", text: 42 }] } };
    const p = write("badtext.jsonl", jl(HEADER, bad, userMsg("after bad")));
    expect(readJsonlHeaderSync(p)).toMatchObject({ id: "sess-1", firstMessage: "after bad" });
  });

  it("S4: missing session header returns null and closes the fd", () => {
    const p = write("nohdr.jsonl", jl(userMsg("hi")));
    expect(readJsonlHeaderSync(p)).toBeNull();
    expect(fs.closeSync).toHaveBeenCalledTimes(1);
  });

  it("S4: nonexistent file returns null with no leaked fd", () => {
    expect(readJsonlHeaderSync(join(dir, "missing.jsonl"))).toBeNull();
    expect(vi.mocked(fs.openSync).mock.results.filter((r) => r.type === "return")).toHaveLength(0);
    expect(fs.closeSync).not.toHaveBeenCalled();
  });

  it("S4: a read error still closes the fd", () => {
    const p = write("err.jsonl", jl(HEADER));
    vi.mocked(fs.readSync).mockImplementationOnce(() => {
      throw new Error("EIO");
    });
    expect(readJsonlHeaderSync(p)).toBeNull();
    expect(fs.closeSync).toHaveBeenCalledTimes(1);
  });
});
