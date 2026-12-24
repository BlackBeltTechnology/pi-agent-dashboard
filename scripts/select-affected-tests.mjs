#!/usr/bin/env node
/**
 * Affected-test selector CLI (change: speed-up-ci-affected-tests).
 *
 *   node scripts/select-affected-tests.mjs --base <ref> [--merge-base] [--head <ref>] --out selection.json
 *   node scripts/select-affected-tests.mjs --full [--include-slow-tier] [--reason <text>] --out selection.json
 *   node scripts/select-affected-tests.mjs --full --base <ref> [--merge-base] [--reason <text>] --out selection.json
 *
 * The slow tier (scripts/test-selection/slow-tier.json) is kept in a selection only when edited by the diff,
 * with `--include-slow-tier` (nightly, workflow_dispatch), or when a selector failure forced the full run.
 * `--full --base …` (the `ci:full` label) resolves the diff so a PR's edited slow files still run; an
 * unresolvable base is a selector failure (fail open). See change: purge-low-signal-tests (D4).
 *
 * Writes the selection JSON (mode, reason, per-file layer, shard assignment,
 * real-process + packaging-scenario sets, audit lists) and, when
 * $GITHUB_STEP_SUMMARY is set, a Markdown summary. Every failure path yields
 * `mode: "full"` and exit 0 — the selector must never let CI run fewer tests
 * because it broke. If even test enumeration fails, `enumerated: false` tells
 * the workflow to fall back to `vitest --shard` over everything.
 *
 * `osPool` (os-pool.json, change: pool-satellite-ci-jobs D4) feeds the `unit-macos` / `unit-windows` jobs.
 * Output `os_pool` is true when it is non-empty, the selection is unenumerated, or the data failed to load;
 * the last two fill it by a filename scan, so an OS-pool job never runs the whole suite.
 *
 * Test hooks: SELECT_AFFECTED_TEST_THROW=1 throws before enumeration (test-plan X2);
 * SELECT_AFFECTED_GRAPH_THROW=1 fails the graph build only (purge-low-signal-tests X3);
 * SELECT_AFFECTED_DATA_DIR points the rule files at another directory.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { decide, isBudgetFile, isGatedSource, SHARD_COUNT } from "./test-selection/decide.mjs";
import { resolveDiff } from "./test-selection/git-diff.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(HERE, "test-selection");
/** OS-pool packages when `os-pool.json` itself cannot be read (spec: unreadable data never empties the pool). */
export const FALLBACK_OS_POOL_PACKAGES = ["packages/blender", "packages/ticket-cycle-extension"];
const TEST_FILE_RE = /\.test\.(?:ts|tsx|mts|js|mjs)$/;

function parseArgs(argv) {
  const args = { full: false, includeSlowTier: false, mergeBase: false, head: "HEAD", out: "selection.json", cwd: process.cwd(), shards: SHARD_COUNT };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--full") args.full = true;
    else if (a === "--include-slow-tier") args.includeSlowTier = true;
    else if (a === "--merge-base") args.mergeBase = true;
    else if (a === "--base") args.base = argv[++i];
    else if (a === "--head") args.head = argv[++i];
    else if (a === "--out") args.out = argv[++i];
    else if (a === "--reason") args.reason = argv[++i];
    else if (a === "--cwd") args.cwd = path.resolve(argv[++i]);
    else if (a === "--shards") {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1) throw new Error(`--shards must be a positive integer, got ${argv[i]}`);
      args.shards = n;
    }
    else throw new Error(`unknown argument ${a}`);
  }
  return args;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

/**
 * The rule files that DECIDE selection. A missing or malformed one throws:
 * silently substituting an empty rule would narrow the run (review B1).
 * Only `timings.json` may be absent — it balances shards, never selects.
 */
export function loadData(dir = DATA_DIR) {
  const strict = (name, shape) => {
    const file = path.join(dir, name);
    let value;
    try {
      value = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      throw new Error(`selection data ${name} unreadable: ${String(e?.message ?? e).split("\n")[0]}`);
    }
    const ok = shape === "array" ? Array.isArray(value) : value !== null && typeof value === "object" && !Array.isArray(value);
    if (!ok) throw new Error(`selection data ${name} must be a JSON ${shape}`);
    return value;
  };
  return {
    triggers: strict("triggers.json", "object"),
    coveredElsewhere: strict("covered-elsewhere.json", "array"),
    slowTier: strict("slow-tier.json", "array"),
    triggerOnly: strict("trigger-only.json", "array"),
    osPool: strict("os-pool.json", "object"),
  };
}

