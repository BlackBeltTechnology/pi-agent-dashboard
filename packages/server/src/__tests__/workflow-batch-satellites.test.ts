/**
 * Consolidated workflow tiny satellite tests (merged from 4 files).
 */
import { computeWorkflowSchemaStatus, CURRENT_PATCH, fingerprintDir, type FsOps, generateWorkflowSchema, resolveDeps, runWorkflowSchemaAction } from "../openspec/workflow-schema.js";
import { type FakeCli, listDirNames, makeFakeCli, mkRepo, mkTmp, openspecSync, realCliAvailable, snapshotTree, stubDeps, write, writeSchemaDir } from "./helpers/workflow-schema-fixtures.js";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import YAML from "yaml";

describe("workflow-schema-dependencies-patch", () => {
/**
 * Patch v2 of the `pi-spec-driven` schema: the `dependencies` artifact.
 * #E20 real CLI, #E21 anchor abort, #E22 patch-1 stamp stays `outdated`.
 * See change: add-openspec-change-dependencies.
 */

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});
const repo = (...a: Parameters<typeof mkRepo>): string => {
  const r = mkRepo(...a);
  roots.push(r);
  return r;
};

const realSuite = realCliAvailable() ? describe : describe.skip;

realSuite("patch v2 with the real OpenSpec CLI", () => {
  it("#E20 dependencies precedes tasks; tasks require it; template exists; a new change is blocked on it", async () => {
    const root = mkTmp("wfs-deps");
    roots.push(root);
    openspecSync(["init", root, "--tools", "none", "--force"], root);
    fs.writeFileSync(path.join(root, "openspec", "config.yaml"), "schema: spec-driven\n");

    expect((await generateWorkflowSchema({ root, previousDefault: "spec-driven" })).ok).toBe(true);
    const schemaDir = path.join(root, "openspec/schemas/pi-spec-driven");
    const doc = YAML.parse(fs.readFileSync(path.join(schemaDir, "schema.yaml"), "utf8")) as Record<string, any>;
    const ids = doc.artifacts.map((a: { id: string }) => a.id);
    expect(ids.indexOf("dependencies")).toBe(ids.indexOf("tasks") - 1);
    const dependencies = doc.artifacts.find((a: { id: string }) => a.id === "dependencies");
    expect(dependencies).toMatchObject({
      generates: "dependencies.yaml",
      template: "dependencies.yaml",
      requires: ["proposal", "specs"],
    });
    expect(dependencies.instruction).toContain("blocked_by");
    expect(doc.artifacts.find((a: { id: string }) => a.id === "tasks").requires).toEqual(["specs", "design", "dependencies"]);
    expect(doc["x-pi-dashboard"].patch).toBe(CURRENT_PATCH);
    expect(fs.readFileSync(path.join(schemaDir, "templates/dependencies.yaml"), "utf8")).toMatch(/blocked_by: \[\]/);
    expect(JSON.parse(openspecSync(["schema", "validate", "pi-spec-driven", "--json"], root)).valid).toBe(true);

    expect((await runWorkflowSchemaAction({ cwd: root, action: "enable" })).ok).toBe(true);
    openspecSync(["new", "change", "foo"], root);
    write(root, "openspec/changes/foo/proposal.md", "# foo\n");
    write(root, "openspec/changes/foo/design.md", "Not needed: tiny\n");
    write(root, "openspec/changes/foo/specs/cap/spec.md", "## ADDED Requirements\n");
    const status = JSON.parse(openspecSync(["status", "--change", "foo", "--json"], root)) as {
      artifacts: Array<{ id: string; status: string }>;
    };
    const st = (id: string) => status.artifacts.find((a) => a.id === id)?.status;
    expect(st("dependencies")).toBe("ready");
    expect(st("tasks")).toBe("blocked");

    write(root, "openspec/changes/foo/dependencies.yaml", "blocked_by: []\nnot_blocked_by: []\nrelated: []\n");
    const after = JSON.parse(openspecSync(["status", "--change", "foo", "--json"], root)) as typeof status;
    expect(after.artifacts.find((a) => a.id === "dependencies")?.status).toBe("done");
    expect(after.artifacts.find((a) => a.id === "tasks")?.status).toBe("ready");
  }, 120_000);
});

