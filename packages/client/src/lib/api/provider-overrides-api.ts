/**
 * Client fetch helpers for one provider's Advanced settings block:
 *   - `GET`/`PUT /api/provider-overrides/:provider` — built-ins and
 *     `models.json`-only providers (the block lives in `models.json`);
 *   - `GET /api/providers/:name` + `PATCH /api/providers/:name` — custom
 *     endpoints and copies (the block lives in `providers.json`).
 *
 * Every helper resolves, never throws: a refusal is `{ ok: false, code?, error }`
 * (the server's `{ success:false, code, error }`), a network failure carries
 * no code. Contract: `packages/shared/src/provider-overrides.ts`.
 *
 * See change: add-provider-advanced-settings.
 */

import type {
  ProviderBlock,
  ProviderEntryRead,
  ProviderOverrideRead,
  ProviderOverrideWriteOk,
} from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import { t as i18nT } from "../i18n/i18n.js";
import { getApiBase } from "./api-context.js";

export interface ApiRefusal {
  ok: false;
  status?: number;
  /** e.g. `provider_overrides.stale_revision`; absent on a network failure. */
  code?: string;
  error: string;
}

export type ApiResult<T> = ({ ok: true } & T) | ApiRefusal;

async function call<T>(url: string, init: RequestInit | undefined, fallback: string): Promise<{ ok: true; body: any } | ApiRefusal> {
  try {
    const res = await fetch(url, init);
    const body: any = await res.json().catch(() => null);
    if (res.ok && body?.success !== false) return { ok: true, body: body ?? {} };
    return {
      ok: false,
      status: res.status,
      code: typeof body?.code === "string" ? body.code : undefined,
      error: typeof body?.error === "string" ? body.error : fallback,
    };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : fallback };
  }
}

const JSON_HEADERS = { "Content-Type": "application/json" };

/** `GET /api/provider-overrides/:provider`. Missing fields normalise to an empty writable block; `provider` = pi's id (a split `<id>-api` row resolves server-side). */
export async function getProviderOverride(provider: string): Promise<ApiResult<{ data: ProviderOverrideRead }>> {
  const r = await call(
    `${getApiBase()}/api/provider-overrides/${encodeURIComponent(provider)}`,
    undefined,
    i18nT("providerAdvanced.loadFailed", undefined, "Could not read the advanced settings."),
  );
  if (!r.ok) return r;
  const b = r.body;
  return {
    ok: true,
    data: {
      provider: typeof b.provider === "string" && b.provider !== "" ? b.provider : provider,
      block: b.block && typeof b.block === "object" ? b.block : {},
      revision: typeof b.revision === "string" ? b.revision : "",
      writable: b.writable !== false,
      ...(typeof b.reason === "string" ? { reason: b.reason } : {}),
    },
  };
}

/** `PUT /api/provider-overrides/:provider`; the empty block removes it. */
export async function putProviderOverride(
  provider: string,
  body: { block: ProviderBlock; revision: string },
): Promise<ApiResult<{ data: ProviderOverrideWriteOk }>> {
  const r = await call(
    `${getApiBase()}/api/provider-overrides/${encodeURIComponent(provider)}`,
    { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(body) },
    i18nT("providerAdvanced.saveFailed", undefined, "Could not save the advanced settings."),
  );
  if (!r.ok) return r;
  return {
    ok: true,
    data: {
      success: true,
      block: r.body.block && typeof r.body.block === "object" ? r.body.block : body.block,
      revision: typeof r.body.revision === "string" ? r.body.revision : "",
    },
  };
}

/** `GET /api/providers/:name` — the entry with its masked block and revision. */
export async function getProviderEntry(name: string): Promise<ApiResult<{ data: ProviderEntryRead }>> {
  const r = await call(
    `${getApiBase()}/api/providers/${encodeURIComponent(name)}`,
    undefined,
    i18nT("providerAdvanced.loadFailed", undefined, "Could not read the advanced settings."),
  );
  if (!r.ok) return r;
  const b = r.body;
  const entry = b.provider && typeof b.provider === "object" ? b.provider : b;
  return {
    ok: true,
    data: {
      name,
      baseUrl: typeof entry.baseUrl === "string" ? entry.baseUrl : "",
      apiKey: typeof entry.apiKey === "string" ? entry.apiKey : "",
      api: typeof entry.api === "string" ? entry.api : "",
      ...(typeof entry.copyOf === "string" ? { copyOf: entry.copyOf } : {}),
      ...(typeof entry.displayName === "string" && entry.displayName ? { displayName: entry.displayName } : {}),
      block: entry.block && typeof entry.block === "object" ? entry.block : {},
      revision: typeof entry.revision === "string" ? entry.revision : typeof b.revision === "string" ? b.revision : "",
    },
  };
}

export interface PatchProviderEntryBody {
  baseUrl?: string;
  apiKey?: string;
  api?: string;
  block?: ProviderBlock;
  /** Create only. */
  copyOf?: string;
  /** Copy create: the user's typed display name. */
  name?: string;
  revision?: string;
}

/** `PATCH /api/providers/:name` (upsert). Success may carry the new revision. */
export async function patchProviderEntry(name: string, body: PatchProviderEntryBody): Promise<ApiResult<{ revision?: string }>> {
  const r = await call(
    `${getApiBase()}/api/providers/${encodeURIComponent(name)}`,
    { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(body) },
    i18nT("err.customProviderWriteFailed", { name }, `Failed to save ${name}.`),
  );
  if (!r.ok) return r;
  return { ok: true, ...(typeof r.body.revision === "string" ? { revision: r.body.revision } : {}) };
}
