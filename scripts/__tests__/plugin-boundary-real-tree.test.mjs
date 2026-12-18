/**
 * Plugin/core boundary gate on the REAL tree (test-plan #E20, #E21, plus the moved
 * #E9 real-tree, E46 flow-literal and X6 blocks) and the wrapper's env wiring
 * (#E22, #X1). Fast and trigger-only: the affected-test selector runs it only when
 * `packages/**` or `scripts/**` change (scripts/test-selection/trigger-only.json).
 *
 * The gate is spawned ONCE per run with args from `gateArgsFromEnv(process.env)`:
 *   - PLUGIN_BOUNDARY_BASE=<ref> (pull requests) adds `--debt-base` — debt only shrinks;
 *   - PLUGIN_BOUNDARY_STRICT=1 (develop push, nightly) adds `--strict` — the exit-0
 *     assertions then fail while `fix` debt remains: that red is intended (design D1).
 * Row-count assertions are mode-independent.
 *
 * See change: enforce-plugin-boundary-in-ci (moved from check-plugin-boundary.test.mjs).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { gateArgsFromEnv, gitShow } from "../lib/plugin-boundary-env.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
const SCRIPT = path.join(REPO_ROOT, "scripts", "check-plugin-boundary.mjs");
const ALLOWLIST = "scripts/plugin-boundary-allowlist.json";
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(REPO_ROOT, rel), "utf8"));

/** The one real-tree gate run: `{ args, status, out }`. */
let gate;
beforeAll(() => {
  const args = gateArgsFromEnv(process.env, (spec) => gitShow(spec, REPO_ROOT));
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: REPO_ROOT, encoding: "utf8" });
  gate = { args, status: r.status, out: `${r.stdout}${r.stderr}` };
}, 60_000); // one real-tree gate spawn: ~5-9 s, more on a loaded runner

describe("gate args from env (E22, X1)", () => {
  it("E22: PLUGIN_BOUNDARY_STRICT=1 adds --strict; unset adds nothing", () => {
    expect(gateArgsFromEnv({ PLUGIN_BOUNDARY_STRICT: "1" }, () => "")).toEqual(["--strict"]);
    expect(gateArgsFromEnv({}, () => "")).toEqual([]);
  });

  it("PLUGIN_BOUNDARY_BASE writes the base allowlist to a tmp file passed as --debt-base", () => {
    const seen = [];
    const args = gateArgsFromEnv({ PLUGIN_BOUNDARY_BASE: "origin/develop" }, (spec) => {
      seen.push(spec);
      return '{"rows":[]}';
    });
    expect(seen).toEqual([`origin/develop:${ALLOWLIST}`]);
    expect(args[0]).toBe("--debt-base");
    expect(fs.readFileSync(args[1], "utf8")).toBe('{"rows":[]}');
  });

  it("X1: an unreadable base ref throws naming the ref (fail closed, no args)", () => {
    let args;
    expect(() => {
      args = gateArgsFromEnv({ PLUGIN_BOUNDARY_BASE: "origin/does-not-exist" }, () => {
        throw new Error("fatal: invalid object name");
      });
    }).toThrow(/origin\/does-not-exist/);
    expect(args).toBeUndefined();
  });
});

