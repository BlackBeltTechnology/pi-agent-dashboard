// @ts-check
// The bounded, informational store behind `POST <base>__mock/client-error`: a ring of 20 redacted, `client-reported` page errors,
// rate-limited 1/s per peer key plus 5/s site-wide, message cut to 500 chars, body ≤ 2 KB (checked by the route). It changes no site
// state: the verdict reads it, nothing restarts because of it. A `mounted` beacon clears the ring (a healed transient error must not
// keep the verdict `degraded`). See change: harden-mock-site-lifecycle (design D7, D12).

export const CLIENT_ERROR_MAX_BYTES = 2048;
const MAX_MESSAGE = 500;
const RING_SIZE = 20;
const PEER_MIN_GAP_MS = 1000;
const SITE_MAX_PER_SEC = 5;
const PEER_KEYS_MAX = 1000;

/**
 * Strip absolute filesystem paths and `/@fs/…` URLs from page-reported text before it is stored or shown.
 * @param {string} text
 */
export function redactPaths(text) {
  return text
    .replace(/\S*\/@fs\/\S*/g, "<path>")
    .replace(/file:\/\/\S*/g, "<path>")
    .replace(/[A-Za-z]:[\\/][^\s"')]*/g, "<path>") // C:\x\y and C:/x/y
    .replace(/(?<![\p{L}\p{N}_:/.])\/(?:[^\s/"')]+\/)+[^\s/"')]*/gu, "<path>"); // any directory name, not only ASCII
}

/** @typedef {{ at: number, kind: string, message: string, status?: number, retry: boolean, source: "client-reported" }} ClientError */

export function createClientErrors() {
  /** @type {ClientError[]} */
  const ring = [];
  /** @type {Map<string, number>} */
  const peerLast = new Map();
  /** @type {number[]} */
  let siteRecent = [];

  /** True when this peer / the site as a whole may still be accepted at `now`; records the acceptance. @param {string} key @param {number} now @param {boolean} isMount */
  function admit(key, now, isMount) {
    if (isMount) return true; // the mount beacon is sent once and must always clear the ring: it bypasses the limits
    siteRecent = siteRecent.filter((t) => now - t < 1000);
    const last = peerLast.get(key);
    if ((last !== undefined && now - last < PEER_MIN_GAP_MS) || siteRecent.length >= SITE_MAX_PER_SEC) return false;
    if (peerLast.size > PEER_KEYS_MAX) peerLast.clear();
    peerLast.set(key, now);
    siteRecent.push(now);
    return true;
  }

  /** @param {unknown} body @param {number} now */
  function record(body, now) {
    const b = /** @type {any} */ (body);
    const kind = typeof b?.kind === "string" ? b.kind.replace(/[^\w-]/g, "").slice(0, 32) : "";
    if (kind === "mounted") { ring.length = 0; return; }
    if (!kind) return;
    const message = redactPaths(typeof b.message === "string" ? b.message : "").slice(0, MAX_MESSAGE);
    ring.push({ at: now, kind, message, ...(Number.isInteger(b.status) ? { status: b.status } : {}), retry: b.retry === true, source: "client-reported" });
    if (ring.length > RING_SIZE) ring.shift();
  }

  /**
   * Offer one report. Rate-limited reports are dropped silently (the route still answers 204); a malformed body is dropped too.
   * @param {string} key peer key @param {Buffer | string} raw body @param {number} [now]
   */
  function submit(key, raw, now = Date.now()) {
    try {
      const body = JSON.parse(String(raw));
      if (admit(key, now, body?.kind === "mounted")) record(body, now);
    } catch { /* informational endpoint: a malformed body is dropped */ }
  }

  return { ring, submit };
}
