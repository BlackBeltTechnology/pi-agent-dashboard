// Enrichment plane: `kb annotate`, approve/reject, `--okf`, `okf lint`, config layering, authorization, the CLI surface.
// See change: add-kb-semantic-annotation-plane (test-plan E24-E26, E49, E61-E66, E71-E75, E77; design §4, §9.4, §10 D5/D7).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AnnotateCandidate, type AnnotateEnv, type AnnotateRequest, buildPrompt, CANDIDATE_SCHEMA, candidateShapeError, type ModelPort, mergeItems, okfLint, runAnnotate, runOkf, runReview, validateCandidate } from "../annotator.js";
import { loadConfig, type ResolvedConfig } from "../config.js";
import { parseFrontmatter } from "../frontmatter.js";
import { Ontology } from "../ontology.js";
import { reviewRows } from "../ontology-cli.js";
import { projectQueuePath, readQueue } from "../ontology-store.js";
import { isTrusted, recordTrust } from "../trust.js";
import { ent, type Item, idx, isolateHome, kbDoc, kbEdges, mkProject, mkTree, newStore, rel, type Tree } from "./helpers/kb-plane.js";

/** Mirrors ontology-store's lock location: OS temp dir, keyed by the canonical kb-ontology dir. */
const lockOf = (dir: string) => join(tmpdir(), `kb-ontology-${createHash("sha256").update(realpathSync(dir)).digest("hex").slice(0, 24)}.lock`);

const trees: Tree[] = [];
let restoreHome: () => void;
beforeEach(() => {
  restoreHome = isolateHome();
});
afterEach(() => {
  restoreHome();
  for (const t of trees.splice(0)) t.dispose();
});
const tree = (): Tree => {
  const t = mkTree();
  trees.push(t);
  return t;
};
const ANN = { enabled: true, paths: ["docs/**"] };
const stdout: string[] = [];
const stderr: string[] = [];
const envOf = (cfg: ResolvedConfig, t: Tree, port?: ModelPort, sources?: AnnotateEnv["sources"]): AnnotateEnv => ({
  cfg,
  sources: sources ?? [{ id: "docs", dir: t.abs("docs") }],
  port,
  now: () => new Date("2026-01-02T03:04:05.000Z"),
  out: (l) => stdout.push(l),
  err: (l) => stderr.push(l),
});
beforeEach(() => {
  stdout.length = 0;
  stderr.length = 0;
});
const read = (t: Tree, rel2: string) => readFileSync(t.abs(rel2), "utf8");
const block = (t: Tree, rel2: string) => {
  const b = parseFrontmatter(read(t, rel2)).kbBlock;
  if (!b?.ok) throw new Error(`no valid block in ${rel2}`);
  return b.block;
};
/** A model stub: records every request and answers per path. */
function stub(answers: Record<string, AnnotateCandidate | null>) {
  const calls: AnnotateRequest[][] = [];
  const port: ModelPort = async (reqs) => {
    calls.push(reqs);
    return reqs.map((r) => answers[r.path] ?? null);
  };
  return { port, calls, paths: () => calls.flat().map((r) => r.path) };
}
const dependsOn = (obj = "[[heartbeat]]"): AnnotateCandidate => ({ relations: [{ subject: "<self>", predicate: "kb:dependsOn", object: obj, confidence: 0.9 }] });

