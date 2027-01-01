/**
 * Where dictation audio comes from (design D11). Every source delivers mono 16 kHz
 * frames, so engines cannot tell sources apart. See change: add-dictation-plugin.
 */
export const SAMPLE_RATE = 16_000;

export type SourceProblem = "insecure-context" | "unsupported" | "blocked-by-app";
export type EndReason = "stopped" | "device-lost" | "stopped-by-app";
export type MicErrorCode = "permission-denied" | "no-device" | "in-use" | "refused-by-app" | "start-failed";

export class MicError extends Error {
  readonly code: MicErrorCode;
  constructor(code: MicErrorCode) {
    super(code);
    this.code = code;
    this.name = "MicError";
  }
}

export interface OpenSource {
  /** Device name, possibly empty. */
  label: string;
  ended: Promise<EndReason>;
}

export interface AudioSource {
  id: string;
  availability(): { ok: true } | { ok: false; reason: SourceProblem };
  /** Fetch ahead what `open` needs, so it works later without the server. */
  warm?(): void;
  /** Rejects with {@link MicError}. Aborting `signal` releases the device at once; while the user is still being asked, as soon as they have answered. */
  open(onFrame: (frame: Float32Array) => void, signal: AbortSignal): Promise<OpenSource>;
}

/** The first source that can record, else why the first one cannot. */
export function pickSource(sources: readonly AudioSource[]): { ok: true; source: AudioSource } | { ok: false; reason: SourceProblem } {
  let problem: SourceProblem = "unsupported";
  for (const [i, source] of sources.entries()) {
    const availability = source.availability();
    if (availability.ok) return { ok: true, source };
    if (i === 0) problem = availability.reason;
  }
  return { ok: false, reason: problem };
}
