// Episode outcome ordering (#E14, #E24-#E28) and behavioural inference (#B4, #B5, #R2) for the step table.
import { describe, expect, it } from "vitest";
import {
  behaviouralPredictions,
  type CellReport,
  calibrateRule,
  cellEmits,
  crossValidate,
  cutBySession,
  episodeOutcome,
  factKey,
  type InvocationFact,
  infer,
  liftsByEra,
  type Rule,
  readLogFalsified,
  wilsonHalfWidth,
} from "../steptable-infer.js";
import { renderInferenceSection } from "../steptable-report.js";

const V = (verdict: "red" | "green" | "unobservable", source: "direct" | "log-reread" | "behavioural" | "none" = "direct") => ({ verdict, source });

describe("#E14 episode outcome is ordering-sensitive", () => {
  it.each([
    [[V("green"), V("red")], "red-only"],
    [[V("red"), V("green")], "red-green"],
    [[V("red")], "red-only"],
    [[], "no-signal"],
    [[V("green")], "green-only"],
  ])("%j → %s", (vs, want) => {
    expect(episodeOutcome(vs).outcome).toBe(want);
  });
});

describe("#E24 / #E15 / #E16 destroyed verdicts are never read as green", () => {
  it("an unobservable invocation next to a readable green leaves the episode unobservable", () => {
    expect(episodeOutcome([V("unobservable", "none"), V("green")]).outcome).toBe("unobservable");
    expect(episodeOutcome([V("green"), V("unobservable", "none")]).outcome).toBe("unobservable");
    expect(episodeOutcome([V("unobservable", "none")]).outcome).toBe("unobservable");
  });
  it("red then green stays red-green even with a destroyed run elsewhere (already established)", () => {
    expect(episodeOutcome([V("unobservable", "none"), V("red"), V("green")]).outcome).toBe("red-green");
  });
  it("label source is the weakest channel used", () => {
    expect(episodeOutcome([V("red"), V("green", "log-reread")]).source).toBe("log-reread");
    expect(episodeOutcome([V("red", "behavioural"), V("green")]).source).toBe("behavioural");
    expect(episodeOutcome([V("red"), V("green")]).source).toBe("direct");
    expect(episodeOutcome([V("unobservable", "none")]).source).toBe("none");
  });
});

describe("#B4 Wilson half-width boundary (z = 1.96)", () => {
  it("8/8 → 0.1622 suppressed; 9/9 → 0.1496 emits; 0/0 suppressed", () => {
    expect(wilsonHalfWidth(8, 8)).toBeCloseTo(0.1622, 4);
    expect(wilsonHalfWidth(9, 9)).toBeCloseTo(0.1496, 4);
    expect(cellEmits(8, 8)).toBe(false);
    expect(cellEmits(9, 9)).toBe(true);
    expect(cellEmits(0, 0)).toBe(false);
  });
  it("compares the UNROUNDED half-width: a 3 dp rounding of 0.1496 (0.150) must not suppress 9/9", () => {
    expect(Number(wilsonHalfWidth(9, 9).toFixed(3))).toBe(0.15);
    expect(cellEmits(9, 9)).toBe(true);
  });
});

const fact = (over: Partial<InvocationFact> & { stepIndex: number }): InvocationFact => ({
  sessionId: "s",
  startedAt: "2026-07-01T00:00:00.000Z",
  episodeIndex: 0,
  era: "pre-pipefail-fix",
  stratum: "log",
  feature: true,
  direct: null,
  recovered: null,
  ...over,
});
const cell = (stratum: "log" | "nolog", era: CellReport["era"], tp: number, n: number): CellReport => ({
  stratum, era, n, tp, fn: 0, precision: n ? tp / n : null, halfWidth: n ? wilsonHalfWidth(tp, n) : null, emits: cellEmits(tp, n),
});
const active: Record<"log" | "nolog", Rule> = { log: { active: true, score: 0.95 }, nolog: { active: true, score: 0.95 } };

describe("#B5 suppression is per cell, not global", () => {
  const destroyed = [
    fact({ stepIndex: 1, stratum: "log", era: "pre-pipefail-fix" }),
    fact({ stepIndex: 2, stratum: "nolog", era: "post-pipefail-fix" }),
  ];
  const cells = [cell("log", "pre-pipefail-fix", 9, 9), cell("nolog", "post-pipefail-fix", 9, 18)];
  it("only the (log, pre-fix) cell receives behavioural red", () => {
    const p = behaviouralPredictions(destroyed, active, cells, false);
    expect([...p]).toEqual([factKey(destroyed[0])]);
  });
  it("the report lists both cells with n, p̂, half-width and the suppressed marker on the second only (#R2)", () => {
    const text = renderInferenceSection({
      predictions: new Set(), cells: [cell("log", "pre-pipefail-fix", 9, 9), cell("log", "post-pipefail-fix", 8, 8), cell("nolog", "post-pipefail-fix", 9, 18)],
      strata: [], lifts: [], readLogDropped: false, labeledCount: 0,
    });
    expect(text).toMatch(/\| log \| post-pipefail-fix \| 8 \| 1\.00 \| 1\.00 \| 0\.1622 \| suppressed \(Wilson half-width ≥ 0\.15\)/);
    expect(text).toMatch(/\| log \| pre-pipefail-fix \| 9 \| 1\.00 \| 1\.00 \| 0\.1496 \| emits \|/);
    expect(text).toMatch(/\| nolog \| post-pipefail-fix \| 18 \| 0\.50 \| 1\.00 \| 0\.2097 \| suppressed/);
    expect(text).not.toMatch(/no signal found/i);
  });
});

