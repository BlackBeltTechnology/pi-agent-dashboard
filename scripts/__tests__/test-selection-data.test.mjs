/**
 * Data-file contract for the affected-test selector (change:
 * speed-up-ci-affected-tests, D7; test-plan E29).
 *
 * `scripts/test-selection/{triggers,covered-elsewhere,slow-tier}.json` decide
 * which tests run. A stale entry fails silently in the dangerous direction —
 * a trigger that matches nothing selects nothing — so every entry must still
 * point at something real:
 *   - every slow-tier entry is an existing test file;
 *   - every trigger glob matches a tracked file, every trigger test glob a test;
 *   - every covered-elsewhere entry is a TOP-LEVEL location that exists.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { globToRegExp, isBudgetFile } from "../test-selection/decide.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DATA = path.join(repoRoot, "scripts/test-selection");
const read = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));

// `git ls-files` output passed Node's 1 MiB default `maxBuffer` (ENOBUFS once
// the tree crossed 1,048,576 bytes of paths); size it for growth.
const tracked = execFileSync("git", ["ls-files"], { cwd: repoRoot, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  .split("\n")
  .filter(Boolean);
const TEST_RE = /\.test\.(?:ts|tsx|mts|js|mjs)$/;

/** Every problem with the selection data, as human-readable strings naming the entry. */
function dataProblems({ triggers, coveredElsewhere, slowTier, triggerOnly = [] }, files) {
  const problems = [];
  const fileSet = new Set(files);
  const tests = files.filter((f) => TEST_RE.test(f));
  const topLevel = new Set(files.map((f) => f.split("/")[0]));
  for (const s of slowTier) if (!fileSet.has(s) || !TEST_RE.test(s)) problems.push(`slow-tier entry is not an existing test file: ${s}`);
  // Trigger-only entries (change: enforce-plugin-boundary-in-ci, D7): existing tests, never also slow-tier
  // (the slow tier would remove them anyway, so the listing would be dead).
  for (const t of triggerOnly) {
    if (!fileSet.has(t) || !TEST_RE.test(t)) problems.push(`trigger-only entry is not an existing test file: ${t}`);
    if (slowTier.includes(t)) problems.push(`trigger-only entry is also on the slow tier: ${t}`);
  }
  for (const [glob, testGlobs] of Object.entries(triggers)) {
    const re = globToRegExp(glob);
    if (!files.some((f) => re.test(f))) problems.push(`trigger glob matches no tracked file: ${glob}`);
    if (!Array.isArray(testGlobs) || testGlobs.length === 0) problems.push(`trigger ${glob} maps to no test glob`);
    for (const tg of testGlobs ?? []) {
      const tre = globToRegExp(tg);
      if (!tests.some((t) => tre.test(t))) problems.push(`trigger test glob matches no test file: ${tg} (for ${glob})`);
    }
  }
  for (const c of coveredElsewhere) {
    if (c.includes("/") || c.includes("*")) problems.push(`covered-elsewhere entry is not a top-level location: ${c}`);
    else if (!topLevel.has(c)) problems.push(`covered-elsewhere entry does not exist: ${c}`);
    if (c === "packages" || c === "scripts") problems.push(`covered-elsewhere entry would hide test-bearing code: ${c}`);
  }
  return problems;
}

