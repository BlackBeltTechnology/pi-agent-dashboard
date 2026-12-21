/**
 * Model resolution at spawn time.
 *
 * `model` may be a bare provider/model id (passthrough) or an `@role` alias.
 * `@role` expands through the host `model.aliases` facade (looked up by the
 * caller per fire — never captured). An unresolvable alias falls back to the
 * configured default model AND surfaces a run error — never a silent pick;
 * with no alias provider the error carries the generic no-provider text.
 *
 * See changes: add-automation-plugin, add-role-aware-model-refs, extract-roles-from-core.
 */
import { type AliasExpander, resolveAliasRef } from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import { joinRef } from "@blackbelt-technology/pi-dashboard-shared/model-ref.js";

export interface ResolveResult {
  /** Concrete provider/model id to spawn with (empty → shell default). */
  model: string;
  /** Set when an `@role` could not be resolved; the run records this error. */
  error?: string;
}

export interface ResolveOptions {
  /** Host `model.aliases` facade (absent → no provider). */
  aliases?: AliasExpander;
  /** Configured fallback model id when an `@role` is unresolved. */
  defaultModel?: string;
}

/**
 * Resolve an automation `model` field through the shared resolver. `@role` /
 * `@role:level` → `provider/id[:level]` (ref level > role level); bare ids pass
 * through verbatim. Unresolved `@role` → `{ model: defaultModel, error }`.
 */
export function resolveModel(model: string, opts: ResolveOptions = {}): ResolveResult {
  const trimmed = model.trim();
  if (!trimmed.startsWith("@")) {
    return { model: trimmed };
  }
  const r = resolveAliasRef(trimmed, opts.aliases);
  if (!r.unresolved && r.model) {
    return { model: joinRef(r.model, r.level) };
  }
  const why = r.noProvider ? (r.unresolved as string) : `unresolved role "${trimmed}"`;
  return {
    model: opts.defaultModel ?? "",
    error: `${why}${opts.defaultModel ? ` — falling back to default model "${opts.defaultModel}"` : " — no default model configured"}`,
  };
}
