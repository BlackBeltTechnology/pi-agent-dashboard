/** Calls to the plugin's own routes, and the shared engine-state store. See change: add-dictation-plugin. */
import { useEffect, useSyncExternalStore } from "react";
import { EngineError, type EngineStatus } from "../shared/contract.js";

const PREFIX = "/api/plugins/dictation";

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** A short-lived ticket for `engine`. Rejects with `EngineError`. */
export async function prepareTicket(engine: string, languages: readonly string[]): Promise<unknown> {
  let res: Response;
  let body: { ticket?: unknown; error?: string };
  try {
    res = await fetch(`${PREFIX}/prepare`, json("POST", { engine, languages }));
    body = await res.json();
  } catch {
    throw new EngineError("network");
  }
  if (res.ok) return body.ticket;
  if (res.status === 429 || body.error === "quota-exceeded") throw new EngineError("quota");
  if (body.error === "provider-unreachable") throw new EngineError("network");
  throw new EngineError(res.status === 409 || body.error?.startsWith("key-") ? "auth" : "internal");
}

/** Start the download of an engine's files for `language` on the server. */
export async function installModel(engine: string, language: string): Promise<boolean> {
  return (await fetch(`${PREFIX}/install`, json("POST", { engine, language }))).ok;
}
export async function setSecret(engine: string, key: string, value: string): Promise<boolean> {
  return (await fetch(`${PREFIX}/credential`, json("PUT", { engine, key, value }))).ok;
}
export async function removeSecret(engine: string, key: string): Promise<boolean> {
  return (await fetch(`${PREFIX}/credential?${new URLSearchParams({ engine, key })}`, { method: "DELETE" })).ok;
}

export type EngineStates =
  | { kind: "loading" }
  | { kind: "ok"; engines: Readonly<Record<string, EngineStatus>> }
  /** This device may not use dictation (observe access). */
  | { kind: "no-access" }
  | { kind: "unreachable" };

export async function fetchStates(language: string, timeoutMs = 15_000): Promise<EngineStates> {
  try {
    const res = await fetch(`${PREFIX}/status?${new URLSearchParams({ language })}`, { signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 401 || res.status === 403) return { kind: "no-access" };
    if (!res.ok) return { kind: "unreachable" };
    return { kind: "ok", engines: ((await res.json()) as { engines: Record<string, EngineStatus> }).engines ?? {} };
  } catch {
    return { kind: "unreachable" };
  }
}

// One store per page: the settings page and every composer see the same states.
const LOADING: EngineStates = { kind: "loading" };
const states = new Map<string, EngineStates>();
const listeners = new Set<() => void>();

/** Ask the server again. A failed refresh keeps nothing: the state is then unreachable. */
export async function refreshStates(language: string): Promise<EngineStates> {
  const next = await fetchStates(language);
  states.set(language, next);
  for (const listener of listeners) listener();
  return next;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useEngineStates(language: string): EngineStates {
  const current = useSyncExternalStore(subscribe, () => states.get(language) ?? LOADING);
  useEffect(() => {
    void refreshStates(language);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshStates(language);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [language]);
  return current;
}

export function resetStatesForTests(): void {
  states.clear();
}
