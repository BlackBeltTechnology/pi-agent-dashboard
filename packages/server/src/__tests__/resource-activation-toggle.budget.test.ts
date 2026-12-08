/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). [P1] p95 toggle latency under 1 s over 50 toggles. `expectOk` per toggle is the behaviour every case of the
 * blocking `resource-activation-toggle.test.ts` asserts.
 * Split from `resource-activation-toggle.test.ts`. See change: folder-resource-activation-toggle, migrate-budget-assertions.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AGENT_DIR, getPiCore } from "../pi/pi-resource-activation.js";
import { expectOk, makeToggle, writeDirSkill } from "./helpers/resource-toggle-kit.js";

let tmpDir: string;
const HOME = os.homedir();
const agentDir = AGENT_DIR;
const toggle = makeToggle(() => tmpDir);

beforeEach(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-toggle-cwd-"));
  fs.rmSync(agentDir, { recursive: true, force: true });
  fs.mkdirSync(agentDir, { recursive: true });
  fs.rmSync(path.join(HOME, ".agents"), { recursive: true, force: true });
  fs.rmSync(path.join(HOME, ".pi", "dashboard", "resource-entry-ownership.json"), { force: true });
  const { ProjectTrustStore } = await getPiCore();
  new ProjectTrustStore(agentDir).set(tmpDir, true);
});

afterEach(() => {
  process.env.HOME = HOME;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("performance", () => {
  it("keeps p95 toggle latency under 1s [P1]", async () => {
    for (let i = 0; i < 40; i++) writeDirSkill(agentDir, `bulk-${i}`);
    const skill = writeDirSkill(agentDir, "target");
    const timings: number[] = [];
    for (let i = 0; i < 50; i++) {
      const t0 = Date.now();
      expectOk(await toggle({ filePath: skill, enabled: i % 2 === 0 ? false : true }));
      timings.push(Date.now() - t0);
    }
    timings.sort((a, b) => a - b);
    expect(timings[Math.floor(timings.length * 0.95)]).toBeLessThan(1000);
  }, 120_000);
});
