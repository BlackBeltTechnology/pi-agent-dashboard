/**
 * `/api/health` `clientLocality`: is the REQUESTING connection on the server's own machine?
 * A UX hint only — never an admission, auth, credential or consent input (client or server).
 * `basis` is sent only to an authenticated caller, or to a genuinely-local caller with `sameHost`.
 * See change: add-client-environment-detection (design D4, D5, D6).
 */
export type ClientLocalityBasis = "loopback-peer" | "own-interface" | "forwarded" | "other-peer";

export interface ClientLocality {
  sameHost: boolean;
  basis?: ClientLocalityBasis;
}

export interface HealthClientLocalityField {
  clientLocality?: ClientLocality;
}

const BASES: readonly ClientLocalityBasis[] = ["loopback-peer", "own-interface", "forwarded", "other-peer"];

/**
 * Tolerant read of the health payload. `undefined` = the field is absent (an older server);
 * a malformed field also reads as absent rather than as a verdict.
 */
export function parseClientLocality(health: unknown): ClientLocality | undefined {
  const raw = (health as { clientLocality?: unknown } | null | undefined)?.clientLocality as
    | { sameHost?: unknown; basis?: unknown }
    | null
    | undefined;
  if (!raw || typeof raw !== "object" || typeof raw.sameHost !== "boolean") return undefined;
  const basis = BASES.includes(raw.basis as ClientLocalityBasis) ? (raw.basis as ClientLocalityBasis) : undefined;
  return basis ? { sameHost: raw.sameHost, basis } : { sameHost: raw.sameHost };
}
