/**
 * Mandatory scrub gate for the LoRA export (spec: "Mandatory scrub before dataset write").
 * Built on `pi-dashboard-shared/secret-patterns` (the shared rule table). The
 * upstream shared `scrub.ts` from `context-manager-lessons-and-cues` has not
 * shipped yet; this module is the seam to swap to it later.
 *
 * Best-effort: secrets only, NOT general PII. The operator reviews the golden subset.
 */
import {
  secretRegExp,
  TOKEN_SECRET_PATTERNS,
  VALUE_SECRET_PATTERNS,
} from "@blackbelt-technology/pi-dashboard-shared/secret-patterns.js";
import type { LoraMessage } from "./types.js";

const PATTERNS = [...TOKEN_SECRET_PATTERNS, ...VALUE_SECRET_PATTERNS];

export type ScrubFn = (text: string) => string;
/** Returns the kinds of secret still present in `text` (empty = clean). */
export type ScanFn = (text: string) => string[];

export const scrubText: ScrubFn = (text) => {
  let out = text;
  for (const p of PATTERNS) out = out.replace(secretRegExp(p), p.replace);
  return out;
};

/** Residual check run AFTER scrubbing: a match that is not already a redaction marker. */
export const secretScan: ScanFn = (text) => {
  const kinds: string[] = [];
  for (const p of PATTERNS) {
    const re = secretRegExp(p);
    for (const m of text.matchAll(re.global ? re : new RegExp(re.source, `${re.flags}g`))) {
      if (!m[0].includes("[REDACTED:")) {
        kinds.push(p.kind);
        break;
      }
    }
  }
  return kinds;
};

/**
 * Apply `fn` to every string leaf AND object key of a JSON-like value (new value,
 * input untouched). Keys that collide after mapping get a `#n` suffix: no argument is lost.
 */
export function mapStrings(value: unknown, fn: (s: string) => string): unknown {
  if (typeof value === "string") return fn(value);
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, fn));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      let key = fn(k);
      for (let n = 2; Object.hasOwn(out, key); n++) key = `${fn(k)}#${n}`;
      Object.defineProperty(out, key, { value: mapStrings(v, fn), enumerable: true, writable: true, configurable: true });
    }
    return out;
  }
  return value;
}

export function scrubMessages(messages: LoraMessage[], scrub: ScrubFn): LoraMessage[] {
  return mapStrings(messages, scrub) as LoraMessage[];
}

/** Secret kinds still present anywhere in the messages (strings and tool-call arguments). */
export function residualSecrets(messages: LoraMessage[], scan: ScanFn): string[] {
  const found = new Set<string>();
  mapStrings(messages, (s) => {
    for (const k of scan(s)) found.add(k);
    return s;
  });
  return [...found];
}
