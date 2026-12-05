#!/usr/bin/env node
/**
 * Blocking slow-tier lane check (change: purge-low-signal-tests, design D6).
 *
 *   node scripts/check-slow-tier-lane.mjs [--root <dir>]
 *
 * The slow-tier manifest (`scripts/test-selection/slow-tier.json`) is excluded from the default run on the
 * command line (`scripts/slow-tier-args.mjs`), never in a vitest config. This check proves the exclusion does
 * exactly that and nothing else. It exits 1 when:
 *   (1) `slow-tier-args.mjs` fails (invalid manifest, or the lane switch changes its output when it should not:
 *       switch "1" must print no arguments);
 *   (2) `vitest list --filesOnly` (root config) with the args differs from the plain listing by anything other
 *       than exactly the manifest: a missing entry (collected by no project) or an extra file (another project
 *       has a test at the same project-relative path, which the CLI `--exclude` removes too);
 *   (3) an entry breaks the admission constraints: not git-tracked, a `*.budget.test.*` file, listed in
 *       `packages/server/vitest.real-process-files.ts`, or reading `process.env.RUN_CI_SCENARIOS`.
 *
 * It compares both lane states, so its own children set the switch (the allowed site in slow-tier-lane.test.mjs).
 * `--root <dir>` points it at a fixture mini-workspace (tests). Under GITHUB_ACTIONS each finding is also
 * printed as `::error file=<path>::`.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isBudgetFile, isGatedSource } from "./test-selection/decide.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..");
const ARGS_SCRIPT = path.join(HERE, "slow-tier-args.mjs");
const MANIFEST_REL = "scripts/test-selection/slow-tier.json";
const REAL_PROCESS_FILES = "packages/server/vitest.real-process-files.ts";

const posix = (p) => p.split(path.sep).join("/");

/** Environment for a child process: the parent's, without VITEST* variables, with the switch as given. */
function childEnv(switchOn) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("VITEST")) delete env[k];
  if (switchOn) env.RUN_SLOW_TESTS = "1";
  else delete env.RUN_SLOW_TESTS;
  return env;
}

/** The vitest CLI entry of THIS checkout's vitest (a fixture workspace has no install of its own). */
function vitestBin() {
  const pkg = createRequire(import.meta.url).resolve("vitest/package.json");
  return path.join(path.dirname(pkg), "vitest.mjs");
}

const firstLines = (text, n = 3) =>
  String(text)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, n)
    .join(" | ");

/** Git-tracked paths of `root` that still exist on disk. */
function trackedSet(root) {
  const out = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return new Set(out.split("\0").filter((f) => f && fs.existsSync(path.join(root, f))));
}

/** Run `slow-tier-args.mjs --root <root>` → { args } or { error }. */
function runArgs(root, switchOn) {
  const r = spawnSync(process.execPath, [ARGS_SCRIPT, "--root", root], { cwd: root, env: childEnv(switchOn), encoding: "utf8" });
  if (r.error || r.status !== 0) return { error: `slow-tier-args.mjs failed (exit ${r.status ?? "none"}): ${firstLines(r.error?.message ?? `${r.stderr}${r.stdout}`)}` };
  return { args: r.stdout.split("\n").filter(Boolean) };
}

/** `vitest list --filesOnly [...extra]` at the root config → { files } or { error }. */
function listFiles(root, extra) {
  const r = spawnSync(process.execPath, [vitestBin(), "list", "--filesOnly", ...extra], { cwd: root, env: childEnv(false), encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.error || r.status !== 0) {
    return { error: `\`vitest list --filesOnly\` failed (exit ${r.status ?? "none"}): ${firstLines(r.error?.message ?? `${r.stderr ?? ""}${r.stdout ?? ""}`)}` };
  }
  const files = new Set();
  for (const raw of r.stdout.split("\n")) {
    const line = raw.trim().replace(/^\[[^\]]*\]\s+/, "");
    if (!line || /\s/.test(line)) continue;
    files.add(posix(path.isAbsolute(line) ? path.relative(root, line) : line));
  }
  return { files };
}

