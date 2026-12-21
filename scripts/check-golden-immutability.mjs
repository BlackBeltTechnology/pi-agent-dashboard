#!/usr/bin/env node
/**
 * Golden immutability gate (change: extract-roles-from-core, design "Testing
 * strategy" 2; tasks 1.13/1.14). Compares a base revision with a head revision
 * and fails when:
 *   - a recorded golden value (a case id present at base in
 *     `packages/dashboard-plugin-runtime/src/test-support/goldens/*.json`)
 *     changed or vanished, and its case id is not listed in
 *     `alias-parity.divergences.json` with a proposal reason 1-4;
 *   - the guarded helper (`assert-golden.ts`) or the parity corpus
 *     (`alias-parity.json`) changed or vanished (creation is allowed);
 *   - the divergence list is not an object of case id → integer 1-4.
 * New case ids and new golden files are always allowed.
 *
 *   node scripts/check-golden-immutability.mjs [--base <ref>] [--head <ref>|--worktree] [--root <dir>]
 *
 *   --base      base revision (default: $GOLDEN_BASE, else origin/develop)
 *   --head      head revision (default: HEAD)
 *   --worktree  compare against the working tree instead of a head commit
 *   --root      repository root (default: this script's repo)
 *
 * Exit: 0 ok, 1 violations (each printed, naming the case id / file), 2 script error.
 * No dependencies.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const GOLDEN_DIR = "packages/dashboard-plugin-runtime/src/test-support/goldens";
export const HELPER = "packages/dashboard-plugin-runtime/src/test-support/assert-golden.ts";
export const CORPUS = "packages/roles-plugin/src/__tests__/fixtures/alias-parity.json";
export const DIVERGENCES = "packages/roles-plugin/src/__tests__/fixtures/alias-parity.divergences.json";
const GUARDED = [HELPER, CORPUS];
const REASONS = new Set([1, 2, 3, 4]);

function parseArgs(argv) {
  const out = {
    root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
    base: process.env.GOLDEN_BASE || "origin/develop",
    head: "HEAD",
    worktree: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--root") out.root = path.resolve(argv[++i]);
    else if (a === "--base") out.base = argv[++i];
    else if (a === "--head") out.head = argv[++i];
    else if (a === "--worktree") out.worktree = true;
    else throw new Error(`unknown argument ${a}`);
  }
  return out;
}

function git(root, args) {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
}

/** File text at a revision; null when absent there. */
function readAt(root, rev, rel) {
  try {
    return git(root, ["show", `${rev}:${rel}`]);
  } catch {
    return null;
  }
}

/** Canonical JSON (sorted object keys) so key order never reads as a change. */
function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

/** Guarded helper / corpus: created is fine, changed or deleted is a violation. */
function checkGuarded(root, base, atHead, violations) {
  for (const rel of GUARDED) {
    const before = readAt(root, base, rel);
    if (before === null) continue; // created by this change
    const after = atHead(rel);
    if (after === null) violations.push(`GUARDED ${rel} deleted`);
    else if (after !== before) violations.push(`GUARDED ${rel} changed (the golden helper and the parity corpus are immutable)`);
  }
}

/** JSON text → value; a parse failure is reported as `<label> is not valid JSON` and yields `fallback`. */
function parseOr(text, label, fallback, violations) {
  try {
    return JSON.parse(text);
  } catch (e) {
    violations.push(`${label} is not valid JSON (${e.message})`);
    return fallback;
  }
}

/** The head divergence list (case id → reason); invalid entries are violations. */
function readDivergences(atHead, violations) {
  const text = atHead(DIVERGENCES);
  if (text === null) return {};
  const parsed = parseOr(text, `DIVERGENCES ${DIVERGENCES}`, {}, violations);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    violations.push(`DIVERGENCES ${DIVERGENCES} must be an object of case id → reason 1-4`);
    return {};
  }
  for (const [id, reason] of Object.entries(parsed)) {
    if (!REASONS.has(reason)) violations.push(`DIVERGENCES ${JSON.stringify(id)} has reason ${JSON.stringify(reason)} (allowed: 1-4)`);
  }
  return parsed;
}

/** Every base case id must keep its value at head unless listed with a valid reason. */
function checkGoldenFile(rel, before, after, divergences, violations) {
  for (const id of Object.keys(before)) {
    const kept = Object.hasOwn(after, id);
    if ((kept && canon(after[id]) === canon(before[id])) || REASONS.has(divergences[id])) continue;
    violations.push(`GOLDEN ${id} ${kept ? "changed" : "removed"} in ${rel} — not listed in ${path.basename(DIVERGENCES)} with a reason 1-4`);
  }
}

export function checkGoldenImmutability({ root, base, head = "HEAD", worktree = false }) {
  git(root, ["rev-parse", "--verify", `${base}^{commit}`]); // throws → exit 2
  if (!worktree) git(root, ["rev-parse", "--verify", `${head}^{commit}`]);
  const atHead = (rel) => {
    if (!worktree) return readAt(root, head, rel);
    const abs = path.join(root, rel);
    return fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
  };
  const violations = [];
  checkGuarded(root, base, atHead, violations);
  const divergences = readDivergences(atHead, violations);
  const baseFiles = git(root, ["ls-tree", "-r", "--name-only", base, "--", GOLDEN_DIR])
    .split("\n")
    .filter((f) => f.endsWith(".json"));
  for (const rel of baseFiles) {
    const before = JSON.parse(readAt(root, base, rel) ?? "{}");
    const afterText = atHead(rel);
    const after = afterText === null ? {} : parseOr(afterText, `GOLDEN ${rel}`, null, violations);
    if (after !== null) checkGoldenFile(rel, before, after, divergences, violations);
  }
  return violations;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let opts;
  let violations;
  try {
    opts = parseArgs(process.argv.slice(2));
    violations = checkGoldenImmutability(opts);
  } catch (e) {
    console.error(`check-golden-immutability: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(2);
  }
  if (violations.length > 0) {
    for (const v of violations) console.error(v);
    console.error(`check-golden-immutability: ${violations.length} violation(s) against ${opts.base}`);
    process.exit(1);
  }
  console.log(`check-golden-immutability: ok against ${opts.base}`);
}
