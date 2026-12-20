/**
 * Auto-naming model selection over the generic alias seam (change:
 * extract-roles-from-core, design D7, task 4.4). No role names in core: the
 * refs to try come from the user override `namingModelRefs`, else the alias
 * provider's `model:alias-defaults` answer for `naming` (the roles plugin
 * answers `["@naming","@fast"]`). The FIRST ref that expands wins — each alias
 * goes through the synchronous `model:expand-alias` sub-event only (no registry
 * lookup here; the namer does that). The stop text is built from the ref list
 * and the provider's `reason` strings.
 */
import {
  type AliasDefaultOverrides,
  aliasDefaultRefs,
  busAliasDefaultRefs,
  type ExpandAliasProbe,
  MODEL_EXPAND_ALIAS,
  noAliasProviderError,
} from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import { joinRef, splitCanonicalLevel } from "@blackbelt-technology/pi-dashboard-shared/model-ref.js";

export interface NamingSelection {
  /** Model ref to name with (`provider/id[:level]`). */
  literal?: string;
  /** Alias name (or the literal ref) that answered. */
  slot?: string;
  /** Why no ref expanded: the provider reasons, `; `-joined. */
  reason?: string;
  /** The refs that were tried, in order (drives the stop text). */
  refs: string[];
}

interface Bus {
  emit(channel: string, data: unknown): void;
}

export function resolveNamingModel(events: Bus, overrides: AliasDefaultOverrides | undefined): NamingSelection {
  const refs = aliasDefaultRefs("naming", overrides, (p) => busAliasDefaultRefs(events, p));
  const reasons: string[] = [];
  for (const ref of refs) {
    if (!ref.startsWith("@")) return { literal: ref, slot: ref, refs };
    const { base, level } = splitCanonicalLevel(ref);
    const probe: ExpandAliasProbe = { ref: base };
    events.emit(MODEL_EXPAND_ALIAS, probe);
    const literal = typeof probe.literal === "string" ? probe.literal.trim() : "";
    if (literal) {
      return { literal: level ? joinRef(splitCanonicalLevel(literal).base, level) : literal, slot: base.slice(1), refs };
    }
    reasons.push(probe.reason || probe.error || noAliasProviderError(base));
  }
  return reasons.length > 0 ? { reason: reasons.join("; "), refs } : { refs };
}

/** `auto_name_error` stop text when no naming ref expanded, built from the tried refs. */
export function namingStopText(refs: readonly string[], reason: string | undefined): string {
  if (refs.length === 0) return "auto-naming stopped: no naming model is configured";
  const names = refs.map((r) => `the ${r} role`);
  const what =
    names.length === 1
      ? `${names[0]} is not configured`
      : names.length === 2
        ? `neither ${names[0]} nor ${names[1]} is configured`
        : `none of ${names.join(", ")} is configured`;
  return `auto-naming stopped: ${what} (${reason ?? "unset"})`;
}
