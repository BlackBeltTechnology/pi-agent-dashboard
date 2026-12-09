/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `acknowledgeRows` against a live, heartbeating staleness-lock holder returns within 5 s (test-plan #X8). The blocking
 * `staleness-lock-wait.test.ts` keeps the functional outcome (waited >= 1.9 s, `skipped ack` logged, nothing written).
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
/** @structural-pin detector false positive: the `helpers/staleness-holder.ts` literal is a child-process helper this test spawns by path; it never reads or asserts on source text. */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acknowledgeRows } from "../reindex.js";

const HOLDER = fileURLToPath(new URL("./helpers/staleness-holder.ts", import.meta.url));

let dir: string;
let holder: ChildProcess;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "kb-lock-wait-budget-"));
  const sidecar = join(dir, ".pi", "dashboard", "kb", "dox-staleness.json");
  mkdirSync(join(dir, ".pi", "dashboard", "kb"), { recursive: true });
  writeFileSync(join(dir, "a.ts"), "export const a = 1;\n");
  writeFileSync(join(dir, "AGENTS.md"), "# DOX\n\n| File | Purpose |\n|---|---|\n| `a.ts` | A. |\n");
  holder = spawn(process.execPath, ["--import", "tsx", HOLDER, sidecar, "100"], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise<void>((resolve, reject) => {
    holder.stdout?.once("data", () => resolve());
    holder.once("exit", () => reject(new Error("holder exited before taking the lock")));
  });
});
afterEach(() => {
  holder.kill("SIGKILL");
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe("staleness lock wait budget", () => {
  it("X8: acknowledgeRows against a live lock holder returns within 5 s", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const t0 = Date.now();
    expect(() => acknowledgeRows(dir, join(dir, "AGENTS.md"))).not.toThrow();
    expect(Date.now() - t0).toBeLessThan(5000);
  }, 15_000);
});
