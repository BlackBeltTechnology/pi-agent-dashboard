/**
 * Client API for pi's agent-level retry policy (pi-retry-settings capability).
 * Thin wrappers over GET/PUT /api/pi-retry. See change:
 * retry-forever-with-stop-control.
 */
import type {
  GetPiRetryPolicyResponse,
  PiRetryPolicy,
  PutPiRetryPolicyResponse,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { getApiBase } from "./api-context.js";
import { fetchJson, fetchJsonResponse } from "./fetch-json.js";

export type {
  PiRetryPolicy,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";

/** pi's own defaults — shown until the user opts in. `provider.timeoutMs` absent = SDK default. */
export const PI_RETRY_DEFAULTS: PiRetryPolicy = {
  enabled: true,
  maxRetries: 3,
  baseDelayMs: 2000,
  maxAgentDelayMs: 60000,
  provider: { maxRetries: 0, maxRetryDelayMs: 60000 },
};

export async function getPiRetryPolicy(): Promise<PiRetryPolicy> {
  const json = await fetchJson<GetPiRetryPolicyResponse>(`${getApiBase()}/api/pi-retry`, {
    credentials: "same-origin",
  });
  // `ApiResponse<T>` carries `data?: T`, so a `success` check alone does not
  // narrow it — guard the payload too.
  if (!json.success || !json.data) throw new Error(json.error ?? "Failed to read retry policy");
  return json.data;
}

export interface PutPiRetryResult {
  policy: PiRetryPolicy;
  reloadedSessions: number;
  /** Sessions whose reload waits until idle. See change: fix-reload-during-run. */
  deferredSessions?: number;
}

export async function putPiRetryPolicy(policy: PiRetryPolicy): Promise<PutPiRetryResult> {
  // `fetchJsonResponse` (content-type guard only): the server answers a refusal
  // (400 invalid / unparseable file, 503 lock busy) with a JSON `{ error }` that
  // the editor must show, not a bare "HTTP 503".
  const { res, json } = await fetchJsonResponse<PutPiRetryPolicyResponse>(`${getApiBase()}/api/pi-retry`, {
    method: "PUT",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(policy),
  });
  if (!res.ok || !json.success || !json.data) throw new Error(json.error ?? "Failed to save retry policy");
  return json.data;
}
