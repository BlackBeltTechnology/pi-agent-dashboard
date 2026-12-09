/**
 * Fetch helpers for the setup flow: config read/write, stored-credential list, and Test & save.
 * The credential is written ONLY after the probe succeeded (a rejected key is never stored).
 * See change: redesign-settings-ux-and-onboarding (tasks 17.2, 17.4).
 */
import { getApiBase } from "../../lib/api/api-context.js";
import type { Config } from "../settings/settings-config.js";
import type { SetupProviderCard } from "./setup-providers.js";

/** A test that gets no answer within this long gives up (spec "Test & save before a provider counts"). */
const TEST_TIMEOUT_MS = 15_000;

export interface StoredProvider {
  /** Catalogue provider id (`ModelInfo.provider`). */
  id: string;
  name: string;
}

export async function fetchSetupConfig(): Promise<Config | null> {
  try {
    const res = await fetch(`${getApiBase()}/api/config`);
    const body = await res.json();
    return body?.success ? (body.data as Config) : null;
  } catch {
    return null;
  }
}

/** `PUT /api/config` with a partial; true when the server accepted it. */
export async function putSetupConfig(partial: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch(`${getApiBase()}/api/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(partial),
    });
    const body = await res.json().catch(() => null);
    return res.ok && body?.success !== false;
  } catch {
    return false;
  }
}

/** Credentials stored anywhere: pi auth rows plus custom endpoints with a non-empty key. Never throws. */
export async function fetchStoredProviders(): Promise<StoredProvider[]> {
  const base = getApiBase();
  const [status, custom, pkg] = await Promise.all([
    fetch(`${base}/api/provider-auth/status`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${base}/api/providers`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${base}/api/package-providers`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const out = new Map<string, StoredProvider>();
  if (Array.isArray(status)) {
    for (const row of status as Array<{ id?: string; name?: string; authenticated?: boolean; configured?: boolean }>) {
      if (!row?.id || !(row.configured ?? row.authenticated)) continue;
      const id = row.id.endsWith("-api") ? row.id.slice(0, -4) : row.id;
      if (!out.has(id)) out.set(id, { id, name: row.name ?? id });
    }
  }
  if (custom?.success && custom.providers) {
    for (const [name, entry] of Object.entries(custom.providers as Record<string, { apiKey?: string }>)) {
      if (typeof entry?.apiKey === "string" && entry.apiKey.trim() && !out.has(name)) out.set(name, { id: name, name });
    }
  }
  // Package providers holding a stored credential. See change: package-registered-provider-loading (task 8.16).
  if (Array.isArray(pkg?.providers)) {
    for (const p of pkg.providers as Array<{ id?: string; displayName?: string; storedCredential?: boolean }>) {
      if (p?.id && p.storedCredential === true && !out.has(p.id)) out.set(p.id, { id: p.id, name: p.displayName ?? p.id });
    }
  }
  return [...out.values()];
}

export type ProbeOutcome =
  | { ok: true; modelCount: number }
  | { ok: false; kind: "rejected" }
  | { ok: false; kind: "unreachable" };

/** Probe a provider with `POST /api/providers/test`; 401 is a rejected key, anything else unreachable. */
export async function probeProvider(card: SetupProviderCard, key: string): Promise<ProbeOutcome> {
  if (!card.probe) return { ok: false, kind: "unreachable" };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${getApiBase()}/api/providers/test`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseUrl: card.probe.baseUrl, apiKey: key || "none", api: card.probe.api }),
      signal: ac.signal,
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; status?: number; modelCount?: number } | null;
    if (body?.ok === true) return { ok: true, modelCount: body.modelCount ?? 0 };
    if (body?.status === 401 || res.status === 401) return { ok: false, kind: "rejected" };
    return { ok: false, kind: "unreachable" };
  } catch {
    return { ok: false, kind: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/** Store a tested key (`PUT /api/provider-auth/api-key`) or, for a local server, a custom endpoint. */
export async function saveTestedCredential(card: SetupProviderCard, key: string): Promise<boolean> {
  const base = getApiBase();
  try {
    const res = card.kind === "local" && card.probe
      ? await fetch(`${base}/api/providers/${encodeURIComponent(card.catalogueId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseUrl: card.probe.baseUrl, apiKey: "ollama", api: card.probe.api }),
      })
      : await fetch(`${base}/api/provider-auth/api-key`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: card.saveId ?? card.id, key }),
      });
    return res.ok;
  } catch {
    return false;
  }
}