// test-plan #E9 / #E21
describe("real tree", () => {
  // Ratchet: the baseline was 76 rows (prod 11 / test 34 / pkg 6 / css 25); each Phase-1 inversion
  // deletes its rows (decouple-plugins-from-core tasks 2.1-2.7, 2.11, 2.12, 2.15). Update the counts WHEN a task
  // removes rows, never up. Phase 3A (tasks 4.3/4.4): the Agent renderer + its test left core (-2 rows),
  // the vitest setup file registering the subagents reducer slice is one integration-keep row (+1).
  // Phase 3B (task 4.10): the server vitest setup file registering the slice + Agent finalizer is one more (+1).
  // externalize-flows-and-subagents task 5.6: the 5 integration-keep rows targeting flows/subagents are deleted (-5);
  // the moved flows→automation test adds its own row (+1) — that row lives with the flows package, so the
  // removal tree (no `packages/flows-plugin`) carries 20 rows (`make-removal-tree.mjs` drops it).
  const MOVED_FLOWS_TEST = "packages/flows-plugin/src/__tests__/flows-run-finalizes-on-forwarded-completion.test.ts";
  const flowsRow = fs.existsSync(path.join(REPO_ROOT, MOVED_FLOWS_TEST)) ? 1 : 0;
  // context-manager-kernel adds one integration-keep test row (E47 subagent-child contract → agent-teams-plugin).
  const kernelRow = 1;
  // extract-roles-from-core (D10, A2-A4, A26): 4 integration-keep test rows prove core seams against the
  // real roles plugin (welcome applyRolePreset ×2, extension model:resolve + list_roles/update_roles).
  const rolesRows = 4;
  const extra = flowsRow + kernelRow + rolesRows;
  it(`is green with ${20 + extra} rows (prod 0 / test ${19 + extra} / pkg 1 / css 0)`, () => {
    expect(gate.status, `${gate.args.join(" ")}\n${gate.out}`).toBe(0);
    const rows = readJson(ALLOWLIST).rows;
    const count = (k) => rows.filter((x) => x.kind === k).length;
    expect({ total: rows.length, prod: count("prod"), test: count("test"), pkg: count("pkg"), css: count("css") }).toEqual({
      total: 20 + extra,
      prod: 0,
      test: 19 + extra,
      pkg: 1,
      css: 0,
    });
  });

  it("every real row is fully annotated; integration-keep rows name their contract", () => {
    const rows = readJson(ALLOWLIST).rows;
    for (const r of rows) {
      expect(r.reason, `${r.from} → ${r.to}`).toBeTruthy();
      expect(r.disposition, `${r.from} → ${r.to}`).toBeTruthy();
      expect(r.removedBy, `${r.from} → ${r.to}`).toBeTruthy();
    }
    const keep = rows.filter((r) => r.disposition === "integration-keep").map((r) => r.from);
    for (const f of [
      "packages/server/package.json",
      "packages/server/src/__tests__/host-gate-inject.test.ts",
      "packages/server/src/__tests__/mcp-manifest-completeness.test.ts",
    ]) {
      expect(keep).toContain(f);
    }
    for (const r of rows.filter((x) => x.disposition === "integration-keep")) {
      expect(r.reason.length, `${r.from} → ${r.to}`).toBeGreaterThan(20);
    }
    // task 2.15 dropped the unused client dependency, so its row is gone.
    expect(rows.find((r) => r.to === "keycloak-resolver-plugin")).toBeUndefined();
  });

  it("E21: every plugin-literal row is fix or keep, with a count and a reason", () => {
    const rows = readJson(ALLOWLIST).pluginLiteralRows;
    expect(Array.isArray(rows)).toBe(true);
    for (const r of rows) {
      expect(["fix", "keep"], `${r.file} ${r.literal}`).toContain(r.disposition);
      expect(r.count, `${r.file} ${r.literal}`).toBeGreaterThan(0);
      expect(r.reason, `${r.file} ${r.literal}`).toBeTruthy();
    }
  });
});

describe("flow-literal gate on the real tree (E46)", () => {
  it("passes; literal rows cover exactly the catalog + false-positive files; replay sources are clean", async () => {
    expect(gate.out).not.toContain("FLOW-LITERAL");
    expect(gate.status, gate.out).toBe(0);
    const files = new Set(readJson(ALLOWLIST).literalRows.map((x) => x.file));
    expect([...files].sort()).toEqual([
      "packages/client/src/components/settings/ProviderAuthSection.tsx",
      "packages/server/src/routes/provider-auth-routes.ts",
      "packages/shared/src/recommended-extensions.ts",
    ]);
    for (const rel of ["packages/shared/src/state-replay.ts", "packages/extension/src/custom-entry-forward.ts"]) {
      expect(fs.readFileSync(path.join(REPO_ROOT, rel), "utf8")).not.toMatch(/["'`]flow-event["'`]/);
    }
    const { DEBUG_TOOL_NAMES } = await import("../../packages/client/src/hooks/useDebugToolsVisible.js");
    expect([...DEBUG_TOOL_NAMES]).toEqual(["resources_discover"]);
  });
});

/**
 * X6 (test-plan): after tasks 2.4 / 5.6 no allowlist row targets either externalized plugin, and both
 * boundary checks pass on the real tree with no STALE warning. A row whose `to` names flows/subagents, or a
 * subagent-allowlist entry whose `file` sits in either package, would reintroduce a core edge.
 * See change: externalize-flows-and-subagents (task 4.7).
 */
describe("no edge to the externalized plugins (X6)", () => {
  const PLUGINS = ["flows-plugin", "subagents-plugin"];

  it("no plugin-boundary row targets either plugin, and no subagent-boundary entry lives in one", () => {
    const rows = readJson(ALLOWLIST).rows;
    expect(rows.filter((r) => PLUGINS.includes(r.to)).map((r) => `${r.from} → ${r.to}`)).toEqual([]);
    const entries = readJson("scripts/subagent-boundary-allowlist.json").entries;
    expect(entries.filter((e) => PLUGINS.some((p) => e.file.startsWith(`packages/${p}/`)))).toEqual([]);
  });

  it("check-plugin-boundary.mjs passes on the real tree with no STALE warning", () => {
    expect(gate.status, gate.out).toBe(0);
    expect(gate.out).toMatch(/plugin boundary: OK/);
    expect(gate.out).not.toMatch(/STALE/);
  });

  it("check-subagent-boundary.mjs passes on the real tree with no STALE warning", () => {
    const r = spawnSync(process.execPath, [path.join(REPO_ROOT, "scripts", "check-subagent-boundary.mjs")], { encoding: "utf8", cwd: REPO_ROOT });
    const out = `${r.stdout}${r.stderr}`;
    expect(r.status, out).toBe(0);
    expect(out).toMatch(/check-subagent-boundary: ok/);
    expect(out).not.toMatch(/STALE/);
  });
});
