/**
 * Unit tests for `deriveArtifactStatus` — the pure local derivation that
 * replaces the per-change `openspec status` spawn on the periodic poll path.
 *
 * Probes are injected (in-memory), mirroring the `buildOpenSpecData` test
 * style. `proposal` keys on a real `proposal.md`, so each case uses a real
 * temp change dir (real fs, not a mock).
 *
 * See change: optimize-openspec-poll-derive-artifacts-locally.
 */
import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { deriveArtifactStatus } from "../openspec-poller.js";
import { createFsDesignEvidenceProbe, type DesignEvidenceProbe } from "../openspec-design-evidence.js";
import type { SpecsEvidenceProbe } from "../openspec-specs-evidence.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function makeChangeDir(withProposal: boolean): string {
  const dir = mkdtempSync(path.join(tmpdir(), "derive-"));
  dirs.push(dir);
  if (withProposal) writeFileSync(path.join(dir, "proposal.md"), "# p\n");
  return dir;
}

const designProbe = (satisfied: boolean): DesignEvidenceProbe => ({
  hasDesignFile: () => satisfied,
  hasDesignDirWithMd: () => false,
  tasksHasCheckboxes: () => false,
});
const specsProbe = (satisfied: boolean): SpecsEvidenceProbe => ({
  hasAnySpecFile: () => satisfied,
});

function status(artifacts: Array<{ id: string; status: string }>, id: string): string {
  return artifacts.find((a) => a.id === id)!.status;
}

function writeSkipSpecs(dir: string, skip: boolean): void {
  writeFileSync(
    path.join(dir, ".openspec.yaml"),
    `schema: spec-driven\ncreated: 2026-08-30\nskip_specs: ${skip}\n`,
  );
}

