// `runIndexAtomic({ coldOnly: true })`: a first build that NEVER touches an existing database. A pre-existing
// `dbPath`, or one published by a successor while the build ran, discards the build's temp and returns
// `{ status: "exists" }`; the publication is an exclusive create (hard link, never a rename over the target).
// See change: context-manager-kernel (review r5 B1, kb half).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ColdOnlyIndexOpts, installIndex, runIndexAtomic } from "../index-run.js";
import { SqliteFtsStore } from "../sqlite-store.js";

const PAD = "Body text comfortably longer than the hundred character minimum so the chunk stays its own chunk in the index here.";
let root: string;
let dir: string;
let dbPath: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kb-cold-only-"));
  dir = join(root, "docs");
  dbPath = join(root, "kb", "index.db");
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, "kb"), { recursive: true });
  for (let i = 0; i < 3; i++) writeFileSync(join(dir, `f${i}.md`), `# Doc ${i}\n\n${PAD} ${i}\n`);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A successor's published database (its own rows), closed. */
function publishSuccessor(): void {
  const s = new SqliteFtsStore(dbPath);
  s.init();
  s.insertChunk({ root: "successor", path: "s.md", chunkId: "s0", headingPath: "S", heading: "S", level: 1, parentChunkId: null, docType: "doc", body: "successor row", bodyHash: "s0" });
  s.checkpointAndClose();
}
const fingerprint = () => `${readFileSync(dbPath).toString("hex")}:${statSync(dbPath).ino}:${statSync(dbPath).mtimeMs}`;
const tempsLeft = () => readdirSync(join(root, "kb")).filter((f) => f.includes(".tmp-"));
const run = (extra: Partial<ColdOnlyIndexOpts> = {}) => runIndexAtomic({ dbPath, sources: [{ id: "docs", dir }], log: () => {}, ...extra, coldOnly: true }) as unknown as Promise<Record<string, unknown>>;

describe("coldOnly", () => {
  it("builds and installs when dbPath is absent (result shape unchanged)", async () => {
    const r = await run();
    expect(r.status).toBeUndefined();
    expect((r.counts as { files: number }).files).toBe(3);
    expect(existsSync(dbPath)).toBe(true);
    expect(tempsLeft()).toEqual([]);
  });

  it("a pre-existing database is never indexed in place: untouched, `exists`, no temp", async () => {
    publishSuccessor();
    const before = fingerprint();
    const r = await run();
    expect(r).toEqual({ status: "exists" });
    expect(fingerprint()).toBe(before);
    expect(tempsLeft()).toEqual([]);
  });

  it("a database published while the build runs is untouched; the build's temp is discarded", async () => {
    let published = false;
    const r = await run({
      indexOpts: {
        onProgress: () => {
          if (!published) {
            published = true;
            publishSuccessor();
          }
        },
      },
    });
    expect(published).toBe(true);
    expect(r).toEqual({ status: "exists" });
    const check = new SqliteFtsStore(dbPath);
    expect(check.counts().files).toBe(0); // the successor's database (a chunk row, no file rows), not the build's
    expect(check.search("successor", { limit: 3 }).map((h) => h.root)).toEqual(["successor"]);
    check.close();
    expect(tempsLeft()).toEqual([]);
  });

  it("a filesystem without hard links never renames over an existing target", async () => {
    const rename = vi.fn();
    const noLink = (): never => {
      throw Object.assign(new Error("EPERM: no hard links"), { code: "EPERM" });
    };
    let published = false;
    const r = await run({
      install: { linkSync: noLink, renameSync: rename },
      indexOpts: { onProgress: () => { if (!published) { published = true; publishSuccessor(); } } },
    });
    expect(r).toEqual({ status: "exists" });
    expect(rename).not.toHaveBeenCalled();
    expect(tempsLeft()).toEqual([]);
  });

  it("installIndex exclusive: the target appearing after the existence check is refused by the hard link (EEXIST), never replaced", async () => {
    const tmp = `${dbPath}.tmp-1`;
    const t = new SqliteFtsStore(tmp);
    t.init();
    t.checkpointAndClose();
    publishSuccessor();
    const before = fingerprint();
    const res = await installIndex(tmp, dbPath, { log: () => {}, existsSync: () => false }, { exclusive: true });
    expect(res.branch).toBe("exists");
    expect(fingerprint()).toBe(before);
    expect(tempsLeft()).toEqual([]);
  });

  it("installIndex exclusive on a no-hard-link filesystem whose first existence check misses re-checks before renaming", async () => {
    const tmp = `${dbPath}.tmp-1`;
    const t = new SqliteFtsStore(tmp);
    t.init();
    t.checkpointAndClose();
    publishSuccessor();
    const before = fingerprint();
    const rename = vi.fn();
    // first check (inside the link-failure handler) lies "absent"; the re-check right before the rename sees the target
    const exists = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const res = await installIndex(tmp, dbPath, { log: () => {}, linkSync: () => { throw Object.assign(new Error("EPERM"), { code: "EPERM" }); }, existsSync: exists, renameSync: rename }, { exclusive: true });
    expect(res.branch).toBe("exists");
    expect(rename).not.toHaveBeenCalled();
    expect(fingerprint()).toBe(before);
  });
});
