/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P1 — folder catalog p95 < 300 ms (spec `addons-folder-view`). Moved from `addons-folder.test.ts`;
 * the functional folder-catalog cases stay in the blocking file.
 * See change: migrate-budget-assertions.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// The real trust store reads the real `~/.pi/agent`; keep it out of the budget run too.
vi.mock("../pi/resource-toggle-trust.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../pi/resource-toggle-trust.js")>();
  return { ...actual, persistTrustDecision: async () => {} };
});

import { __resetTrustChallenges } from "../routes/resource-activation-routes.js";
import { AddonsEnv } from "./addons-fixture.js";

const delta = (source: string) => ({ source, autoload: false, extensions: [], skills: [], prompts: [], themes: [] });

let env: AddonsEnv;
afterEach(async () => {
  await env?.cleanup();
  __resetTrustChallenges();
});

describe("folder catalog: latency", () => {
  // test-plan #P1
  it("p95 < 300 ms with 50 features and 500 loose files", async () => {
    env = new AddonsEnv("p1");
    const sources: string[] = [];
    for (let i = 0; i < 50; i++) {
      env.addPackage(`npm:pkg-${i}`, { name: `pkg-${i}` });
      sources.push(`npm:pkg-${i}`);
    }
    env.writeSettings({ packages: sources });
    const cwd = env.makeFolder("repo");
    const pi = path.join(cwd, ".pi");
    for (const kind of ["skills", "prompts", "agents", "extensions"]) fs.mkdirSync(path.join(pi, kind), { recursive: true });
    for (let i = 0; i < 125; i++) {
      fs.writeFileSync(path.join(pi, "skills", `s${i}.md`), `---\nname: s${i}\n---\nx`);
      fs.writeFileSync(path.join(pi, "prompts", `p${i}.md`), "hi");
      fs.writeFileSync(path.join(pi, "agents", `a${i}.md`), `---\nname: a${i}\n---\nx`);
      fs.writeFileSync(path.join(pi, "extensions", `e${i}.ts`), "export default {};\n");
    }
    env.writeFolderSettings(cwd, { packages: [delta("npm:pkg-3"), { source: "npm:pkg-4", autoload: false, skills: ["-x"] }] });
    await env.makeApp();
    for (let i = 0; i < 3; i++) await env.folderCatalog(cwd);
    const times: number[] = [];
    for (let i = 0; i < 30; i++) {
      const t = performance.now();
      const res = await env.folderCatalog(cwd);
      times.push(performance.now() - t);
      expect(res.status).toBe(200);
    }
    times.sort((a, b) => a - b);
    expect(times[Math.ceil(times.length * 0.95) - 1]).toBeLessThan(300);
  });
});
