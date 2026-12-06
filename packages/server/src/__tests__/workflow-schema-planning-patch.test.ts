/**
 * Patch v3 of the `pi-spec-driven` schema: planning conventions appended to the
 * `proposal` / `design` / `tasks` instructions. Seam: `patchAndStampSchemaYaml`
 * through the exported generate path (stub CLI).
 * #S1 marker+stamp, #S2 size, #S3 neutrality, #S4 design override, #S5 abort matrix, #S14 tokens.
 * See change: add-workflow-schema-planning-rules-patch.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import YAML from "yaml";
import { CURRENT_PATCH, generateWorkflowSchema } from "../openspec/workflow-schema.js";
import { makeFakeCli, mkRepo, snapshotTree, stubDeps } from "./helpers/workflow-schema-fixtures.js";

const MARKER = "<!-- pi-spec-driven:v3 -->";
const ARTIFACTS = ["proposal", "design", "tasks"] as const;
type Artifact = (typeof ARTIFACTS)[number];

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});
const repo = (): string => {
  const r = mkRepo();
  roots.push(r);
  return r;
};

const schemaPath = (root: string, ...rest: string[]): string =>
  path.join(root, "openspec", "schemas", "pi-spec-driven", ...rest);

interface Generated {
  doc: { artifacts: Array<{ id: string; instruction: string }>; [k: string]: any };
  /** Instruction text of the appended block (from the marker line to the end). */
  block: Record<Artifact, string>;
  instruction: Record<Artifact, string>;
}

async function generate(): Promise<Generated> {
  const root = repo();
  const res = await generateWorkflowSchema({ root, previousDefault: "spec-driven" }, stubDeps(makeFakeCli()));
  expect(res).toMatchObject({ ok: true });
  const doc = YAML.parse(fs.readFileSync(schemaPath(root, "schema.yaml"), "utf8")) as Generated["doc"];
  const instruction = {} as Record<Artifact, string>;
  const block = {} as Record<Artifact, string>;
  for (const id of ARTIFACTS) {
    const text = doc.artifacts.find((a) => a.id === id)?.instruction ?? "";
    instruction[id] = text;
    block[id] = text.slice(text.indexOf(MARKER));
  }
  return { doc, block, instruction };
}

describe("patch v3 appends the planning conventions", () => {
  it("#S1 marker once, as last content; stamp patch 3; artifact count unchanged", async () => {
    const { doc, instruction } = await generate();
    for (const id of ARTIFACTS) {
      expect(instruction[id].split(MARKER).length - 1, `${id} marker count`).toBe(1);
      const trimmed = instruction[id].trimEnd();
      const start = trimmed.indexOf(MARKER);
      expect(start, `${id} block starts at the marker`).toBeGreaterThan(0);
      expect(trimmed.slice(start).startsWith(`${MARKER}\n`)).toBe(true);
    }
    expect(CURRENT_PATCH).toBe(3);
    expect(doc["x-pi-dashboard"].patch).toBe(3);
    // v1 fixture has proposal, design, tasks; v2 adds dependencies → 4.
    expect(doc.artifacts).toHaveLength(4);
  });

  it("#S2 each block is at most 16 lines with the fixed header", async () => {
    const { block } = await generate();
    for (const id of ARTIFACTS) {
      const lines = block[id].trimEnd().split("\n");
      expect(lines.length, `${id} line count`).toBeLessThanOrEqual(16);
      expect(lines[0]).toBe(MARKER);
      expect(lines[1]).toBe("Project conventions (pi-spec-driven):");
    }
  });

  it("#S3 each block is harness-neutral (3 artifacts × 6 tokens)", async () => {
    const { block } = await generate();
    for (const id of ARTIFACTS) {
      for (const token of ["plan-proposal", "ship-it", "DocScribe", "ask_user", "packages/", ".pi/"]) {
        expect(block[id].includes(token), `${id} must not mention ${token}`).toBe(false);
      }
    }
  });

  it("#S4 design block carries the gate sentence then overrides the upstream guidance", async () => {
    const { block, instruction } = await generate();
    const gate =
      "A decision gets full treatment only when it is hard to reverse, surprising without context, and the result of a real trade-off; mark it `(durable)`. Every other decision gets at most one line.";
    const replaces = "This replaces the 'alternatives for each decision' guidance above.";
    const g = block.design.indexOf(gate);
    expect(g).toBeGreaterThan(-1);
    expect(block.design.indexOf(replaces)).toBeGreaterThan(g);
    const upstream = instruction.design.indexOf("Include alternatives considered for each decision");
    expect(upstream).toBeGreaterThan(-1);
    expect(upstream).toBeLessThan(instruction.design.indexOf(MARKER));
  });

  it("#S14 each block carries its literal convention tokens (case-sensitive)", async () => {
    const { block } = await generate();
    const tokens: Record<Artifact, string[]> = {
      proposal: ["non-goals"],
      design: ["## Seams under test", "(new)", "(durable)"],
      tasks: ["Blocked by: none", "Blocked by: <group numbers>", "expand", "migrate", "contract"],
    };
    for (const id of ARTIFACTS) {
      for (const t of tokens[id]) expect(block[id].includes(t), `${id} block must contain ${t}`).toBe(true);
    }
  });
});

type Defect = "absent" | "duplicated" | "not-a-string" | "marker-present";
const DEFECTS: Defect[] = ["absent", "duplicated", "not-a-string", "marker-present"];

/** Mutates the forked base `schema.yaml` so one artifact carries the defect. */
function applyDefect(schemaDir: string, id: Artifact, defect: Defect): void {
  const file = path.join(schemaDir, "schema.yaml");
  const doc = YAML.parseDocument(fs.readFileSync(file, "utf8"));
  const artifacts = doc.get("artifacts") as YAML.YAMLSeq;
  const idx = artifacts.items.findIndex((a) => YAML.isMap(a) && a.get("id") === id);
  if (defect === "absent") artifacts.items.splice(idx, 1);
  else if (defect === "duplicated") artifacts.items.splice(idx, 0, (artifacts.items[idx] as YAML.YAMLMap).clone());
  else if (defect === "not-a-string") (artifacts.items[idx] as YAML.YAMLMap).set("instruction", ["a", "b"]);
  else {
    const m = artifacts.items[idx] as YAML.YAMLMap;
    m.set("instruction", `${String(m.get("instruction"))}\n${MARKER}\n`);
  }
  fs.writeFileSync(file, doc.toString());
}

describe("patch v3 anchors", () => {
  const cells = ARTIFACTS.flatMap((id) => DEFECTS.map((defect) => [id, defect] as const));
  it.each(cells)("#S5 %s × %s aborts naming the artifact; repository untouched", async (id, defect) => {
    const root = repo();
    const before = snapshotTree(root);
    const fake = makeFakeCli({ onFork: (dir) => applyDefect(dir, id, defect) });
    const res = await generateWorkflowSchema({ root, previousDefault: "spec-driven" }, stubDeps(fake));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/anchor/i);
      expect(res.error).toContain(id);
    }
    expect(snapshotTree(root)).toEqual(before); // no pi-spec-driven dir, no .fork-staging-*
    expect(fs.existsSync(schemaPath(root))).toBe(false);
  });
});
