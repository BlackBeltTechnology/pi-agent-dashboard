/**
 * Shared fixtures of `provider-auth-lock-contention.test.ts` / `provider-auth-lock-coordination.test.ts` and their
 * `.budget.test.ts` siblings: the per-file HOME's `auth.json` paths and a fresh `provider-auth-storage` module instance (the module
 * captures `AUTH_PATH` at import time).
 *
 * `piHolder` simulates pi 0.86.1's async refresh lock with its LITERAL options (it deliberately does NOT import
 * `LOCK_OPTIONS`: importing the value under test would move holder and writer together).
 *
 * See change: migrate-budget-assertions (B-srv-105, B-srv-109; design D3).
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { vi } from "vitest";

const _require = createRequire(import.meta.url);
const lockfile = _require("proper-lockfile") as typeof import("proper-lockfile");

export const AUTH_DIR = path.join(os.homedir(), ".pi", "agent");
export const AUTH_PATH = path.join(AUTH_DIR, "auth.json");
export const LOCK_PATH = `${AUTH_PATH}.lock`;

/** A fresh module instance, so a rewritten $HOME is picked up. */
export async function storage() {
  vi.resetModules();
  return await import("../../auth/provider-auth-storage.js");
}

/** pi 0.86.1 `auth-storage.js` `withLockAsync` options — literal on purpose. */
export const PI_LOCK_OPTIONS = { stale: 30_000, realpath: false } as const;

export const sha = (p: string) => createHash("sha256").update(fs.readFileSync(p)).digest("hex");

/** A pi-like live holder. Its compromise handler is inert: the test ages its
 *  mtime on purpose and releases long before its 15 s update timer fires. */
export async function piHolder(): Promise<() => Promise<void>> {
  const release = await lockfile.lock(AUTH_PATH, { ...PI_LOCK_OPTIONS, onCompromised: () => {} });
  let done = false;
  return async () => {
    if (done) return;
    done = true;
    try { await release(); } catch { /* already released */ }
  };
}
