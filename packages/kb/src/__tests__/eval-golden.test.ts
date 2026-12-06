// Tests for the golden-fixture loader contract (eval.ts loadGolden).
// Folded from openspec/changes/fix-kb-eval-measurement-integrity/test-plan.md
// (E4 accepted shapes, E5 malformed rejection, E6 item validation).
// Exemplar: packages/kb/src/__tests__/kb.test.ts.
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { checkParaphraseOverlap, contentTokens, corpusFromFs, corpusFromStore } from "../../eval/golden-overlap.js";
import { loadGolden } from "../eval.js";
import type { SqliteFtsStore } from "../sqlite-store.js";
import { buildFixtureStore } from "./helpers/omni-fixtures.js";

const PROVENANCE = fileURLToPath(new URL("../../eval/golden.provenance.json", import.meta.url));
const PARAPHRASE_V2 = fileURLToPath(new URL("../../eval/golden.paraphrase-v2.json", import.meta.url));
const REPO = fileURLToPath(new URL("../../../../", import.meta.url));

afterEach(() => vi.restoreAllMocks());

describe("loadGolden (E4 accepted shapes)", () => {
  it("a bare array loads; no provenance header on stderr", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const items = loadGolden([{ q: "a", expect: "b" }], "arr.json");
    expect(items).toEqual([{ q: "a", expect: "b" }]);
    expect(err).not.toHaveBeenCalled();
  });

  it("the bundled {items:[...]} shape loads; intent/minedAt header goes to stderr only", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const items = loadGolden({ intent: "markdown-intent", minedAt: "2026-08-01", n: 1, items: [{ q: "a", expect: "b" }] }, "obj.json");
    expect(items).toEqual([{ q: "a", expect: "b" }]);
    expect(err).toHaveBeenCalledTimes(1);
    expect(err.mock.calls[0][0]).toContain("markdown-intent");
    expect(err.mock.calls[0][0]).toContain("2026-08-01");
  });
});

describe("loadGolden (E5 malformed rejection)", () => {
  const cases: Array<[string, unknown]> = [
    ["a bare JSON string", '"just a string"'],
    ["an empty object", {}],
    ["{items: <not an array>}", { items: "x" }],
    ["the real provenance metadata file", JSON.parse(readFileSync(PROVENANCE, "utf8"))],
  ];
  for (const [name, raw] of cases) {
    it(`${name} throws naming BOTH accepted shapes + the file`, () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      expect(() => loadGolden(raw, "bad.json")).toThrow(/bare array.*items.*bad\.json/s);
    });
  }
});

describe("loadGolden (E6 item validation)", () => {
  it("a non-string q and a missing expect are rejected with file + array index (today: silent zero)", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => loadGolden({ items: [{ q: 1, expect: "a" }] }, "f.json")).toThrow(/f\.json.*\[0\]/s);
    expect(() => loadGolden({ items: [{ q: "ok", expect: "x" }, { q: "x" }] }, "f.json")).toThrow(/f\.json.*\[1\]/s);
  });
});

// change add-omni-embedding-retrieval, test-plan #E51/#E52: the paraphrase set must share no content
// token with its target's heading path and first 200 characters, checked against the corpus.
describe("corpus-aware paraphrase overlap check (E51)", () => {
  let dir: string;
  let store: SqliteFtsStore;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "kb-overlap-"));
    store = await buildFixtureStore(dir, 4); // topic-0.md = "# tunnel gateway guide 0" …
  });
  afterAll(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("an item sharing the token 'tunnel' with its target's heading fails, naming that item", () => {
    const items = [
      { q: "reach the service from outside through a secure pipe", expect: "topic-1.md" }, // control: no shared token
      { q: "how do I open a tunnel to the outside", expect: "topic-0.md" },
    ];
    const v = checkParaphraseOverlap(items, corpusFromStore(store));
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ index: 1, q: items[1].q, expect: "topic-0.md" });
    expect(v[0].shared).toContain("tunnel");
  });

  it("tokens in the target's first 200 characters count as overlap too; plural/singular is the same token", () => {
    // the opening section reads "Overview of the tunnel gateway subsystem … It explains how …"
    const v = checkParaphraseOverlap([{ q: "several overviews of what explains it", expect: "topic-0.md" }], corpusFromStore(store));
    expect(v[0]?.shared).toEqual(["explain", "overview"]); // plural / 3rd-person folded to the same token
  });

  it("a target that resolves to no file is a violation, not a silent pass", () => {
    const v = checkParaphraseOverlap([{ q: "anything at all", expect: "no-such-file.md" }], corpusFromStore(store));
    expect(v).toHaveLength(1);
    expect(v[0].reason).toMatch(/no target/);
  });

  it("stopwords and short tokens are not content tokens", () => {
    expect([...contentTokens("What is the API of this?")]).toEqual(["api"]);
  });
});

describe("committed golden.paraphrase-v2.json (E52)", () => {
  it("has ≥40 items and no item shares a content token with its target (checked over the real repo corpus)", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const items = loadGolden(JSON.parse(readFileSync(PARAPHRASE_V2, "utf8")), "golden.paraphrase-v2.json");
    expect(items.length).toBeGreaterThanOrEqual(40);
    expect(new Set(items.map((i) => i.q)).size).toBe(items.length); // no duplicate queries
    const v = checkParaphraseOverlap(items, corpusFromFs(REPO));
    expect(v.map((x) => `[${x.index}] "${x.q}" → ${x.expect}: ${x.reason ?? x.shared.join(", ")}`)).toEqual([]);
  });
});
