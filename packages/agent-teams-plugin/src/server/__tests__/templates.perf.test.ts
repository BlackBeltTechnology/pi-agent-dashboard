/**
 * Template listing cost (test-plan P4): an untrusted project with 10 000 files lists stems without reading a
 * single body. The 200-template cold/warm p95 gates and the listing time bound live in
 * `templates.budget.test.ts` (nightly budget lane).
 * See change: add-agent-teams-templates-hooks, migrate-budget-assertions (B-teams-13, B-teams-14, B-teams-15).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listTemplates, templateCache } from "../templates.js";
import { createTemplateEnv, md } from "./template-env.js";

afterEach(() => {
  templateCache.invalidate();
  vi.restoreAllMocks();
});

/** Creating 10 000 files: the 5 s default starves on a loaded shard. */
const PERF_TEST_TIMEOUT_MS = 60_000;

describe("listing cost (P4)", () => {
  it("an untrusted project with 10 000 files lists stems only and reads 0 bodies", () => {
    const env = createTemplateEnv();
    env.setTrusted(false);
    const dir = env.dir("project", "teams");
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 10_000; i++) fs.writeFileSync(path.join(dir, `s${String(i).padStart(5, "0")}.md`), "x");
    env.tpl("user", "u", md({ name: "u" }));
    const reads = vi.spyOn(fs, "readFileSync");
    const opens = vi.spyOn(fs, "openSync");
    const result = listTemplates({ cwd: env.cwd, deps: env.deps });
    expect(result.templates).toHaveLength(200);
    expect(result.warnings.join("|")).toMatch(/200/);
    expect(reads.mock.calls.filter((c) => String(c[0]).endsWith(".md"))).toEqual([]);
    expect(opens.mock.calls.filter((c) => String(c[0]).endsWith(".md"))).toEqual([]);
  }, PERF_TEST_TIMEOUT_MS);
});
