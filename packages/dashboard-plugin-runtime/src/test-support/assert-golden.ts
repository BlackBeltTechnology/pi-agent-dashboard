/**
 * The ONE guarded golden comparator (change: extract-roles-from-core, design
 * "Testing strategy" 2). Goldens are JSON files keyed by case id under
 * `./goldens/<surface>.json`, where `<surface>` is the case id up to its first
 * `/`. Comparison is strict deep-equal of the JSON form of `actual` — no
 * partial matchers. `UPDATE_GOLDENS=1` records `actual` instead of comparing.
 *
 * GUARDED: `scripts/check-golden-immutability.mjs` fails any commit that edits
 * this file, or that changes a recorded value whose case id is not listed in
 * `packages/roles-plugin/src/__tests__/fixtures/alias-parity.divergences.json`.
 */
import { deepStrictEqual } from "node:assert";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const GOLDEN_DIR = join(dirname(fileURLToPath(import.meta.url)), "goldens");

/** `<surface>` of a case id: the text before its first `/`. */
function surfaceOf(caseId: string): string {
  const slash = caseId.indexOf("/");
  if (slash <= 0) throw new Error(`golden case id "${caseId}" has no "<surface>/" prefix`);
  return caseId.slice(0, slash);
}

function readGoldens(file: string): Record<string, unknown> {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>) : {};
}

function writeGoldens(file: string, goldens: Record<string, unknown>): void {
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(goldens).sort()) sorted[k] = goldens[k];
  writeFileSync(file, `${JSON.stringify(sorted, null, 2)}\n`);
}

export function assertGolden(caseId: string, actual: unknown): void {
  const file = join(GOLDEN_DIR, `${surfaceOf(caseId)}.json`);
  const value: unknown = actual === undefined ? null : JSON.parse(JSON.stringify(actual));
  const goldens = readGoldens(file);
  if (process.env.UPDATE_GOLDENS === "1") {
    goldens[caseId] = value;
    writeGoldens(file, goldens);
    return;
  }
  if (!Object.hasOwn(goldens, caseId)) {
    throw new Error(`no golden recorded for "${caseId}" in ${file} (record with UPDATE_GOLDENS=1)`);
  }
  deepStrictEqual(value, goldens[caseId], `golden mismatch for "${caseId}"`);
}