describe("patch v2 anchors", () => {
  it("#E21 aborts and leaves the repository byte-identical when tasks.requires is not exactly [specs, design]", async () => {
    const root = repo();
    const before = snapshotTree(root);
    const baseYaml = [
      "name: spec-driven",
      "version: 1",
      "artifacts:",
      "  - id: design",
      "    generates: design.md",
      "    instruction: |",
      "      When to include design.md (create only if any apply):",
      "    requires: [proposal]",
      "  - id: tasks",
      "    generates: tasks.md",
      "    instruction: x",
      "    requires: [specs, design, extra]",
      "",
    ].join("\n");
    const res = await generateWorkflowSchema({ root, previousDefault: "spec-driven" }, stubDeps(makeFakeCli({ baseYaml })));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/anchor.*tasks\.requires/i);
    expect(snapshotTree(root)).toEqual(before);
  });

  it("#E21 aborts when there is no tasks artifact", async () => {
    const root = repo();
    const baseYaml = "name: spec-driven\nversion: 1\nartifacts:\n  - id: design\n    generates: design.md\n    instruction: |\n      When to include design.md (create only if any apply):\n";
    const res = await generateWorkflowSchema({ root, previousDefault: "spec-driven" }, stubDeps(makeFakeCli({ baseYaml })));
    expect(res.ok).toBe(false);
  });

  it("generation with the stub CLI writes the template and the patched artifact order", async () => {
    const root = repo();
    const res = await generateWorkflowSchema({ root, previousDefault: "spec-driven" }, stubDeps(makeFakeCli()));
    expect(res.ok).toBe(true);
    const dir = path.join(root, "openspec/schemas/pi-spec-driven");
    expect(fs.existsSync(path.join(dir, "templates/dependencies.yaml"))).toBe(true);
    const doc = YAML.parse(fs.readFileSync(path.join(dir, "schema.yaml"), "utf8")) as { artifacts: Array<{ id: string }> };
    expect(doc.artifacts.map((a) => a.id)).toEqual(["proposal", "design", "dependencies", "tasks"]);
  });
});

describe("patch-1 stamp", () => {
  it("#E22 reports outdated and enable never regenerates it", async () => {
    const root = repo({ config: "schema: pi-spec-driven\n" });
    writeSchemaDir(root, { base: "1.11.0", patch: CURRENT_PATCH - 1 });
    const status = await computeWorkflowSchemaStatus(root, {
      localVersion: "1.11.0",
      packageSchemasDir: "/pkg",
      userSchemasDirPath: "/nonexistent-user-schemas",
    });
    expect(status.generated).toBe("outdated");
    const before = snapshotTree(path.join(root, "openspec/schemas"));
    await runWorkflowSchemaAction({ cwd: root, action: "enable" }, stubDeps(makeFakeCli()));
    expect(snapshotTree(path.join(root, "openspec/schemas"))).toEqual(before);
  });
});
});

