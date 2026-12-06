/**
 * Pure setup-flow model: step plan, derived step state, resume point, indicator copy.
 * Nothing here is persisted; every input is read live from existing state.
 * See change: redesign-settings-ux-and-onboarding (design A5, tasks 17.1-17.3).
 */
import type { PresetId } from "../settings/trust-presets.js";

export type SetupStepId = "welcome" | "provider" | "model" | "folder" | "phone" | "ready";

/** The three steps that count toward "Get started k of 3" and "setup finished". */
export const COUNTED_STEPS = ["provider", "model", "folder"] as const satisfies readonly SetupStepId[];
export const SETUP_TOTAL = COUNTED_STEPS.length;

export const STEP_LABEL: Record<SetupStepId, string> = {
  welcome: "Welcome",
  provider: "Connect a model",
  model: "Default model",
  folder: "Project folder",
  phone: "Pair your phone (optional)",
  ready: "Ready",
};

/** Verified state of the three counted steps (phone and Welcome never count). */
export interface SetupDone {
  provider: boolean;
  model: boolean;
  folder: boolean;
}

/** Steps for a preset: Pair your phone only for the phone presets. */
export function buildStepPlan(preset: PresetId): SetupStepId[] {
  return ["welcome", "provider", "model", "folder", ...(preset === "local" ? [] : (["phone"] as const)), "ready"];
}

export function setupDoneCount(d: SetupDone): number {
  return COUNTED_STEPS.filter((s) => d[s]).length;
}

export function isSetupFinished(d: SetupDone): boolean {
  return setupDoneCount(d) === SETUP_TOTAL;
}

/** Welcome when no counted step is done, else the first counted step not done; finished = ready. */
export function nextSetupStep(d: SetupDone): SetupStepId {
  if (setupDoneCount(d) === 0) return "welcome";
  return COUNTED_STEPS.find((s) => !d[s]) ?? "ready";
}

/** Welcome's bar reads done once any counted step is (derived, never stored). */
export function isStepDone(step: SetupStepId, d: SetupDone): boolean {
  if (step === "welcome") return setupDoneCount(d) > 0;
  return step === "provider" || step === "model" || step === "folder" ? d[step] : false;
}

/** The line under the progress bar: "Get started 2 of 3 · Default model" and its siblings. */
export function indicatorTitle(step: SetupStepId): string {
  const i = COUNTED_STEPS.indexOf(step as (typeof COUNTED_STEPS)[number]);
  const head = i >= 0 ? `Get started ${i + 1} of ${SETUP_TOTAL}` : step === "phone" ? "Optional" : "Get started";
  return `${head} · ${STEP_LABEL[step]}`;
}

/** True when `step` is a valid `?setup=` deep-link target. */
export function parseSetupStep(raw: string | null | undefined): SetupStepId | null {
  // Search links use `preset` (Welcome) and `unlock` (the lockout screen is app-level; an unlocked browser lands on Welcome).
  const id = raw === "preset" || raw === "unlock" ? "welcome" : raw;
  return id && Object.hasOwn(STEP_LABEL, id) ? (id as SetupStepId) : null;
}

/** A default model counts only when it is set and the catalogue lists it (an `@role` is the role system's to resolve). */
export function defaultModelResolves(defaultModel: string | undefined, models: ReadonlyArray<{ provider: string; id: string }>): boolean {
  if (!defaultModel) return false;
  if (defaultModel.startsWith("@")) return true;
  return models.some((m) => `${m.provider}/${m.id}` === defaultModel);
}
