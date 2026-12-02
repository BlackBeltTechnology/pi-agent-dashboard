/**
 * Background check of a Google Vertex AI API key after a save: one countTokens
 * request (generates nothing) under the effective `baseUrl` (empty = the global
 * endpoint; a non-Vertex host is never contacted → `not_checked`), 10 s timeout, no
 * redirects. 401/403/404/timeout/network error → failed; anything else → ok (Google
 * accepted the key). Never blocks the save, never undoes it.
 *
 * Results live in memory only (lost on restart), keyed by auth.json key with a
 * write sequence number: a later save or a removal drops the entry, and an
 * older result never overwrites a newer one. The key is sent in the query only
 * and never logged or stored in the result.
 * See change: add-provider-env-config (D8).
 */
import type { ProviderKeyCheck } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";

const KEY_CHECK_TIMEOUT_MS = 10_000;
const VERTEX_HOST = "https://aiplatform.googleapis.com";

interface Entry {
  seq: number;
  result: ProviderKeyCheck;
}

const checks = new Map<string, Entry>();
let seqCounter = 0;

export interface KeyCheckDeps {
  /** Effective provider `baseUrl` (models.json block). Empty/absent = the global host. */
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Outcome log (provider, state, status) — never the key. */
  log?: (line: { provider: string; state: ProviderKeyCheck["state"]; status?: number }) => void;
}

/** Current results, keyed by auth.json key. */
export function keyCheckSnapshot(): Map<string, ProviderKeyCheck> {
  return new Map([...checks].map(([id, e]) => [id, e.result]));
}

/** Drop the result for a provider (key changed without a check, or credential removed). */
export function clearKeyCheck(provider: string): void {
  seqCounter++;
  checks.delete(provider);
}

/** Test seam. */
export function _resetKeyChecksForTests(): void {
  checks.clear();
}

/** True for `aiplatform.googleapis.com` and `<region>-aiplatform.googleapis.com` over https. */
function isVertexBaseUrl(baseUrl: string): boolean {
  try {
    const u = new URL(baseUrl);
    return u.protocol === "https:" && /^([a-z0-9]+(-[a-z0-9]+)*-)?aiplatform\.googleapis\.com$/.test(u.hostname.toLowerCase()) && !u.username && !u.password;
  } catch {
    return false;
  }
}

function googleMessage(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown } } | Array<{ error?: { message?: unknown } }>;
    const err = Array.isArray(parsed) ? parsed[0]?.error : parsed?.error;
    return typeof err?.message === "string" ? err.message.slice(0, 500) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Mark `provider` pending and start the check. Returns the check's promise
 * (tests await it; the route does not).
 */
export function startVertexKeyCheck(provider: string, key: string, model: string, deps: KeyCheckDeps = {}): Promise<void> {
  const seq = ++seqCounter;
  checks.set(provider, { seq, result: { state: "pending" } });
  const doFetch = deps.fetch ?? fetch;
  const timeoutMs = deps.timeoutMs ?? KEY_CHECK_TIMEOUT_MS;
  const settle = (result: ProviderKeyCheck) => {
    const current = checks.get(provider);
    if (!current || current.seq !== seq) return; // superseded or removed
    checks.set(provider, { seq, result });
    deps.log?.({ provider, state: result.state, ...(result.status !== undefined ? { status: result.status } : {}) });
  };
  const baseUrl = deps.baseUrl?.trim() ? deps.baseUrl.trim().replace(/\/+$/, "") : "";
  // The key goes only to a Vertex host: any other `baseUrl` is never contacted.
  if (baseUrl && !isVertexBaseUrl(baseUrl)) {
    settle({ state: "not_checked" });
    return Promise.resolve();
  }
  const url = `${baseUrl || `${VERTEX_HOST}/v1`}/publishers/google/models/${encodeURIComponent(model)}:countTokens?key=${encodeURIComponent(key)}`;
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Raced, not only aborted: a fetch that ignores its signal still settles.
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new Error("timeout"));
    }, timeoutMs);
    timer.unref?.();
  });
  return (async () => {
    try {
      const res = await Promise.race([
        doFetch(url, {
          method: "POST",
          redirect: "manual",
          signal: controller.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "ping" }] }] }),
        }),
        timeout,
      ]);
      if (res.status === 401 || res.status === 403) {
        const text = await res.text().catch(() => "");
        settle({ state: "failed", status: res.status, message: googleMessage(text) ?? `HTTP ${res.status}` });
      } else if (res.status === 404) {
        // The original 404 (project-less route) used to pass: surface Google's message.
        const text = await res.text().catch(() => "");
        const google = googleMessage(text);
        settle({ state: "failed", status: 404, message: `Model or region not available${google ? `: ${google}` : ""}` });
      } else {
        await res.body?.cancel().catch(() => {});
        settle({ state: "ok" });
      }
    } catch {
      settle(
        timedOut
          ? { state: "failed", message: `Google did not answer within ${Math.round(timeoutMs / 1000)} s` }
          : { state: "failed", message: "Could not reach Google" },
      );
    } finally {
      if (timer) clearTimeout(timer);
    }
  })();
}
