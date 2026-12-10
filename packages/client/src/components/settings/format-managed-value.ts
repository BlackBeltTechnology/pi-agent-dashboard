/**
 * Pure formatter for the read-only "Managed by the dashboard" block on the pi
 * settings page: turns a managed key's value into readable rows.
 * Objects become entries; JSON-text keys are parsed; paths get `~` substitution
 * and middle truncation (full value in `title`); a map that is the swapped pairs
 * of an earlier listed map collapses to a mirror summary.
 * See change: settings-fixes-r2 (D10).
 */
import { truncatePathMiddle } from "../../lib/util/truncate-path.js";

/** Longest path shown whole, after `~` substitution. */
export const MANAGED_PATH_MAX = 60;

export interface ManagedEntry {
  label: string;
  value: string;
  /** Full, untruncated value for the tooltip. */
  title: string;
}

export type ManagedView =
  | { kind: "text"; text: string }
  | { kind: "entries"; entries: ManagedEntry[] }
  | { kind: "mirror"; mirrorOf: string; count: number; entries: ManagedEntry[] };

export interface ManagedFormatOptions {
  /** Server home directory; absent → paths shown in full (no `~`). */
  home?: string;
  /** Every managed key's value, in display order; used to detect mirrors. */
  all?: Record<string, unknown>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isPath = (s: string) => s.startsWith("/") || s.startsWith("~/");

function displayPath(s: string, home: string | undefined): string {
  let shown = s;
  const h = home?.replace(/\/+$/, "");
  if (h && (s === h || s.startsWith(`${h}/`))) shown = `~${s.slice(h.length)}`;
  return truncatePathMiddle(shown, MANAGED_PATH_MAX);
}

function display(s: string, home: string | undefined): string {
  return isPath(s) ? displayPath(s, home) : s;
}

function labelOf(rawKey: string, home: string | undefined): string {
  if (rawKey.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(rawKey);
      if (isRecord(parsed) && typeof parsed.source === "string") {
        return typeof parsed.scope === "string" ? `${parsed.source} (${parsed.scope})` : parsed.source;
      }
    } catch {
      // not JSON — shown raw below
    }
  }
  return display(rawKey, home);
}

const asText = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));

function toEntries(map: Record<string, unknown>, home: string | undefined): ManagedEntry[] {
  return Object.entries(map).map(([k, v]) => ({
    label: labelOf(k, home),
    value: display(asText(v), home),
    title: asText(v),
  }));
}

/** B mirrors A when every B pair is a swapped A pair and the sizes match. */
function isSwapped(b: Record<string, unknown>, a: Record<string, unknown>): boolean {
  const bEntries = Object.entries(b);
  if (bEntries.length === 0 || bEntries.length !== Object.keys(a).length) return false;
  return bEntries.every(([bk, bv]) => typeof bv === "string" && a[bv] === bk);
}

export function formatManagedValue(key: string, value: unknown, opts: ManagedFormatOptions = {}): ManagedView {
  const { home, all } = opts;
  if (value === undefined) return { kind: "text", text: "—" };
  if (Array.isArray(value)) {
    return { kind: "entries", entries: value.map((v, i) => ({ label: String(i + 1), value: display(asText(v), home), title: asText(v) })) };
  }
  // Scalars keep their JSON form (`"1.0.0"`); a path scalar gets the path treatment.
  if (!isRecord(value)) return { kind: "text", text: typeof value === "string" && isPath(value) ? display(value, home) : JSON.stringify(value) };
  const entries = toEntries(value, home);
  if (all) {
    // Only a later key can mirror an earlier one, so a pair collapses once.
    for (const other of Object.keys(all)) {
      if (other === key) break;
      const o = all[other];
      if (isRecord(o) && isSwapped(value, o)) return { kind: "mirror", mirrorOf: other, count: entries.length, entries };
    }
  }
  return { kind: "entries", entries };
}