/**
 * OS-pool files by filename scan of `git ls-files` (unenumerated / data-error fallback): every non-budget
 * test file under the manifest packages. The packages come from `os-pool.json`, else the built-in fallback.
 */
export function scanOsPool(root = process.cwd(), dataDir = DATA_DIR) {
  const packages = readJson(path.join(dataDir, "os-pool.json"), null)?.packages;
  const pkgs = Array.isArray(packages) ? packages : FALLBACK_OS_POOL_PACKAGES;
  try {
    return execFileSync("git", ["ls-files", "-z", "--", ...pkgs], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\0")
      .filter((f) => f && TEST_FILE_RE.test(f) && !isBudgetFile(f))
      .sort();
  } catch {
    return [];
  }
}

/** Packaging-scenario files by plain source scan of the `scripts` project (no vitest needed). */
export function scanGatedFiles(root) {
  const dir = path.join(root, "scripts", "__tests__");
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".test.mjs") && !isBudgetFile(f) && isGatedSource(fs.readFileSync(path.join(dir, f), "utf8")))
      .map((f) => `scripts/__tests__/${f}`)
      .sort();
  } catch {
    return [];
  }
}

/**
 * Budget-lane files by filename scan of `git ls-files` (design.md D2): never from the vitest index,
 * which excludes them. Sorted; a git failure yields [] (the nightly then has no assigned file list).
 */
export function scanBudgetFiles(root = process.cwd()) {
  try {
    return execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\0")
      .filter((f) => f && isBudgetFile(f))
      .sort();
  } catch {
    return [];
  }
}

/** Selection for when nothing could be enumerated: the workflow shards everything itself. */
export function unenumeratedFull(reason, root = process.cwd(), dataDir = process.env.SELECT_AFFECTED_DATA_DIR || DATA_DIR, shardCount = SHARD_COUNT) {
  return {
    mode: "full",
    reason,
    enumerated: false,
    changed: [],
    selected: {},
    shards: Array.from({ length: shardCount }, () => []),
    shardLoads: Array(shardCount).fill(0),
    realProcess: [],
    ciScenarios: true,
    ciScenariosFiles: scanGatedFiles(root),
    budgetFiles: scanBudgetFiles(root),
    osPool: scanOsPool(root, dataDir),
    counts: {},
    unmapped: [],
    leafErrors: [],
    openEdges: [],
    slowTierDeselected: [],
    triggerOnlySkipped: [],
    unknownTimingShare: 0,
  };
}

const list = (xs, max = 50) =>
  xs.length ? `${xs.slice(0, max).map((x) => `- \`${Array.isArray(x) ? `${x[0]}\` — ${x[1]}` : `${x}\``}`).join("\n")}${xs.length > max ? `\n- … ${xs.length - max} more` : ""}` : "_none_";

/** Markdown job summary: mode, reason, per-layer counts, audit lists. */
export function renderSummary(sel) {
  const c = sel.counts ?? {};
  const rows = [
    ["global", c.global ?? 0],
    ["graph", c.graph ?? 0],
    ["open edge", c.openEdge ?? 0],
    ["always-run", c.always ?? 0],
    ["path literal", c.pathLiteral ?? 0],
    ["package fallback", c.packageFallback ?? 0],
    ["trigger map", c.triggerMap ?? 0],
    ["slow-tier deselections", c.slowTierDeselected ?? 0],
    ["trigger-only skips", c.triggerOnlySkipped ?? 0],
  ];
  const selectedCount = Object.keys(sel.selected ?? {}).length;
  return [
    "## Test selection",
    "",
    `**Mode:** \`${sel.mode}\`${sel.enumerated === false ? " (tests NOT enumerated — shards fall back to `vitest --shard`)" : ""}`,
    "",
    `**Reason:** ${sel.reason}`,
    "",
    `Selected ${selectedCount} test file(s) · real-process ${sel.realProcess.length} · packaging scenarios ${sel.ciScenarios ? `on (${sel.ciScenariosFiles.length})` : "off"} · budget ${(sel.budgetFiles ?? []).length} · OS pool ${(sel.osPool ?? []).length} · shard files ${sel.shards.map((s) => s.length).join("/")} · shard load (s) ${sel.shardLoads.join("/")}`,
    "",
    "| layer | files |",
    "|---|---|",
    ...rows.map(([k, v]) => `| ${k} | ${v} |`),
    "",
    `Share of selected files with no timing data: ${(sel.unknownTimingShare * 100).toFixed(1)}%`,
    "",
    "### Unmapped files",
    list(sel.unmapped),
    "",
    "### Leaf errors (modules that failed to transform)",
    list(sel.leafErrors),
    "",
    "### Open edges (computed dynamic import)",
    list(sel.openEdges),
    "",
    "### OS pool (unit-macos, unit-windows)",
    list(sel.osPool ?? []),
    "",
    "### Slow-tier deselections",
    list(sel.slowTierDeselected),
    "",
    "### Trigger-only skips (always-run skipped, no other layer selected)",
    list(sel.triggerOnlySkipped ?? []),
    "",
  ].join("\n");
}

