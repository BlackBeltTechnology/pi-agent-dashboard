/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P3 — a hung `opendir` ends at the 150 ms deadline (the timed copy; `folder-project.test.ts` keeps the
 * `truncated` outcome and the freed walk slot without a clock). P5 — 2000-entry tree x 256 patterns in < 500 ms.
 *
 * Split from `folder-project.test.ts`. See change: migrate-budget-assertions (add-project-scoped-apps).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import * as fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createWalkLimiter,
  type ProjectRuleSource,
  realFolderProjectFs,
  resolveFolderProject,
} from "../folder-project.js";

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function mk(): string {
  const root = mkdtempSync(join(tmpdir(), "folder-project-"));
  roots.push(root);
  return root;
}

const rule = (pluginId: string, type: string, markers: string[], priority = 100): ProjectRuleSource => ({
  pluginId,
  priority,
  projectTypes: [{ type, markers }],
});

describe("bounds (P3, P5)", () => {
  const MARK = [rule("p", "judo", ["zmarker"])];

  it("P3: a hung opendir ends at the deadline with truncated and frees its slot", async () => {
    const hang = { ...realFolderProjectFs, opendir: () => new Promise<never>(() => {}) };
    const limiter = createWalkLimiter(1);
    const t0 = Date.now();
    const first = await resolveFolderProject(mk(), MARK, { fs: hang, limiter, deadlineMs: 150 });
    expect(Date.now() - t0).toBeLessThan(150 + 250);
    expect(first).toMatchObject({ types: [], truncated: true });
    const root = mk();
    mkdirSync(join(root, "zmarker"));
    const second = await resolveFolderProject(root, MARK, { limiter });
    expect(second.types).toEqual(["judo"]);
  });

  it("P5: 2000-entry tree × 256 patterns resolves in < 500 ms", async () => {
    const root = mk();
    await Promise.all(Array.from({ length: 1990 }, (_, i) => fsp.writeFile(join(root, `f${i}`), "")));
    const patterns = Array.from({ length: 16 }, (_, i) => `*zz${i}*`);
    const rules: ProjectRuleSource[] = Array.from({ length: 16 }, (_, p) => ({
      pluginId: `p${p}`,
      priority: p,
      projectTypes: [{ type: `t${p}`, markers: patterns }],
    }));
    const t0 = performance.now();
    const got = await resolveFolderProject(root, rules);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(got.types).toEqual([]);
  });
});