/** Repo-relative paths listed in the real-process files module (its string literals, relative to packages/server/). */
function realProcessPaths(root) {
  let src;
  try {
    src = fs.readFileSync(path.join(root, REAL_PROCESS_FILES), "utf8");
  } catch {
    return new Set();
  }
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
  return new Set([...code.matchAll(/(["'])([^"'\n]+\.(?:test|spec)\.[^"'\n]+)\1/g)].map((m) => `packages/server/${m[2]}`));
}

/**
 * Run all three parts against `root`.
 * @returns {{ findings: {file: string|null, message: string}[], checked: { entries: number } }}
 */
export function analyzeSlowTier(root) {
  const findings = [];
  const add = (file, message) => findings.push({ file, message });

  // (1) the args script, both switch states.
  const off = runArgs(root, false);
  if (off.error) {
    add(MANIFEST_REL, off.error);
    return { findings, checked: { entries: 0 } };
  }
  const on = runArgs(root, true);
  if (on.error) add(MANIFEST_REL, on.error);
  else if (on.args.length) add(MANIFEST_REL, `slow-tier-args.mjs printed arguments with the lane switch on (${on.args.join(" ")}): the switch no longer includes the tier`);

  const entries = JSON.parse(fs.readFileSync(path.join(root, MANIFEST_REL), "utf8"));

  // (3) entry constraints (static).
  const tracked = trackedSet(root);
  const realProcess = realProcessPaths(root);
  for (const e of entries) {
    if (!tracked.has(e)) add(e, `${e} is not git-tracked: the manifest may only list tracked files`);
    if (isBudgetFile(e)) add(e, `${e} is a *.budget.test.* file: budget files run in the budget lane, not the slow tier`);
    if (realProcess.has(e)) add(e, `${e} is listed in ${REAL_PROCESS_FILES}: real-process tests run in their own phase, not the slow tier`);
    if (isGatedSource(fs.readFileSync(path.join(root, e), "utf8"))) add(e, `${e} reads process.env.RUN_CI_SCENARIOS: packaging-scenario tests have their own lane`);
  }

  // (2) what the exclusion removes is exactly the manifest.
  const plain = listFiles(root, []);
  if (plain.error) {
    add(null, plain.error);
    return { findings, checked: { entries: entries.length } };
  }
  const lane = listFiles(root, off.args);
  if (lane.error) {
    add(null, lane.error);
    return { findings, checked: { entries: entries.length } };
  }
  const manifestSet = new Set(entries);
  const removed = [...plain.files].filter((f) => !lane.files.has(f));
  for (const e of entries) {
    if (!plain.files.has(e)) add(e, `${e} is in the manifest but \`vitest list\` does not collect it in any project, so the tier would never run`);
  }
  for (const f of removed.sort()) {
    if (!manifestSet.has(f)) add(f, `${f} is excluded by the slow-tier args but is not in the manifest (another project has a test at the same project-relative path as an entry)`);
  }
  return { findings, checked: { entries: entries.length } };
}

function parseArgs(argv) {
  let root = REPO_ROOT;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root") root = path.resolve(argv[++i] ?? "");
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return { root };
}

export function main(argv = process.argv.slice(2)) {
  let result;
  try {
    result = analyzeSlowTier(parseArgs(argv).root);
  } catch (e) {
    result = { findings: [{ file: null, message: `slow-tier lane check crashed: ${String(e?.message ?? e).split("\n")[0]}` }], checked: { entries: 0 } };
  }
  const { findings, checked } = result;
  for (const f of findings) {
    console.error(f.message);
    if (process.env.GITHUB_ACTIONS) console.log(`::error${f.file ? ` file=${f.file}` : ""}::${f.message}`);
  }
  const summary = `${checked.entries} slow-tier manifest entr${checked.entries === 1 ? "y" : "ies"} · ${findings.length} slow-tier finding(s)`;
  (findings.length ? console.error : console.log)(`\n${summary}`);
  return findings.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
