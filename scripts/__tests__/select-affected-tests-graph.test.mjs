/**
 * Affected-test selector — graph builder on the REAL tree (change:
 * speed-up-ci-affected-tests, tasks 2.4 / 2.5; test-plan X1, P1).
 *
 * The first test in the repo to drive the vitest Node API (`createVitest`).
 * It runs the builder in a child process — never inside this vitest worker —
 * and asserts facts that only hold if both configs were resolved and the walk
 * tolerated the known transform failure:
 *   - a module with a syntax error (fixture project) is a recorded leaf error, not an aborted walk (X1);
 *   - SettingsPanel.test.tsx reaches SettingsPanel.tsx and monaco-setup.ts;
 *   - keeper.test.ts is collected by the real-process config only;
 *   - check-conventions.test.mjs names `openspec` by literal;
 *   - project setupFiles / globalSetup are global inputs (2.5);
 *   - the P1 build-time bound (< 90 s) lives in `select-affected-tests-graph.budget.test.mjs`
 *     (nightly lane).
 */
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { decide } from "../test-selection/decide.mjs";
import { buildIndex, repoRoot } from "./helpers/build-test-index.mjs";
import { script, tempDir } from "./helpers/test-runs.mjs";

let index;

beforeAll(() => {
  ({ index } = buildIndex());
}, 560_000);

const SETTINGS_TEST = "packages/client/src/components/__tests__/SettingsPanel.test.tsx";
const MONACO = "packages/client/src/components/editor-pane/monaco-setup.ts";