describe("annotate (D5, D7)", () => {
  it("E24 a known-vocabulary hallucination is staged `proposed`, never an edge, never queued", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nSome body text about the bridge.\n");
    const cfg = mkProject(t, { annotation: ANN });
    const m = stub({ "docs/a.md": dependsOn() });
    const r = await runAnnotate(envOf(cfg, t, m.port), []);
    expect(r.code).toBe(0);
    const b = block(t, "docs/a.md");
    expect(b.relations).toHaveLength(1);
    expect(b.relations[0]).toMatchObject({ predicate: "kb:dependsOn", object: "[[heartbeat]]", status: "proposed", source: "llm" });
    expect(b.annotator).toMatchObject({ model: "@fast", ontologyVersion: "2025.1", annotatedAt: "2026-01-02T03:04:05.000Z" });
    const s = newStore();
    await idx(s, t);
    expect(kbEdges(s).some((e) => e.endsWith("|kb:dependsOn"))).toBe(false);
    expect(readQueue(projectQueuePath(cfg.cwd))).toEqual([]);
  });

  it("the prompt carries the ontology whitelist; a second run over unchanged content makes no model call", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    const cfg = mkProject(t, { annotation: ANN });
    const onto = new Ontology(cfg.ontologySnapshot);
    const prompt = buildPrompt(onto, "docs/a.md");
    for (const c of ["kb:dependsOn", "skos:broader", "kb:about", "kb:Component", "skos:Concept"]) expect(prompt).toContain(c);
    expect(prompt).not.toContain("kb:anchoredTo  domain"); // deterministic-tier predicates are not offered to the model
    const m = stub({ "docs/a.md": dependsOn() });
    await runAnnotate(envOf(cfg, t, m.port), []);
    expect(m.calls).toHaveLength(1);
    await runAnnotate(envOf(cfg, t, m.port), []);
    expect(m.calls).toHaveLength(1);
    expect(stdout.join("\n")).toContain("1 unchanged (hash gate)");
    await runAnnotate(envOf(cfg, t, m.port), [], { force: true });
    expect(m.calls).toHaveLength(2);
  });

  it("validator: aliases normalized; reserved, stop-listed, unparsable, tier-invalid and low-confidence candidates dropped", () => {
    const onto = new Ontology({ ...loadOnto(), terms: { ...loadOnto().terms, stopList: ["kb:extends"] } });
    const v = validateCandidate(
      {
        relations: [
          { predicate: "depends on", object: "[[x]]", confidence: 0.9 },
          { predicate: "kb:cites", object: "[[x]]" },
          { predicate: "kb:extends", object: "[[x]]" },
          { predicate: "kb:anchoredTo", object: "path:a.ts" },
          { predicate: "kb:about", object: "not an id" },
          { predicate: "kb:about", object: "skos:Concept/x", confidence: 0.1 },
          { predicate: "schema:isPartOf", object: "[[y]]" },
        ],
        entities: [{ id: "skos:Concept/x", type: "skos:Concept" }, { id: "kb:Component/y", type: "skos:Concept" }],
      },
      onto,
      0.5,
    );
    expect(v.relations.map((r) => r.predicate)).toEqual(["kb:dependsOn", "schema:isPartOf"]);
    expect(v.entities.map((e) => e.id)).toEqual(["skos:Concept/x"]);
    expect(v.relations.every((r) => r.status === "proposed" && r.source === "llm")).toBe(true);
    expect(v.unknown).toEqual([{ curie: "schema:isPartOf", kind: "predicate" }]);
    expect(v.dropped).toBe(6);
  });

  it("E49 annotation is a no-op unless enabled", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    const cfg = mkProject(t); // annotation.enabled unset
    const m = stub({ "docs/a.md": dependsOn() });
    const before = read(t, "docs/a.md");
    const r = await runAnnotate(envOf(cfg, t, m.port), ["docs/a.md"]);
    expect(r.code).toBe(0);
    expect(m.calls).toHaveLength(0);
    expect(read(t, "docs/a.md")).toBe(before);
  });

  it("R1-B12 a structurally malformed answer is reported per file; the other files are still annotated", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody a.\n");
    t.put("docs/b.md", "# B\n\nBody b.\n");
    const cfg = mkProject(t, { annotation: ANN });
    const m = stub({ "docs/a.md": { relations: {} } as unknown as AnnotateCandidate, "docs/b.md": dependsOn() });
    expect((await runAnnotate(envOf(cfg, t, m.port), [])).code).toBe(0);
    expect(read(t, "docs/a.md")).toBe("# A\n\nBody a.\n");
    expect(stderr.join("\n")).toContain("docs/a.md: malformed model result (relations must be an array)");
    expect(block(t, "docs/b.md").relations).toHaveLength(1);
    for (const bad of [null, 7, "x", [], { entities: 1 }, { relations: [null] }, { entities: ["s"] }]) expect(candidateShapeError(bad)).not.toBeNull();
    expect(candidateShapeError({ entities: [], relations: [] })).toBeNull();
  });

  it("R2-B6 the advertised schema is enforced per field; a bad batch result is reported per file, never thrown", async () => {
    for (const bad of [
      { relations: [{ predicate: "kb:dependsOn", object: "[[x]]", confidence: "0.9" }] },
      { relations: [{ object: "[[x]]" }] },
      { relations: [{ predicate: "kb:dependsOn", object: "[[x]]", extra: 1 }] },
      { entities: [{ id: "kb:Component/x", type: "kb:Component", primary: "yes" }] },
      { entities: [{ id: "kb:Component/x", type: "kb:Component", confidence: 2 }] },
      { entities: [{ type: "kb:Component" }] },
    ]) expect(candidateShapeError(bad), JSON.stringify(bad)).not.toBeNull();
    expect(candidateShapeError({ relations: [{ subject: "<self>", predicate: "kb:dependsOn", object: "[[x]]", confidence: 0.5 }], entities: [{ id: "kb:Component/x", type: "kb:Component", label: "X", confidence: 1, primary: true }] })).toBeNull();
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody a.\n");
    t.put("docs/b.md", "# B\n\nBody b.\n");
    const cfg = mkProject(t, { annotation: ANN });
    for (const res of [null, "x", [], { 0: dependsOn() }]) {
      stderr.length = 0;
      const port = (async () => res) as unknown as ModelPort;
      expect((await runAnnotate(envOf(cfg, t, port), [])).code).toBe(0);
      expect(read(t, "docs/a.md")).toBe("# A\n\nBody a.\n");
      expect(stderr.join("\n")).toContain("docs/a.md: the model returned no usable result");
      expect(stderr.join("\n")).toContain("docs/b.md: the model returned no usable result");
    }
  });

  it("CR-T1 an editor save made while annotate waits on the queue lock is never overwritten", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    const cfg = mkProject(t, { annotation: ANN });
    const lockDir = dirname(projectQueuePath(cfg.cwd));
    mkdirSync(lockDir, { recursive: true });
    const script = t.abs("hold.mjs");
    const doc = t.abs("docs/a.md");
    writeFileSync(
      script,
      `import { DatabaseSync } from "node:sqlite";\nimport { writeFileSync } from "node:fs";\nconst db = new DatabaseSync(${JSON.stringify(lockOf(lockDir))});\ndb.exec("BEGIN IMMEDIATE");\nprocess.stdout.write("held\\n");\nsetTimeout(() => writeFileSync(${JSON.stringify(doc)}, "# A\\n\\nSaved by the editor.\\n"), 300);\nsetTimeout(() => { db.exec("COMMIT"); process.exit(0); }, 900);\n`,
    );
    const child = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "ignore"] });
    await new Promise<void>((res) => child.stdout.on("data", () => res()));
    const prev = process.env.KB_QUEUE_LOCK_WAIT_MS;
    process.env.KB_QUEUE_LOCK_WAIT_MS = "8000";
    try {
      const m = stub({ "docs/a.md": { relations: [{ predicate: "schema:isPartOf", object: "[[p]]", confidence: 0.9 }] } });
      await runAnnotate(envOf(cfg, t, m.port), []);
    } finally {
      if (prev === undefined) delete process.env.KB_QUEUE_LOCK_WAIT_MS;
      else process.env.KB_QUEUE_LOCK_WAIT_MS = prev;
    }
    await new Promise((res) => child.on("exit", res));
    expect(read(t, "docs/a.md")).toBe("# A\n\nSaved by the editor.\n");
    expect(stderr.join("\n")).toContain("docs/a.md: changed during annotation; left unchanged (re-run kb annotate)");
  }, 20_000);

  it("R1-B1 a file edited while the model call is in flight is left alone", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    const cfg = mkProject(t, { annotation: ANN });
    const port: ModelPort = async (reqs) => {
      t.put("docs/a.md", "# A\n\nThe author edited this meanwhile.\n");
      return reqs.map(() => dependsOn());
    };
    await runAnnotate(envOf(cfg, t, port), []);
    expect(read(t, "docs/a.md")).toBe("# A\n\nThe author edited this meanwhile.\n");
    expect(stderr.join("\n")).toContain("docs/a.md: changed during annotation; left unchanged (re-run kb annotate)");
  });

  it("E75 no model configured exits 2 and writes nothing", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    const cfg = mkProject(t, { annotation: ANN });
    const before = read(t, "docs/a.md");
    const r = await runAnnotate(envOf(cfg, t, undefined), ["docs/a.md"]);
    expect(r.code).toBe(2);
    expect(stderr).toContain("kb annotate: no model configured");
    expect(read(t, "docs/a.md")).toBe(before);
  });

  it("E73 remote and unlisted files are not sent to the model", async () => {
    const t = tree();
    t.put("remote/README.md", "# Remote\n\nA remote file.\n");
    t.put("notes/n.md", "# N\n\nNot listed.\n");
    t.put("docs/a.md", "# A\n\nListed.\n");
    const cfg = mkProject(t, { annotation: ANN });
    const m = stub({ "docs/a.md": dependsOn() });
    const sources = [
      { id: "remote", dir: t.abs("remote"), kind: "git" as const },
      { id: "p", dir: t.root, kind: "filesystem" as const },
    ];
    const keep = { readme: read(t, "remote/README.md"), n: read(t, "notes/n.md") };
    await runAnnotate(envOf(cfg, t, m.port, sources), []);
    expect(m.paths()).toEqual(["docs/a.md"]);
    expect(read(t, "remote/README.md")).toBe(keep.readme);
    expect(read(t, "notes/n.md")).toBe(keep.n);
    expect(stdout).toContain("skipped 2 unauthorized file(s)");
  });

  it("E74 lesson roots are never annotated", async () => {
    const t = tree();
    const doc = "---\ntype: kb:Lesson\n---\n# L\n\nA lesson.\n";
    t.put(".pi/lessons/l1.md", doc);
    const cfg = mkProject(t, { annotation: { enabled: true, paths: ["**"] } });
    const m = stub({ ".pi/lessons/l1.md": dependsOn() });
    await runAnnotate(envOf(cfg, t, m.port, [{ id: "l", dir: t.abs(".pi/lessons") }]), [".pi/lessons/l1.md"]);
    expect(m.calls).toHaveLength(0);
    expect(read(t, ".pi/lessons/l1.md")).toBe(doc);
  });

  it("E77 unknown vocabulary is queued once per term and reviewed with counts", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody a.\n");
    t.put("docs/b.md", "# B\n\nBody b.\n");
    const cfg = mkProject(t, { annotation: ANN });
    const cand: AnnotateCandidate = { relations: [{ predicate: "schema:isPartOf", object: "[[p]]", confidence: 0.8 }] };
    const m = stub({ "docs/a.md": cand, "docs/b.md": cand });
    await runAnnotate(envOf(cfg, t, m.port), []);
    const q = readQueue(projectQueuePath(cfg.cwd));
    expect(q).toEqual([{ curie: "schema:isPartOf", kind: "predicate", files: ["docs/a.md", "docs/b.md"] }]);
    expect(readFileSync(projectQueuePath(cfg.cwd), "utf8").trim().split("\n")).toHaveLength(1);
    const rows = reviewRows(cfg);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ curie: "schema:isPartOf", files: 2, staged: 2, blocked: 0 });
  });
});

