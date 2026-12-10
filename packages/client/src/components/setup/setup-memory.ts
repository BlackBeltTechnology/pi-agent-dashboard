/**
 * Per-device setup memory: what the user skipped and where they were, in one `localStorage` key.
 * Pure read/merge/write; never throws (corrupt JSON → defaults, throwing storage → in-memory fallback
 * for the visit). No server key. See change: settings-fixes-r2 (design D18).
 */
import type { SetupStepId } from "./setup-model.js";

export const SETUP_MEMORY_KEY = "pi-dashboard.setup.v1";

export interface SetupMemory {
  /** "Skip setup" on the start page. */
  dismissed: boolean;
  /** "Skip for now" on the provider step. */
  providerSkipped: boolean;
  /** "Pair later" on the phone step. */
  phoneSkipped: boolean;
  /** The last step the flow showed. */
  lastStep: SetupStepId | null;
}

const DEFAULTS: SetupMemory = { dismissed: false, providerSkipped: false, phoneSkipped: false, lastStep: null };

/** Used once storage has thrown; reads then come from here for the rest of the visit. */
let fallback: SetupMemory | null = null;

function normalize(raw: unknown): SetupMemory {
  if (!raw || typeof raw !== "object") return { ...DEFAULTS };
  const r = raw as Record<string, unknown>;
  return {
    dismissed: r.dismissed === true,
    providerSkipped: r.providerSkipped === true,
    phoneSkipped: r.phoneSkipped === true,
    lastStep: typeof r.lastStep === "string" ? (r.lastStep as SetupStepId) : null,
  };
}

export function readSetupMemory(): SetupMemory {
  if (fallback) return { ...fallback };
  try {
    const text = globalThis.localStorage?.getItem(SETUP_MEMORY_KEY);
    return text ? normalize(JSON.parse(text)) : { ...DEFAULTS };
  } catch {
    // Unreadable now: stay in memory so a later write cannot overwrite persisted fields with defaults.
    fallback = { ...DEFAULTS };
    return { ...DEFAULTS };
  }
}

/** Merge `patch` into the stored record and return the result. */
export function writeSetupMemory(patch: Partial<SetupMemory>): SetupMemory {
  const next = { ...readSetupMemory(), ...patch };
  if (fallback) {
    fallback = next;
    return next;
  }
  try {
    globalThis.localStorage.setItem(SETUP_MEMORY_KEY, JSON.stringify(next));
  } catch {
    fallback = next;
  }
  return next;
}

/** Forget everything (test seam and "reset"). */
export function clearSetupMemory(): void {
  fallback = null;
  try {
    globalThis.localStorage?.removeItem(SETUP_MEMORY_KEY);
  } catch {
    // nothing stored we could remove
  }
}

const ORDER: readonly SetupStepId[] = ["welcome", "provider", "model", "folder", "phone", "ready"];

/**
 * Where the flow opens: the first counted step neither done nor skipped (a provider skip covers
 * provider + model), or `lastStep` when that is later. Nothing left → ready. Derived done state wins.
 */
export function openingStep(done: { provider: boolean; model: boolean; folder: boolean }, mem: SetupMemory): SetupStepId {
  const doneCount = Number(done.provider) + Number(done.model) + Number(done.folder);
  const skipProvider = mem.providerSkipped && !done.provider;
  const counted = ["provider", "model", "folder"] as const;
  let first: SetupStepId = counted.find((s) => !done[s] && !(skipProvider && (s === "provider" || s === "model"))) ?? "ready";
  if (doneCount === 0 && !skipProvider) first = "welcome";
  const last = mem.lastStep;
  return last && ORDER.includes(last) && ORDER.indexOf(last) > ORDER.indexOf(first) ? last : first;
}
