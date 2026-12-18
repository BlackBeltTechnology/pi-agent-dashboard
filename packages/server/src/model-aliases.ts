/**
 * Core server access to the host-owned `model.aliases` facade (change:
 * extract-roles-from-core, design D2). `server.ts` installs the facade it
 * publishes under `model.aliases`; core consumers (spawn choice, plugin spawn
 * hook, question brief, completion test) read it through {@link modelAliases}
 * on EVERY call — never captured — so a provider registered after start (or
 * replaced by a same-plugin reload) is seen at once.
 *
 * Without an installed facade (unit tests, a host without the seam) the
 * answer is an EMPTY registry's facade: every alias gets the generic
 * no-provider error. No role knowledge.
 */
import { createAliasProviderRegistry, type ModelAliasesFacade } from "@blackbelt-technology/dashboard-plugin-runtime/server";

let installed: ModelAliasesFacade | undefined;
const empty = createAliasProviderRegistry().facade;

/** Install (or clear, with `undefined`) the facade core consumers read. */
export function setModelAliases(facade: ModelAliasesFacade | undefined): void {
  installed = facade;
}

/** The current facade (the empty no-provider facade when none is installed). */
export function modelAliases(): ModelAliasesFacade {
  return installed ?? empty;
}
