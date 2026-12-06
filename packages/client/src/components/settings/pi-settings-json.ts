/**
 * Pure helpers for the pi settings JSON editor: `~/` display mapping (display only, saved paths stay
 * absolute), JSON parse errors as `line:col`, and Format. No React, no Monaco.
 * See change: redesign-settings-ux-and-onboarding (task 14.2, pi-agent-settings-editor).
 */

/** Escape a string for a RegExp. */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Show `home` as `~` inside JSON string values: `<home>` → `~`, `<home>/x` → `~/x`. A different folder that merely
 * starts with the same characters (`/Users/danaX`) and paths outside home are left alone.
 */
export function toDisplayPaths(text: string, home: string): string {
  const h = home.replace(/\/+$/, "");
  if (!h) return text;
  return text.replace(new RegExp(`"${esc(h)}(?=/|")`, "g"), '"~');
}

/**
 * Inverse of `toDisplayPaths`, for saving: a `~` / `~/x` string becomes the absolute path again ONLY when the file
 * held that absolute path (`original`), so every string is written exactly as it was. A path the user typed as `~/x`
 * (or one that was `~/x` in the file) stays `~/x`: display only, never a rewrite.
 */
export function fromDisplayPaths(text: string, original: string, home: string): string {
  const h = home.replace(/\/+$/, "");
  if (!h) return text;
  const held = new Set<string>();
  for (const m of original.matchAll(new RegExp(`"(${esc(h)}(?:/[^"\\\\]*)?)"`, "g"))) held.add(m[1]);
  return text.replace(/"(~(?:\/[^"\\]*)?)"/g, (whole, shown: string) => {
    const abs = `${h}${shown.slice(1)}`;
    return held.has(abs) ? `"${abs}"` : whole;
  });
}

export interface JsonErrorInfo {
  line: number;
  col: number;
  message: string;
  /** Character offset of the error (cursor target). */
  offset: number;
}

/** First syntax error of `text` with a 1-based line and column, or null when it parses. */
export function parseJsonError(text: string): JsonErrorInfo | null {
  try {
    JSON.parse(text);
    return null;
  } catch (e) {
    const raw = String((e as Error).message);
    let offset = Number(/position (\d+)/.exec(raw)?.[1] ?? 0);
    // A missing comma is reported at the NEXT token: point at the end of the previous one (what editors show).
    if (/Expected ','|after property value|after array element/.test(raw)) {
      while (offset > 0 && /\s/.test(text[offset - 1] ?? "")) offset--;
    }
    const before = text.slice(0, offset).split("\n");
    const message = raw.replace(/ in JSON at position.*$/, "").replace(/\s*\(line.*\)$/, "").replace(/^JSON\.parse: /, "");
    return { line: before.length, col: (before[before.length - 1]?.length ?? 0) + 1, message, offset };
  }
}

/** Pretty-print valid JSON with two spaces and a trailing newline; null while the text does not parse. */
export function formatJson(text: string): string | null {
  try {
    return `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
  } catch {
    return null;
  }
}
