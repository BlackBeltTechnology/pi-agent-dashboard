/**
 * Generic model-ref grammar shared by every model setting (no role knowledge):
 * `provider/id[:level]` (direct) OR `@<alias>[:level]` (an alias ref a plugin
 * expands). A level is split off ONLY when it is a canonical thinking level, so
 * ids with a legitimate `:` (`vendor:free`) stay direct.
 *
 * MUST NOT import `node:fs` (or any Node builtin): the client bundles this
 * module. `role-schema.ts` re-exports these for its existing importers.
 *
 * Split from `role-schema.ts`. See change: extract-roles-from-core (design D8).
 */

// -- Ref / thinking-level split -------------------------------------------

export interface RefParts {
  /** The ref with any thinking-level suffix removed; omitted when empty. */
  model?: string;
  /** Segment preceding the first `/`; omitted when empty or when no `/`. */
  provider?: string;
  /** Segment following the LAST colon; omitted when empty. */
  thinkingLevel?: string;
}

/**
 * Decompose a stored ref into its parts by splitting on the LAST colon
 * (model|thinkingLevel) and the FIRST slash (provider). Never throws — a
 * degenerate ref yields omitted parts rather than empty strings. Callers emit
 * the composite `ref` verbatim; this only derives the optional metadata.
 */
export function splitRef(ref: string): RefParts {
  const out: RefParts = {};
  let model = ref;
  const lastColon = ref.lastIndexOf(":");
  if (lastColon !== -1) {
    const level = ref.slice(lastColon + 1);
    if (level !== "") out.thinkingLevel = level;
    model = ref.slice(0, lastColon);
  }
  if (model !== "") out.model = model;
  const slash = ref.indexOf("/");
  if (slash > 0) out.provider = ref.slice(0, slash);
  return out;
}

/** Inverse of {@link splitRef}: rejoin a model with an optional thinking level. */
export function joinRef(model: string, level?: string): string {
  return level ? `${model}:${level}` : model;
}

// -- Model-ref grammar ----------------------------------------------------

/** Canonical thinking levels — the single list every surface imports. */
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/** One canonical thinking level. See change: redesign-directory-home-split. */
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

const ALIAS_REF_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export type ParsedModelRef =
  | { kind: "direct"; model: string; level?: string }
  | { kind: "role"; role: string; level?: string }
  | { kind: "invalid"; reason: string };

/** Split a trailing `:<level>` only when it is a canonical (exact-case) thinking level. */
export function splitCanonicalLevel(value: string): { base: string; level?: string } {
  const idx = value.lastIndexOf(":");
  if (idx <= 0) return { base: value };
  const tail = value.slice(idx + 1);
  if (!(THINKING_LEVELS as readonly string[]).includes(tail)) return { base: value };
  return { base: value.slice(0, idx), level: tail };
}

/** Parse a stored model value. TOTAL — never throws. */
export function parseModelRef(value: string): ParsedModelRef {
  const v = typeof value === "string" ? value.trim() : "";
  if (v === "") return { kind: "invalid", reason: "empty model ref" };
  if (v.startsWith("@")) {
    const { base, level } = splitCanonicalLevel(v.slice(1));
    if (!ALIAS_REF_NAME_RE.test(base)) return { kind: "invalid", reason: `invalid role ref "${v}"` };
    return level ? { kind: "role", role: base, level } : { kind: "role", role: base };
  }
  const { base, level } = splitCanonicalLevel(v);
  return level ? { kind: "direct", model: base, level } : { kind: "direct", model: base };
}
