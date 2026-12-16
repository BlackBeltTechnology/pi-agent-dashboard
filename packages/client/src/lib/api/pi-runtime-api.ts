/**
 * Client-side fetch helpers for pi runtime discovery + selection.
 *
 *   GET  /api/pi/installs
 *   POST /api/pi/runtime   body: { spawn?: string | null, module?: string | null }
 *   POST /api/pi/installs  body: { path }  ·  DELETE /api/pi/installs/:id
 *
 * The selection is ONE request carrying BOTH consumers: two sequential writes
 * can fail between them and leave the runtime split in half.
 *
 * See change: select-pi-runtime-install (design D7).
 */
import type {
  AddPiInstallResponse,
  PiInstallsResponse,
  SetPiRuntimeRequest,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { getApiBase } from "./api-context.js";
import { fetchJson, fetchJsonResponse } from "./fetch-json.js";

export type {
  AddPiInstallResponse,
  PiConsumerState,
  PiInstallEntry,
  PiInstallsResponse,
  SetPiRuntimeRequest,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";

export async function fetchPiInstalls(): Promise<PiInstallsResponse> {
  const json = await fetchJson(`${getApiBase()}/api/pi/installs`);
  if (!json.success) throw new Error(json.error ?? "failed to list pi installs");
  return json.data as PiInstallsResponse;
}

/** Apply both consumer selections atomically. `null` = Automatic. */
export async function setPiRuntime(
  selection: SetPiRuntimeRequest,
): Promise<PiInstallsResponse> {
  const { json } = await fetchJsonResponse(`${getApiBase()}/api/pi/runtime`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(selection),
  });
  if (!json.success) throw new Error(json.error ?? "failed to set pi runtime");
  return json.data as PiInstallsResponse;
}

/**
 * Add ONE path (folder, `cli.js`, `index.js` or the `pi` binary); the server
 * derives both entries. Rejects with the server's short reason.
 * See change: pi-runtime-install-registry.
 */
export async function addPiInstall(path: string): Promise<AddPiInstallResponse> {
  // Status-agnostic read: a 400 carries the short reason the hint shows verbatim.
  const { json } = await fetchJsonResponse(`${getApiBase()}/api/pi/installs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
  });
  if (!json.success) throw new Error(json.error ?? "failed to add pi install");
  return json.data as AddPiInstallResponse;
}

/** Remove a user-added install from the list (never changes the selection). */
export async function removePiInstall(id: string): Promise<PiInstallsResponse> {
  const json = await fetchJson(`${getApiBase()}/api/pi/installs/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!json.success) throw new Error(json.error ?? "failed to remove pi install");
  return json.data as PiInstallsResponse;
}
