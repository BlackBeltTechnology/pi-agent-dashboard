/**
 * TODAY's role resolvers over the providers.json on disk (`$HOME`), as one
 * answer object: shared `resolveModelRef` / `resolveDefaultModel`, bridge
 * `lookupRole` (incl. its throw), deprecated `role:resolve-model` probe.
 * Layer-(a) golden source (task 1.3) and the fixture-provider check (task 1.2).
 * See change: extract-roles-from-core.
 */
import { readRoleConfigFromDisk } from "@blackbelt-technology/pi-dashboard-shared/role-config-disk.js";
import { resolveDefaultModel, resolveModelRef } from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";
import { activate as activateRoleManager, lookupRole } from "../../../../extension/src/role-manager.js";

/** Today's bridge `role:resolve-model` listener, driven through a minimal bus. */
function legacyProbe(ref: string): Record<string, unknown> {
  const listeners: Array<(p: unknown) => void> = [];
  activateRoleManager({ events: { on: (_: string, fn: (p: unknown) => void) => listeners.push(fn) } } as never);
  const probe: Record<string, unknown> = { ref };
  try {
    for (const fn of listeners) fn(probe);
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

