// The deletion sweep's survivor refresh must pair bytes and metadata of the SAME file version: a survivor replaced
// between the read and the stat must not be stored as old bytes under the new mtime (the next incremental walk would
// skip the new file at the mtime check). See change: context-manager-kernel (review r5 B5).
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { indexSource } from "../indexer.js";
import { SqliteFtsStore } from "../sqlite-store.js";

// Fault-injection seam over the indexer's fs reads (a replacement cannot be timed between the read and the stat).
const hooks: { afterRead?: (p: string) => void } = {};
vi.mock("node:fs", async (orig) => {
  const actual = await orig<typeof import("node:fs")>();
  return {
    ...actual,
    readFileSync: ((p: unknown, ...a: unknown[]) => {
      const out = (actual.readFileSync as (...x: unknown[]) => unknown)(p, ...a);
      hooks.afterRead?.(String(p)); // the bytes are already in hand: a replacement now is "between read and stat"
      return out;
    }) as typeof actual.readFileSync,
  };
});

const body = (link: string, word: string) => `# Guide\n${word} explains the refresh flow — see [the linked note](${link}) for more, with a body long enough to stay its own chunk after the markdown chunker merge pass.\n`;

describe("survivor refresh: bytes and mtime describe one file version", () => {
  let tmp: string;
  let store: SqliteFtsStore;
  let tick = 10_000;
  const dirOf = (n: string) => join(tmp, n);
  const names = () => store.neighbors("guide.md", 1).map((n) => n.name);
  const replace = (n: string, text: string) => {
    const abs = join(dirOf(n), "guide.md");
    writeFileSync(abs, text);
    const t = new Date(Date.now() + (tick += 5000));
    utimesSync(abs, t, t);
  };
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "kb-surv-ver-"));
    store = new SqliteFtsStore(join(tmp, "kb.db"));
    store.init();
    for (const [n, link, word] of [["project", "p-note.md", "projectword"], ["global", "g-note.md", "globalword"]] as const) {
      mkdirSync(dirOf(n), { recursive: true });
      writeFileSync(join(dirOf(n), "guide.md"), body(link, word));
    }
  });
  afterEach(() => {
    hooks.afterRead = undefined;
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  /** project walked first, global second (its links are the stored ones); then global's copy is deleted so the sweep refreshes the project survivor. */
  async function sweepWith(onProjectRead: () => void): Promise<void> {
    await indexSource(store, { root: "project", dir: dirOf("project") });
    await indexSource(store, { root: "global", dir: dirOf("global") });
    rmSync(join(dirOf("global"), "guide.md"));
    await indexSource(store, { root: "project", dir: dirOf("project") }); // skipped unchanged; remembered for the sweep
    hooks.afterRead = (p) => {
      if (p.startsWith(dirOf("project")) && p.endsWith("guide.md")) onProjectRead();
    };
    await indexSource(store, { root: "global", dir: dirOf("global") }); // the sweep re-extracts the project survivor
    hooks.afterRead = undefined;
  }

  it("a survivor replaced once between read and stat is re-read: the stored bytes match the stored mtime", async () => {
    let once = true;
    await sweepWith(() => {
      if (once) {
        once = false;
        replace("project", body("p2-note.md", "projectword"));
      }
    });
    expect(names()).toEqual(["p2-note.md"]); // never the old bytes under the new mtime
    await indexSource(store, { root: "project", dir: dirOf("project") });
    expect(names()).toEqual(["p2-note.md"]);
  });

  it("a survivor that keeps changing during the refresh stays re-ingestable: the next incremental walk stores the new content", async () => {
    let n = 0;
    await sweepWith(() => replace("project", body(`p${++n + 1}-note.md`, "projectword")));
    await indexSource(store, { root: "project", dir: dirOf("project") });
    expect(names()).toEqual([`p${n + 1}-note.md`]); // the file as it is on disk now
  });
});
