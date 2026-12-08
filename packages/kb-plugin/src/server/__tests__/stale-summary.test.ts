// @vitest-environment node
/**
 * `GET /api/kb/stale-summary`: the exact body over a real fixture repo and the REAL triage worker (E1), a missing roles
 * service or capability probe (E2), a refused folder (E3).
 * Folded from openspec/changes/redesign-kb-folder-page-and-stale-resolver/test-plan.md: #E1 #E2 #E3.
 * Exemplars: kb-routes.test.ts, kb-routes-admission.test.ts.
 */
import { mkdtempSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createTriageRunner } from "../triage-runner.js";
import { makeStaleRepo } from "./helpers/stale-fixture.js";
import { buildStaleApp, type StaleApp } from "./helpers/stale-harness.js";

const roots: string[] = [];
const apps: StaleApp[] = [];
afterEach(async () => {
  for (const a of apps.splice(0)) await a.app.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "kb-stale-sum-")));
  roots.push(d);
  return d;
};
/** Every path under `dir` (`.git` included) with its size and mtime: a read must not change any of it. */
function snapshot(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(`${p}:${statSync(p).size}:${statSync(p).mtimeMs}`);
    }
  };
  walk(dir);
  return out.sort();
}
const build = (...args: Parameters<typeof buildStaleApp>): StaleApp => {
  const a = buildStaleApp(...args);
  apps.push(a);
  return a;
};

describe("E1 summary of a drifted tree", () => {
  it("answers the exact body for 37 stale rows, 36 with a baseline across 14 AGENTS.md files", async () => {
    const { cwd } = makeStaleRepo(tmp(), { agentsFiles: 14, rows: 37, noBaseline: 1 });
    const { getSummary } = build({ known: [cwd], runner: createTriageRunner(), subagents: true, subagentLimit: 8 });
    const before = snapshot(cwd);
    const res = await getSummary(cwd);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      stale: 37,
      withDiff: 36,
      noBaseline: 1,
      agentsFiles: 14,
      fastModel: "anthropic/claude-haiku-5-5",
      subagentsInstalled: true,
      subagentLimit: 8,
      running: null,
    });
    // Read-only: nothing under the folder was created or modified, `.git/index` included (no-files-written scenario).
    expect(snapshot(cwd)).toEqual(before);
  }, 60_000);
});

describe("E2 roles service and capability probe may be missing", () => {
  const cases: Array<{ fast: "absent" | null; subagents: null | "reject" }> = [
    { fast: "absent", subagents: null },
    { fast: "absent", subagents: "reject" },
    { fast: null, subagents: null },
    { fast: null, subagents: "reject" },
  ];
  for (const c of cases) {
    it(`fast=${c.fast === null ? "unresolved" : c.fast} probe=${c.subagents === null ? "absent" : "rejects"} → fastModel null, subagentsInstalled null, 200`, async () => {
      const cwd = tmp();
      const { getSummary } = build({ known: [cwd], fast: c.fast, subagents: c.subagents });
      const res = await getSummary(cwd);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ fastModel: null, subagentsInstalled: null, stale: 37 });
    });
  }
});

describe("E3 refused folder", () => {
  it("answers 403 at once and never starts a worker", async () => {
    const known = tmp();
    const other = tmp();
    const { getSummary, run } = build({ known: [known] });
    const t0 = Date.now();
    const res = await getSummary(other);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: "cwd not allowed" });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(run).not.toHaveBeenCalled();
  });
});
