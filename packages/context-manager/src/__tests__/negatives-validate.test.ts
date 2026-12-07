// Negatives validation (test-plan #E31, K9): an in-domain candidate is kept only if its key term has no match in
// the docs kb index, the eval files themselves excluded. The index here is a real kb store holding one doc that
// mentions `zephyrquark` and a chunk of `eval/negatives.in-domain.json` that mentions `wombatflux`.
// Exemplar: packages/kb/src/__tests__/sweep-rows.test.ts. See change: context-manager-kernel (task 10.3).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Chunk, SqliteFtsStore } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EVAL_EXCLUDES, type NegativeItem, termInIndex, validateInDomain } from "../../eval/calibrate-floor.js";

const NEGATIVES_FILE = "packages/context-manager/eval/negatives.in-domain.json";

const chunk = (path: string, text: string, docType: Chunk["docType"] = "doc"): Chunk => ({
  root: "repo",
  path,
  chunkId: `${path}:0`,
  headingPath: path,
  heading: path,
  level: 1,
  parentChunkId: null,
  docType,
  body: text,
  bodyHash: `hash-${path}`,
});

let dir: string;
let store: SqliteFtsStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cm-negatives-"));
  store = new SqliteFtsStore(join(dir, "index.db"));
  store.init();
  store.begin();
  store.insertChunk(chunk("docs/guide.md", "The guide explains the zephyrquark refresh cycle in detail."));
  store.insertChunk(chunk(NEGATIVES_FILE, "wombatflux appears only in the negatives file itself."));
  store.commit();
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("E31: in-domain negatives are validated against the docs index", () => {
  it("rejects the candidate whose key term is in an indexed doc and keeps the one whose term is only in the eval file", () => {
    const candidates: NegativeItem[] = [
      { q: "how does the zephyrquark refresh cycle work", term: "zephyrquark" },
      { q: "how is wombatflux configured", term: "wombatflux" },
    ];
    const { kept, rejected } = validateInDomain(candidates, (term) => termInIndex(store, term, EVAL_EXCLUDES));
    expect(kept.map((i) => i.term)).toEqual(["wombatflux"]);
    expect(rejected.map((r) => r.item.term)).toEqual(["zephyrquark"]);
    expect(rejected[0].reason).toMatch(/zephyrquark.*indexed/);
  });

  it("the exclusion is what keeps the second candidate: without it the eval file's own chunk would match", () => {
    expect(termInIndex(store, "wombatflux", [])).toBe(true); // control: the chunk is in the index
    expect(termInIndex(store, "wombatflux", EVAL_EXCLUDES)).toBe(false);
    expect(termInIndex(store, "zephyrquark", EVAL_EXCLUDES)).toBe(true);
    expect(termInIndex(store, "neverindexedterm", EVAL_EXCLUDES)).toBe(false);
  });

  it("a candidate without a key term cannot be validated and is rejected", () => {
    const { kept, rejected } = validateInDomain([{ q: "no term here" }], () => false);
    expect(kept).toEqual([]);
    expect(rejected[0].reason).toMatch(/no key term/);
  });
});
