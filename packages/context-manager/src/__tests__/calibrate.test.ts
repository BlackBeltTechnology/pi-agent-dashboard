// The floor calibration script's modes (test-plan #E30, K9, G3): tiny synthetic golden and negative fixtures
// where the ship rule passes and where it fails, with the script's I/O injected (no index, no disk).
//   report mode          -> measurements.md fields, no config
//   --write + failing    -> nothing written, the reason printed
//   --write + passing    -> retrieval.floor.docs = {value, norm}, other keys preserved
// Exemplar: packages/kb/src/__tests__/sweep-rows.test.ts. See change: context-manager-kernel (task 10.2).
import { describe, expect, it } from "vitest";
import {
  type CalibrationDeps,
  type CalibrationIo,
  chooseCandidate,
  type GoldenProbe,
  type GoldenSetName,
  halfOf,
  type NegativeProbe,
  runCalibration,
  upsertSection,
} from "../../eval/calibrate-floor.js";

const MEASUREMENTS = "/m/measurements.md";
const CONFIG = "/p/.pi/dashboard/context_manager.json";
const EXISTING = "# Measurements — context-manager-kernel\n\n## P3 — warm latency\n\nkept text\n";

/** `n` distinct queries of one half and one name (the split is a hash of the query text). */
function queries(tag: string, half: "select" | "verify", n: number): string[] {
  const out: string[] = [];
  for (let i = 0; out.length < n; i++) if (halfOf(`${tag} q${i}`) === half) out.push(`${tag} q${i}`);
  return out;
}

interface World {
  /** relevance of the first hit per half, per golden set */
  md: { select: number[]; verify: number[] };
  src: { select: number[]; verify: number[] };
  /** relevance of the negatives' first hit, per half (one value per query) */
  inDomain: { select: number[]; verify: number[] };
  offDomain: { select: number[]; verify: number[] };
}

/** Deps whose `search` answers from a table: golden queries hit their expected path at rank 1 with the given relevance. */
function build(w: World): CalibrationDeps {
  const table = new Map<string, { path: string; score: number }[]>();
  const golden = (tag: string, rel: { select: number[]; verify: number[] }) =>
    (["select", "verify"] as const).flatMap((half) =>
      queries(tag, half, rel[half].length).map((q, i) => {
        table.set(q, [{ path: `docs/${tag}-${half}-${i}.md`, score: -rel[half][i] }]);
        return { q, expect: `docs/${tag}-${half}-${i}.md` };
      }),
    );
  const negatives = (tag: string, rel: { select: number[]; verify: number[] }) =>
    (["select", "verify"] as const).flatMap((half) =>
      queries(tag, half, rel[half].length).map((q, i) => {
        table.set(q, [{ path: "docs/unrelated.md", score: -rel[half][i] }]);
        return { q, term: `term${tag}${half}${i}` };
      }),
    );
  return {
    golden: { "markdown-intent": golden("md", w.md), "source-intent": golden("src", w.src) },
    negatives: { inDomain: negatives("in", w.inDomain), offDomain: negatives("off", w.offDomain) },
    search: (q) => table.get(q) ?? [],
    termInIndex: () => false,
    chunks: 1234,
  };
}

const PASSING: World = {
  md: { select: [10, 11, 12, 13, 14, 15], verify: [11, 12, 13, 14, 15, 16] },
  src: { select: [12, 13, 14, 15, 16, 17], verify: [12, 13, 14, 15, 16, 17] },
  inDomain: { select: [2, 3, 2, 3], verify: [2, 3, 2, 3] },
  offDomain: { select: [1, 1, 1, 1], verify: [1, 1, 1, 1] },
};
/** Same positives, but the in-domain negatives score like real answers: abstention stays far below 50%. */
const FAILING_ABSTENTION: World = { ...PASSING, inDomain: { select: [20, 21, 20, 21], verify: [20, 21, 20, 21] } };
/** Same, but the verify half of the markdown set sits below the floor: 6 lost hits (> 3). */
const FAILING_RECALL: World = { ...PASSING, md: { select: PASSING.md.select, verify: [1, 2, 3, 4, 5, 6] } };
/** Same, but the source-intent verify half's top hit would be dropped: P@1/MRR leave the 0.02 band. */
const FAILING_P1: World = { ...PASSING, src: { select: PASSING.src.select, verify: [1, 20, 20, 20, 20, 20] } };