describe("deriveArtifactStatus", () => {
  it("all evidence present + tasks authored → every artifact done, isComplete true", () => {
    const dir = makeChangeDir(true);
    const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 21 }, {
      design: designProbe(true),
      specs: specsProbe(true),
    });
    expect(r.artifacts.map((a) => a.id)).toEqual(["proposal", "design", "specs", "tasks"]);
    expect(r.artifacts.every((a) => a.status === "done")).toBe(true);
    expect(r.isComplete).toBe(true);
  });

  it("tasks artifact keys on authored (totalTasks>0), NOT completion", () => {
    const dir = makeChangeDir(true);
    // 0 of 21 complete, but tasks authored → tasks done.
    const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 21 }, {
      design: designProbe(true),
      specs: specsProbe(true),
    });
    expect(status(r.artifacts, "tasks")).toBe("done");
  });

  // The CLI distinguishes "cannot author tasks yet" from "tasks are next":
  // with proposal + design + specs all done it reports `ready`, not `blocked`.
  // See change: fix-optimistic-prompt-stuck-sending.
  it("totalTasks===0 with every prerequisite done → tasks ready (matches CLI)", () => {
    const dir = makeChangeDir(true);
    const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 0 }, {
      design: designProbe(true),
      specs: specsProbe(true),
    });
    expect(status(r.artifacts, "tasks")).toBe("ready");
    expect(r.isComplete).toBe(false);
  });

  it("totalTasks===0 with a missing prerequisite → tasks blocked, isComplete false", () => {
    const dir = makeChangeDir(true);
    const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 0 }, {
      design: designProbe(false),
      specs: specsProbe(false),
    });
    expect(status(r.artifacts, "tasks")).toBe("blocked");
    expect(r.isComplete).toBe(false);
  });

  it("missing proposal.md → proposal ready", () => {
    const dir = makeChangeDir(false);
    const r = deriveArtifactStatus(dir, { completedTasks: 1, totalTasks: 2 }, {
      design: designProbe(true),
      specs: specsProbe(true),
    });
    expect(status(r.artifacts, "proposal")).toBe("ready");
    expect(r.isComplete).toBe(false);
  });

  // spec-driven: design and specs both `requires: [proposal]`. Without
  // proposal.md the CLI reports them `blocked`, not `ready` — a stray change
  // dir holding only a note file (or just .openspec.yaml) hit this and broke
  // poller/CLI parity on develop.
  it("missing proposal.md + no design/specs evidence → design and specs blocked (matches CLI)", () => {
    const dir = makeChangeDir(false);
    const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 0 }, {
      design: designProbe(false),
      specs: specsProbe(false),
    });
    expect(status(r.artifacts, "proposal")).toBe("ready");
    expect(status(r.artifacts, "design")).toBe("blocked");
    expect(status(r.artifacts, "specs")).toBe("blocked");
    expect(status(r.artifacts, "tasks")).toBe("blocked");
  });

  it("design evidence absent → design ready (no design.md, no checkboxes)", () => {
    const dir = makeChangeDir(true);
    const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 5 }, {
      design: designProbe(false),
      specs: specsProbe(true),
    });
    expect(status(r.artifacts, "design")).toBe("ready");
  });

  it("specs evidence absent → specs ready", () => {
    const dir = makeChangeDir(true);
    const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 5 }, {
      design: designProbe(true),
      specs: specsProbe(false),
    });
    expect(status(r.artifacts, "specs")).toBe("ready");
  });

  it("tt=0 with specs evidence → specs done but tasks blocked (matches CLI)", () => {
    const dir = makeChangeDir(true);
    const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 0 }, {
      design: designProbe(false),
      specs: specsProbe(true),
    });
    expect(status(r.artifacts, "specs")).toBe("done");
    expect(status(r.artifacts, "tasks")).toBe("blocked");
    expect(status(r.artifacts, "design")).toBe("ready");
    expect(r.isComplete).toBe(false);
  });

  // skip_specs changes (the CLI emits specs: "skipped" for them). The
  // derivation must agree — it reported "ready" and broke poller/CLI parity
  // the moment the repo gained its first skip_specs change. See change:
  // dispatch-provider-auth-event (develop-borne CI fix).
  it("skip_specs: true → specs skipped and it satisfies isComplete", () => {
    const dir = makeChangeDir(true);
    writeSkipSpecs(dir, true);
    const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 19 }, {
      design: designProbe(true),
      specs: specsProbe(false), // no specs/ dir — irrelevant under skip_specs
    });
    expect(status(r.artifacts, "specs")).toBe("skipped");
    expect(r.isComplete).toBe(true);
  });

  it("skip_specs: false (or absent) → specs still keys on the evidence probe", () => {
    const dir = makeChangeDir(true);
    writeSkipSpecs(dir, false);
    const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 19 }, {
      design: designProbe(true),
      specs: specsProbe(false),
    });
    expect(status(r.artifacts, "specs")).toBe("ready");
    expect(r.isComplete).toBe(false);
  });

  // pi-spec-driven adds a `dependencies` artifact (generates dependencies.yaml,
  // requires proposal + specs) and makes `tasks` require it. The CLI emits it
  // only for changes whose .openspec.yaml declares that schema. Probed against
  // the real CLI. See change: add-workflow-schema-planning-rules-patch (#1267).
  describe("pi-spec-driven dependencies artifact", () => {
    function makePiChange(opts: { proposal?: boolean; deps?: boolean } = {}): string {
      const dir = makeChangeDir(opts.proposal ?? true);
      writeFileSync(path.join(dir, ".openspec.yaml"), "schema: pi-spec-driven\ncreated: 2026-12-07\n");
      if (opts.deps) writeFileSync(path.join(dir, "dependencies.yaml"), "blocked_by: []\n");
      return dir;
    }
    const all = { design: designProbe(true), specs: specsProbe(true) };

    it("spec-driven change → no dependencies artifact", () => {
      const dir = makeChangeDir(true);
      writeSkipSpecs(dir, false);
      const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 3 }, all);
      expect(r.artifacts.map((a) => a.id)).not.toContain("dependencies");
    });

    it("dependencies.yaml present → dependencies done, isComplete true", () => {
      const dir = makePiChange({ deps: true });
      const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 3 }, all);
      expect(r.artifacts.map((a) => a.id)).toEqual(["proposal", "design", "specs", "dependencies", "tasks"]);
      expect(status(r.artifacts, "dependencies")).toBe("done");
      expect(r.isComplete).toBe(true);
    });

    it("dependencies.yaml present but specs missing → still done (file-keyed)", () => {
      const dir = makePiChange({ deps: true });
      const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 3 }, { design: designProbe(true), specs: specsProbe(false) });
      expect(status(r.artifacts, "dependencies")).toBe("done");
    });

    it("no dependencies.yaml, proposal + specs done → ready; tasks authored stays done; not complete", () => {
      const dir = makePiChange();
      const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 3 }, all);
      expect(status(r.artifacts, "dependencies")).toBe("ready");
      expect(status(r.artifacts, "tasks")).toBe("done");
      expect(r.isComplete).toBe(false);
    });

    it("no dependencies.yaml, specs missing → blocked", () => {
      const dir = makePiChange();
      const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 3 }, { design: designProbe(true), specs: specsProbe(false) });
      expect(status(r.artifacts, "dependencies")).toBe("blocked");
    });

    it("no dependencies.yaml, no proposal → blocked", () => {
      const dir = makePiChange({ proposal: false });
      const r = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 0 }, all);
      expect(status(r.artifacts, "dependencies")).toBe("blocked");
      expect(status(r.artifacts, "tasks")).toBe("blocked");
    });

    it("tasks unauthored: ready only once dependencies is done", () => {
      const without = deriveArtifactStatus(makePiChange(), { completedTasks: 0, totalTasks: 0 }, all);
      expect(status(without.artifacts, "tasks")).toBe("blocked");
      const withDeps = deriveArtifactStatus(makePiChange({ deps: true }), { completedTasks: 0, totalTasks: 0 }, all);
      expect(status(withDeps.artifacts, "tasks")).toBe("ready");
    });

    // The CLI resolves a change without a schema of its own from the project config.
    describe("change without .openspec.yaml", () => {
      function makeProjectChange(config: Record<string, string>, metadata?: string): string {
        const root = mkdtempSync(path.join(tmpdir(), "derive-project-"));
        dirs.push(root);
        const dir = path.join(root, "openspec", "changes", "foo");
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, "proposal.md"), "# p\n");
        for (const [name, body] of Object.entries(config)) writeFileSync(path.join(root, "openspec", name), body);
        if (metadata) writeFileSync(path.join(dir, ".openspec.yaml"), metadata);
        return dir;
      }

      it.each([
        ["config.yaml", { "config.yaml": "schema: pi-spec-driven\n" }, undefined, "pi-spec-driven"],
        ["config.yml", { "config.yml": "schema: pi-spec-driven\n" }, undefined, "pi-spec-driven"],
        ["config.yaml before config.yml", { "config.yaml": "schema: spec-driven\n", "config.yml": "schema: pi-spec-driven\n" }, undefined, "spec-driven"],
        ["the change's own schema first", { "config.yaml": "schema: pi-spec-driven\n" }, "schema: spec-driven\n", "spec-driven"],
        ["no config", {}, undefined, undefined],
      ])("uses %s", (_label, config, metadata, expected) => {
        const dir = makeProjectChange(config, metadata);
        expect(createFsDesignEvidenceProbe().localSchemaName?.(dir)).toBe(expected);
        const ids = deriveArtifactStatus(dir, { completedTasks: 0, totalTasks: 3 }, all).artifacts.map((a) => a.id);
        expect(ids.includes("dependencies")).toBe(expected === "pi-spec-driven");
      });
    });
  });
});