describe("#E26 / #E27 / #E28 behavioural inference never overrides and never adds green", () => {
  const emitting = [cell("log", "pre-pipefail-fix", 9, 9), cell("nolog", "pre-pipefail-fix", 9, 9)];
  it("direct and log-reread labels always win; inference only looks at destroyed invocations", () => {
    const facts = [
      fact({ stepIndex: 1, direct: "green" }),
      fact({ stepIndex: 2, recovered: "red" }),
      fact({ stepIndex: 3 }),
    ];
    expect([...behaviouralPredictions(facts, active, emitting, false)]).toEqual([factKey(facts[2])]);
  });
  it("a destroyed invocation with no inspection / re-run stays unlabelled — and the output set can only mean `red`", () => {
    const quiet = fact({ stepIndex: 1, feature: false });
    expect(behaviouralPredictions([quiet], active, emitting, false).size).toBe(0);
  });
  it("a dropped readLog feature emits nothing in the log stratum, but does not touch no-log", () => {
    const facts = [fact({ stepIndex: 1, stratum: "log" }), fact({ stepIndex: 2, stratum: "nolog" })];
    expect([...behaviouralPredictions(facts, active, emitting, true)]).toEqual([factKey(facts[1])]);
  });
  it("an unavailable log feature is the no-log stratum, scored by its own rule (here inactive → abstain)", () => {
    const f = fact({ stepIndex: 1, stratum: "nolog", feature: true });
    expect(behaviouralPredictions([f], { log: active.log, nolog: { active: false, score: 0.2 } }, emitting, false).size).toBe(0);
  });
});

describe("falsification rule (11b.4c) and lifts", () => {
  const labeled = (n: number, era: InvocationFact["era"], red: boolean, feature: boolean) =>
    Array.from({ length: n }, (_, i) => fact({ stepIndex: i, era, feature, direct: red ? "red" : "green", sessionId: `${era}-${red}-${feature}` }));
  it("lift per era is P(f|red)/P(f|green); post-fix collapse falsifies readLog", () => {
    const rows = [
      ...labeled(6, "pre-pipefail-fix", true, true), ...labeled(4, "pre-pipefail-fix", true, false),
      ...labeled(1, "pre-pipefail-fix", false, true), ...labeled(9, "pre-pipefail-fix", false, false),
      // post-fix: the recipe no longer mandates re-reading → feature equally likely for red and green
      ...labeled(5, "post-pipefail-fix", true, true), ...labeled(5, "post-pipefail-fix", true, false),
      ...labeled(5, "post-pipefail-fix", false, true), ...labeled(5, "post-pipefail-fix", false, false),
    ];
    const lifts = liftsByEra(rows, "log");
    expect(lifts.find((l) => l.era === "pre-pipefail-fix")!.lift).toBeCloseTo(6, 5);
    expect(lifts.find((l) => l.era === "post-pipefail-fix")!.lift).toBeCloseTo(1, 5);
    expect(readLogFalsified(lifts)).toBe(true);
  });
  it("is retained when the post-fix lift survives, and falsified when it is undefined", () => {
    expect(readLogFalsified([{ era: "post-pipefail-fix", nRed: 5, nGreen: 5, pRed: 0.8, pGreen: 0.1, lift: 8 }])).toBe(false);
    expect(readLogFalsified([{ era: "pre-pipefail-fix", nRed: 5, nGreen: 5, pRed: 0.8, pGreen: 0.1, lift: 8 }])).toBe(true);
  });
});

describe("temporal nested cross-validation", () => {
  it("scores later folds with a rule calibrated on earlier folds only, and never emits green", () => {
    const rows: InvocationFact[] = [];
    for (let i = 0; i < 60; i++) {
      const red = i % 3 !== 0;
      rows.push(fact({ stepIndex: i, sessionId: `s${String(i).padStart(3, "0")}`, startedAt: new Date(Date.UTC(2026, 6, 1) + i * 3600_000).toISOString(), feature: red, direct: red ? "red" : "green", stratum: "log", era: "pre-pipefail-fix" }));
    }
    const counts = crossValidate(rows);
    const c = counts.get("log|pre-pipefail-fix")!;
    expect(c.tp).toBeGreaterThan(0);
    expect(c.fp).toBe(0);
    const destroyed = fact({ stepIndex: 999, sessionId: "zzz", feature: true });
    const res = infer([...rows, destroyed]);
    expect(res.labeledCount).toBe(60);
    // the only thing inference can produce is a set of red-labelled keys
    expect([...res.predictions].every((k) => k.includes("#"))).toBe(true);
  });
});

describe("folds never split a session (task 11b.3: no session in both folds)", () => {
  it("cutBySession keeps every session whole on one side", () => {
    const rows = ["a", "a", "a", "b", "b", "c", "d", "d"].map((sessionId, i) => ({ sessionId, i }));
    const [head, tail] = cutBySession(rows, 0.5);
    expect(new Set(head.map((r) => r.sessionId))).toEqual(new Set(["a", "b"]));
    expect(tail.every((r) => !["a", "b"].includes(r.sessionId))).toBe(true);
    expect(head.length + tail.length).toBe(rows.length);
  });

  it("one long session of red invocations cannot validate its own rule: it stays inactive (no held-out session)", () => {
    const one = Array.from({ length: 60 }, (_, i) => fact({ stepIndex: i, sessionId: "only", feature: true, direct: "red", stratum: "nolog" }));
    expect(calibrateRule(one, "nolog").active).toBe(false);
    const res = infer([...one, fact({ stepIndex: 100, sessionId: "later", stratum: "nolog", feature: true })]);
    expect(res.predictions.size).toBe(0);
  });
});
