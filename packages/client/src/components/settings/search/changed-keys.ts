/**
 * Config keys of indexed fields whose draft value differs from the saved one (the result row's
 * changed dot). Keys are dotted paths into the config; an absent value on both sides is unchanged.
 * See change: redesign-settings-ux-and-onboarding (tasks 9.2).
 */
import { SEARCH_ENTRIES } from "./settings-index-data.js";

const getPath = (obj: unknown, key: string): unknown =>
  key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);

export function changedSearchKeys(draft: unknown, saved: unknown): Set<string> {
  const out = new Set<string>();
  if (!draft || !saved) return out;
  for (const e of SEARCH_ENTRIES) {
    if (e.key && JSON.stringify(getPath(draft, e.key)) !== JSON.stringify(getPath(saved, e.key))) out.add(e.key);
  }
  return out;
}
