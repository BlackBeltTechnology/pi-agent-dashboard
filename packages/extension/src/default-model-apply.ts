/**
 * Apply the dashboard Settings default model (and thinking level) to a
 * brand-new pi session. Extracted from bridge.ts so it is unit-testable.
 *
 * `defaultModel` may be a concrete `provider/id` or an alias ref
 * `@name[:level]`. An alias is expanded by emitting `model:expand-alias`
 * DIRECTLY on the session bus on every call (startup and the pending retry) —
 * no cache, so a provider change moves the next new session's model. The
 * literal must carry a `provider/` prefix (a bare id is rejected). Unresolved
 * alias (no provider, provider error, bare id) → no `setModel`, no pending
 * retry, one log line; pi keeps its own default.
 *
 * Level after `setModel`: non-empty `defaultThinkingLevel` > ref suffix >
 * literal's level > none. See change: default-model-follows-role (D1, D2, D6),
 * extract-roles-from-core (D4).
 */
import {
  type AliasExpander,
  type ExpandAliasProbe,
  MODEL_EXPAND_ALIAS,
  resolveAliasRef,
} from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";

interface DefaultModelConfig {
  defaultModel?: string;
  defaultThinkingLevel?: string;
}

export interface ApplyDefaultModelDeps {
  loadConfig: () => DefaultModelConfig;
  /** pi session bus (`pi.events`, synchronous emit) — carries `model:expand-alias`. */
  events: { emit(channel: string, data: unknown): void };
  registry: { find(provider: string, id: string): unknown } | null | undefined;
  setModel: (model: unknown) => Promise<unknown>;
  setThinkingLevel?: (level: string) => void;
  /** Called after `setModel` (and level) resolve. */
  onApplied?: () => void;
  log: (msg: string) => void;
}

/** Expander that offers the bare alias on the bus (one `model:expand-alias` emit per call). */
function busExpander(events: ApplyDefaultModelDeps["events"]): AliasExpander {
  return {
    expand(ref) {
      const probe: ExpandAliasProbe = { ref };
      events.emit(MODEL_EXPAND_ALIAS, probe);
      return probe;
    },
  };
}

/** Returns the pending model string when the model is not in the registry yet, else `null`. */
export function applyDefaultModel(deps: ApplyDefaultModelDeps): string | null {
  const cfg = deps.loadConfig();
  const value = cfg.defaultModel;
  if (!value || !deps.registry) return null;

  let provider: string;
  let modelId: string;
  let aliasLevel: string | undefined;
  if (value.startsWith("@")) {
    const r = resolveAliasRef(value, busExpander(deps.events));
    if (r.unresolved || !r.provider || !r.id) {
      deps.log(`[default-model] unresolved role ${value}; using pi default`);
      return null;
    }
    provider = r.provider;
    modelId = r.id;
    aliasLevel = r.level;
  } else {
    const slashIdx = value.indexOf("/");
    if (slashIdx <= 0) return null;
    provider = value.slice(0, slashIdx);
    modelId = value.slice(slashIdx + 1);
  }

  try {
    const found = deps.registry.find(provider, modelId);
    if (found) {
      deps
        .setModel(found)
        .then(() => {
          // setModel preserves the current level, so an explicit call is
          // required. Empty `defaultThinkingLevel` = adopt the alias's level
          // (alias default) / do not override (concrete default).
          const level = cfg.defaultThinkingLevel || aliasLevel;
          if (level) deps.setThinkingLevel?.(level);
          deps.onApplied?.();
        })
        .catch(() => {});
      return null; // applied
    }
  } catch {
    /* ignore */
  }
  return value; // not found yet — pending (re-expanded on retry)
}
