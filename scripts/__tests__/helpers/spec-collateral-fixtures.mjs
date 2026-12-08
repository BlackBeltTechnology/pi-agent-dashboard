/**
 * Fixtures for the `spec-collateral.mjs` wrapper CLI budget test (`spec-collateral.budget.test.mjs`;
 * the blocking cases moved to packages/openspec-pipeline/src/__tests__/spec-collateral.test.ts): the
 * spec-text builder, the CLI runner and a temp-dir fixture store (`setup`/`teardown` are for beforeAll/afterAll).
 *
 * See change: migrate-budget-assertions (B-scripts-14).
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const SCRIPT = join(import.meta.dirname, "..", "..", "spec-collateral.mjs");

export const spec = (...reqs) =>
  `# Spec\n\n## Purpose\n\nx\n\n## Requirements\n\n${reqs
    .map(([name, body]) => `### Requirement: ${name}\n\n${body}\n\n#### Scenario: s\n- **WHEN** a\n- **THEN** b\n`)
    .join("\n")}`;

export const run = (cwd, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: "utf8" });

/** A temp-dir store of fixture repos. `fixture(name, {specs, change})` writes one and returns its dir. */
export function createFixtureStore() {
  let root;
  return {
    setup() {
      root = mkdtempSync(join(tmpdir(), "spec-collateral-"));
    },
    teardown() {
      rmSync(root, { recursive: true, force: true });
    },
    /** `specs` = { cap: specText }, `change` = { file: text } (paths relative to the change dir). */
    fixture(name, { specs, change }) {
      const dir = join(root, name);
      for (const [cap, text] of Object.entries(specs)) {
        mkdirSync(join(dir, "openspec", "specs", cap), { recursive: true });
        writeFileSync(join(dir, "openspec", "specs", cap, "spec.md"), text);
      }
      for (const [file, text] of Object.entries(change)) {
        const p = join(dir, "openspec", "changes", "the-change", file);
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, text);
      }
      return dir;
    },
  };
}