describe("merge-preserving regeneration (§4)", () => {
  const humanItem = rel("kb:dependsOn", "[[h]]", { status: "approved", source: "human" });
  const detItem = rel("kb:anchoredTo", "path:a.ts", { source: "deterministic", status: "approved" });
  const pinnedItem: Item = { ...rel("kb:extends", "[[pin]]", { status: "approved", source: "llm" }), pinned: true };
  const oldLlm = rel("kb:feeds", "[[old]]", { status: "approved", source: "llm" });

  it("E64 human, deterministic and pinned items survive; the unpinned llm item is replaced", async () => {
    const t = tree();
    const doc = kbDoc({ relations: [humanItem, detItem, pinnedItem, oldLlm], annotator: ['model: "@fast"', 'ontologyVersion: "2025.1"', 'contentHash: "sha256:stale"', 'annotatedAt: "2025-01-01T00:00:00.000Z"'], body: "# New body\n\nChanged text.\n" });
    t.put("docs/a.md", doc);
    const cfg = mkProject(t, { annotation: ANN });
    const m = stub({ "docs/a.md": { relations: [{ predicate: "kb:owns", object: "[[fresh]]", confidence: 0.7 }] } });
    await runAnnotate(envOf(cfg, t, m.port), []);
    const out = read(t, "docs/a.md");
    const lines = (it: Item) => kbDoc({ relations: [it] }).split("\n").filter((l) => /^ {4}- | {6}\w/.test(l)).join("\n");
    for (const it of [humanItem, detItem, pinnedItem]) expect(out).toContain(lines(it));
    expect(out).not.toContain("[[old]]");
    expect(block(t, "docs/a.md").relations.map((r) => `${r.predicate}|${r.status}`)).toEqual(["kb:dependsOn|approved", "kb:anchoredTo|approved", "kb:extends|approved", "kb:owns|proposed"]);
  });

  it("E65 review decisions survive by identity", async () => {
    const t = tree();
    const r1 = rel("kb:dependsOn", "[[r1]]", { status: "approved" });
    const r2 = rel("kb:dependsOn", "[[r2]]", { status: "rejected" });
    t.put("docs/a.md", kbDoc({ relations: [r1, r2], annotator: ['contentHash: "sha256:stale"'], body: "# Changed\n\nBody.\n" }));
    const cfg = mkProject(t, { annotation: ANN });
    const c = (o: string) => ({ subject: "<self>", predicate: "kb:dependsOn", object: o, confidence: 0.9 });
    const m = stub({ "docs/a.md": { relations: [c("[[r1]]"), c("[[r2]]"), c("[[r3]]")] } });
    await runAnnotate(envOf(cfg, t, m.port), []);
    const got = block(t, "docs/a.md").relations.map((r) => `${r.object}|${r.status}`);
    expect(got.sort()).toEqual(["[[r1]]|approved", "[[r2]]|rejected", "[[r3]]|proposed"]);
  });

  it("E66 bytes outside kb: and the file's CRLF line endings are preserved", async () => {
    const t = tree();
    const doc = ["---", "title: T", "tags: [x]", "area: transport", "# a human comment", "---", "# Body", "", "Some CRLF body text.", ""].join("\r\n");
    t.put("docs/a.md", doc);
    const cfg = mkProject(t, { annotation: ANN });
    const m = stub({ "docs/a.md": dependsOn() });
    await runAnnotate(envOf(cfg, t, m.port), []);
    const out = read(t, "docs/a.md");
    expect(out.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/); // CRLF everywhere, no lone LF/CR
    const outLines = out.split("\r\n");
    const kbStart = outLines.indexOf("kb:");
    const kbEnd = outLines.indexOf("---", kbStart);
    expect(kbStart).toBeGreaterThan(0);
    expect([...outLines.slice(0, kbStart), ...outLines.slice(kbEnd)].join("\r\n")).toBe(doc);
  });

  it("R1-B9 retained items keep their source bytes (comments, quoting, key order, omitted defaults)", async () => {
    const t = tree();
    const human = ["    - object: '[[h]]'   # why: the author's note", "      predicate: kb:dependsOn", "      status: approved"]; // source omitted (defaults to human), keys reordered
    const pinned = ["    - predicate: \"kb:extends\"", "      object: \"[[pin]]\"", "      # pinned on purpose", "      status: 'approved'", "      source: llm", "      pinned: true"];
    const doc = ["---", "kb:", "  relations:", ...human, ...pinned, "---", "# Body", "", "Changed.", ""].join("\n");
    t.put("docs/a.md", doc);
    const cfg = mkProject(t, { annotation: ANN });
    const m = stub({ "docs/a.md": { relations: [{ predicate: "kb:owns", object: "[[fresh]]", confidence: 0.7 }] } });
    await runAnnotate(envOf(cfg, t, m.port), []);
    const out = read(t, "docs/a.md");
    expect(out).toContain(human.join("\n"));
    expect(out).toContain(pinned.join("\n"));
    expect(block(t, "docs/a.md").relations.map((r) => `${r.predicate}|${r.status}`)).toEqual(["kb:dependsOn|approved", "kb:extends|approved", "kb:owns|proposed"]);
  });

  it("R1-B9/R2-B5 a retained item written at another indentation keeps its exact bytes; new items follow its columns", async () => {
    const t = tree();
    const kept = ["  - predicate: kb:dependsOn  # keep me", "    object: '[[h]]'", "    status: approved"];
    const doc = ["---", "kb:", "  relations:", ...kept, "---", "# Body", ""].join("\n");
    t.put("docs/a.md", doc);
    const cfg = mkProject(t, { annotation: ANN });
    const m = stub({ "docs/a.md": dependsOn("[[n]]") });
    await runAnnotate(envOf(cfg, t, m.port), []);
    const out = read(t, "docs/a.md");
    expect(out).toContain(kept.join("\n"));
    expect(out).toMatch(/\n {2}- subject: "<self>"\n {4}predicate: "kb:dependsOn"\n {4}object: "\[\[n\]\]"/);
    expect(block(t, "docs/a.md").relations.map((r) => `${r.object}|${r.status}`)).toEqual(["[[h]]|approved", "[[n]]|proposed"]);
  });

  it("R3-B6 retained items keep their own line terminators in a mixed-EOL file", async () => {
    const t = tree();
    const kept = "    - predicate: kb:dependsOn\n      object: '[[h]]'\r\n      status: approved\r";
    const doc = `---\r\nkb:\r\n  relations:\r\n${kept}\n---\r\n# Body\r\n\r\nChanged.\r\n`;
    t.put("docs/a.md", doc);
    const cfg = mkProject(t, { annotation: ANN });
    const m = stub({ "docs/a.md": dependsOn("[[n]]") });
    await runAnnotate(envOf(cfg, t, m.port), []);
    const out = read(t, "docs/a.md");
    expect(out).toContain(`${kept}\n`);
    expect(block(t, "docs/a.md").relations.map((r) => `${r.object}|${r.status}`)).toEqual(["[[h]]|approved", "[[n]]|proposed"]);
  });

  it("R3-B9 a failed queue write leaves the file unannotated, so the next run retries it", async () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    const cfg = mkProject(t, { annotation: ANN });
    const qp = projectQueuePath(cfg.cwd);
    mkdirSync(qp, { recursive: true }); // a directory where the queue file must go: every queue write fails
    const unknown = { relations: [{ predicate: "schema:isPartOf", object: "[[p]]", confidence: 0.9 }] };
    const m = stub({ "docs/a.md": unknown });
    await runAnnotate(envOf(cfg, t, m.port), []);
    expect(read(t, "docs/a.md")).toBe("# A\n\nBody.\n");
    expect(stderr.join("\n")).toMatch(/docs\/a\.md: .*review queue/);
    rmSync(qp, { recursive: true, force: true });
    await runAnnotate(envOf(cfg, t, m.port), []);
    expect(block(t, "docs/a.md").relations).toHaveLength(1);
    expect(readQueue(qp).map((e) => e.curie)).toEqual(["schema:isPartOf"]);
  });

  it("mergeItems: an approved llm item not re-emitted is dropped", () => {
    const existing = { entities: [], relations: [{ predicate: "kb:owns", object: "[[gone]]", status: "approved" as const, source: "llm" as const, line: 1 }] };
    expect(mergeItems(existing, { entities: [], relations: [], unknown: [], dropped: 0 }).relations).toEqual([]);
  });
});