describe("selection data files", () => {
  it("are valid and every entry points at something real", () => {
    const data = {
      triggers: read("triggers.json"),
      coveredElsewhere: read("covered-elsewhere.json"),
      slowTier: read("slow-tier.json"),
      triggerOnly: read("trigger-only.json"),
    };
    expect(dataProblems(data, tracked)).toEqual([]);
  });

  // change: pool-satellite-ci-jobs (D5; test-plan #E11): the strict-per-file list must name real, non-budget files.
  it("E11: every env-gated.json entry is an existing literal test path and not a budget file", () => {
    const gated = read("env-gated.json");
    expect(Array.isArray(gated)).toBe(true);
    expect(gated.length).toBeGreaterThan(0);
    const fileSet = new Set(tracked);
    const bad = gated.filter((f) => typeof f !== "string" || /[*?{[]/.test(f) || !fileSet.has(f) || !TEST_RE.test(f) || isBudgetFile(f));
    expect(bad).toEqual([]);
  });

  it("os-pool.json names existing packages and existing alsoWhenChanged files", () => {
    const pool = read("os-pool.json");
    expect(pool.packages.length).toBeGreaterThan(0);
    for (const p of pool.packages) expect(tracked.some((f) => f.startsWith(`${p}/`)), p).toBe(true);
    for (const f of pool.alsoWhenChanged) expect(tracked, f).toContain(f);
  });

  it("timings.json is a flat file → seconds map", () => {
    const timings = read("timings.json");
    for (const [k, v] of Object.entries(timings)) {
      expect(typeof k).toBe("string");
      expect(typeof v).toBe("number");
    }
  });

  it("E29: a stale slow-tier entry and a sub-path covered entry fail naming each", () => {
    const problems = dataProblems(
      {
        triggers: { "no/such/file.json": ["scripts/__tests__/nothing-*.test.mjs"] },
        coveredElsewhere: ["docs/sub", "docs"],
        slowTier: ["scripts/__tests__/gone.test.mjs"],
      },
      tracked,
    );
    expect(problems.join("\n")).toContain("scripts/__tests__/gone.test.mjs");
    expect(problems.join("\n")).toContain("docs/sub");
    expect(problems.join("\n")).toContain("no/such/file.json");
    expect(problems.join("\n")).toContain("scripts/__tests__/nothing-*.test.mjs");
    expect(problems.some((p) => p.includes(": docs") && !p.includes("docs/"))).toBe(false);
  });

  it("E25: a missing trigger-only entry and a trigger-only entry on the slow tier fail naming each", () => {
    const slow = read("slow-tier.json")[0];
    const missing = dataProblems({ triggers: {}, coveredElsewhere: [], slowTier: [], triggerOnly: ["scripts/__tests__/nope.test.mjs"] }, tracked);
    expect(missing.join("\n")).toContain("scripts/__tests__/nope.test.mjs");
    const overlap = dataProblems({ triggers: {}, coveredElsewhere: [], slowTier: [slow], triggerOnly: [slow] }, tracked);
    expect(overlap).toEqual([`trigger-only entry is also on the slow tier: ${slow}`]);
  });
});

/**
 * Deleted-test cleanup targets (change: purge-low-signal-tests, design D7; test-plan E31).
 *
 * Three files name test files by path and are not touched by `git rm`: the client node-env list
 * (`packages/client/vitest.node-tests.ts`, consumed as node include + jsdom exclude), the shard-balancing
 * timings (`scripts/test-selection/timings.json`) and the Windows parity commit script
 * (`scripts/commit-windows-parity.sh`, whose `git add -A --` fails on a missing pathspec). A path left
 * behind in any of them for a file the purge deleted is a dead reference.
 */

const readText = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

/** Every test file the purge deleted (inventory.md rows with status `delete`). */
const DELETED = [
  ".pi/flows/flows/dashboard/update/__tests__/wording.test.ts",
  "packages/agent-teams-plugin/src/client/__tests__/pill-golden.test.tsx",
  "packages/client/src/__tests__/selected-card-fx-css.test.ts",
  "packages/client/src/hooks/__tests__/spawnErrors.test.ts",
  "packages/client/src/test-support/__tests__/pointer.test.tsx",
  "packages/flows-plugin/src/client/__tests__/toolSummaries.test.ts",
  "packages/server/src/__tests__/client-discovery.test.ts",
  "packages/shared/src/__tests__/extension-ui-module-shape.test.ts",
  "packages/shared/src/__tests__/openspec-groups-types.test.ts",
  "packages/client/src/__tests__/display-prefs-migration.test.ts",
  "packages/client/src/__tests__/known-servers-sections.test.ts",
  "packages/client/src/components/__tests__/OpenSpecGroupPills.test.tsx",
  "packages/client/src/components/__tests__/SessionList.pill-roles.test.tsx",
  "packages/shared/src/__tests__/changelog-types.test.ts",
  "packages/shared/src/__tests__/pi-version-update-protocol.test.ts",
  "packages/shared/src/__tests__/spawn-session-attach-proposal.test.ts",
  "packages/client/src/__tests__/first-launch-gate.test.ts",
  "packages/client/src/__tests__/openspec-groups-ws.test.ts",
  "packages/client/src/components/__tests__/CwdGonePill.test.tsx",
  "packages/client/src/components/__tests__/ToolRendererTheme.test.tsx",
  "packages/client/src/components/worktree/__tests__/WorktreeInitChip.test.tsx",
  "packages/client/src/lib/addons/__tests__/addons-copy.test.ts",
  "packages/extension/src/__tests__/bridge-followup-mutation.test.ts",
  "packages/extension/src/__tests__/fork-entryid-timing.test.ts",
  "packages/shared/src/__tests__/cwd-missing-protocol.test.ts",
  "packages/shared/src/__tests__/platform-process-single-source.test.ts",
  "packages/client/src/components/__tests__/OpenSpecActivityBadge.test.tsx",
  "packages/client/src/components/__tests__/PlaceholderSessionCard.test.tsx",
  "packages/client/src/components/__tests__/selected-card-fx.test.tsx",
  "packages/client/src/hooks/__tests__/modelsRefreshed.test.ts",
  "packages/electron/src/__tests__/smart-startup.test.ts",
  "packages/extension/src/__tests__/bridge-plugin-emit-event.test.ts",
  "packages/extension/src/__tests__/credentials-updated.test.ts",
  "packages/mcp-core/src/__tests__/service-key.test.ts",
  "packages/server/src/__tests__/bulk-archive-handler.test.ts",
  "packages/server/src/__tests__/skip-wipe.test.ts",
  "packages/shared/src/__tests__/display-prefs.chat-motion.test.ts",
  "packages/shared/src/__tests__/plugin-config-update-protocol.test.ts",
];

describe("no listing names a file the purge deleted (E31)", () => {
  it("the deleted files are gone from disk", () => {
    expect(DELETED.filter((f) => fs.existsSync(path.join(repoRoot, f)))).toEqual([]);
  });

  it("packages/client/vitest.node-tests.ts lists none of them, and every entry it lists exists", () => {
    const entries = [...readText("packages/client/vitest.node-tests.ts").matchAll(/"([^"]+\.(?:test|spec)\.[a-z]+)"/g)].map((m) => m[1]);
    expect(entries.length).toBeGreaterThan(50);
    expect(entries.filter((e) => DELETED.includes(`packages/client/${e}`))).toEqual([]);
    expect(entries.filter((e) => !fs.existsSync(path.join(repoRoot, "packages/client", e)))).toEqual([]);
  });

  it("scripts/test-selection/timings.json has no key for any of them", () => {
    const timings = JSON.parse(readText("scripts/test-selection/timings.json"));
    expect(DELETED.filter((f) => f in timings)).toEqual([]);
  });

  it("scripts/commit-windows-parity.sh has no pathspec for any of them", () => {
    const script = readText("scripts/commit-windows-parity.sh");
    expect(DELETED.filter((f) => script.split("\n").some((l) => l.trim().replace(/\\$/, "").trim() === f))).toEqual([]);
  });
});
