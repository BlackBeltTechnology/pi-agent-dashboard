/**
 * What the capability hook records on a request, and the readers every admission check uses.
 *
 * Kept import-free on purpose: `localhost-guard.ts` (a reader) and `capability-routes.ts` (the writer,
 * which imports the guard's `parseGuardTarget`) both depend on it, so it must not depend on either.
 *
 * - `request.capability`: set on ACCEPTANCE only (`null` otherwise). The five admission checks read just
 *   this and never call a verifier themselves.
 * - `request.capabilityScope`: set whenever the request lies under a registered prefix (both views), so a
 *   denial can log the prefix instead of the path and skip the network-denial ledger when the verifier
 *   refused it.
 *
 * See change: add-plugin-capability-routes (D1, D3).
 */

export interface CapabilityStamp {
  readonly pluginId: string;
  readonly prefix: string;
}

export interface CapabilityScope {
  readonly prefix: string;
  /** True when the verifier ran (GET/HEAD) and refused or threw; false for a method that never reaches it. */
  readonly refused: boolean;
}

interface CapabilityCarrier {
  capability?: CapabilityStamp | null;
  capabilityScope?: CapabilityScope;
}

/** The accepted-capability stamp, or `null` (no registration, unsafe method, refusal, or throw). */
export function capabilityStampOf(request: object): CapabilityStamp | null {
  return (request as CapabilityCarrier).capability ?? null;
}

/** The registered prefix the request fell under (admitted or not), if any. */
export function capabilityScopeOf(request: object): CapabilityScope | undefined {
  return (request as CapabilityCarrier).capabilityScope;
}

/** Writer used only by the capability hook. */
export function recordCapability(request: object, stamp: CapabilityStamp | null, scope: CapabilityScope): void {
  const carrier = request as CapabilityCarrier;
  carrier.capability = stamp;
  carrier.capabilityScope = scope;
}