describe("review edits (D5)", () => {
  const proposed = (pred: string, obj: string) => rel(pred, obj, { status: "proposed" });
  it("E25 approve flips only the proposed llm items of the named file", async () => {
    const t = tree();
    t.put("docs/a.md", kbDoc({ relations: [proposed("kb:dependsOn", "[[x]]"), proposed("skos:related", "skos:Concept/y"), rel("kb:extends", "[[z]]", { status: "rejected" })] }));
    t.put("docs/b.md", kbDoc({ relations: [proposed("kb:dependsOn", "[[x]]")] }));
    const cfg = mkProject(t, { annotation: ANN });
    const bBefore = read(t, "docs/b.md");
    await runReview(envOf(cfg, t), "approve", ["docs/a.md"]);
    expect(block(t, "docs/a.md").relations.map((r) => r.status)).toEqual(["approved", "approved", "rejected"]);
    expect(read(t, "docs/b.md")).toBe(bBefore);
    expect(stdout).toContain("approved 2 item(s) in 1 file(s)");
  });

  it("E26 approve --term flips only items using that CURIE across files", async () => {
    const t = tree();
    const doc = kbDoc({ relations: [proposed("kb:dependsOn", "[[x]]"), proposed("skos:broader", "skos:Concept/y")] });
    t.put("docs/a.md", doc);
    t.put("docs/b.md", doc);
    const cfg = mkProject(t, { annotation: ANN });
    await runReview(envOf(cfg, t), "approve", ["docs/a.md", "docs/b.md"], { term: "kb:dependsOn" });
    for (const f of ["docs/a.md", "docs/b.md"]) expect(block(t, f).relations.map((r) => `${r.predicate}|${r.status}`)).toEqual(["kb:dependsOn|approved", "skos:broader|proposed"]);
    // no paths + --term = every authorized file; reject is symmetric
    await runReview(envOf(cfg, t), "reject", [], { term: "skos:broader" });
    for (const f of ["docs/a.md", "docs/b.md"]) expect(block(t, f).relations.map((r) => r.status)).toEqual(["approved", "rejected"]);
  });

  for (const action of ["approve", "reject"] as const) {
    it(`R2-B4 ${action} works on a mixed line-ending file (CRLF fences, LF and CR item lines)`, async () => {
      const t = tree();
      const doc = "---\r\nkb:\n  relations:\n    - predicate: kb:dependsOn\r    object: '[[m]]'\n      status: proposed\n      source: llm\r\n    - predicate: kb:dependsOn\n      object: '[[i]]'\n      source: llm\n---\r\n# Body\r\n";
      const fixed = doc.replace("    object: '[[m]]'", "      object: '[[m]]'");
      t.put("docs/a.md", fixed);
      const cfg = mkProject(t, { annotation: ANN });
      await runReview(envOf(cfg, t), action, ["docs/a.md"]);
      const to = action === "approve" ? "approved" : "rejected";
      expect(block(t, "docs/a.md").relations.map((r) => `${r.object}|${r.status}`)).toEqual([`[[m]]|${to}`, `[[i]]|${to}`]);
      expect(stdout).toContain(`${to} 2 item(s) in 1 file(s)`);
      const out = read(t, "docs/a.md");
      expect(out.startsWith("---\r\nkb:\n  relations:\n    - predicate: kb:dependsOn\r")).toBe(true);
      expect(out.endsWith("---\r\n# Body\r\n")).toBe(true);
    });

    it(`R1-B8 ${action} also flips a quoted \`proposed\` and an implicit (omitted) status, keeping the other bytes`, async () => {
      const t = tree();
      const doc = [
        "---",
        "kb:",
        "  relations:",
        "    - predicate: kb:dependsOn",
        "      object: '[[q]]'",
        '      status: "proposed"  # quoted',
        "      source: llm",
        "    - predicate: kb:dependsOn",
        "      object: '[[i]]'",
        "      source: llm",
        "    - predicate: kb:dependsOn",
        "      object: '[[r]]'",
        "      status: rejected",
        "      source: llm",
        "---",
        "# Body",
        "",
      ].join("\n");
      t.put("docs/a.md", doc);
      const cfg = mkProject(t, { annotation: ANN });
      await runReview(envOf(cfg, t), action, ["docs/a.md"]);
      const to = action === "approve" ? "approved" : "rejected";
      expect(block(t, "docs/a.md").relations.map((r) => `${r.object}|${r.status}`)).toEqual([`[[q]]|${to}`, `[[i]]|${to}`, "[[r]]|rejected"]);
      const out = read(t, "docs/a.md");
      expect(out).toContain(`      status: "${to}"  # quoted`);
      expect(out.replace(`      status: "${to}"  # quoted`, '      status: "proposed"  # quoted').replace(`      source: llm\n      status: ${to}\n`, "      source: llm\n")).toBe(doc);
      expect(stdout).toContain(`${to} 2 item(s) in 1 file(s)`);
    });
  }

  it("approve never touches human items or unauthorized files", async () => {
    const t = tree();
    const human = kbDoc({ relations: [rel("kb:dependsOn", "[[x]]", { status: "proposed", source: "human" })] });
    t.put("docs/h.md", human);
    t.put("notes/n.md", kbDoc({ relations: [proposed("kb:dependsOn", "[[x]]")] }));
    const cfg = mkProject(t, { annotation: ANN });
    const notes = read(t, "notes/n.md");
    await runReview(envOf(cfg, t, undefined, [{ id: "p", dir: t.root }]), "approve", ["docs/h.md", "notes/n.md"]);
    expect(read(t, "docs/h.md")).toBe(human);
    expect(read(t, "notes/n.md")).toBe(notes);
    expect(stdout).toContain("skipped 1 unauthorized file(s)");
  });
});

