#!/usr/bin/env node
/**
 * Fails the `blender-real` leg when the real-runtime suites did not actually
 * execute: `describeReal` skips (and vitest still passes) when the JSPI probe
 * says `unavailable`. Usage: `node scripts/assert-blender-real-executed.mjs [report]`
 * (default `test-results/vitest.json`).
 * See change: rehearse-runtime-asset-matrix (design D3b).
 */
import fs from "node:fs";

const report = JSON.parse(fs.readFileSync(process.argv[2] ?? "test-results/vitest.json", "utf8"));
const bad = [];
for (const file of ["real-binary.test.ts", "real-lifecycle.test.ts"]) {
  const t = report.testResults.find((x) => x.name.replaceAll("\\", "/").endsWith(`/${file}`));
  const results = t?.assertionResults ?? [];
  const passed = results.filter((a) => a.status === "passed").length;
  const notPassed = results.length - passed;
  if (!t || passed === 0 || notPassed > 0) bad.push(`${file}: passed=${passed} notPassed=${notPassed}`);
}
if (bad.length > 0) {
  console.error(`real-runtime suites did not all execute: ${bad.join("; ")}`);
  process.exit(1);
}
console.log("real-runtime suites executed");
