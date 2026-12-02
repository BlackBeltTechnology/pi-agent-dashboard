/**
 * Group 12 (scripts + .pi/skills) static/fault-injection checks for `migrate-budget-assertions`.
 *
 * L-21: the client-isolate budget copy re-runs the client vitest project as a child. The parent runs
 * with the lane variable set, so the child env must NOT inherit it (the child would collect every
 * `*.budget.test.*` file and its wall time would stop being comparable to `ISOLATED_BASELINE_MS`).
 * The lane variable's name is assembled below, never written literally (see budget-lane.test.mjs).
 *
 * See change: migrate-budget-assertions.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { childEnv } from "./helpers/client-run.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const LANE_VAR = ["RUN", "BUDGET", "TESTS"].join("_");
const VITEST_BIN = path.join(path.dirname(createRequire(import.meta.url).resolve("vitest/package.json")), "vitest.mjs");

/** This worker's env minus any VITEST* variable and the lane variable, so the parent state is explicit. */
function parentEnv(extra = {}) {
  const env = { ...process.env };
  delete env[LANE_VAR];
  for (const k of Object.keys(env)) if (k.startsWith("VITEST")) delete env[k];
  delete env.GITHUB_ACTIONS;
  return { ...env, ...extra };
}

function collectedFiles(env) {
  const r = spawnSync(
    process.execPath,
    [VITEST_BIN, "list", "--filesOnly", "--project", "@blackbelt-technology/pi-dashboard-web"],
    { cwd: repoRoot, env, encoding: "utf8", timeout: 170_000, maxBuffer: 64 * 1024 * 1024 },
  );
  expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
  return r.stdout
    .split("\n")
    .map((l) => l.trim().replace(/^\[[^\]]*\]\s+/, ""))
    .filter((l) => l && !/\s/.test(l))
    .sort();
}

describe("L-21: the client-run child env never leaks the lane variable", () => {
  it("drops the lane key entirely and keeps CI empty, whatever the parent holds", () => {
    const env = childEnv(parentEnv({ [LANE_VAR]: "1", CI: "true" }));
    expect(Object.hasOwn(env, LANE_VAR)).toBe(false);
    expect(env.CI).toBe("");
    expect(env.PATH).toBe(process.env.PATH);
  });

  it("does not mutate the parent env it was given", () => {
    const parent = parentEnv({ [LANE_VAR]: "1" });
    childEnv(parent);
    expect(parent[LANE_VAR]).toBe("1");
  });

  it("a child built from a lane-on parent collects no budget file and the same set as a lane-off parent", () => {
    const fromLaneOn = collectedFiles(childEnv(parentEnv({ [LANE_VAR]: "1" })));
    const fromLaneOff = collectedFiles(childEnv(parentEnv()));
    expect(fromLaneOn.filter((f) => /\.budget\.test\./.test(f))).toEqual([]);
    expect(fromLaneOn).toEqual(fromLaneOff);
  }, 180_000);
});
