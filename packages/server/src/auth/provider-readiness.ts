/**
 * pi readiness of stored api-key credentials: the server's own pi runtime
 * decides (`checkAuth` → the provider's `resolve`), never re-implemented here.
 *
 * Bounded: 2 s per check, at most 4 checks at once, results cached per
 * auth.json stamp (mtime + size) and dropped by every dashboard write. A check
 * that throws or times out, and a provider the runtime does not know, yield no
 * entry (→ no `piReady`). See change: add-provider-env-config (D5).
 */
import fs from "node:fs";
import type { AuthData } from "./provider-auth-storage.js";
import type { RuntimeCatalogueSource } from "./runtime-provider-catalogue.js";

const READINESS_TIMEOUT_MS = 2_000;
const READINESS_CONCURRENCY = 4;

interface ReadinessDeps {
  runtime: RuntimeCatalogueSource | undefined;
  /** auth.json path whose stamp keys the cache; absent → no cache. */
  authPath?: string;
  timeoutMs?: number;
}

let cache: { stamp: string; map: Map<string, boolean> } | null = null;

/** Drop cached results (called after every credential write). */
export function invalidateReadiness(): void {
  cache = null;
}

function stampOf(file: string | undefined): string | null {
  if (!file) return null;
  try {
    const st = fs.statSync(file);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return null;
  }
}

const TIMED_OUT = Symbol("timeout");

async function checkOne(runtime: RuntimeCatalogueSource, id: string, timeoutMs: number): Promise<boolean | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      runtime.checkAuth(id),
      new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), timeoutMs);
        timer.unref?.();
      }),
    ]);
    if (result === TIMED_OUT) return undefined;
    return !!result && result.type === "api_key";
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Readiness per auth.json key, for every stored api-key credential the runtime knows. */
export async function computeReadiness(authData: AuthData, deps: ReadinessDeps): Promise<Map<string, boolean>> {
  const { runtime } = deps;
  const out = new Map<string, boolean>();
  if (!runtime || typeof runtime.checkAuth !== "function" || typeof runtime.getProviders !== "function") return out;
  const stamp = stampOf(deps.authPath);
  if (stamp && cache?.stamp === stamp) return new Map(cache.map);

  let known: Set<string>;
  try {
    known = new Set(runtime.getProviders().map((p) => p.id));
  } catch {
    return out;
  }
  const ids = Object.entries(authData)
    .filter(([id, cred]) => cred?.type === "api_key" && known.has(id))
    .map(([id]) => id);
  const timeoutMs = deps.timeoutMs ?? READINESS_TIMEOUT_MS;
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      const ready = await checkOne(runtime, id, timeoutMs);
      if (ready !== undefined) out.set(id, ready);
    }
  };
  await Promise.all(Array.from({ length: Math.min(READINESS_CONCURRENCY, ids.length) }, worker));
  if (stamp) cache = { stamp, map: new Map(out) };
  return out;
}
