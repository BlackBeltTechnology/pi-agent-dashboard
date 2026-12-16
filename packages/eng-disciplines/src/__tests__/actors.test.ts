/**
 * rebuild-package-diagrams actors: optional diagrams/actors.json (actors + function-actor
 * matrix) is gated by build-site and embedded in the catalog with derived use cases/screens.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PKG } from "./files";

const DIAGRAMS = join(PKG, ".pi", "skills", "rebuild-package-diagrams", "scripts", "diagrams.mjs");
const run = (...args: string[]) => {
  const r = spawnSync(process.execPath, [DIAGRAMS, ...args], { encoding: "utf8" });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};
const catalogData = (html: string) => JSON.parse(html.match(/<script type="application\/json" id="catalog-data">([\s\S]*?)<\/script>/)?.[1] ?? "{}");

let dir: string;
let pkg: string;
const put = (rel: string, v: unknown) => {
  mkdirSync(join(pkg, rel, ".."), { recursive: true });
  writeFileSync(join(pkg, rel), typeof v === "string" ? v : JSON.stringify(v));
};
const SPEC = "# x Specification\n\n## Purpose\nX.\n\n## Requirements\n\n### Requirement: Submit\nThe student SHALL submit.\n\n#### Scenario: ok\n- **WHEN** a\n- **THEN** b\n";
const UC = { id: "UC1", name: "Submit", actor: "Student", trigger: "t", requirements: ["spec:x#Submit"], refs: [], entities: [], screens: ["SCR-a"] };
const good = () => ({
  actors: [
    { id: "Student", name: "Diák", account: "self-registered", screens: ["SCR-b"], refs: ["spec:x#Submit"] },
    { id: "Editor", name: "Szerkesztő" },
    { id: "Admin", name: "Admin", inherits: ["Editor"] },
  ],
  matrix: {
    columns: ["Student", "Editor", "Admin"],
    groups: [{ title: "A.1", rows: [
      { op: "Submit solution", cells: { Student: "own", Editor: "-", Admin: "" }, refs: ["BR-1"] },
      { op: "Edit problem", cells: { Student: "-", Editor: "own field", Admin: "yes" } },
    ] }],
  },
});

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "act-"));
  pkg = join(dir, "pkg");
  put("model.md", "# Domain model\n\n## Order\nCapabilities: x\nIdentity: id\nPersistence: table orders\n\n- `id` — string; required.\n");
  put("rules.md", "# Rules\n\n## BR-1\nStatement: one.\n");
  put("capabilities/x/spec.md", SPEC);
  for (const id of ["SCR-a", "SCR-b"]) put(`ui/screens/${id}.json`, { id, kind: "route", name: id, template: "a.htm", scope: [], actions: [] });
  put("diagrams/use-cases.json", [UC]);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("catalog actors", () => {
  it("no actors.json: build-site passes and embeds actors null", () => {
    const out = join(dir, "c0.html");
    expect(run("build-site", pkg, out).code).toBe(0);
    expect(catalogData(readFileSync(out, "utf8")).actors).toBeNull();
  });

  it("embeds actors with derived use cases, screens and allowed-operation counts", () => {
    put("diagrams/actors.json", good());
    const out = join(dir, "c1.html");
    const r = run("build-site", pkg, out);
    expect(r.stderr).toBe("");
    expect(r.code).toBe(0);
    const a = catalogData(readFileSync(out, "utf8")).actors;
    const by = Object.fromEntries(a.actors.map((x: { id: string }) => [x.id, x]));
    expect(by.Student).toMatchObject({ useCases: ["UC1"], screens: ["SCR-a", "SCR-b"], allowed: 1 });
    expect(by.Editor).toMatchObject({ useCases: [], allowed: 1, inherits: [] });
    expect(by.Admin).toMatchObject({ inherits: ["Editor"], allowed: 1 });
    expect(a.matrix.columns).toEqual(["Student", "Editor", "Admin"]);
  });

  it("refuses unknown actors, screens, columns, cells and dangling refs", () => {
    const bad = (rec: unknown, msg: RegExp) => {
      put("diagrams/actors.json", rec);
      const r = run("build-site", pkg, join(dir, "bad.html"));
      expect(r.code).toBe(1);
      expect(r.stderr).toMatch(msg);
    };
    const g = good();
    bad({ ...g, actors: g.actors.filter((x) => x.id !== "Student"), matrix: undefined }, /use case UC1: actor Student is not in diagrams\/actors.json/);
    bad({ ...g, actors: [...g.actors, { id: "Editor", name: "x" }] }, /actor Editor: duplicate id/);
    bad({ ...g, actors: [{ ...g.actors[0], inherits: ["Nobody"] }, ...g.actors.slice(1)] }, /actor Student: inherits unknown actor Nobody/);
    bad({ ...g, actors: [{ ...g.actors[0], screens: ["SCR-x"] }, ...g.actors.slice(1)] }, /actor Student: unknown screen SCR-x/);
    bad({ ...g, actors: [{ ...g.actors[0], refs: ["spec:x#Nope"] }, ...g.actors.slice(1)] }, /actor Student: dangling ref spec:x#Nope/);
    bad({ ...g, matrix: { ...g.matrix, columns: ["Student", "Ghost"] } }, /matrix: unknown column actor Ghost/);
    bad({ ...g, matrix: { columns: ["Student"], groups: [{ title: "G", rows: [{ op: "o", cells: { Editor: "yes" }, refs: ["BR-9"] }] }] } }, /cell for unknown column Editor[\s\S]*dangling ref BR-9/);
  });
});
