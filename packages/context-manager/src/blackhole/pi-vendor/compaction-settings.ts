// Copied from @earendil-works/pi-coding-agent 1.8.0 dist/core/settings-manager.js (MIT).
/**
 * pi's per-field compaction-settings resolution (`SettingsManager.getCompactionSettings`
 * and `getCompactionTokenSetting`, `settings-manager.js:~660-696`) applied to the
 * public `pi.getSettings()` copy ("the effective settings, global and project merged,
 * with overrides") instead of a second `SettingsManager`. Each of `reserveTokens` and
 * `keepRecentTokens` resolves from the model override, then the ordinary setting, then
 * the default; an invalid value throws, exactly as in pi.
 */
import { type CompactionSettings, DEFAULT_COMPACTION_SETTINGS, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** The effective settings `pi.getSettings()` returns (pi's `Settings` type is not root-exported). */
export type PiSettings = ReturnType<ExtensionAPI["getSettings"]>;

type TokenField = "reserveTokens" | "keepRecentTokens";

const isMergeableObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNonNegativeSafeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Minimal slice of the session model the override lookup needs. */
export interface CompactionModelRef {
  provider: string;
  id: string;
}

function getCompactionTokenSetting(settings: PiSettings, field: TokenField, model: CompactionModelRef | undefined): number {
  const compaction = settings.compaction as Record<string, unknown> | undefined;
  const ordinary = compaction?.[field];
  if (ordinary !== undefined && !isNonNegativeSafeInteger(ordinary)) {
    throw new Error(`Invalid compaction.${field} setting: ${String(ordinary)}. Expected a non-negative safe integer.`);
  }
  const modelKey = model ? `${model.provider}/${model.id}` : undefined;
  const overrides = compaction?.modelOverrides as Record<string, unknown> | undefined;
  const entry = modelKey !== undefined ? overrides?.[modelKey] : undefined;
  if (entry !== undefined && !isMergeableObject(entry)) {
    throw new Error(`Invalid compaction.modelOverrides["${modelKey}"] setting: ${String(entry)}. Expected an object.`);
  }
  const override = entry?.[field];
  if (override !== undefined && !isNonNegativeSafeInteger(override)) {
    throw new Error(`Invalid compaction.modelOverrides["${modelKey}"].${field} setting: ${String(override)}. Expected a non-negative safe integer.`);
  }
  return (override as number | undefined) ?? (ordinary as number | undefined) ?? DEFAULT_COMPACTION_SETTINGS[field];
}

/** Resolve each token setting through model override, ordinary setting, then built-in default. */
export function getCompactionSettings(settings: PiSettings, model: CompactionModelRef | undefined): CompactionSettings {
  return {
    enabled: (settings.compaction as { enabled?: boolean } | undefined)?.enabled ?? DEFAULT_COMPACTION_SETTINGS.enabled,
    reserveTokens: getCompactionTokenSetting(settings, "reserveTokens", model),
    keepRecentTokens: getCompactionTokenSetting(settings, "keepRecentTokens", model),
  };
}
