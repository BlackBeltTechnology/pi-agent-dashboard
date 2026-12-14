/**
 * Thin REST client for the codegraph endpoints. TWO scopes (design D8/D9): the GLOBAL binary calls take no cwd;
 * the FOLDER calls carry `?cwd=`. The base64url folder codec for the dialog route is the runtime `./sdk` one.
 *
 * Same-origin relative `/api/codegraph/...` URLs; responses are plain JSON objects (or `{ error }`), not the
 * `{ success, data }` envelope. A content-type guard turns a proxy/SPA HTML body into a typed error.
 *
 * See change: add-codegraph-code-plane (task 5.3).
 */
import { folderRouteHref } from "@blackbelt-technology/dashboard-plugin-runtime/sdk";
import type {
  CodegraphBinaryState,
  CodegraphConfigLists,
  CodegraphConfigResponse,
  CodegraphConfigSaveRequest,
  CodegraphConfigSaveResponse,
  CodegraphInstallResponse,
  CodegraphJobAck,
  CodegraphJobKind,
  CodegraphPresetResponse,
  CodegraphScanResponse,
  CodegraphStatus,
} from "../shared/codegraph-plugin-types.js";

/** Where the GLOBAL binary section lives (the plugin's own settings page). */
export const CODEGRAPH_SETTINGS_PATH = "/settings/plugins/codegraph";

export function codegraphFolderUrl(cwd: string): string {
  return folderRouteHref(cwd, "/codegraph");
}

/** The folder page with the config wizard open (the "set up" hint opens this). See change: codegraph-project-config-wizard. */
export function codegraphSetupUrl(cwd: string): string {
  return `${codegraphFolderUrl(cwd)}?setup=1`;
}

/** A non-OK response, discriminated on the server's lowercase machine `code` (never on the status alone). */
export class CodegraphApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail?: string;
  readonly retryAfterMs?: number;
  constructor(status: number, code: string, detail?: string, retryAfterMs?: number) {
    super(code);
    this.name = "CodegraphApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.retryAfterMs = retryAfterMs;
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) throw new CodegraphApiError(res.status, `http-${res.status}`);
  const json = (await res.json()) as T & { error?: string; detail?: string; message?: string; retryAfterMs?: number };
  if (!res.ok) {
    // Config routes carry their text in `message` (e.g. `invalid` names the field), job/install routes in `detail`.
    throw new CodegraphApiError(res.status, json?.error ?? `http-${res.status}`, json?.detail ?? json?.message, typeof json?.retryAfterMs === "number" ? json.retryAfterMs : undefined);
  }
  return json;
}

// ── GLOBAL (cwd-less) ─────────────────────────────────────────────
/** Resolve the ladder. `refresh` forgets the server's cached result first (the Re-probe action). */
export async function fetchCodegraphBinary(opts: { refresh?: boolean; signal?: AbortSignal } = {}): Promise<CodegraphBinaryState> {
  const res = await fetch(`/api/codegraph/binary${opts.refresh ? "?refresh=1" : ""}`, { signal: opts.signal });
  return parseJson<CodegraphBinaryState>(res);
}

/** `npm install -g` via the server, then a re-probe. Rejects with a `CodegraphApiError` whose `code` is the typed failure. */
export async function installCodegraph(): Promise<CodegraphInstallResponse> {
  const res = await fetch("/api/codegraph/binary/install", { method: "POST" });
  return parseJson<CodegraphInstallResponse>(res);
}

// ── FOLDER (per-worktree) ─────────────────────────────────────────
export async function fetchCodegraphStatus(cwd: string, signal?: AbortSignal): Promise<CodegraphStatus> {
  const res = await fetch(`/api/codegraph/status?cwd=${encodeURIComponent(cwd)}`, { signal });
  return parseJson<CodegraphStatus>(res);
}

export async function startCodegraphJob(cwd: string, kind: CodegraphJobKind): Promise<CodegraphJobAck> {
  const res = await fetch(`/api/codegraph/${kind}?cwd=${encodeURIComponent(cwd)}`, { method: "POST" });
  return parseJson<CodegraphJobAck>(res);
}

// ── Project config (codegraph.json) — change: codegraph-project-config-wizard ─────────────────────
const cfgUrl = (cwd: string, path = ""): string => `/api/codegraph/config${path}?cwd=${encodeURIComponent(cwd)}`;
const JSON_HEADERS = { "content-type": "application/json" };

export async function fetchCodegraphConfig(cwd: string, signal?: AbortSignal): Promise<CodegraphConfigResponse> {
  return parseJson<CodegraphConfigResponse>(await fetch(cfgUrl(cwd), { signal }));
}

/** The stack preset resolved from marker files (the only preset the server resolves). */
export async function fetchCodegraphPreset(cwd: string, signal?: AbortSignal): Promise<CodegraphPresetResponse> {
  return parseJson<CodegraphPresetResponse>(await fetch(cfgUrl(cwd, "/preset"), { signal }));
}

/** Approximate per-folder counts for the given lists (never writes). */
export async function scanCodegraphConfig(cwd: string, lists: CodegraphConfigLists, signal?: AbortSignal): Promise<CodegraphScanResponse> {
  return parseJson<CodegraphScanResponse>(await fetch(cfgUrl(cwd, "/scan"), { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(lists), signal }));
}

/** Write `codegraph.json` ONLY — the index job is a separate `startCodegraphJob(cwd, "init")`. */
export async function saveCodegraphConfig(cwd: string, body: CodegraphConfigSaveRequest): Promise<CodegraphConfigSaveResponse> {
  return parseJson<CodegraphConfigSaveResponse>(await fetch(cfgUrl(cwd), { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(body) }));
}
