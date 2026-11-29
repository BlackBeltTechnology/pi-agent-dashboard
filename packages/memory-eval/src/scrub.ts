/**
 * Best-effort secret scrub applied to case and retrieved text before it is sent
 * to the judge provider (design M5). Paths, commands and hex hashes stay: the
 * judge needs them. The rule table is hashed into every verdict cache key, so
 * editing it re-judges. NOT a guarantee: the consent prompt says "best-effort".
 *
 * Patterns live in `pi-dashboard-shared/secret-patterns` (change:
 * add-self-improvement-memory); the fingerprint is pinned by a test.
 */
import {
  secretRegExp,
  TOKEN_SECRET_PATTERNS,
  VALUE_SECRET_PATTERNS,
} from "@blackbelt-technology/pi-dashboard-shared/secret-patterns.js";

export interface ScrubRule {
  kind: string;
  re: RegExp;
  /** Replacement; `$n` refer to capture groups. */
  replace: string;
}

export const SCRUB_RULES: ScrubRule[] = [...TOKEN_SECRET_PATTERNS, ...VALUE_SECRET_PATTERNS].map((p) => ({
  kind: p.kind,
  re: secretRegExp(p),
  replace: p.replace,
}));

export function scrubText(text: string, rules: ScrubRule[] = SCRUB_RULES): string {
  let out = text;
  for (const r of rules) out = out.replace(r.re, r.replace);
  return out;
}

/** Stable description of the rule table (hashed into every cache key). */
export function scrubRulesFingerprint(rules: ScrubRule[] = SCRUB_RULES): string {
  return JSON.stringify(rules.map((r) => [r.kind, r.re.source, r.re.flags, r.replace]));
}
