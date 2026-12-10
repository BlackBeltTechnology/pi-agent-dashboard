/**
 * Client-side fetch helpers for custom-LLM-provider management.
 */
import type { CompletionHealth, ProviderTestBody, ProviderTestModelsResponse, ProviderTestResponse } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { getApiBase } from "./api-context.js";
import { fetchJsonResponse } from "./fetch-json.js";

export interface TestProviderInput {
  name?: string;
  baseUrl: string;
  apiKey: string;
  api: string;
  /** Block auth fields the probe also sends (masked header values are restored by name server-side). */
  block?: { headers?: Record<string, string>; authHeader?: boolean };
}

export type TestProviderResult =
  | { ok: true; status: number; modelCount: number; sample: string[] }
  | { ok: false; status?: number; error: string };

/**
 * Per-provider cached health from `GET /api/providers` (`health[name]`). Sourced
 * from a server-side probe on save / Test; credential-free.
 * See change: surface-provider-health-in-settings.
 */
export interface ProviderHealth {
  ok: boolean;
  status?: number;
  error?: string;
  modelCount?: number;
  testedAt: number;
}

/**
 * Completion-test types shared with the server (`POST /api/provider-auth/test`, `GET /api/provider-auth/test-models`).
 * See change: add-provider-completion-test.
 */
export type { CompletionHealth, ProviderTestBody, ProviderTestModelsResponse };

export type RefreshProviderModelsResult =
  | { ok: true; health: ProviderHealth | null }
  | { ok: false; error: string };

/**
 * POST /api/providers/:name/refresh — re-fetch one saved provider's model list
 * (sessions re-register it; server re-probes and returns fresh health).
 * Never throws. See change: add-provider-models-refresh.
 */
export async function refreshProviderModels(name: string): Promise<RefreshProviderModelsResult> {
  try {
    const { res, json: body } = await fetchJsonResponse<{ success?: boolean; health?: ProviderHealth | null; error?: string }>(
      `${getApiBase()}/api/providers/${encodeURIComponent(name)}/refresh`,
      { method: "POST" },
    );
    if (res.ok && body.success) return { ok: true, health: body.health ?? null };
    return { ok: false, error: body.error ?? `HTTP ${res.status}` };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * POST /api/providers/test — verify a provider's baseUrl + apiKey + api
 * combination against the upstream `/models`-style endpoint without saving.
 *
 * `apiKey` may be:
 *   - a literal string
 *   - a `$ENV_VAR` reference (resolved server-side)
 *   - `"***"` for an already-saved provider (the server resolves the real
 *     value from `~/.pi/agent/providers.json` using `name`).
 */
export async function testProvider(
  input: TestProviderInput,
): Promise<TestProviderResult> {
  try {
    const { res, json: body } = await fetchJsonResponse<TestProviderResult | { error?: string }>(`${getApiBase()}/api/providers/test`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    // Server always returns JSON; 400s (bad body) include { ok:false, error }.
    if (typeof (body as any).ok === "boolean") {
      return body as TestProviderResult;
    }
    return { ok: false, error: (body as any).error ?? `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}

export type TestProviderCompletionResult =
  | { ok: true; result: ProviderTestResponse }
  | { ok: false; error: string };

export type FetchTestModelsResult =
  | { ok: true; data: ProviderTestModelsResponse }
  | { ok: false; error: string };

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * POST /api/provider-auth/test — one tiny completion through the dashboard server for a connected
 * row. A failed test is still HTTP 200 (an outcome in the answer); only a refusal (400/404/…) is an
 * error. Never throws. See change: add-provider-completion-test.
 */
export async function testProviderCompletion(source: ProviderTestBody["source"], id: string, model?: string): Promise<TestProviderCompletionResult> {
  const body: ProviderTestBody = model ? { source, id, model } : { source, id };
  try {
    const { res, json } = await fetchJsonResponse<ProviderTestResponse | { error?: string }>(`${getApiBase()}/api/provider-auth/test`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok && typeof (json as ProviderTestResponse).outcome === "string") return { ok: true, result: json as ProviderTestResponse };
    return { ok: false, error: (json as { error?: string }).error ?? `HTTP ${res.status}` };
  } catch (err: unknown) {
    return { ok: false, error: errorText(err) };
  }
}

/**
 * GET /api/provider-auth/test-models — the automatic pick (with why) and the usable text models for
 * the "Test with another model…" picker. Never throws. See change: add-provider-completion-test.
 */
export async function fetchTestModels(source: ProviderTestBody["source"], id: string): Promise<FetchTestModelsResult> {
  try {
    const query = `source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`;
    const { res, json } = await fetchJsonResponse<ProviderTestModelsResponse | { error?: string }>(`${getApiBase()}/api/provider-auth/test-models?${query}`);
    const data = json as ProviderTestModelsResponse;
    if (res.ok && Array.isArray(data.models)) return { ok: true, data };
    return { ok: false, error: (json as { error?: string }).error ?? `HTTP ${res.status}` };
  } catch (err: unknown) {
    return { ok: false, error: errorText(err) };
  }
}
