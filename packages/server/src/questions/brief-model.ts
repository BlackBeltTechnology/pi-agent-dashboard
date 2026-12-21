/**
 * Server-side brief model resolution (D5). The ref to try comes from the user
 * override `briefModelRef`, else the alias provider's `defaultRefs("brief")`
 * (the roles plugin answers `["@fast"]`); it expands through the host
 * `model.aliases` facade, read per call, then the registry lookup. ANY failure
 * to reach a concrete registry model is `unavailable` (never a throw, never a
 * model call): no ref, unexpanded alias, no provider, unknown model, null
 * registry, unreadable/malformed providers.json (the file-health guard stays —
 * the file holds credentials too), no stream function.
 * Pure over injected deps; production wiring is `brief-runtime.ts`.
 * See changes: add-pending-question-stack, extract-roles-from-core (D2, D7).
 */
import {
  type AliasDefaultOverrides,
  type AliasExpander,
  type AliasPurpose,
  aliasDefaultRefs,
  resolveAliasRef,
} from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";

export type BriefModelResolution = { ok: true; model: unknown } | { ok: false; reason: string };

export interface BriefModelDeps {
  /** Raw providers.json text; `undefined` when the file does not exist. */
  readProviders: () => Promise<string | undefined>;
  getRegistry: () => Promise<{ find(provider: string, modelId: string): Promise<unknown | null> } | null>;
  hasStreamFn: () => boolean;
  /** Host alias facade (`model.aliases`), looked up per resolution. */
  aliases: () => AliasExpander & { defaultRefs(purpose: AliasPurpose): string[] };
  /** Dashboard config override keys (`briefModelRef`), read per resolution. */
  readOverrides?: () => AliasDefaultOverrides | undefined;
}

export function createBriefModelResolver(deps: BriefModelDeps): () => Promise<BriefModelResolution> {
  return async function resolveBriefModel(): Promise<BriefModelResolution> {
    let raw: string | undefined;
    try {
      raw = await deps.readProviders();
    } catch (err) {
      console.warn(`[questions] cannot read providers.json, brief generation unavailable: ${(err as Error).message}`);
      return { ok: false, reason: "providers.json unreadable" };
    }
    if (raw !== undefined) {
      try {
        JSON.parse(raw);
      } catch {
        // Constant message: a JSON parse error can quote file content (keys live in this file).
        console.warn("[questions] providers.json is not valid JSON, brief generation unavailable");
        return { ok: false, reason: "providers.json malformed" };
      }
    }
    const aliases = deps.aliases();
    const refs = aliasDefaultRefs("brief", deps.readOverrides?.(), (p) => aliases.defaultRefs(p));
    if (refs.length === 0) return { ok: false, reason: "no brief model configured" };
    const ref = resolveAliasRef(refs[0] as string, aliases);
    if (ref.unresolved || !ref.provider || !ref.id) return { ok: false, reason: ref.unresolved ?? `${refs[0]} does not resolve` };
    if (!deps.hasStreamFn()) return { ok: false, reason: "model runtime not initialized" };
    try {
      const registry = await deps.getRegistry();
      if (!registry) return { ok: false, reason: "model registry unavailable" };
      const model = await registry.find(ref.provider, ref.id);
      if (!model) return { ok: false, reason: `model ${ref.provider}/${ref.id} not in registry` };
      return { ok: true, model };
    } catch (err) {
      console.warn(`[questions] model registry lookup failed, brief generation unavailable: ${(err as Error).message}`);
      return { ok: false, reason: "model registry error" };
    }
  };
}
