/**
 * TODAY's role resolvers over the providers.json on disk (`$HOME`), as one
 * answer object: `resolveModelRef` / `resolveDefaultModel`, the `lookupRole`
 * answer (incl. its throw), and the deprecated `role:resolve-model` probe.
 * Layer-(a) golden source (task 1.3) and the fixture-provider check (task 1.2).
 *
 * P7 deleted core `role-manager.ts` (`lookupRole`, the `role:resolve-model`
 * alias). `lookupRole` is now the plugin resolver's copy (`lookupRoleAlias`,
 * same code incl. the throw) over the bridge store; `legacyProbe` pins the
 * removed alias's probe contract verbatim (D9), so the layer-(a) goldens keep
 * recording develop's answers. See change: extract-roles-from-core.
 */
import { readRoleConfigFromDisk } from "../../shared/role-config-disk.js";
import { resolveDefaultModel, resolveModelRef } from "../../shared/role-schema.js";
import { lookupRoleAlias } from "../../shared/alias-resolver.js";
import { loadRoleConfig } from "../../shared/role-config-store.js";

/** Develop's bridge `lookupRole`: re-read the store, then resolve. */
const lookupRole = (ref: string) => lookupRoleAlias(ref, loadRoleConfig().roles);

/** Develop's (deleted, D9) `role:resolve-model` listener body, verbatim over `lookupRole`. */
function legacyProbe(ref: string): Record<string, unknown> {
  const probe: Record<string, unknown> = { ref };
  try {
    const trimmed = ref.trim();
    const roleName = trimmed.startsWith("@") ? trimmed.slice(1) : trimmed;
    if (!roleName) return probe;
    probe.available = loadRoleConfig().roles;
    const { literal, reason } = lookupRole(trimmed);
    if (literal) probe.resolved = literal;
    else probe.reason = reason;
  } catch (err) {
    probe.throws = (err as Error).message;
  }
  return probe;
}

/** The full resolver answer for one ref against the providers.json on disk. */
export function resolverAnswer(ref: string) {
  const cfg = readRoleConfigFromDisk();
  let lookup: Record<string, unknown>;
  try {
    lookup = { ...lookupRole(ref) };
  } catch (err) {
    lookup = { throws: (err as Error).message };
  }
  return {
    resolveModelRef: resolveModelRef(ref, cfg),
    resolveDefaultModel: resolveDefaultModel(ref, cfg),
    lookupRole: lookup,
    legacyProbe: legacyProbe(ref),
  };
}

