// Delivery content + budget tiers (test-plan F9). See change: add-self-improvement-memory.
import { describe, expect, it } from "vitest";
import { buildDelivery, problemsBodyBytes, renderProblemFull, SIM_FRAMING, SIM_RULES } from "../core/delivery.js";
import { problemIdOf } from "../core/ids.js";
import type { AttemptView, ProblemView } from "../core/problems.js";
import { SCHEMA } from "../core/types.js";

let n = 0;
function attempt(problemName: string, files: string[], whatBytes: number, at: string): AttemptView {
  n++;
  return {
    attempt: {
      schema: SCHEMA, id: `a-${String(n).padStart(10, "0")}`, problemId: problemIdOf(problemName), problemName, at,
      what: "w".repeat(whatBytes), files, rationale: "r", predicted: [{ kind: "signature", value: "err:bash:enoent" }],
      provenance: { projectName: "p", model: "faux-1" }, trust: "agent", backfilled: false,
    },
    resolvedProblemId: problemIdOf(problemName),
    status: "pending",
    outcomes: [{ result: "pending", source: "none" }],
    reviewed: false,
    deliverable: true,
  };
}
function problem(name: string, attempts: AttemptView[], withheld = false): ProblemView {
  return {
    id: problemIdOf(name), name: withheld ? undefined : name, attempts: withheld ? attempts.map((a) => ({ ...a, deliverable: false })) : attempts,
    withheld, latestAt: attempts[attempts.length - 1].attempt.at, hitRate: null,
  };
}

const KB = 1024;
const EDITED = ".pi/skills/x/SKILL.md";

describe("F9 delivery content and budget", () => {
  const others = [
    problem("one", [attempt("one", ["AGENTS.md"], 3 * KB, "2026-01-05T00:00:00Z")]),
    problem("two", [attempt("two", ["AGENTS.md"], 3 * KB, "2026-01-04T00:00:00Z")]),
    problem("three", [attempt("three", ["AGENTS.md"], 3 * KB, "2026-01-03T00:00:00Z")]),
  ];
  const withheld = problem("hidden", [attempt("hidden", ["AGENTS.md"], 10, "2026-01-01T00:00:00Z")], true);

  it("framing, 8 rules and the withheld line are present", () => {
    const d = buildDelivery({ scopeLabel: "project scope (p)", problems: [...others, withheld], budget: 12 * KB });
    expect(d.text).toContain(SIM_FRAMING);
    expect(SIM_RULES).toHaveLength(8);
    for (const r of SIM_RULES) expect(d.text).toContain(r);
    expect(d.text).toContain("1 problem withheld");
    expect(d.text).not.toContain("hidden");
  });

  it("within budget: all full; one byte less: the tail goes one-line", () => {
    const budget = problemsBodyBytes(others);
    const all = buildDelivery({ scopeLabel: "s", problems: others, budget });
    expect(all.full).toEqual(others.map((p) => p.id));
    expect(all.oneLine).toEqual([]);
    const tight = buildDelivery({ scopeLabel: "s", problems: others, budget: budget - 1 });
    expect(tight.full).toEqual(others.slice(0, 2).map((p) => p.id));
    expect(tight.oneLine).toEqual([others[2].id]);
  });

  // Records cap `what` at 4,000 chars, so big problems are many attempts.
  const many = (name: string, n: number, bytes: number, day0: number) =>
    Array.from({ length: n }, (_, i) => attempt(name, [EDITED], bytes, `2025-11-${String(day0 + i).padStart(2, "0")}T00:00:00Z`));

  it("a tier-1 problem of 20 KB (< 24 KB cap) is full and first", () => {
    const t1 = problem("tier one", many("tier one", 6, 3300, 1));
    const d = buildDelivery({ scopeLabel: "s", problems: [...others, t1], budget: 12 * KB, editedKey: EDITED });
    expect(Buffer.byteLength(renderProblemFull(t1))).toBeGreaterThan(19 * KB);
    expect(d.tier1).toEqual([t1.id]);
    expect(d.full[0]).toBe(t1.id);
    expect(d.text.indexOf("## tier one")).toBeLessThan(d.text.indexOf("one (p-"));
    expect(d.text).toContain(renderProblemFull(t1));
    expect(d.oneLine).toEqual(others.map((p) => p.id)); // budget already spent by tier 1
  });

  it("a tier-1 problem of 25 KB (> cap) shows latest attempts full, older summarised", () => {
    const atts = many("big", 8, 3300, 1);
    const big = problem("big", atts);
    expect(Buffer.byteLength(renderProblemFull(big))).toBeGreaterThan(25 * KB);
    const d = buildDelivery({ scopeLabel: "s", problems: [big], budget: 12 * KB, editedKey: EDITED });
    const latest = atts[atts.length - 1];
    const oldest = atts[0];
    expect(d.text).toContain(`${latest.attempt.id} [faux-1 · p] pending`);
    expect(d.text).toContain(`${oldest.attempt.id} pending (pending):`);
    expect(d.text).not.toContain(`${oldest.attempt.id} [faux-1 · p]`);
    expect(Buffer.byteLength(d.text)).toBeLessThan(26 * KB);
  });

  it("an @project skill key is tier 1 only for attempts of the same project", () => {
    const a = attempt("skill", ["skill:y@project"], 10, "2026-01-01T00:00:00Z");
    const p = problem("skill", [a]);
    expect(buildDelivery({ scopeLabel: "s", problems: [p], budget: KB, editedKey: "skill:y@project", sessionProject: "p" }).tier1).toEqual([p.id]);
    expect(buildDelivery({ scopeLabel: "s", problems: [p], budget: KB, editedKey: "skill:y@project", sessionProject: "q" }).tier1).toEqual([]);
  });
});
