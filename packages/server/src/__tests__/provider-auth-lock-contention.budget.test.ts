/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). #E2 an uncontended `auth.json` write is not delayed (< 50 ms). The stored credential (`readAuthJson()`) is
 * asserted by the blocking `provider-auth-lock-contention.test.ts` (#E1, #E3, #E7). Runs in the fresh tmp $HOME
 * each test file gets (`setup-home-perfile.ts`); `originalHome` is copied (reassigned in `beforeEach`).
 * Split from `provider-auth-lock-contention.test.ts`. See change: fix-provider-auth-lock-contention, migrate-budget-assertions.
 */

import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AUTH_DIR, AUTH_PATH, LOCK_PATH, storage } from "./helpers/provider-auth-lock-kit.js";

let originalHome: string | undefined;

beforeEach(() => {
  originalHome = process.env.HOME;
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  try { fs.rmSync(AUTH_PATH, { force: true }); } catch { /* absent */ }
  try { fs.rmSync(LOCK_PATH, { recursive: true, force: true }); } catch { /* absent */ }
});

afterEach(() => {
  try { fs.chmodSync(AUTH_DIR, 0o700); } catch { /* absent */ }
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
});

describe("auth.json lock contention — bounded, non-blocking retry", () => {
  it("does not delay an uncontended write", async () => {
    const { writeCredential, readAuthJson } = await storage();
    const started = Date.now();
    await writeCredential("e2-provider", { type: "api_key", key: "sk-test-000000000" });
    const elapsed = Date.now() - started;

    expect(elapsed).toBeLessThan(50);
    expect(readAuthJson()["e2-provider"]).toEqual({ type: "api_key", key: "sk-test-000000000" });
  }, 10_000);
});
