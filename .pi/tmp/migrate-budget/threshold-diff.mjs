#!/usr/bin/env node
// THROWAWAY (task 1.21 / scenario L-3, L-40; NOT committed, not shipped).
// usage: node .pi/tmp/migrate-budget/threshold-diff.mjs <base> [path-prefix...]
// Reads `git diff -M -U0 <base>...HEAD -- <prefix>`; for every blocking test file with removed bound literals
// whose sibling `*.budget.test.*` has added ones, joins the two multisets and prints every literal that differs.
// Exit 1 on any difference, 0 (and "0 differing bounds") otherwise. Files without a sibling (REWRITE rows) are skipped.
import { execFileSync } from "node:child_process";

const [base = "origin/develop", ...prefixes] = process.argv.slice(2);
const diff = execFileSync("git", ["diff", "-M", "-U0", `${base}...HEAD`, "--", ...prefixes], { encoding: "utf8", maxBuffer: 1 << 29 });
const BOUND = /\.(toBeLessThan(?:OrEqual)?|toBeGreaterThan(?:OrEqual)?)\((.*)\)\s*;?\s*(?:\/\/.*)?$/;
const norm = (s) => s.replace(/\s+/g, "");

const removed = new Map(); // path -> [literal]
const added = new Map();
let oldPath = null;
let newPath = null;
for (const line of diff.split("\n")) {
  if (line.startsWith("--- ")) oldPath = line.slice(4).replace(/^a\//, "");
  else if (line.startsWith("+++ ")) newPath = line.slice(4).replace(/^b\//, "");
  else if (line.startsWith("-") && oldPath && oldPath !== "/dev/null") {
    const m = BOUND.exec(line.slice(1));
    if (m) (removed.get(oldPath) ?? removed.set(oldPath, []).get(oldPath)).push(`${m[1]}(${norm(m[2])})`);
  } else if (line.startsWith("+") && newPath && newPath !== "/dev/null") {
    const m = BOUND.exec(line.slice(1));
    if (m) (added.get(newPath) ?? added.set(newPath, []).get(newPath)).push(`${m[1]}(${norm(m[2])})`);
  }
}
const siblingOf = (p) => p.replace(/\.test\.([cm]?[jt]sx?)$/, ".budget.test.$1");
let pairs = 0;
let differing = 0;
for (const [file, rem] of removed) {
  if (/\.budget\.test\./.test(file)) continue;
  const sib = siblingOf(file);
  const add = added.get(sib);
  if (!add) continue;
  pairs++;
  const pool = [...add];
  for (const lit of rem) {
    const i = pool.indexOf(lit);
    if (i >= 0) pool.splice(i, 1);
    else {
      differing++;
      console.log(`DIFF ${file}: removed ${lit} has no equal bound in ${sib}`);
    }
  }
  for (const lit of pool) console.log(`NOTE ${sib}: added ${lit} has no removed counterpart in ${file} (new/moved-from-elsewhere bound)`);
}
console.log(`${pairs} blocking/budget pair(s) joined · ${differing} differing bound(s)`);
process.exit(differing > 0 ? 1 : 0);
