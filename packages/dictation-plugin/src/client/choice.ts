/**
 * Which engine and language this device dictates with, and whether it can (design D2,
 * D6). The host's own closed list of reasons; no engine is named here.
 * See change: add-dictation-plugin.
 */
import type { DictationConfig } from "../shared/config.js";
import type { EngineStatus } from "../shared/contract.js";
import { engineLanguages } from "../shared/languages.js";
import type { EngineStates } from "./api.js";
import type { SourceProblem } from "./capture/source.js";
import type { ClientEngine } from "./engines/index.js";

/** Set on one device only, in `localStorage`. */
export interface DeviceOverride {
  engine?: string;
  language?: string;
}

const OVERRIDE_KEY = "pi-dictation-device";
const CONFIG_KEY = "pi-dictation-config";

function read(key: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
function write(key: string, value: object): void {
  try {
    if (Object.keys(value).length) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {
    /* storage is off: the server's settings apply */
  }
}

export function readOverride(): DeviceOverride {
  const { engine, language } = read(OVERRIDE_KEY);
  return { ...(typeof engine === "string" && engine ? { engine } : {}), ...(typeof language === "string" && language ? { language } : {}) };
}
export const writeOverride = (override: DeviceOverride): void =>
  write(OVERRIDE_KEY, Object.fromEntries(Object.entries(override).filter(([, value]) => value)));

/** The plugin config, or the last one seen while the server has not sent it. */
export function rememberedConfig(config: Record<string, unknown>): Record<string, unknown> {
  if (Object.keys(config).length === 0) return read(CONFIG_KEY);
  write(CONFIG_KEY, config);
  return config;
}

export interface Choice {
  engine: ClientEngine;
  /** What the user asked for; may be unknown to the engine. */
  language: string;
  /** What the engine is asked for; empty when it does not know the language. */
  languages: string[];
  /** The override names an engine that is gone. */
  staleOverride: boolean;
}

export function resolveChoice(config: DictationConfig, override: DeviceOverride, engines: readonly ClientEngine[], browserLanguage: string): Choice {
  const byId = (id: string | undefined) => engines.find((e) => e.descriptor.id === id);
  const own = byId(override.engine);
  const engine = own ?? byId(config.engine) ?? engines[0];
  if (!engine) throw new Error("no speech engine is registered");
  const language = override.language || config.language || browserLanguage || "en";
  return { engine, language, languages: engineLanguages(engine.descriptor, language, config.moreLanguages), staleOverride: override.engine !== undefined && !own };
}

export type Unavailable =
  | SourceProblem
  | "no-access"
  | "language"
  | "needs-key"
  | "store-locked"
  | "needs-install"
  | "installing"
  | "install-failed"
  | "server-unreachable"
  | "engine-error"
  | "checking";

/** An engine the server calls ready, or whose last attempt failed for a reason the next may not have. */
export function engineProblem(status: EngineStatus | undefined): Unavailable | null {
  if (!status) return "engine-error";
  switch (status.state) {
    case "ready":
      return null;
    case "error":
      if (status.reason === "store-locked" || status.reason === "install-failed") return status.reason;
      return status.reason ? null : "engine-error";
    default:
      return status.state;
  }
}

export function whyUnavailable(input: {
  source: { ok: true } | { ok: false; reason: SourceProblem };
  choice: Choice;
  states: EngineStates;
  /** The engine runs on this device without any request. */
  readyOffline: boolean;
}): Unavailable | null {
  const { source, choice, states, readyOffline } = input;
  if (!source.ok) return source.reason;
  if (states.kind === "no-access") return "no-access";
  if (!choice.languages.length) return "language";
  if (readyOffline) return null;
  if (states.kind === "loading") return "checking";
  if (states.kind === "unreachable") return "server-unreachable";
  return engineProblem(states.engines[choice.engine.descriptor.id]);
}