describe("workflow-schema-generate", () => {
/**
 * Generation of the `pi-spec-driven` schema (stubbed CLI, temp-dir fs):
 * #E3 non-package base, #E4 patch anchor, #E9 fingerprint recheck.
 * See change: add-pi-spec-driven-schema.
 */

const roots: string[] = [];
const repo = (...a: Parameters<typeof mkRepo>): string => {
  const r = mkRepo(...a);
  roots.push(r);
  return r;
};
afterEach(() => {
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});

const schemasOf = (root: string): string[] => listDirNames(path.join(root, "openspec", "schemas"));

describe("generateWorkflowSchema", () => {
  it("#E3 aborts and leaves the repository byte-identical when `schema which` is not the package", async () => {
    const root = repo();
    const before = snapshotTree(root);
    const fake = makeFakeCli({ whichBase: { source: "project", shadows: [] } });
    const res = await generateWorkflowSchema({ root, previousDefault: "spec-driven" }, stubDeps(fake));
    expect(res.ok).toBe(false);
    expect(snapshotTree(root)).toEqual(before);
    expect(fake.count("fork")).toBe(0);
  });

  it("#E3 aborts when the package base reports shadows", async () => {
    const root = repo();
    const before = snapshotTree(root);
    const fake = makeFakeCli({ whichBase: { source: "package", shadows: [{ source: "user" }] } });
    const res = await generateWorkflowSchema({ root, previousDefault: "spec-driven" }, stubDeps(fake));
    expect(res.ok).toBe(false);
    expect(snapshotTree(root)).toEqual(before);
  });

  it("#E3 runs every CLI call in the scratch root with an empty XDG_DATA_HOME", async () => {
    const root = repo();
    const fake = makeFakeCli();
    const res = await generateWorkflowSchema({ root, previousDefault: "spec-driven" }, stubDeps(fake));
    expect(res.ok).toBe(true);
    expect(fake.calls.length).toBeGreaterThanOrEqual(4);
    for (const { ctx } of fake.calls) {
      expect(ctx.cwd.startsWith(root)).toBe(false);
      expect(ctx.xdgDataHome).toBeTruthy();
      expect(fs.existsSync(ctx.cwd)).toBe(false); // scratch removed afterwards
    }
  });

  it("#E4 aborts with an anchor error: no stamp, no staging dir", async () => {
    const root = repo();
    const before = snapshotTree(root);
    const baseYaml = "name: spec-driven\nversion: 1\nartifacts:\n  - id: design\n    generates: design.md\n    instruction: |\n      No anchor here.\n";
    const fake = makeFakeCli({ baseYaml });
    const res = await generateWorkflowSchema({ root, previousDefault: "spec-driven" }, stubDeps(fake));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/anchor/i);
    expect(schemasOf(root).filter((n) => n.startsWith(".fork-staging"))).toEqual([]);
    expect(snapshotTree(root)).toEqual(before);
  });

  it("#E9 aborts before the swap when the existing directory changed after its status was read", async () => {
    const root = repo();
    const fake = makeFakeCli();
    expect((await generateWorkflowSchema({ root, previousDefault: "spec-driven" }, stubDeps(fake))).ok).toBe(true);
    const dir = path.join(root, "openspec", "schemas", "pi-spec-driven");
    const stale = await fingerprintDir(dir);
    fs.writeFileSync(path.join(dir, "templates", "design.md"), "# hand edit\n");
    const before = snapshotTree(root);

    const res = await generateWorkflowSchema(
      { root, previousDefault: "spec-driven", expectedFingerprint: stale },
      stubDeps(fake),
    );
    expect(res.ok).toBe(false);
    expect(fs.readFileSync(path.join(dir, "templates", "design.md"), "utf8")).toBe("# hand edit\n");
    expect(snapshotTree(root)).toEqual(before); // no staging, no backup
  });

  it("#E9 update aborts when a template is edited between the status read and the swap", async () => {
    const root = repo();
    const fake = makeFakeCli();
    await generateWorkflowSchema({ root, previousDefault: "spec-driven" }, stubDeps(fake));
    const tpl = path.join(root, "openspec", "schemas", "pi-spec-driven", "templates", "design.md");
    fake.options.onFork = () => fs.writeFileSync(tpl, "# edited mid-flight\n");
    const res = await runWorkflowSchemaAction({ cwd: root, action: "update" }, stubDeps(fake));
    expect(res.ok).toBe(false);
    expect(fs.readFileSync(tpl, "utf8")).toBe("# edited mid-flight\n");
    expect(schemasOf(root)).toEqual(["pi-spec-driven"]);
  });
});
});

describe("workflow-schema-planning-patch", () => {
/**
 * Patch v3 of the `pi-spec-driven` schema: planning conventions appended to the
 * `proposal` / `design` / `tasks` instructions. Seam: `patchAndStampSchemaYaml`
 * through the exported generate path (stub CLI).
 * #S1 marker+stamp, #S2 size, #S3 neutrality, #S4 design override, #S5 abort matrix, #S14 tokens.
 * See change: add-workflow-schema-planning-rules-patch.
 */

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
});

