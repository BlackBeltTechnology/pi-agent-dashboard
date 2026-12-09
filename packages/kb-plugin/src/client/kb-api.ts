/**
 * Thin REST client for the folder-scoped KB endpoints. The base64url folder
 * codec is the runtime `./sdk` one (no local copy).
 *
 * Same-origin relative `/api/kb/...` URLs. The kb routes return plain JSON
 * objects (`{ files, chunks, ... }` or `{ error }`) — not the `{ success,
 * data }` envelope — so responses are read directly. A content-type guard
 * mirrors the client's `fetch-json` protection so a proxy/SPA HTML body
 * surfaces as a typed error, never a JSON parse crash.
 *
 * See change: add-kb-folder-slot.
 */
import { folderSettingsHref } from "@blackbelt-technology/dashboard-plugin-runtime/sdk";
import type {
  KbConfigPatch,
  KbConfigPutResponse,
  KbConfigResponse,
  KbReindexResult,
  KbReindexRunning,
  KbResolveStarted,
  KbSearchDocType,
  KbSearchResponse,
  KbSourcesResponse,
  KbStaleSummary,
  KbStats,
  KbTrustGrantResponse,
} from "../shared/kb-plugin-types.js";

/** The folder's Knowledge base page in Folder settings (`folder-settings-page` claim `kb`). */
export function kbSettingsUrl(cwd: string): string {
  return folderSettingsHref(cwd, "kb");
}

// ── Typed refusals ────────────────────────────────────────────────
// Discriminated on the server's body literal, never on the status alone: other
// 403s (network / host / identity gates) and other 409s stay plain `Error`s.
// `message` stays `json.error`, so consumers that only render `message` are
// byte-identical. Consumers branch on `code` (robust to duplicated module
// copies in bundled builds), not `instanceof`.
// See change: kb-denied-folder-pin-state (design D1, D11).

/** `403 { error: "cwd not allowed" }` — the folder is not admitted; pinning is the remedy. */
class KbCwdDeniedError extends Error {
  readonly reason?: string;
  readonly hint?: string;
  readonly code = "cwd_not_allowed" as const;
  constructor(
    message: string,
    reason?: string,
    hint?: string,
  ) {
    super(message);
    this.reason = reason;
    this.hint = hint;
    this.name = "KbCwdDeniedError";
  }
}

/**
 * `503 { error: "cwd-admission-unavailable" }` — the server could not DECIDE
 * cwd admission right now (a git probe did not complete). Transient: never the
 * `denied` state, and idempotent GETs retry it with backoff. Discriminate by
 * `code`, not `instanceof`. See change: harden-plugin-cwd-admission.
 */
const KB_ADMISSION_UNAVAILABLE_ERROR = "cwd-admission-unavailable";
class KbAdmissionUnavailableError extends Error {
  readonly retryAfterMs?: number;
  readonly code = "admission_unavailable" as const;
  constructor(
    message: string,
    retryAfterMs?: number,
  ) {
    super(message);
    this.retryAfterMs = retryAfterMs;
    this.name = "KbAdmissionUnavailableError";
  }
}

/**
 * `409 { running: { sessionId? } }` from `POST /api/kb/resolve-stale` — a resolver already runs for the folder.
 * Discriminate by `code`. See change: redesign-kb-folder-page-and-stale-resolver.
 */
class KbResolverRunningError extends Error {
  readonly sessionId?: string;
  readonly code = "resolver_running" as const;
  constructor(
    message: string,
    sessionId?: string,
  ) {
    super(message);
    this.sessionId = sessionId;
    this.name = "KbResolverRunningError";
  }
}

type KbPreconditionCode = "folder_missing" | "no_sources";

/** `409 { error: "folder missing" | "no sources configured" }` — a write refused by its preflight. */
class KbPreconditionError extends Error {
  readonly code: KbPreconditionCode;

  constructor(
    message: string,
    code: KbPreconditionCode,
  ) {
    super(message);
    this.code = code;
    this.name = "KbPreconditionError";
  }
}

const PRECONDITION_CODES = new Map<string, KbPreconditionCode>([
  ["folder missing", "folder_missing"],
  ["no sources configured", "no_sources"],
]);

