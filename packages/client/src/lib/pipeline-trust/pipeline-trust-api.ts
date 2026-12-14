/**
 * `GET /api/pipeline-trust/status?cwd=` (change: dashboard-grant-pipeline-trust, design D7).
 * The server resolves the folder's pipeline config from disk without running any config command.
 */
import { getApiBase } from "../api/api-context.js";

/** What a human runs in a terminal when the dashboard cannot record the trust. */
export const PIPELINE_TRUST_GRANT_COMMAND = "openspec-pipeline trust --grant";

export interface PipelineTrustStatus {
  hasConfig: boolean;
  valid: boolean;
  trusted: boolean;
  projectRoot: string | null;
  mainRoot: string | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/**
 * The status of `cwd`'s pipeline config, or `null` when the server refuses or answers something
 * else (not admitted, not an operator, offline): the folder row then shows nothing.
 */
export async function fetchPipelineTrustStatus(cwd: string, signal?: AbortSignal): Promise<PipelineTrustStatus | null> {
  const res = await fetch(`${getApiBase()}/api/pipeline-trust/status?cwd=${encodeURIComponent(cwd)}`, { signal });
  if (!res.ok) return null;
  const data: unknown = await res.json();
  if (!isRecord(data) || typeof data.hasConfig !== "boolean" || typeof data.valid !== "boolean" || typeof data.trusted !== "boolean") {
    return null;
  }
  return {
    hasConfig: data.hasConfig,
    valid: data.valid,
    trusted: data.trusted,
    projectRoot: typeof data.projectRoot === "string" ? data.projectRoot : null,
    mainRoot: typeof data.mainRoot === "string" ? data.mainRoot : null,
  };
}