describe("graph builder on the current tree", () => {
  it("X1: a module that fails to transform is a recorded leaf, not an aborted walk", () => {
    // A syntax error, because no module of the real tree is sure to fail: Vite 8 transforms monaco-setup.ts.
    const root = tempDir();
    script(root, "vitest.config.mjs", 'export default { test: { include: ["*.test.mjs"] } };');
    script(root, "broken.mjs", "export const = ;");
    script(root, "fine.mjs", "export const fine = 1;");
    script(root, "a.test.mjs", 'import "./broken.mjs"; import "./fine.mjs";');
    const { index: fixture } = buildIndex(root);
    expect(fixture.leafErrors.map(([f]) => f)).toEqual(["broken.mjs"]);
    expect(fixture.tests["a.test.mjs"].deps).toEqual(["broken.mjs", "fine.mjs"]);
  });

  it("a page test reaches the lazily loaded modules behind it", () => {
    const deps = index.tests[SETTINGS_TEST].deps;
    expect(deps).toContain("packages/client/src/components/settings/SettingsPanel.tsx");
    expect(deps).toContain(MONACO);
  });

  it("the real-process config's files are collected in their own phase only", () => {
    expect(index.tests["packages/server/src/rpc-keeper/__tests__/keeper.test.ts"].phase).toBe("real-process");
  });

  it("path literals are indexed per test", () => {
    expect(index.tests["scripts/__tests__/check-conventions.test.mjs"].locations).toContain("openspec");
  });

  it("zero-dep contract tests have no local deps (the always-run set)", () => {
    expect(index.tests["packages/client/src/__tests__/mdi-chunk-size.test.ts"].deps).toEqual([]);
  });

  it("cross-package edges resolve to workspace source", () => {
    const deps = index.tests[SETTINGS_TEST].deps;
    expect(deps.some((d) => d.startsWith("packages/shared/src/"))).toBe(true);
    expect(deps.every((d) => !d.includes("node_modules"))).toBe(true);
  });

  it("the packaging-scenario files are detected by their env read", () => {
    const gated = Object.keys(index.tests).filter((t) => index.tests[t].gated);
    expect(gated).toEqual(
      expect.arrayContaining([
        "scripts/__tests__/root-packaging.test.mjs",
        "scripts/__tests__/kb-packaging.test.mjs",
        "scripts/__tests__/knip-scan.test.mjs",
      ]),
    );
    expect(gated).not.toContain("scripts/__tests__/select-affected-tests.test.mjs");
  });

  it("2.5: project setupFiles / globalSetup are global inputs — a diff to one is full", () => {
    expect(index.globalInputs).toContain("packages/shared/src/test-support/setup-home.ts");
    expect(index.globalInputs).toContain("packages/shared/src/test-support/setup-home-perfile.ts");
    const sel = decide({
      changed: ["packages/shared/src/test-support/setup-home-perfile.ts"],
      index,
      data: { triggers: {}, coveredElsewhere: [], slowTier: [] },
    });
    expect(sel.mode).toBe("full");
  });

  // change: purge-low-signal-tests (test-plan E10, design D1): the slow tier is excluded on the command line,
  // never in a vitest config, so the selector's glob (which honours project `exclude`) still sees every entry.
  it("E10: every slow-tier manifest entry is a key of the index", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, "scripts/test-selection/slow-tier.json"), "utf8"));
    expect(manifest.length).toBeGreaterThan(0);
    for (const entry of manifest) expect(Object.keys(index.tests), entry).toContain(entry);
  });

  // change: enforce-plugin-boundary-in-ci (test-plan E26, design D7): the boundary wrappers are trigger-only —
  // a docs diff runs none of them, a packages/ diff runs all four.
  it("E26: the 4 boundary wrappers skip a docs diff and all run for a packages/ diff", () => {
    const read = (f) => JSON.parse(fs.readFileSync(path.join(repoRoot, "scripts/test-selection", f), "utf8"));
    const data = { triggers: read("triggers.json"), coveredElsewhere: read("covered-elsewhere.json"), slowTier: read("slow-tier.json"), triggerOnly: read("trigger-only.json") };
    const wrappers = [
      "scripts/__tests__/plugin-boundary-real-tree.test.mjs",
      "scripts/__tests__/check-plugin-boundary-literals.test.mjs",
      "scripts/__tests__/check-flows-boundary.test.mjs",
      "scripts/__tests__/check-subagent-boundary.test.mjs",
    ];
    const docs = decide({ changed: ["docs/architecture.md"], index, data });
    expect(docs.mode).toBe("affected");
    expect(wrappers.filter((w) => w in docs.selected)).toEqual([]);
    const server = decide({ changed: ["packages/server/src/server.ts"], index, data });
    expect(wrappers.filter((w) => !(w in server.selected))).toEqual([]);
  });

  // change: pool-satellite-ci-jobs (test-plan #E6, #E7, D1/D2): a pytest wrapper is selected by its package's
  // fallback for a .py-only diff, never by the always-run layer, and never for another package.
  describe("pytest wrappers (E6, E7)", () => {
    const WRAPPERS = {
      music: "packages/music-production/src/__tests__/pytest-quick-tier.test.ts",
      omni: "packages/omni-embed/src/__tests__/pytest-quick-tier.test.ts",
      docconv: "packages/document-converter/src/__tests__/pytest-engine.test.ts",
    };
    const read = (f) => JSON.parse(fs.readFileSync(path.join(repoRoot, "scripts/test-selection", f), "utf8"));
    const data = () => ({ triggers: read("triggers.json"), coveredElsewhere: read("covered-elsewhere.json"), slowTier: read("slow-tier.json"), triggerOnly: read("trigger-only.json"), osPool: read("os-pool.json") });

    it("every wrapper reaches an in-repo module (so the always-run layer skips it)", () => {
      for (const w of Object.values(WRAPPERS)) expect(index.tests[w]?.deps.length, w).toBeGreaterThan(0);
    });

    it("E6: a music-production .py diff selects the music wrapper only", () => {
      const sel = decide({ changed: ["packages/music-production/.pi/skills/music-edit-to-length/scripts/edit_music.py"], index, data: data() });
      expect(sel.mode).toBe("affected");
      expect(sel.shards.flat()).toContain(WRAPPERS.music);
      expect([WRAPPERS.omni, WRAPPERS.docconv].filter((w) => w in sel.selected)).toEqual([]);
    });

    it("E7: a footage-redaction script diff selects its test through the import graph", () => {
      const script = "packages/video-production/.pi/skills/footage-redaction/scripts/redact.ts";
      const test = "packages/video-production/src/__tests__/footage-redaction.test.ts";
      expect(index.tests[test].deps).toContain(script);
      const sel = decide({ changed: [script], index, data: data() });
      expect(sel.mode).toBe("affected");
      expect(sel.shards.flat()).toContain(test);
    });

    it("a docs-only diff selects no wrapper", () => {
      const sel = decide({ changed: ["docs/ci.md"], index, data: data() });
      expect(Object.values(WRAPPERS).filter((w) => w in sel.selected)).toEqual([]);
    });
  });
});