describe("OKF (§9.4)", () => {
  const withPrimary = (status: string) => kbDoc({ entities: [ent("kb:Component/bridge", "kb:Component", { status, primary: true })], body: "# A\n\nBody.\n" });
  it("E61 writes an absent type from the approved primary entity, leaving every other top-level line", async () => {
    const t = tree();
    t.put("docs/a.md", withPrimary("approved"));
    const cfg = mkProject(t, { annotation: ANN });
    const before = read(t, "docs/a.md").split("\n");
    await runOkf(envOf(cfg, t), ["docs/a.md"]);
    const after = read(t, "docs/a.md").split("\n");
    expect(after.filter((l) => !before.includes(l))).toEqual(["type: kb:Component"]);
    expect(after.filter((l) => before.includes(l))).toHaveLength(before.length);
    expect(parseFrontmatter(read(t, "docs/a.md")).fm?.type).toBe("kb:Component");
  });

  it("E62 a human type, tags and facets are never written", async () => {
    const t = tree();
    const doc = kbDoc({ head: ["type: guide", "tags: [x]", "area: transport"], entities: [ent("kb:Component/bridge", "kb:Component", { primary: true })] });
    t.put("docs/b.md", doc);
    const cfg = mkProject(t, { annotation: ANN });
    await runOkf(envOf(cfg, t), ["docs/b.md"]);
    expect(read(t, "docs/b.md")).toBe(doc);
    const s = newStore();
    await idx(s, t);
    expect(parseFrontmatter(read(t, "docs/b.md")).fm).toMatchObject({ type: "guide", tags: ["x"], area: "transport" });
  });

  it("E63 no approved primary → no write; okf lint names the file", async () => {
    const t = tree();
    const doc = withPrimary("proposed");
    t.put("docs/c.md", doc);
    const cfg = mkProject(t, { annotation: ANN });
    await runOkf(envOf(cfg, t), ["docs/c.md"]);
    expect(read(t, "docs/c.md")).toBe(doc);
    const r = await okfLint(envOf(cfg, t), ["docs/c.md"]);
    expect(r.code).toBe(1);
    expect(stderr.join("\n")).toContain("docs/c.md: missing non-empty type");
    t.put("docs/ok.md", "---\ntype: guide\n---\n# ok\n");
    expect((await okfLint(envOf(cfg, t), ["docs/ok.md"])).code).toBe(0);
  });
});

