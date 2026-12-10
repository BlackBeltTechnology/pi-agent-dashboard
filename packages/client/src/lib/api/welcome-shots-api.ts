/**
 * Client calls of the tutorial's "Refresh screenshots" / "Reset to shipped" (`POST /api/welcome-shots/*`). NEVER throw:
 * every failure resolves to an `ok: false` result with a `code`, so the home frame can show a notice.
 *
 * See change: add-welcome-tutorial (task 5.8).
 */
import type { WelcomeShotsRefreshResult, WelcomeShotsResetResult } from "@blackbelt-technology/pi-dashboard-shared/welcome-shots.js";
import { getApiBase } from "./api-context.js";
import { fetchJsonResponse } from "./fetch-json.js";

async function post<T extends { ok: boolean }>(path: string, body: unknown): Promise<T | { ok: false; code: "failed"; message: string }> {
  try {
    const { res, json } = await fetchJsonResponse<{ success?: boolean; data?: T; error?: string }>(`${getApiBase()}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok && json?.success === true && json.data && typeof json.data.ok === "boolean") return json.data;
    return { ok: false, code: "failed", message: json?.error ?? `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, code: "failed", message: err instanceof Error ? err.message : "Network error" };
  }
}

export const refreshWelcomeShots = (lang: string): Promise<WelcomeShotsRefreshResult> =>
  post<WelcomeShotsRefreshResult>("/api/welcome-shots/refresh", { lang });

export const resetWelcomeShots = (): Promise<WelcomeShotsResetResult> => post<WelcomeShotsResetResult>("/api/welcome-shots/reset", {});
