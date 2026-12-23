import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { start } from "../../../../test-support/bin.js";
import { fullTree, succeeded } from "../../../../test-support/budget.js";

it("applies the rename of the most used state in under 60 s (P7)", { timeout: 300_000 }, async () => {
  const root = fullTree();
  const path = join(root, "tickets/config.yaml");
  const config = parse(readFileSync(path, "utf8"));
  const { workflow } = config;
  const named = (state: string | { name: string }) => (typeof state === "string" ? state : state.name);
  workflow.states = workflow.states.map((s: string | { name: string }) => (named(s) === "done" ? { ...(typeof s === "string" ? {} : s), name: "closed", formerly: ["done"] } : s));
  for (const map of [workflow.category, workflow.labels].filter(Boolean)) {
    if (!("done" in map)) continue;
    map.closed = map.done;
    delete map.done;
  }
  writeFileSync(path, stringify(config).replaceAll("status: done", "status: closed"));

  const run = await start(["validate", "--fix", "--json", "--root", root], { cwd: root });
  succeeded(run);
  const { paths } = JSON.parse(run.stdout).result;
  console.info(`validate --fix: ${Math.round(run.ms)} ms, ${paths.length} files`);
  expect(paths.length).toBeGreaterThan(3000);
  expect(run.ms).toBeLessThan(60_000);
  succeeded(await start(["validate", "--root", root], { cwd: root }));
});
