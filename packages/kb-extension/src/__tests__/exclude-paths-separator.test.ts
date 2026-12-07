// Docs exclusion at the provider → store boundary (change: context-manager-kernel, review r3 B5).
// The indexer persists `path.relative()` strings, so on Windows a docs row under a lessons root reads
// `lessons\a.md`. The provider's prefix must use that representation (an exact match, no case folding);
// a `/`-separated prefix would leave the lesson in the docs lane. The OS here is not Windows: the Windows
// flavour comes from `path.win32` (provider side) and rows seeded with backslash paths (store side).
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, sep, win32 } from "node:path";
import { SqliteFtsStore } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exclusionFor } from "../extension.js";

let tmp: string;
let store: SqliteFtsStore;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kb-excl-sep-"));
  mkdirSync(join(tmp, "db"), { recursive: true });
  store = new SqliteFtsStore(join(tmp, "db", "kb.db"));
  store.init();
});
afterEach(() => {
  store.close();
  rmSync(tmp, { recursive: true, force: true });
});

const chunk = (path: string, word: string) => ({ root: "docs", path, chunkId: `${path}:1`, docType: "doc" as const, parentChunkId: null, level: 1, bodyHash: path, headingPath: word, heading: word, body: `${word} body explains the refresh flow` });
const seed = (...paths: string[]) => {
  store.begin();
  for (const p of paths) store.insertChunk(chunk(p, "wombat"));
  store.commit();
};

describe("B5 (r3): exclusion prefix matches the persisted path representation", () => {
  it("emits the platform separator: `lessons\\` for a Windows layout, `lessons/` for POSIX, \"\" for a source inside a lessons root", () => {
    expect(exclusionFor("C:\\proj\\docs", "C:\\proj\\docs\\lessons", win32)).toBe("lessons\\");
    expect(exclusionFor("C:\\proj\\docs", "C:\\proj\\docs\\a\\lessons", win32)).toBe("a\\lessons\\");
    expect(exclusionFor("/proj/docs", "/proj/docs/lessons", posix)).toBe("lessons/");
    expect(exclusionFor("C:\\proj\\docs\\lessons\\sub", "C:\\proj\\docs\\lessons", win32)).toBe("");
    expect(exclusionFor("C:\\proj\\docs", "D:\\elsewhere", win32)).toBeNull(); // another volume: unrelated
    expect(exclusionFor(join(tmp, "docs"), join(tmp, "docs", "lessons"))).toBe(`lessons${sep}`); // this OS
  });

  it("a `\\`-separated indexed path is excluded by the Windows prefix, exactly (case and sibling names kept)", () => {
    seed("lessons\\a.md", "Lessons\\b.md", "lessons-archive\\c.md", "guide.md");
    const prefix = exclusionFor("C:\\proj\\docs", "C:\\proj\\docs\\lessons", win32) as string;
    const kept = store.search("wombat", { limit: 10, excludePaths: [{ root: "docs", pathPrefix: prefix }] }).map((h) => h.path).sort();
    expect(kept).toEqual(["Lessons\\b.md", "guide.md", "lessons-archive\\c.md"]);
    // the old `/`-separated prefix left the lesson in the docs lane
    const old = store.search("wombat", { limit: 10, excludePaths: [{ root: "docs", pathPrefix: "lessons/" }] }).map((h) => h.path);
    expect(old).toContain("lessons\\a.md");
  });
});
