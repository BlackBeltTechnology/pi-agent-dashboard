/**
 * Pure helpers for the pi settings JSON editor: `~/` display mapping (display only, saved paths stay
 * absolute), JSON parse errors as `line:col`, and Format. No React, no Monaco.
 * See change: redesign-settings-ux-and-onboarding (task 14.2, pi-agent-settings-editor).
 */
import { PI_SETTINGS_SCHEMA, splitPiSettingKey } from "@blackbelt-technology/pi-dashboard-shared/pi-settings-schema.js";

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

type JsonObject = Record<string, unknown>;
const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

/** A typed-PATCH body as `[path, value]` leaves: nested objects recurse, `null` means "delete the key". */
export function patchLeaves(patch: JsonObject, prefix: string[] = []): [string[], unknown][] {
  return Object.entries(patch).flatMap(([k, v]) => (isObject(v) ? patchLeaves(v, [...prefix, k]) : [[[...prefix, k], v] as [string[], unknown]]));
}

/** Value at `path` in a parsed document, `undefined` when any step is missing. */
export function readPath(doc: unknown, path: string[]): unknown {
  let cur: unknown = doc;
  for (const k of path) {
    if (!isObject(cur)) return undefined;
    cur = cur[k];
  }
  return cur;
}

/**
 * Write `leaves` into the JSON `text` (`null` deletes; an emptied parent object goes too) and re-print it.
 * Null while `text` is not a JSON object, so an invalid draft is never touched.
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: sequential leaf writes with delete and parent cleanup
export function overlayLeaves(text: string, leaves: [string[], unknown][]): string | null {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(doc)) return null;
  for (const [path, value] of leaves) {
    const chain: JsonObject[] = [doc];
    for (const k of path.slice(0, -1)) {
      const next = chain[chain.length - 1][k];
      if (isObject(next)) chain.push(next);
      else if (value === null) break;
      else {
        const made: JsonObject = {};
        chain[chain.length - 1][k] = made;
        chain.push(made);
      }
    }
    if (chain.length < path.length) continue; // deleting under a missing parent: nothing to do
    const leaf = path[path.length - 1];
    if (value === null) {
      delete chain[chain.length - 1][leaf];
      for (let i = chain.length - 1; i > 0 && Object.keys(chain[i]).length === 0; i--) delete chain[i - 1][path[i - 1]];
    } else chain[chain.length - 1][leaf] = value;
  }
  return `${JSON.stringify(doc, null, 2)}\n`;
}

/** 1-based line/column → character offset in `text` (clamped to its end). */
export function offsetOf(text: string, line: number, col: number): number {
  const lines = text.split("\n");
  let off = 0;
  for (let i = 0; i < Math.min(line - 1, lines.length); i++) off += lines[i].length + 1;
  return Math.min(off + col - 1, text.length);
}

/** pi's documented built-in values (read-only), as `"key": value` lines, for keys the file does not set. */
export function builtinDefaultLines(text: string): string[] {
  let doc: unknown = {};
  try {
    doc = JSON.parse(text);
  } catch {
    /* an unparseable draft shows every default */
  }
  return PI_SETTINGS_SCHEMA.filter((d) => d.def !== null && readPath(doc, splitPiSettingKey(d.key)) === undefined).map((d) => `"${d.key}": ${JSON.stringify(d.def)}`);
}
