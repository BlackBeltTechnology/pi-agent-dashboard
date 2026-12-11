/**
 * Client fetch helpers for the folder home marker.
 *
 * `fetchFolderHome` (`GET /api/folder-home?cwd=`) NEVER throws: a 404 (old server), a 5xx,
 * a non-JSON body or a network failure all resolve to `{ state: "none" }`, so the caller
 * fails open to the directory home. `fetchHomeFile` (`GET /api/home/:dirId/<path>`) uses the
 * app's own authenticated `fetch` (cookie or paired-device bearer), because the sandboxed
 * frame (origin `null`) carries no credentials.
 *
 * See change: add-welcome-tutorial (design D3).
 */
import type { FolderHomeData } from "@blackbelt-technology/pi-dashboard-shared/home-marker.js";
import { getApiBase } from "./api-context.js";
import { fetchJsonResponse } from "./fetch-json.js";

const NONE: FolderHomeData = { state: "none" };

export async function fetchFolderHome(cwd: string, signal?: AbortSignal): Promise<FolderHomeData> {
  try {
    const { res, json } = await fetchJsonResponse<{ success?: boolean; data?: FolderHomeData }>(
      `${getApiBase()}/api/folder-home?cwd=${encodeURIComponent(cwd)}`,
      signal ? { signal } : undefined,
    );
    if (!res.ok || json?.success !== true || !json.data) return NONE;
    const d = json.data;
    if (d.state === "ok" && typeof d.dirId === "string" && d.marker && typeof d.marker.entry === "string") return d;
    if (d.state === "invalid" && typeof d.reason === "string") return d;
    return NONE;
  } catch {
    return NONE;
  }
}

export type HomeFileResult =
  | { ok: true; buffer: ArrayBuffer; contentType: string }
  | { ok: false; error: "not-found" | "too-large" | "failed" };

/** URL of a file under a marker dir; each segment encoded separately. `relPath` must already be validated. */
export function homeFileUrl(dirId: string, relPath: string): string {
  const encoded = relPath.split("/").map(encodeURIComponent).join("/");
  return `${getApiBase()}/api/home/${encodeURIComponent(dirId)}/${encoded}`;
}

/** Fetch one marker-dir file as bytes. `maxBytes` bounds the body (Content-Length first, then the real size). */
export async function fetchHomeFile(dirId: string, relPath: string, maxBytes: number): Promise<HomeFileResult> {
  try {
    const res = await fetch(homeFileUrl(dirId, relPath));
    if (res.status === 404) return { ok: false, error: "not-found" };
    if (!res.ok) return { ok: false, error: "failed" };
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, error: "too-large" };
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > maxBytes) return { ok: false, error: "too-large" };
    return { ok: true, buffer, contentType: res.headers.get("content-type") ?? "application/octet-stream" };
  } catch {
    return { ok: false, error: "failed" };
  }
}
