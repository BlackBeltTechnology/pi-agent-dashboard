/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P1 — digest budget: 200 files / 2 MiB, manifest + HMAC p95 < 200 ms (pi-trust-mirror spec: "digest p95
 * below 200 ms on each side"). Moved whole from `pi-trust-resource-digest.test.ts`.
 *
 * See change: migrate-budget-assertions (B-shared-14).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { trustResourceDigest, trustResourceManifest } from "../pi-trust-resource-digest.js";
import { makeDigestRoot, write } from "./helpers/pi-trust-digest-fixture.js";

let root: string;
let home: string;

beforeEach(() => {
  ({ root, home } = makeDigestRoot());
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("#P1 digest budget", () => {
  it("200 files / 2 MiB: manifest + HMAC p95 < 200 ms over 50 runs", async () => {
    const cwd = path.join(root, "perf");
    write(path.join(cwd, ".pi", "settings.json"), "{}");
    const chunk = "x".repeat(10 * 1024);
    for (let i = 0; i < 199; i += 1) write(path.join(cwd, ".pi", "extensions", `f${i}.ts`), chunk);
    const times: number[] = [];
    for (let i = 0; i < 50; i += 1) {
      const t0 = performance.now();
      const m = await trustResourceManifest(cwd, { home });
      trustResourceDigest("s", cwd, m as string);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length * 0.95)]).toBeLessThan(200);
  });
});
