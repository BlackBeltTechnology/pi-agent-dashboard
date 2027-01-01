/** Hint words for engines that accept them (design D9). See change: add-dictation-plugin. */
export const MAX_HINTS = 100;
export const MAX_HINT_LENGTH = 64;

/** One line, no control or format characters, single spaces. */
export function cleanHint(raw: string): string {
  return raw.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").replace(/\s+/g, " ").trim();
}

/** Distinct usable terms in order, at most {@link MAX_HINTS}; longer ones are dropped. Input may be untrusted. */
export function usableHints(raw: readonly (string | undefined)[]): string[] {
  const out = new Set<string>();
  for (const term of raw) {
    const clean = cleanHint(term ?? "");
    if (clean && clean.length <= MAX_HINT_LENGTH) out.add(clean);
    if (out.size === MAX_HINTS) break;
  }
  return [...out];
}

/** The settings text field: terms separated by commas or new lines. */
export function splitHints(text: string): string[] {
  return [...new Set(text.split(/[,\n]/).map(cleanHint).filter(Boolean))];
}
