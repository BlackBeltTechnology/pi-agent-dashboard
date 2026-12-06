// End to end on a fixture doc set: annotate → approve → index → promote → neighbors; OKF interop round trip.
// See change: add-kb-semantic-annotation-plane (tasks 7.2, 7.4).
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { type AnnotateCandidate, okfLint, runAnnotate, runOkf, runReview } from "../annotator.js";
import { reviewRows } from "../ontology-cli.js";
import { promoteTerm } from "../ontology-promote.js";
import { SqliteFtsStore } from "../sqlite-store.js";
import { buildIndex, idx, isolateHome, kbEdges, mkProject, mkTree, newStore, srcsOf, type Tree } from "./helpers/kb-plane.js";

let restore: () => void;
let t: Tree;
beforeEach(() => {
  restore = isolateHome();
  t = mkTree();
});
afterEach(() => {
  restore();
  t.dispose();
});

const candidate: AnnotateCandidate = {
  entities: [{ id: "skos:Concept/reconnection", type: "skos:Concept", label: "reconnection", confidence: 0.95, primary: true }],
  relations: [
    { subject: "skos:Concept/reconnection", predicate: "skos:broader", object: "skos:Concept/transport", confidence: 0.9 },
    { predicate: "schema:isPartOf", object: "[[b]]", confidence: 0.8 },
  ],
};

describe("OKF consumer (4b.2)", () => {
  it("indexes a bundle with reserved files and a dangling link without error, mapping each type", async () => {
    t.put("docs/index.md", "# Index\n\n- [Billing](billing.md)\n- [Missing](not-written-yet.md)\n");
    t.put("docs/log.md", "# Log\n\n## 2026-06-01\n\n**Added** billing.\n");
    t.put("docs/billing.md", "---\ntype: Concept\ntitle: Billing\ntimestamp: 2026-06-01T00:00:00Z\n---\n# Billing\n\nSee [pricing](pricing.md) which is not written yet.\n");
    const s = newStore();
    const r = await idx(s, t);
    expect(r.diag).toEqual([]);
    expect(kbEdges(s)).toEqual(["file:billing.md|entity:okf:Concept|kb:type"]);
    expect(s.counts().files).toBe(3);
  });
});

describe("annotate → approve → index → promote → neighbors", () => {
  it("7.2 each plane keeps its promise and the graph carries the approved hops only", async () => {
    t.put("docs/a.md", "---\ntitle: Reconnection\n---\n# Reconnection\n\nHow a session reconnects after a drop.\n");
    t.put("docs/b.md", "# B\n\nThe transport layer.\n");
    const cfg = mkProject(t, { annotation: { enabled: true, paths: ["docs/**"] } });
    const env = { cfg, sources: [{ id: "docs", dir: t.abs("docs") }], port: async () => [candidate], out: () => {}, err: () => {} };
    expect((await runAnnotate(env, [])).code).toBe(0);

    // staged: nothing reaches the graph yet
    await buildIndex(cfg);
    const db = () => new SqliteFtsStore(cfg.dbAbsPath);
    let s = db();
    expect(kbEdges(s).filter((e) => /\|(skos:broader|schema:isPartOf)$/.test(e))).toEqual([]);
    s.close();
    expect(reviewRows(cfg).map((r) => [r.curie, r.staged, r.blocked])).toEqual([["schema:isPartOf", 1, 0]]);

    // a human approves; the known-vocabulary item is emitted, the unknown-vocabulary one is blocked
    await runReview(env, "approve", ["docs/a.md"]);
    await buildIndex(cfg);
    s = db();
    expect(s.neighbors("skos:Concept/reconnection", 1, "skos:broader").map((n) => n.name)).toEqual(["skos:Concept/transport"]);
    expect(kbEdges(s).some((e) => e.endsWith("|schema:isPartOf"))).toBe(false);
    s.close();
    expect(reviewRows(cfg).map((r) => [r.curie, r.staged, r.blocked])).toEqual([["schema:isPartOf", 0, 1]]);

    // the curator promotes the term: a targeted re-index unblocks exactly the approved item
    expect(await promoteTerm(cfg, "schema:isPartOf", srcsOf(cfg))).toBe("promoted schema:isPartOf: re-indexed 1 file(s)");
    s = db();
    expect(kbEdges(s)).toContain("file:a.md|file:b.md|schema:isPartOf");
    s.close();
    expect(reviewRows(cfg)).toEqual([]);
  });

  it("7.4 the OKF round trip: --okf writes the type, lint passes, a plain YAML consumer ignores the kb: extension", async () => {
    t.put("docs/a.md", "---\ntitle: Reconnection\n---\n# Reconnection\n\nHow a session reconnects.\n");
    const cfg = mkProject(t, { annotation: { enabled: true, paths: ["docs/**"] } });
    const env = { cfg, sources: [{ id: "docs", dir: t.abs("docs") }], port: async () => [candidate], out: () => {}, err: () => {} };
    await runAnnotate(env, []);
    await runReview(env, "approve", ["docs/a.md"]);
    expect((await okfLint(env, ["docs/a.md"])).code).toBe(1); // no type yet
    await runOkf(env, ["docs/a.md"]);
    expect((await okfLint(env, ["docs/a.md"])).code).toBe(0);
    const text = readFileSync(t.abs("docs/a.md"), "utf8");
    const fm = parseYaml(/^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "") as Record<string, unknown>;
    expect(fm.type).toBe("skos:Concept");
    expect(fm.title).toBe("Reconnection");
    expect(typeof fm.kb).toBe("object"); // an unknown key: preserved, never rejected
    expect((fm.kb as { relations: unknown[] }).relations).toHaveLength(2);
  });
});
