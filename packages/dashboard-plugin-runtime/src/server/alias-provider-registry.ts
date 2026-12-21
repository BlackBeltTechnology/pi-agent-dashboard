/**
 * Host-owned server alias provider slot + the `model.aliases` facade (change:
 * extract-roles-from-core, design D2/D4/D7).
 *
 * - `register(pluginId, provider)` — ONE provider per prefix. A second plugin's
 *   registration for an owned prefix is refused (one log line naming both
 *   plugins); the owning plugin may re-register (reload) without re-seeding.
 *   The FIRST registration of a prefix runs `onFirstRegister(prefix)` (the
 *   pi-default re-mirror seed hook).
 * - `facade` — what the host publishes under `model.aliases`; reads the slot on
 *   EVERY call (no capture, no cache), so plugin load order does not matter and
 *   no plugin can overwrite it (the service registry refuses a plugin `provide`
 *   over a host entry).
 *
 * No role knowledge: purposes and prefixes are opaque strings to core.
 */
import {
  type AliasExpansion,
  type AliasPurpose,
  noAliasProviderError,
} from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";

/** What a plugin registers through `ctx.registerAliasProvider`. */
export interface ServerAliasProvider {
  /** Alias prefix the provider owns (e.g. `"@"`). */
  prefix: string;
  /** Expand a BARE alias ref (`@name`, no canonical `:level`). */
  expand(ref: string): AliasExpansion;
  /** Default refs to try for a purpose (e.g. `naming`). */
  defaultRefs?(purpose: AliasPurpose): string[];
}

/** Host facade published under `model.aliases`. */
export interface ModelAliasesFacade {
  /** True when some provider owns a prefix `ref` starts with. */
  has(ref: string): boolean;
  /** Provider answer, or the generic no-provider error (logged once per call). */
  expand(ref: string): AliasExpansion;
  /** Provider default refs for `purpose` (`[]` without a provider). */
  defaultRefs(purpose: AliasPurpose): string[];
}

export interface AliasProviderRegistry {
  /** Register (or re-register, same plugin) a provider. Returns false when refused. */
  register(pluginId: string, provider: ServerAliasProvider): boolean;
  /** Owning plugin id of `prefix`, if any. */
  owner(prefix: string): string | undefined;
  facade: ModelAliasesFacade;
}

export interface AliasProviderRegistryOptions {
  log?: (msg: string) => void;
  warn?: (msg: string) => void;
  /** Runs once per prefix, on its FIRST registration (never on a same-plugin reload). */
  onFirstRegister?: (prefix: string) => void;
}

export function createAliasProviderRegistry(opts: AliasProviderRegistryOptions = {}): AliasProviderRegistry {
  const log = opts.log ?? ((m: string) => console.log(m));
  const warn = opts.warn ?? ((m: string) => console.warn(m));
  const slots = new Map<string, { pluginId: string; provider: ServerAliasProvider }>();
  const seeded = new Set<string>();

  const find = (ref: string) => {
    for (const [prefix, slot] of slots) if (ref.startsWith(prefix)) return slot;
    return undefined;
  };

  return {
    register(pluginId, provider) {
      const prefix = provider?.prefix;
      if (typeof prefix !== "string" || prefix === "" || typeof provider.expand !== "function") {
        warn(`[model-aliases] refused alias provider from plugin "${pluginId}": invalid registration`);
        return false;
      }
      const held = slots.get(prefix);
      if (held && held.pluginId !== pluginId) {
        warn(
          `[model-aliases] refused alias provider for prefix "${prefix}" from plugin "${pluginId}": ` +
            `already provided by plugin "${held.pluginId}"`,
        );
        return false;
      }
      slots.set(prefix, { pluginId, provider });
      log(`[model-aliases] plugin "${pluginId}" ${held ? "re-registered" : "registered"} the alias provider for prefix "${prefix}"`);
      if (!seeded.has(prefix)) {
        seeded.add(prefix);
        opts.onFirstRegister?.(prefix);
      }
      return true;
    },
    owner(prefix) {
      return slots.get(prefix)?.pluginId;
    },
    facade: {
      has(ref) {
        return typeof ref === "string" && find(ref) !== undefined;
      },
      expand(ref) {
        const slot = typeof ref === "string" ? find(ref) : undefined;
        if (!slot) {
          const error = noAliasProviderError(String(ref));
          warn(`[model-aliases] ${error}`);
          return { error };
        }
        return slot.provider.expand(ref);
      },
      defaultRefs(purpose) {
        const out: string[] = [];
        for (const { provider } of slots.values()) {
          const refs = provider.defaultRefs?.(purpose);
          if (Array.isArray(refs)) out.push(...refs.filter((r): r is string => typeof r === "string"));
        }
        return out;
      },
    },
  };
}
