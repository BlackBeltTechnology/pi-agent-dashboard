// kb-extension vs a live staleness-lock holder: waiters do not steal it; acknowledgeRows gives up after 2 s.
// See change: redesign-kb-folder-page-and-stale-resolver (test-plan #X8).
/** @structural-pin detector false positive: the `helpers/staleness-holder.ts` literal is a child-process helper this test spawns by path; it never reads or asserts on source text (it reads only the lock and staleness files it created). */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ackTargets, StalenessLockTimeoutError } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acknowledgeRows } from "../reindex.js";

const HOLDER = fileURLToPath(new URL("./helpers/staleness-holder.ts", import.meta.url));

let dir: string;
let sidecar: string;
let holder: ChildProcess;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "kb-lock-wait-"));
  sidecar = join(dir, ".pi", "dashboard", "kb", "dox-staleness.json");
  mkdirSync(join(dir, ".pi", "dashboard", "kb"), { recursive: true });
  writeFileSync(join(dir, "a.ts"), "export const a = 1;\n");
  writeFileSync(join(dir, "AGENTS.md"), "# DOX\n\n| File | Purpose |\n|---|---|\n| `a.ts` | A. |\n");
  // A live holder (another pid) that refreshes `at` every 100 ms for as long as the test runs.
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

describe("staleness lock held by a live, heartbeating process (X8)", () => {
  it("a second writer waits and does not break the lock, even past the stale age", () => {
    const heldBy = (JSON.parse(readFileSync(`${sidecar}.lock`, "utf8")) as { pid: number }).pid;
    // staleMs is scaled below the 1.5 s wait: only the holder's refreshed `at` keeps the lock alive.
    expect(() => ackTargets({ cwd: dir, targets: ["a.ts"], stalenessFile: sidecar, lock: { waitMs: 1500, staleMs: 400 } })).toThrow(StalenessLockTimeoutError);
    expect((JSON.parse(readFileSync(`${sidecar}.lock`, "utf8")) as { pid: number }).pid).toBe(heldBy);
    expect(existsSync(sidecar)).toBe(false);
  });

  it("acknowledgeRows gives up after about 2 s, logs `skipped ack`, and writes nothing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t0 = Date.now();
    expect(() => acknowledgeRows(dir, join(dir, "AGENTS.md"))).not.toThrow();
    const waited = Date.now() - t0;
    expect(waited).toBeGreaterThanOrEqual(1900);
    expect(waited).toBeLessThan(5000);
    expect(warn.mock.calls.map((c) => String(c[0])).join("\n")).toMatch(/skipped ack/);
    expect(existsSync(sidecar)).toBe(false);
    expect(existsSync(`${sidecar}.lock`)).toBe(true);
  }, 15_000);
});