// ── REST ──────────────────────────────────────────────────────────
/** Throw the typed error for a non-OK JSON response (cwd refusal, admission 503, precondition, or generic). */
function throwForFailure(
  status: number,
  json: { error?: string; reason?: string; hint?: string; retryAfterMs?: number; running?: { sessionId?: string } },
): never {
  const err = json?.error;
  if (status === 409 && json?.running && typeof json.running === "object") {
    throw new KbResolverRunningError(err ?? "resolver already running", json.running.sessionId);
  }
  if (status === 503 && err === KB_ADMISSION_UNAVAILABLE_ERROR) {
    const retryAfterMs = typeof json.retryAfterMs === "number" && json.retryAfterMs > 0 ? json.retryAfterMs : undefined;
    throw new KbAdmissionUnavailableError(err, retryAfterMs);
  }
  if (status === 403 && err === "cwd not allowed") throw new KbCwdDeniedError(err, json.reason, json.hint);
  const precondition = status === 409 && err ? PRECONDITION_CODES.get(err) : undefined;
  if (err && precondition) throw new KbPreconditionError(err, precondition);
  throw new Error(err ?? `HTTP ${status}`);
}

async function parseJson<T>(res: Response): Promise<T> {
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) {
    throw new Error(`HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ""}`);
  }
  const json = (await res.json()) as T & {
    error?: string;
    reason?: string;
    hint?: string;
    retryAfterMs?: number;
    running?: { sessionId?: string };
  };
  if (!res.ok) throwForFailure(res.status, json);
  return json;
}

export async function fetchKbStats(cwd: string, signal?: AbortSignal): Promise<KbStats> {
  const res = await fetch(`/api/kb/stats?cwd=${encodeURIComponent(cwd)}`, { signal });
  return parseJson<KbStats>(res);
}

export async function reindexKb(cwd: string): Promise<KbReindexResult | KbReindexRunning> {
  const res = await fetch(`/api/kb/reindex?cwd=${encodeURIComponent(cwd)}`, { method: "POST" });
  return parseJson<KbReindexResult | KbReindexRunning>(res);
}

export async function fetchKbConfig(cwd: string, signal?: AbortSignal): Promise<KbConfigResponse> {
  const res = await fetch(`/api/kb/config?cwd=${encodeURIComponent(cwd)}`, { signal });
  return parseJson<KbConfigResponse>(res);
}

export async function saveKbConfig(cwd: string, patch: KbConfigPatch): Promise<KbConfigPutResponse> {
  const res = await fetch(`/api/kb/config?cwd=${encodeURIComponent(cwd)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  return parseJson<KbConfigPutResponse>(res);
}

/** Per-source status (file count, trust, outside, last outcome). */
export async function fetchKbSources(cwd: string, signal?: AbortSignal): Promise<KbSourcesResponse> {
  const res = await fetch(`/api/kb/sources?cwd=${encodeURIComponent(cwd)}`, { signal });
  return parseJson<KbSourcesResponse>(res);
}

/** Grant trust to ONE saved remote source (by exact `ref`). Rejects with the server's `error`. */
export async function grantSourceTrust(cwd: string, ref: string): Promise<KbTrustGrantResponse> {
  const res = await fetch(`/api/kb/source-trust?cwd=${encodeURIComponent(cwd)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref }),
  });
  return parseJson<KbTrustGrantResponse>(res);
}

/** Read-only test search over the folder's SAVED index. No `verdicts` param by design. */
export async function searchKb(
  cwd: string,
  q: string,
  opts: { limit?: number; docType?: KbSearchDocType } = {},
  signal?: AbortSignal,
): Promise<KbSearchResponse> {
  const params = new URLSearchParams({ cwd, q });
  if (opts.limit !== undefined) params.set("limit", String(opts.limit));
  if (opts.docType) params.set("docType", opts.docType);
  const res = await fetch(`/api/kb/search?${params.toString()}`, { signal });
  return parseJson<KbSearchResponse>(res);
}

/** Counts + readiness for the resolve confirm. Rejects with the server's `error` (e.g. `504` budget exceeded). */
export async function fetchStaleSummary(cwd: string, signal?: AbortSignal): Promise<KbStaleSummary> {
  const res = await fetch(`/api/kb/stale-summary?cwd=${encodeURIComponent(cwd)}`, { signal });
  return parseJson<KbStaleSummary>(res);
}

/** Start the stale-row resolver session. Rejects with a `code:"resolver_running"` error (`sessionId?`) on `409`. */
export async function startResolveStale(cwd: string): Promise<KbResolveStarted> {
  const res = await fetch(`/api/kb/resolve-stale?cwd=${encodeURIComponent(cwd)}`, { method: "POST" });
  return parseJson<KbResolveStarted>(res);
}
