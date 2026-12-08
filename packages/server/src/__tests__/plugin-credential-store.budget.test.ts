/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). P1: 20 concurrent updates all land within the lock budget (< 2 s) and P4: p95 of decode+parse per get on a
 * 2 MiB envelope is under 50 ms (spec credential-at-rest-encryption). The blocking `plugin-credential-store.test.ts`
 * keeps the P1 outcome (`{ n: 20 }`; 20 contenders is a retry-exhaustion check no other case makes).
 * Runs under the fresh tmp $HOME per test file; the store uses a test codec, no real keychain.
 * Split from `plugin-credential-store.test.ts`. See change: expose-plugin-credential-and-oauth-seams, encrypt-credentials-at-rest, migrate-budget-assertions.
 */

import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeEnvelope } from "../auth/credential-envelope.js";
import { _resetCredentialKeyForTests } from "../auth/credential-key.js";
import { _resetQuarantineDedupForTests } from "../auth/locked-json-file.js";
import { MAX_RECORD_BYTES } from "../auth/plugin-credential-store.js";
import { KEY_1 } from "./helpers/credential-key-kit.js";
import { createPluginCredentialStore, DIR, FILE, recordOfBytes } from "./helpers/plugin-credential-store-kit.js";

beforeEach(() => {
  fs.mkdirSync(DIR, { recursive: true });
  for (const f of fs.readdirSync(DIR)) fs.rmSync(path.join(DIR, f), { recursive: true, force: true });
  _resetQuarantineDedupForTests();
  _resetCredentialKeyForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("plugin credential store — concurrency (P1)", () => {
  it("P1: 20 concurrent updates all land within the lock budget", async () => {
    const s = createPluginCredentialStore("p", FILE);
    const started = Date.now();
    await Promise.all(
      Array.from({ length: 20 }, () =>
        s.update("counter", (prev) => ({ n: ((prev?.n as number | undefined) ?? 0) + 1 })),
      ),
    );
    expect(await s.get("counter")).toEqual({ n: 20 });
    expect(Date.now() - started).toBeLessThan(2_000);
  }, 10_000);
});

describe("plugin credential store — decrypt-on-read cost (P4)", () => {
  it("P4: p95 of decode+parse per get on a 2 MiB envelope is under 50 ms", async () => {
    const s = createPluginCredentialStore("big");
    const bulk: Record<string, Record<string, unknown>> = {};
    for (let i = 0; i < 31; i++) bulk[`b${i}`] = recordOfBytes(MAX_RECORD_BYTES);
    const used = Buffer.byteLength(JSON.stringify(bulk));
    bulk.fill = recordOfBytes(2 * 1024 * 1024 - 1024 - used - 10);
    fs.writeFileSync(FILE, encodeEnvelope({ big: bulk }, KEY_1, "plugin-credentials"), { mode: 0o600 });
    const times: number[] = [];
    for (let i = 0; i < 200; i++) {
      const t0 = performance.now();
      await s.get("b0");
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length * 0.95)]).toBeLessThan(50);
  }, 30_000);
});
