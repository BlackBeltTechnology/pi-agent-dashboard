/**
 * Shared fixture of the auth.json coordination suites: the pi-like lock holder, the pi-driven resolution
 * driver and the auth.json paths (per-file tmp $HOME). Used by `internal-auth-storage-coordination.test.ts`
 * and its budget sibling `internal-auth-storage-coordination.budget.test.ts`.
 *
 * See changes: harden-auth-json-lock-coordination, migrate-budget-assertions.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { type FakeRefresh, piModelsOver } from "../../../__tests__/helpers/pi-models-fixture.js";
import { unwrapRuntimeAuthError } from "../../internal-auth-storage.js";

const _require = createRequire(import.meta.url);
export const lockfile = _require("proper-lockfile") as typeof import("proper-lockfile");
export const PI_LOCK_OPTIONS = { stale: 30_000, realpath: false } as const;

export const AUTH_DIR = path.join(os.homedir(), ".pi", "agent");
export const AUTH_PATH = path.join(AUTH_DIR, "auth.json");
export const LOCK_PATH = `${AUTH_PATH}.lock`;
export const HOUR = 3_600_000;

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export type Cred = Record<string, unknown>;
export const oauth = (access: string, refresh: string, expiresIn: number, extra: Cred = {}) => ({
  type: "oauth" as const,
  access,
  refresh,
  expires: Date.now() + expiresIn,
  ...extra,
});

/** In-place write, as pi's `writeFileSync(authPath, …)` does. */
export function writeAuth(data: Record<string, unknown>): void {
  fs.writeFileSync(AUTH_PATH, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
}

export const OPENAI = { type: "api_key" as const, key: "sk-openai" };

/** pi-driven auth resolution for `anthropic`, with the facade's error unwrap. */
export function driver(refresh: FakeRefresh) {
  const fx = piModelsOver({ oauth: { anthropic: refresh } });
  const getAuth = async (signal?: AbortSignal): Promise<string | undefined> => {
    try {
      const result = await fx.models.getAuth("anthropic", signal ? { signal } : {});
      return result?.auth.apiKey;
    } catch (err) {
      throw unwrapRuntimeAuthError(err);
    }
  };
  return { ...fx, getAuth };
}

/** A refreshed credential as pi's `oauth.refresh` returns it. */
export const minted = (access = "dash-a") => ({ type: "oauth" as const, access, refresh: "r-dash", expires: Date.now() + HOUR });

/**
 * A pi-like live holder: resolves once the lock is HELD, then after `holdMs`
 * writes `data` in place and releases. `done` settles on release.
 */
export async function piRefreshHolder(holdMs: number, data?: Record<string, unknown>) {
  const release = await lockfile.lock(AUTH_PATH, { ...PI_LOCK_OPTIONS, onCompromised: () => {} });
  const done = (async () => {
    await sleep(holdMs);
    if (data) writeAuth(data);
    await release();
  })();
  return { done };
}

/** Empty the auth directory the way every case starts. */
export function resetAuthDir(): void {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  fs.rmSync(AUTH_PATH, { force: true });
  fs.rmSync(LOCK_PATH, { recursive: true, force: true });
  for (const f of fs.readdirSync(AUTH_DIR)) {
    if (f.startsWith("auth.json.corrupt-")) fs.rmSync(path.join(AUTH_DIR, f), { force: true });
  }
}