interface Rig {
  io: CalibrationIo;
  files: Map<string, string>;
  writes: string[];
  logs: string[];
}
function rig(config?: string): Rig {
  const files = new Map<string, string>([[MEASUREMENTS, EXISTING]]);
  if (config !== undefined) files.set(CONFIG, config);
  const writes: string[] = [];
  const logs: string[] = [];
  return {
    files,
    writes,
    logs,
    io: {
      read: (p) => files.get(p),
      write: (p, text) => {
        writes.push(p);
        files.set(p, text);
      },
      log: (line) => logs.push(line),
    },
  };
}
const opts = (write: boolean) => ({ write, configPath: CONFIG, measurementsPath: MEASUREMENTS });

describe("E30: calibration script modes", () => {
  it("report mode writes every measurements.md field and no config (ship rule passing)", () => {
    const r = rig();
    const out = runCalibration(build(PASSING), opts(false), r.io);
    expect(out.report.ship.pass).toBe(true);
    expect(r.writes).toEqual([MEASUREMENTS]); // no config
    const md = r.files.get(MEASUREMENTS) as string;
    expect(md.startsWith(EXISTING)).toBe(true); // the earlier groups' content is intact
    expect(md).toContain("## Abstention floor calibration");
    expect(md).toContain("Candidate floor: 12 (norm `raw`)");
    expect(md).toMatch(/markdown-intent: lost 1 of 6 queries with a Recall@10 hit \(verify n=6\)/);
    expect(md).toMatch(/source-intent: lost 0 of 6 queries with a Recall@10 hit \(verify n=6\)/);
    expect(md).toMatch(/source-intent P@1 delta: 0\.000 \(\d\.\d+ → \d\.\d+, n=6\)/);
    expect(md).toMatch(/source-intent MRR delta: 0\.000 \(\d\.\d+ → \d\.\d+, n=6\)/);
    expect(md).toContain("In-domain negatives abstained (verify): 4 of 4 = 100% (n=4)");
    expect(md).toContain("Off-domain negatives abstained (verify): 4 of 4 = 100% (n=4)");
    expect(md).toContain("Index chunks: 1234");
    expect(md).toContain("Ship rule: PASS");
    expect(md).toMatch(/Cold first search: [\d.]+ ms/);
  });

  it("report mode on a failing rule still records the measurement (verdict FAIL with the reason) and writes no config", () => {
    const r = rig();
    const out = runCalibration(build(FAILING_ABSTENTION), opts(false), r.io);
    expect(out.report.ship.pass).toBe(false);
    expect(r.writes).toEqual([MEASUREMENTS]);
    const md = r.files.get(MEASUREMENTS) as string;
    expect(md).toContain("Ship rule: FAIL");
    expect(md).toMatch(/in-domain abstention 0% \(0 of 4\) < 50%/);
    expect(md).toContain("In-domain negatives abstained (verify): 0 of 4 = 0% (n=4)");
  });

  it("a rerun replaces the calibration section instead of appending a second one", () => {
    const r = rig();
    runCalibration(build(PASSING), opts(false), r.io);
    runCalibration(build(FAILING_ABSTENTION), opts(false), r.io);
    const md = r.files.get(MEASUREMENTS) as string;
    expect(md.match(/## Abstention floor calibration/g)).toHaveLength(1);
    expect(md).toContain("Ship rule: FAIL");
    expect(md).not.toContain("Ship rule: PASS");
    expect(md.startsWith(EXISTING)).toBe(true);
  });

  it.each([
    ["in-domain abstention below 50%", FAILING_ABSTENTION, /in-domain abstention/],
    ["more than 3 lost hits in a verify half", FAILING_RECALL, /markdown-intent: 6 queries lose their Recall@10 hit \(> 3\)/],
    ["P@1/MRR outside the 0.02 band", FAILING_P1, /source-intent P@1 delta/],
  ])("--write with a failing rule (%s) writes nothing and prints the reason", (_name, world, reason) => {
    const r = rig('{"enabled":true}');
    const out = runCalibration(build(world), opts(true), r.io);
    expect(out.report.ship.pass).toBe(false);
    expect(out.exitCode).toBe(1);
    expect(r.writes).toEqual([]);
    expect(r.files.get(CONFIG)).toBe('{"enabled":true}');
    expect(r.files.get(MEASUREMENTS)).toBe(EXISTING);
    expect(r.logs.join("\n")).toMatch(/not written/);
    expect(r.logs.join("\n")).toMatch(reason);
  });

  it("--write with a passing rule writes retrieval.floor.docs = {value, norm, chunks} (the calibration chunk count, the drift baseline of `/context status`) and preserves every other key", () => {
    const r = rig(JSON.stringify({ enabled: true, other: { keep: [1, 2] }, retrieval: { floor: { lessons: { value: 3, norm: "raw" } }, keepMe: "yes" } }));
    const out = runCalibration(build(PASSING), opts(true), r.io);
    expect(out.report.ship.pass).toBe(true);
    expect(out.exitCode).toBe(0);
    expect(r.writes).toEqual([CONFIG]);
    expect(JSON.parse(r.files.get(CONFIG) as string)).toEqual({
      enabled: true,
      other: { keep: [1, 2] },
      retrieval: { floor: { lessons: { value: 3, norm: "raw" }, docs: { value: 12, norm: "raw", chunks: 1234 } }, keepMe: "yes" },
    });
  });

  it("--write with a passing rule creates the config when none exists", () => {
    const r = rig();
    runCalibration(build(PASSING), opts(true), r.io);
    expect(JSON.parse(r.files.get(CONFIG) as string)).toEqual({ retrieval: { floor: { docs: { value: 12, norm: "raw", chunks: 1234 } } } });
  });

  it("--write refuses to touch a malformed config (nothing written, reason printed)", () => {
    const r = rig("{ not json");
    const out = runCalibration(build(PASSING), opts(true), r.io);
    expect(out.exitCode).toBe(1);
    expect(r.writes).toEqual([]);
    expect(r.logs.join("\n")).toMatch(/malformed/);
  });
});

describe("candidate selection and the split", () => {
  it("halfOf is a stable two-way split of the query text", () => {
    const halves = Array.from({ length: 200 }, (_, i) => halfOf(`query ${i}`));
    expect(halves).toEqual(Array.from({ length: 200 }, (_, i) => halfOf(`query ${i}`)));
    const select = halves.filter((h) => h === "select").length;
    expect(select).toBeGreaterThan(60);
    expect(select).toBeLessThan(140);
  });

  const golden = (set: GoldenSetName, q: string, score: number, half: "select" | "verify" = "select"): GoldenProbe => ({ set, q, half, score: -score, rank: 1 });
  const negative = (q: string, score: number): NegativeProbe => ({ q, half: "select", score: -score });

  it("the candidate is the highest floor losing at most 2 hits per golden set on the select halves", () => {
    const g = {
      "markdown-intent": [5, 6, 7, 8].map((s, i) => golden("markdown-intent", `aa bb ${i}`, s)),
      "source-intent": [9, 3, 8, 4, 7].map((s, i) => golden("source-intent", `aa bb ${i}`, s)),
    };
    const c = chooseCandidate(g, [], []);
    // markdown: 3rd smallest of 5,6,7,8 = 7; source: 3rd smallest of 3,4,7,8,9 = 7 -> 7 loses {5,6} and {3,4}
    expect(c).toEqual({ value: 7, norm: "raw" });
  });

  it("picks the norm that separates the in-domain negatives better", () => {
    // 2-term golden queries with raw relevance 4..8: raw floor 6, per-term floor 3. The 8-term negatives score raw 8
    // (above the raw floor: kept) but per-term 1 (below the per-term floor: abstained).
    const g = { "markdown-intent": [4, 5, 6, 7, 8].map((s, i) => golden("markdown-intent", `aa b${i}`, s)), "source-intent": [4, 5, 6, 7, 8].map((s, i) => golden("source-intent", `aa b${i}`, s)) };
    const neg = [negative("aa bb cc dd ee ff gg hh", 8), negative("ab bc cd de ef fg gh hi", 8)];
    expect(chooseCandidate(g, neg, [])).toEqual({ value: 3, norm: "per-term" });
  });

  it("a set with at most 2 hits cannot lose more than 2, so the other set bounds the floor; with no set to bound it there is no candidate (floor 0)", () => {
    const few = [5, 6].map((s, i) => golden("markdown-intent", `aa b${i}`, s));
    const many = [5, 6, 7, 8].map((s, i) => golden("source-intent", `aa b${i}`, s));
    expect(chooseCandidate({ "markdown-intent": few, "source-intent": many }, [], []).value).toBe(7);
    expect(chooseCandidate({ "markdown-intent": few, "source-intent": few }, [], []).value).toBe(0);
  });

  it("upsertSection appends once and then replaces only its own section", () => {
    const a = upsertSection("# T\n\n## Other\n\nx\n", "## Abstention floor calibration\n\nfirst\n");
    const b = upsertSection(`${a}\n## After\n\ny\n`, "## Abstention floor calibration\n\nsecond\n");
    expect(b).toContain("second");
    expect(b).not.toContain("first");
    expect(b).toContain("## Other\n\nx");
    expect(b).toContain("## After\n\ny");
  });
});