describe("config layering (D7)", () => {
  it("E72 a partial project override keeps inherited fields", () => {
    const t = tree();
    const home = process.env.HOME as string;
    mkdirSync(join(home, ".pi/dashboard"), { recursive: true });
    writeFileSync(join(home, ".pi/dashboard/knowledge_base.json"), JSON.stringify({ annotation: { enabled: true, paths: ["docs/**"], batchSize: 8 } }));
    const cfg = mkProject(t, { annotation: { batchSize: 4 } });
    expect(cfg.annotation).toEqual({ enabled: true, model: "@fast", paths: ["docs/**"], minConfidence: 0, batchSize: 4 });
    expect(cfg.ontology).toEqual({ path: ".pi/dashboard/kb-ontology/ontology.json", imports: [] });
    expect(() => loadConfigWith(t, { annotation: { batchSize: 0 } })).toThrow(/annotation.batchSize/);
  });
});

describe("CLI surface (D6, D7)", () => {
  const kbDir = fileURLToPath(new URL("..", import.meta.url));
  const cli = (t: Tree, args: string[]) =>
    spawnSync(process.execPath, ["--import", "tsx", join(kbDir, "cli.ts"), ...args, "--cwd", t.root], {
      cwd: kbDir,
      encoding: "utf8",
      env: { ...process.env, HOME: process.env.HOME, NODE_OPTIONS: [process.env.NODE_OPTIONS, "--experimental-sqlite"].filter(Boolean).join(" ") },
    });
  it("E71 an invalid --rel exits 2 naming the accepted forms", () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    mkProject(t);
    const r = cli(t, ["backlinks", "a.md", "--rel", "not a rel"]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("child_of");
    expect(r.stderr).toContain("CURIE");
    const ok = cli(t, ["backlinks", "a.md", "--rel", "kb:cites"]);
    expect(ok.status).toBe(0);
  });

  it("E49 over the CLI: `kb annotate` is a clean no-op when disabled; with no port it exits 2 once enabled", () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    mkProject(t);
    const off = cli(t, ["annotate", "docs/a.md"]);
    expect(off.status).toBe(0);
    mkProject(t, { annotation: ANN });
    const on = cli(t, ["annotate", "docs/a.md"]);
    expect(on.status).toBe(2);
    expect(on.stderr).toContain("kb annotate: no model configured");
    expect(read(t, "docs/a.md")).toBe("# A\n\nBody.\n");
  });

  it("R1-B11 disabled: annotate, --candidates and --okf resolve no source and read no candidate file", () => {
    const t = tree();
    const doc = kbDoc({ entities: [{ ...ent("kb:Component/bridge", "kb:Component"), primary: true } as Item] });
    t.put("docs/a.md", doc);
    const cfg = mkProject(t, { sources: ["docs", "git:https://127.0.0.1:9/nope.git"] });
    for (const args of [["annotate", "docs/a.md"], ["annotate", "--candidates", join(t.root, "missing.json")], ["annotate", "--okf", "docs/a.md"]]) {
      const r = cli(t, args);
      expect(r.status, args.join(" ")).toBe(0);
      expect(r.stdout, args.join(" ")).toContain("kb annotate: disabled");
      expect(r.stderr, args.join(" ")).toBe("");
    }
    expect(read(t, "docs/a.md")).toBe(doc);
    expect(existsSync(cfg.cacheDirAbs)).toBe(false);
  });

  it("R3-B3 a field-level schema violation sent through --candidates is reported and stages nothing", () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    mkProject(t, { annotation: ANN });
    const dump = join(t.root, "req.json");
    expect(cli(t, ["annotate", "--dump-requests", dump]).status).toBe(0);
    const [req] = JSON.parse(readFileSync(dump, "utf8")) as AnnotateRequest[];
    const cands = join(t.root, "cand.json");
    writeFileSync(cands, JSON.stringify({ "docs/a.md": { contentHash: req.contentHash, answer: { relations: [{ predicate: "kb:dependsOn", object: "[[x]]", confidence: "0.9" }] } } }));
    const r = cli(t, ["annotate", "--candidates", cands]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("docs/a.md: malformed model result (relations[0].confidence must be a number)");
    expect(read(t, "docs/a.md")).toBe("# A\n\nBody.\n");
  });

  it("R3-B4 enabled without a model and a TRUSTED cache-capable remote: exit 2, no cache written", () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    const remote = { ref: "git:https://127.0.0.1:9/nope.git" };
    const cfg = mkProject(t, { sources: ["docs", remote.ref], annotation: ANN });
    expect(recordTrust(remote)).toBe(true); // pre-authorized: resolution WOULD clone into the cache
    expect(isTrusted(remote)).toBe(true);
    const r = cli(t, ["annotate", "docs/a.md"]);
    expect(r.status).toBe(2);
    expect(r.stderr).toBe("kb annotate: no model configured\n");
    expect(existsSync(cfg.cacheDirAbs)).toBe(false);
  });

  it("R2-B10 enabled without a model: exit 2 before any source is resolved", () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    const cfg = mkProject(t, { sources: ["docs", "git:https://127.0.0.1:9/nope.git"], annotation: ANN });
    const r = cli(t, ["annotate", "docs/a.md"]);
    expect(r.status).toBe(2);
    expect(r.stderr).toBe("kb annotate: no model configured\n");
    expect(existsSync(cfg.cacheDirAbs)).toBe(false);
    expect(read(t, "docs/a.md")).toBe("# A\n\nBody.\n");
  });

  it("R1-B12 a malformed candidate file exits 2 before any write", () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    mkProject(t, { annotation: ANN });
    for (const bad of ["[]", "{not json", JSON.stringify({ "docs/a.md": dependsOn() }), JSON.stringify({ "docs/a.md": { contentHash: 1, answer: {} } })]) {
      const cands = join(t.root, "cand.json");
      writeFileSync(cands, bad);
      const r = cli(t, ["annotate", "--candidates", cands]);
      expect(r.status, bad).toBe(2);
      expect(r.stderr, bad).toContain("--candidates");
      expect(read(t, "docs/a.md")).toBe("# A\n\nBody.\n");
    }
  });

  it("R1-B1 a candidate for an older body is not staged against the new body", () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    mkProject(t, { annotation: ANN });
    const dump = join(t.root, "req.json");
    expect(cli(t, ["annotate", "--dump-requests", dump]).status).toBe(0);
    const [req] = JSON.parse(readFileSync(dump, "utf8")) as AnnotateRequest[];
    t.put("docs/a.md", "# A\n\nEdited after the dump.\n");
    const cands = join(t.root, "cand.json");
    writeFileSync(cands, JSON.stringify({ "docs/a.md": { contentHash: req.contentHash, answer: dependsOn() } }));
    const r = cli(t, ["annotate", "--candidates", cands]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("docs/a.md: the candidate answers an older body");
    expect(read(t, "docs/a.md")).toBe("# A\n\nEdited after the dump.\n");
  });

  it("the SKILL handoff: --dump-requests writes the prompts, --candidates stages them", () => {
    const t = tree();
    t.put("docs/a.md", "# A\n\nBody.\n");
    mkProject(t, { annotation: ANN });
    const dump = join(t.root, "req.json");
    expect(cli(t, ["annotate", "--dump-requests", dump]).status).toBe(0);
    const reqs = JSON.parse(readFileSync(dump, "utf8")) as AnnotateRequest[];
    expect(reqs.map((r) => r.path)).toEqual(["docs/a.md"]);
    expect(reqs[0].prompt).toContain("kb:dependsOn");
    expect(reqs[0].schema).toEqual(CANDIDATE_SCHEMA);
    expect(reqs[0].contentHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(read(t, "docs/a.md")).toBe("# A\n\nBody.\n");
    const cands = join(t.root, "cand.json");
    writeFileSync(cands, JSON.stringify({ "docs/a.md": { contentHash: reqs[0].contentHash, answer: dependsOn() } }));
    expect(cli(t, ["annotate", "--candidates", cands]).status).toBe(0);
    expect(block(t, "docs/a.md").relations[0].status).toBe("proposed");
    expect(cli(t, ["annotate", "approve", "docs/a.md"]).status).toBe(0);
    expect(block(t, "docs/a.md").relations[0].status).toBe("approved");
  });
});

function loadOnto() {
  return new Ontology(loadConfig(process.cwd(), {}).ontologySnapshot).snapshot();
}
function loadConfigWith(t: Tree, extra: Record<string, unknown>) {
  const p = t.abs(".pi/dashboard/knowledge_base.json");
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify({ sources: [{ ref: "docs" }], ...extra }));
  return loadConfig(t.root);
}
void vi;
