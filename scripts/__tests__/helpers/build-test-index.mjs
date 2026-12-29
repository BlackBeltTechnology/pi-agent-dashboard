/**
 * Builds the affected-test index (of the REAL tree by default) in a child process and returns it with the
 * build's own wall time. Shared by `select-affected-tests-graph.test.mjs` (blocking; ignores
 * `wallMs`) and `select-affected-tests-graph.budget.test.mjs` (P1 bound).
 *
 * See change: migrate-budget-assertions (B-scripts-13).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");

/** Runs `buildTestIndex` over `root` in a child node process (never inside the vitest worker). */
export function buildIndex(root = repoRoot) {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sel-graph-")), "index.json");
  const script = `
    import { buildTestIndex } from ${JSON.stringify(path.join(repoRoot, "scripts/test-selection/graph.mjs"))};
    import fs from "node:fs";
    const idx = await buildTestIndex({ root: ${JSON.stringify(root)} });
    fs.writeFileSync(${JSON.stringify(out)}, JSON.stringify(idx));
    process.exit(0);
  `;
  const t0 = Date.now();
  // Only a hang guard: about 60 s on a CI runner, 230-300 s in the stress job (which stops at 10 minutes). The time budget is its own test.
  execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: repoRoot, stdio: ["ignore", "pipe", "pipe"], timeout: 540_000 });
  const wallMs = Date.now() - t0;
  const index = JSON.parse(fs.readFileSync(out, "utf8"));
  fs.rmSync(path.dirname(out), { recursive: true, force: true });
  return { index, wallMs };
}
