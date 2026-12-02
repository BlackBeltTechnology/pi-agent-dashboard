#!/usr/bin/env node
// THROWAWAY (task 1.17 / A-30, not committed): join `--list` output to inventory.md rows.
// ACTUAL = FINDING ∪ ALLOWED file:line; EXPECTED = every non-NOT-A-BUDGET, non-EXEMPT B-row plus the listed M-rows.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const inv = readFileSync("openspec/changes/migrate-budget-assertions/inventory.md", "utf8").split("\n").filter((l) => /^\| [BM]-/.test(l));
const M_EXPECTED = new Set(["M-kbp-05", "M-kbx-01", "M-kbx-02", "M-mcpc-01", "M-automation-01", "M-deck3d-01", "M-mockup-01", "M-kb-07", "M-kb-08", "M-kb-09", "M-kb-10", "M-kb-11", "M-kbx-03"]);
const rows = inv.map((l) => {
  const c = l.split("|").map((x) => x.trim());
  const m = /`([^`]+?):(\d+)`/.exec(c[3]);
  return { id: c[1], key: m ? `${m[1]}:${m[2]}` : null, disp: c[5].replace(/\*/g, "").split(/[ (]/)[0], line: c[5] };
});
const expected = new Map();
const dispCount = {};
for (const r of rows) {
  dispCount[r.disp] = (dispCount[r.disp] ?? 0) + 1;
  if (!r.key) continue;
  const isB = r.id.startsWith("B-");
  if ((isB && r.disp !== "NOT-A-BUDGET" && r.disp !== "EXEMPT") || M_EXPECTED.has(r.id)) expected.set(r.key, r.id);
}
const list = execFileSync("node", ["scripts/check-budget-assertions.mjs", "--list"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n");
const actual = new Map();
const marked = [];
const exempt = [];
for (const l of list) {
  const m = /^(FINDING|ALLOWED|MARKED|EXEMPT)\s+(\S+?:\d+)/.exec(l);
  if (!m) continue;
  if (m[1] === "MARKED") marked.push(m[2]);
  else if (m[1] === "EXEMPT") exempt.push(m[2]);
  else actual.set(m[2], m[1]);
}
const anyRow = new Map(rows.filter((r) => r.key).map((r) => [r.key, r.id]));
const missing = [...expected].filter(([k]) => !actual.has(k));
const extraAll = [...actual].filter(([k]) => !expected.has(k));
const extraRowed = extraAll.filter(([k]) => anyRow.has(k));
const extra = extraAll.filter(([k]) => !anyRow.has(k));
// drift: a missing row whose file has an unrowed hit within 40 lines
const lineOf = (k) => Number(k.split(":").pop());
const fileOf = (k) => k.slice(0, k.lastIndexOf(":"));
const drift = missing.map(([k, id]) => [id, k, extra.find(([e]) => fileOf(e) === fileOf(k) && Math.abs(lineOf(e) - lineOf(k)) <= 40)?.[0]]).filter((x) => x[2]);
const allowSeeds = rows.filter((r) => r.disp === "ALLOW-LIST" && ["B-srv-12", "B-srv-14", "B-srv-133", "B-srvd-28"].includes(r.id));
console.log("inventory rows:", rows.length, JSON.stringify(dispCount));
console.log("rows lacking a file:line key:", rows.filter((r) => !r.key).map((r) => r.id).join(", ") || "none");
console.log("EXPECTED:", expected.size, " ACTUAL (FINDING ∪ ALLOWED):", actual.size, " MARKED:", marked.length, " EXEMPT:", exempt.length);
console.log("seeds ALLOW-LIST rows:", allowSeeds.map((r) => `${r.id}=${r.key} ${actual.get(r.key)}`).join("; "));
console.log("MARKED:", marked.join(", "));
console.log(`MISSING (expected, not reported): ${missing.length}`);
for (const [k, id] of missing) console.log("  ", id, k);
console.log(`DRIFT (missing row matched by a nearby unrowed hit): ${drift.map((d) => d.join(" -> ")).join("; ") || "none"}`);
console.log(`EXTRA with an inventory row outside the explicit M list (hand-pass M rows the guard now sees): ${extraRowed.length}`);
for (const [k, kind] of extraRowed) console.log("  ", kind, k, anyRow.get(k));
console.log(`EXTRA with NO inventory row: ${extra.length}`);
for (const [k, kind] of extra) console.log("  ", kind, k);
