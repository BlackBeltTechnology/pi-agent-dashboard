// Forked from pi-blackhole v0.5.20 src/project-recall/export-options.ts (MIT, © 2026 k0valik).
/**
 * Pure argument parser for /context export.
 *
 * No pi imports anywhere in this module: it must stay importable by unit
 * tests and static-safe for the lazy-load contract (plan-extract-timeline
 * §7/§10). The parser extracts the raw `out:` string only — `.md`-extension
 * and escape-directory validation stay in the command handler.
 */
export interface BlackholeExportOptions {
  out?: string;
  days?: number;
  mode: "distilled" | "timeline";
}

// Keep the resulting `sinceMs` inside the Date time-clip range used by the
// timeline renderer's ISO window label (Date supports at most ±8.64e15 ms).
const MAX_WINDOW_DAYS = 100_000_000;

export type ParseResult =
  | { ok: true; value: BlackholeExportOptions }
  | { ok: false; error: string };

export function parseBlackholeExportArgs(args: string): ParseResult {
  let out: string | undefined;
  let daysRaw: string | undefined;
  let modeRaw: string | undefined;

  for (const token of args.split(/\s+/)) {
    if (token.startsWith("out:")) {
      const raw = token.slice("out:".length);
      // Legacy parity: the previous inline regex (/\bout:(\S+)/) required at
      // least one non-space char after the colon, so a bare "out:" token
      // carries no path and is ignored.
      if (raw.length > 0) {
        out = raw;
      }
    } else if (token.startsWith("days:")) {
      daysRaw = token.slice("days:".length);
    } else if (token.startsWith("mode:")) {
      modeRaw = token.slice("mode:".length);
    }
    // Unrecognized tokens are ignored (stray-text tolerance).
  }

  let days: number | undefined;
  if (daysRaw !== undefined) {
    if (!/^\d+$/.test(daysRaw)) {
      return {
        ok: false,
        error: `Invalid days value "${daysRaw}": expected a positive integer (e.g. days:7).`,
      };
    }
    const parsed = Number(daysRaw);
    if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > MAX_WINDOW_DAYS) {
      return {
        ok: false,
        error: `Invalid days value "${daysRaw}": expected a positive integer within the supported date range (e.g. days:7).`,
      };
    }
    days = parsed;
  }

  let mode: "distilled" | "timeline" = "distilled";
  if (modeRaw !== undefined) {
    if (modeRaw !== "distilled" && modeRaw !== "timeline") {
      return {
        ok: false,
        error: `Invalid mode "${modeRaw}": expected "distilled" or "timeline".`,
      };
    }
    mode = modeRaw;
  }

  const value: BlackholeExportOptions = { mode };
  if (out !== undefined) {
    value.out = out;
  }
  if (days !== undefined) {
    value.days = days;
  }
  return { ok: true, value };
}
