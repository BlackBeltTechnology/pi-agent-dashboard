import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureDbGitignored } from "../db-gitignore.js";
import { SqliteFtsStore } from "../sqlite-store.js";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "kb-dbgi-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe("ensureDbGitignored", () => {
  it("writes a dir-local .gitignore covering the db and its sidecars", () => {
    ensureDbGitignored(join(dir, "index.db"));
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toContain("/index.db*\n");
  });

  it("strips the .tmp-<pid> suffix of a first-index temp build", () => {
    ensureDbGitignored(join(dir, "index.db.tmp-4242"));
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toContain("/index.db*\n");
  });

  it("is idempotent and appends to an existing .gitignore without clobbering", () => {
    writeFileSync(join(dir, ".gitignore"), "keep-me");
    ensureDbGitignored(join(dir, "index.db"));
    ensureDbGitignored(join(dir, "index.db"));
    const text = readFileSync(join(dir, ".gitignore"), "utf8");
    expect(text.startsWith("keep-me\n")).toBe(true);
    expect(text.match(/\/index\.db\*/g)).toHaveLength(1);
  });

  it("ignores :memory:", () => {
    ensureDbGitignored(":memory:");
    expect(existsSync(join(dir, ".gitignore"))).toBe(false);
  });
});

describe("SqliteFtsStore writer open", () => {
  it("gitignores the db by default", () => {
    const store = new SqliteFtsStore(join(dir, "kb", "index.db"));
    store.close();
    expect(readFileSync(join(dir, "kb", ".gitignore"), "utf8")).toContain("/index.db*\n");
  });
});
