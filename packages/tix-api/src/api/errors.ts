/** `TicketError`: the one error an operation rejects with. Anything else that is thrown is a bug. */
import type { TicketDiagnostic, TicketErrorCode, TicketErrorDetails } from "./types.js";

export class TicketError extends Error {
  readonly code: TicketErrorCode;
  /** Structured details, defined per code. */
  readonly details: TicketErrorDetails;

  constructor(code: TicketErrorCode, message: string, details: TicketErrorDetails = {}) {
    super(message);
    this.name = "TicketError";
    this.code = code;
    this.details = details;
  }
}

export const usage = (message: string, details?: Record<string, unknown>): TicketError => new TicketError("usage", message, details);

/** A failure caused by damaged files, named by its diagnostics. */
export function invalid(diagnostics: readonly TicketDiagnostic[], message?: string, details: Record<string, unknown> = {}): TicketError {
  const first = diagnostics[0];
  const more = diagnostics.length > 1 ? ` (and ${diagnostics.length - 1} more)` : "";
  return new TicketError("validation-failed", message ?? `${first?.file}: ${first?.message}${more}`, { diagnostics: [...diagnostics], ...details });
}

export const cancelled = (): TicketError => new TicketError("cancelled", "the operation was cancelled");

/** A failed file system call as `io`; a `TicketError` stays as it is. */
export function asIo(error: unknown, what: string): TicketError {
  if (error instanceof TicketError) return error;
  const { code, message } = error as NodeJS.ErrnoException;
  return new TicketError("io", `${what}: ${message}`, code ? { errno: code } : {});
}