/** The `os_pool` output: run the macOS / Windows pool jobs. */
export function osPoolFlag(selection) {
  return selection.enumerated === false || selection.osPoolForced === true || (selection.osPool ?? []).length > 0;
}

export async function main(argv = process.argv.slice(2)) {
  let args;
  let selection;
  try {
    args = parseArgs(argv);
  } catch (e) {
    args = { out: "selection.json", cwd: process.cwd() };
    selection = unenumeratedFull(`selector error: ${e.message}`);
  }
  if (!selection) {
    try {
      // Diff + why the run is full. `failure` is a selector failure (unresolvable base, graph or data error):
      // such a full run keeps the slow tier (fail open). A requested full run (`--full`) does not.
      let changed = [];
      let base = null;
      let failure = null;
      let requestedFull = null;
      if (args.full) requestedFull = args.reason || "--full requested";
      if (!args.full || args.base) {
        const diff = resolveDiff({ base: args.base, head: args.head, cwd: args.cwd, mergeBase: args.mergeBase });
        if (diff.full) failure = diff.full;
        else {
          changed = diff.changed;
          base = diff.base;
        }
      }
      if (process.env.SELECT_AFFECTED_TEST_THROW === "1") throw new Error("forced by SELECT_AFFECTED_TEST_THROW");
      const { buildTestIndex } = await import("./test-selection/graph.mjs");
      const withGraph = !args.full && !failure;
      let index;
      let graphError = null;
      try {
        if (withGraph && process.env.SELECT_AFFECTED_GRAPH_THROW === "1") throw new Error("forced by SELECT_AFFECTED_GRAPH_THROW");
        index = await buildTestIndex({ root: args.cwd, withGraph });
      } catch (e) {
        graphError = `selector error: graph build failed: ${String(e?.message ?? e).split("\n")[0]}`;
        index = await buildTestIndex({ root: args.cwd, withGraph: false });
      }
      const dataDir = process.env.SELECT_AFFECTED_DATA_DIR || DATA_DIR;
      let data = { triggers: {}, coveredElsewhere: [], slowTier: [] };
      let dataError = null;
      try {
        data = loadData(dataDir);
      } catch (e) {
        dataError = `selector error: ${e.message}`;
      }
      const failureReason = graphError ?? dataError ?? failure;
      selection = decide({
        changed,
        forceFull: failureReason ?? requestedFull,
        failureForced: failureReason != null,
        includeSlowTier: args.includeSlowTier,
        index,
        data,
        timings: readJson(path.join(dataDir, "timings.json"), {}),
        shardCount: args.shards,
        budgetFiles: scanBudgetFiles(args.cwd),
      });
      // Unreadable data never empties the OS pool: fill it from the filename scan.
      if (dataError) {
        selection.osPool = scanOsPool(args.cwd, dataDir);
        selection.osPoolForced = true;
      }
      selection.enumerated = true;
      selection.base = base;
      selection.graphMs = index.ms;
    } catch (e) {
      selection = unenumeratedFull(`selector error: ${String(e?.message ?? e).split("\n")[0]}`, args.cwd, undefined, args.shards);
    }
  }
  fs.writeFileSync(path.resolve(args.cwd, args.out), `${JSON.stringify(selection, null, 1)}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, renderSummary(selection));
  if (process.env.GITHUB_OUTPUT) {
    const hasRp = selection.enumerated === false || selection.realProcess.length > 0;
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      `mode=${selection.mode}\nhas_real_process=${hasRp}\nci_scenarios=${selection.ciScenarios}\nos_pool=${osPoolFlag(selection)}\n`,
    );
  }
  console.log(`[select-affected-tests] mode=${selection.mode} selected=${Object.keys(selection.selected).length} reason=${selection.reason}`);
  return selection;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    () => process.exit(0),
    (e) => {
      // Last resort: still exit 0 with a full selection on disk.
      try {
        fs.writeFileSync("selection.json", `${JSON.stringify(unenumeratedFull(`selector crash: ${e?.message ?? e}`), null, 1)}\n`);
      } catch {
        /* nothing more to do */
      }
      process.exit(0);
    },
  );
}