describe("workflow-schema-swap", () => {
/**
 * Staged swap fault injection on `update`: #E5 rollback, #E6 restore failure,
 * #E7 backup delete failure, #E8 Windows rename retry.
 * See change: add-pi-spec-driven-schema.
 */

let root: string;
let fake: FakeCli;
const realFs = resolveDeps().fs;
const schemasDir = (): string => path.join(root, "openspec", "schemas");
const eperm = (): NodeJS.ErrnoException => Object.assign(new Error("EPERM"), { code: "EPERM" });
const isStagingToTarget = (from: string, to: string): boolean =>
  path.basename(from).startsWith(".fork-staging-") && path.basename(to) === "pi-spec-driven";
const isRestore = (from: string, to: string): boolean =>
  path.basename(from).includes(".fork-backup-") && path.basename(to) === "pi-spec-driven";

beforeEach(async () => {
  root = mkRepo();
  fake = makeFakeCli();
  const g = await generateWorkflowSchema({ root, previousDefault: "spec-driven" }, stubDeps(fake));
  expect(g.ok).toBe(true);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const update = (fsOver: Partial<FsOps>, extra: Parameters<typeof stubDeps>[1] = {}) =>
  runWorkflowSchemaAction(
    { cwd: root, action: "update" },
    stubDeps(fake, { fs: { ...realFs, ...fsOver }, ...extra }),
  );

describe("staged swap", () => {
  it("#E5 a failing final rename restores the previous directory byte-identically", async () => {
    const before = snapshotTree(root);
    const res = await update({
      rename: async (from, to) => {
        if (isStagingToTarget(from, to)) throw Object.assign(new Error("EIO"), { code: "EIO" });
        return realFs.rename(from, to);
      },
    });
    expect(res.ok).toBe(false);
    expect(snapshotTree(root)).toEqual(before);
    expect(listDirNames(schemasDir())).toEqual(["pi-spec-driven"]);
  });

  it("#E6 a restore that also fails leaves the backup in place and names it in the error", async () => {
    let restoreAttempts = 0;
    const sleeps: number[] = [];
    const res = await update(
      {
        rename: async (from, to) => {
          if (isStagingToTarget(from, to)) throw eperm();
          if (isRestore(from, to)) {
            restoreAttempts++;
            throw eperm();
          }
          return realFs.rename(from, to);
        },
      },
      { platform: "win32", sleep: async (ms) => void sleeps.push(ms) },
    );
    expect(res.ok).toBe(false);
    expect(restoreAttempts).toBe(6);
    const backups = listDirNames(schemasDir()).filter((n) => n.startsWith("pi-spec-driven.fork-backup-"));
    expect(backups).toHaveLength(1);
    expect(res.error).toContain(backups[0]);
    expect(listDirNames(schemasDir()).filter((n) => n.startsWith(".fork-staging-"))).toEqual([]);
  });

  it("#E7 a failing backup delete keeps the new schema and warns without rolling back", async () => {
    // make the existing schema outdated so the new one is distinguishable
    const yaml = path.join(schemasDir(), "pi-spec-driven", "schema.yaml");
    fs.writeFileSync(yaml, fs.readFileSync(yaml, "utf8").replace(`patch: ${CURRENT_PATCH}`, "patch: 0"));
    const res = await update({
      rm: async (target) => {
        if (path.basename(target).includes(".fork-backup-")) throw new Error("EBUSY backup");
        return realFs.rm(target);
      },
    });
    expect(res.ok).toBe(true);
    expect(res.warnings?.some((w) => w.includes("backup"))).toBe(true);
    expect(fs.readFileSync(yaml, "utf8")).toContain(`patch: ${CURRENT_PATCH}`);
    expect(res.status).toBe("current");
  });

  it("#E8 five EPERM failures then success swaps within the 2 s retry window", async () => {
    let n = 0;
    const sleeps: number[] = [];
    const res = await update(
      {
        rename: async (from, to) => {
          if (isStagingToTarget(from, to) && n++ < 5) throw eperm();
          return realFs.rename(from, to);
        },
      },
      { platform: "win32", sleep: async (ms) => void sleeps.push(ms) },
    );
    expect(res.ok).toBe(true);
    expect(n).toBe(6);
    expect(sleeps).toHaveLength(5);
    expect(sleeps.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(2000);
    expect(listDirNames(schemasDir())).toEqual(["pi-spec-driven"]);
  });

  it("#E8 six EPERM failures roll back; previous directory byte-identical", async () => {
    const before = snapshotTree(root);
    let n = 0;
    const res = await update(
      {
        rename: async (from, to) => {
          if (isStagingToTarget(from, to)) {
            n++;
            throw eperm();
          }
          return realFs.rename(from, to);
        },
      },
      { platform: "win32" },
    );
    expect(res.ok).toBe(false);
    expect(n).toBe(6);
    expect(snapshotTree(root)).toEqual(before);
  });

  it("#E8 does not retry on non-Windows platforms", async () => {
    let n = 0;
    const res = await update(
      {
        rename: async (from, to) => {
          if (isStagingToTarget(from, to)) {
            n++;
            throw eperm();
          }
          return realFs.rename(from, to);
        },
      },
      { platform: "linux" },
    );
    expect(res.ok).toBe(false);
    expect(n).toBe(1);
  });
});
});
