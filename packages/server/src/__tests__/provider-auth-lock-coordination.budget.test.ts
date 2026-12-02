/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). E5 interactive removal still gives up after ~2 s: `ELOCKED` within `elapsed <= 2_500` (spec provider-auth-server:
 * "at most 2 seconds for interactive credential writes and removals"). The blocking
 * `provider-auth-lock-coordination.test.ts` keeps ELOCKED, the unchanged `auth.json` and the `>= 1_900` lower bound.
 * The holder (`piHolder`) is an in-process `proper-lockfile` stand-in, not a real process.
 * Split from `provider-auth-lock-coordination.test.ts`. See change: harden-auth-json-lock-coordination, migrate-budget-assertions.
 */

import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTH_DIR, AUTH_PATH, LOCK_PATH, piHolder, sha, storage } from "./helpers/provider-auth-lock-kit.js";

beforeEach(() => {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  fs.rmSync(AUTH_PATH, { force: true });
  fs.rmSync(LOCK_PATH, { recursive: true, force: true });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("auth.json lock staleness — aligned with pi's refresh lock", () => {
  it("E5: interactive removal still gives up after ~2 s", async () => {
    const { writeCredential, removeCredential } = await storage();
    await writeCredential("e5", { type: "api_key", key: "keep" });
    const before = sha(AUTH_PATH);

    const release = await piHolder();
    setTimeout(() => release().catch(() => { /* released by finally */ }), 5_000);
    try {
      const started = Date.now();
      await expect(removeCredential("e5")).rejects.toMatchObject({ code: "ELOCKED" });
      const elapsed = Date.now() - started;
      expect(elapsed).toBeGreaterThanOrEqual(1_900);
      expect(elapsed).toBeLessThanOrEqual(2_500);
      expect(sha(AUTH_PATH)).toBe(before);
    } finally {
      await release();
    }
  }, 10_000);
});
