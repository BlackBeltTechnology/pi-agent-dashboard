// `runIndexAtomic({ coldOnly: true })`: a first build that NEVER touches an existing database. A pre-existing
// `dbPath`, or one published by a successor while the build ran, discards the build's temp and returns
// `{ status: "exists" }`; the publication is an exclusive create (hard link, never a rename over the target).
// See change: context-manager-kernel (review r5 B1, kb half).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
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

  // review r6 B1 (kb half): a former claim holder that resumed after a takeover must not publish — `stillOwner` is
  // checked immediately before and immediately after the publication.
  describe("stillOwner (claim fence around the publication)", () => {
    const builtTemp = (): string => {
      const tmp = `${dbPath}.tmp-1`;
      const t = new SqliteFtsStore(tmp);
      t.init();
      t.checkpointAndClose();
      return tmp;
    };
    const noLink = (): never => {
      throw Object.assign(new Error("EPERM: no hard links"), { code: "EPERM" });
    };
    const successorReplaces = (): void => {
      unlinkSync(dbPath); // a successor publishes its own file (a different inode) at the path
      publishSuccessor();
    };

    it("lost BEFORE the link: nothing is published, the temp is discarded", async () => {
      const link = vi.fn();
      const res = await installIndex(builtTemp(), dbPath, { log: () => {}, linkSync: link }, { exclusive: true, stillOwner: () => false });
      expect(res.branch).toBe("exists");
      expect(link).not.toHaveBeenCalled();
      expect(existsSync(dbPath)).toBe(false);
      expect(tempsLeft()).toEqual([]);
    });

    it("a throwing check counts as not owner (nothing published)", async () => {
      const res = await installIndex(builtTemp(), dbPath, { log: () => {} }, { exclusive: true, stillOwner: () => { throw new Error("boom"); } });
      expect(res.branch).toBe("exists");
      expect(existsSync(dbPath)).toBe(false);
      expect(tempsLeft()).toEqual([]);
    });

    it("held throughout: published as before", async () => {
      const res = await installIndex(builtTemp(), dbPath, { log: () => {} }, { exclusive: true, stillOwner: () => true });
      expect(res.branch).toBe("link");
      expect(existsSync(dbPath)).toBe(true);
      expect(tempsLeft()).toEqual([]);
    });

    it("lost AFTER the link: our own inode is removed from the path, the temp is discarded", async () => {
      const calls = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
      const res = await installIndex(builtTemp(), dbPath, { log: () => {} }, { exclusive: true, stillOwner: calls });
      expect(res.branch).toBe("exists");
      expect(calls).toHaveBeenCalledTimes(2);
      expect(existsSync(dbPath)).toBe(false);
      expect(tempsLeft()).toEqual([]);
    });

    it("lost AFTER the link and a successor already replaced the path: the successor's file is untouched", async () => {
      let n = 0;
      const owner = (): boolean => {
        if (++n === 1) return true;
        successorReplaces();
        return false;
      };
      const res = await installIndex(builtTemp(), dbPath, { log: () => {} }, { exclusive: true, stillOwner: owner });
      expect(res.branch).toBe("exists");
      const check = new SqliteFtsStore(dbPath);
      expect(check.search("successor", { limit: 3 }).map((h) => h.root)).toEqual(["successor"]);
      check.close();
      expect(tempsLeft()).toEqual([]);
    });

    it("no-hard-link fallback: lost before the rename publishes nothing", async () => {
      const rename = vi.fn();
      const res = await installIndex(builtTemp(), dbPath, { log: () => {}, linkSync: noLink, renameSync: rename }, { exclusive: true, stillOwner: () => false });
      expect(res.branch).toBe("exists");
      expect(rename).not.toHaveBeenCalled();
      expect(existsSync(dbPath)).toBe(false);
      expect(tempsLeft()).toEqual([]);
    });

    it("no-hard-link filesystem (exclusive): fail safe — nothing renamed, nothing published, the target that appears after the check survives (review r8 B1a)", async () => {
      const rename = vi.fn();
      const log = vi.fn();
      const owner = vi.fn(() => true);
      // the target appears AFTER every existence check the build makes: a check-then-rename would replace it
      const res = await installIndex(builtTemp(), dbPath, { log, linkSync: noLink, renameSync: rename, existsSync: () => false }, { exclusive: true, stillOwner: owner });
      expect(res.branch).toBe("exists");
      expect(rename).not.toHaveBeenCalled();
      expect(existsSync(dbPath)).toBe(false);
      expect(tempsLeft()).toEqual([]);
      expect(log.mock.calls.map((c) => String(c[0])).join("\n")).toMatch(/install-failed=no-exclusive-publish/);

      publishSuccessor();
      const before = fingerprint();
      const res2 = await installIndex(builtTemp(), dbPath, { log: () => {}, linkSync: noLink, renameSync: rename, existsSync: () => false }, { exclusive: true, stillOwner: () => true });
      expect(res2.branch).toBe("exists");
      expect(rename).not.toHaveBeenCalled();
      expect(fingerprint()).toBe(before);
    });

    // review r8 B1b: the lost-owner cleanup never unlinks a replacement — the entry is moved aside atomically first
    it("lost AFTER the link, path replaced before the cleanup: the replacement survives at the path, nothing left aside", async () => {
      let n = 0;
      const res = await installIndex(builtTemp(), dbPath, { log: () => {} }, { exclusive: true, stillOwner: () => (++n === 1 ? true : (successorReplaces(), false)) });
      expect(res.branch).toBe("exists");
      const check = new SqliteFtsStore(dbPath);
      expect(check.search("successor", { limit: 3 }).map((h) => h.root)).toEqual(["successor"]);
      check.close();
      expect(readdirSync(join(root, "kb")).filter((f) => f.includes(".lost-"))).toEqual([]);
      expect(tempsLeft()).toEqual([]);
    });

    it("cleanup that moved a replacement aside restores it with a no-overwrite link; a path recreated meanwhile keeps the moved file under its token name", async () => {
      // the replacement is swapped in by the very rename that moves the path aside (the moved file is the successor's)
      let n = 0;
      const real = await import("node:fs");
      const log = vi.fn();
      const res = await installIndex(builtTemp(), dbPath, {
        log,
        renameSync: (from, to) => {
          if (String(to).includes(".lost-")) successorReplaces(); // the path now holds a different inode, then is moved aside
          real.renameSync(from, to);
        },
        linkSync: (existing, target) => {
          if (existing.includes(".lost-") && target === dbPath) writeFileSync(dbPath, "recreated"); // a third file appears before the restore
          real.linkSync(existing, target);
        },
      }, { exclusive: true, stillOwner: () => (++n === 1) });
      expect(res.branch).toBe("exists");
      expect(readFileSync(dbPath, "utf8")).toBe("recreated"); // never overwritten
      const aside = readdirSync(join(root, "kb")).filter((f) => f.includes(".lost-"));
      expect(aside).toHaveLength(1); // the successor's moved db is kept, not deleted
      const check = new SqliteFtsStore(join(root, "kb", aside[0]));
      expect(check.search("successor", { limit: 3 }).map((h) => h.root)).toEqual(["successor"]);
      check.close();
      expect(log.mock.calls.map((c) => String(c[0])).join("\n")).toMatch(/lost-restore/);
    });

    it("runIndexAtomic({ coldOnly, stillOwner }) forwards the check: a lost claim publishes nothing", async () => {
      expect(await run({ stillOwner: () => false })).toEqual({ status: "exists" });
      expect(existsSync(dbPath)).toBe(false);
      expect(tempsLeft()).toEqual([]);
    });
  });
});
