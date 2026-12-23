import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { brief, check, type Files, pointer, template, tree } from "./helpers/fixture.js";
import { checkLanding, Repo } from "./helpers/git.js";

const [X, Y] = ["a".repeat(64), "b".repeat(64)];
const row = (oid: string, id = "58123") => [id, "s.png", `attachments/${id}-s.png`, "10", "image/png", oid, "Jane Doe", "2026-11-06T10:00:00Z"];
const build = (...rows: [oid: string, id?: string][]): Files =>
  tree({ tickets: { "T-1": rows.length ? { attachments: rows.map(([oid, id]) => row(oid, id)), files: Object.fromEntries(rows.map(([oid, id]) => [`${id ?? "58123"}-s.png`, pointer(oid, 10)])) } : {} } });

it("never overwrites an attachment (E249)", () => {
  const base = build([X]);
  const found = checkLanding(base, build([Y]));
  expect(brief(found)).toEqual(["attachment-overwritten T-1/attachments.md"]);
  expect(found[0].message).toContain("58123");
  // The blob alone is caught by the row it no longer matches and by the base.
  const blobOnly = new Map(base).set("tickets/T-1/attachments/58123-s.png", pointer(Y, 10));
  expect(brief(checkLanding(base, blobOnly))).toEqual(["attachment-pointer-mismatch T-1/attachments.md", "attachment-overwritten T-1/attachments.md"]);
  expect(brief(checkLanding(base, build()))).toEqual(["attachment-overwritten T-1/attachments.md"]);
  expect(checkLanding(base, build([X], [Y, "58124"]))).toEqual([]);
});

const hasLfs = spawnSync("git", ["lfs", "version"]).status === 0;
it.skipIf(!hasLfs)("accepts a clone with pointers and one with the files (E266)", () => {
  const repo = new Repo();
  const clone = mkdtempSync(join(tmpdir(), "tix-api-lfs-"));
  try {
    const contents = [1, 2, 3].map((n) => new Uint8Array(3000).fill(n));
    const rows = contents.map((bytes, i) => {
      const cells = row(createHash("sha256").update(bytes).digest("hex"), String(i + 1));
      cells[3] = "3000";
      return cells;
    });
    const files = tree({ tickets: { "T-1": { attachments: rows, files: Object.fromEntries(contents.map((bytes, i) => [`${i + 1}-s.png`, bytes])) } } });
    repo.git("lfs", "install", "--local");
    repo.write(files);
    repo.write([[".gitattributes", template("gitattributes")]]);
    repo.git("add", "-A");
    repo.git("commit", "-qm", "c");
    const env = { ...process.env, GIT_LFS_SKIP_SMUDGE: "1" };
    execFileSync("git", ["clone", "-q", repo.dir, clone], { env });
    const git = (...args: string[]) => execFileSync("git", ["-C", clone, ...args], { env, encoding: "utf8" });
    const read = () => {
      const other = Object.assign(Object.create(Repo.prototype), { dir: clone }) as Repo;
      return new Map([...files.keys()].map((p) => [p, other.readWorktree(p)] as const));
    };
    const pointers = read();
    expect(pointers.get("tickets/T-1/attachments/1-s.png")?.length).toBeLessThan(1024);
    expect(check(pointers)).toEqual([]);
    git("lfs", "install", "--local");
    git("lfs", "pull");
    const smudged = read();
    expect(smudged.get("tickets/T-1/attachments/1-s.png")?.length).toBe(3000);
    expect(check(smudged)).toEqual([]);
  } finally {
    repo.remove();
    rmSync(clone, { recursive: true, force: true });
  }
});
