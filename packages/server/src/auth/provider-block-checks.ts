/**
 * Pre-pi checks for a browser-supplied provider block, shared by every writer of
 * a block (`PUT /api/provider-overrides/:provider` → `models.json`, and the
 * `block` field of `PATCH /api/providers/:name` → `providers.json`):
 *
 *   - value classifier (pi's resolver: `!command` / `$NAME` reference / literal),
 *   - `maskBlock` (secrets → `ENV_MASK_MARKER`) and the restoring `prepareBlock`,
 *   - structural refusals: `too_large`, `prototype_key`, `duplicate_model_id`,
 *     `orphan_mask`, `userinfo_refused`, `command_refused`, `RECURSIVE_PROXY`.
 *
 * Refusal codes carry a caller-chosen prefix (`provider_overrides` or `providers`);
 * `RECURSIVE_PROXY` is unprefixed. Pure: no I/O, never logs, never runs a command.
 *
 * See change: add-provider-advanced-settings (D3, tasks 2.2 / 2.3).
 */
import {
  ENV_MASK_MARKER,
  PROVIDER_BLOCK_MAX_BYTES,
  type ProviderBlock,
} from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import { resolveBlockValue } from "../model-proxy/models-block-apply.js";

export type BlockCodePrefix = "provider_overrides" | "providers";

/** A refused block write: HTTP status, final (prefixed) code, human message. */
export interface BlockRefusal {
  status: number;
  code: string;
  error: string;
}

export type ValueClass = "command" | "reference" | "literal";

/** Classify a config value as pi's resolver does (`resolveBlockValue` is the single rule source). */
export function classifyValue(value: string): ValueClass {
  let referenced = false;
  const probe = new Proxy({} as NodeJS.ProcessEnv, {
    get: () => {
      referenced = true;
      return "x";
    },
  });
  const r = resolveBlockValue(value, probe);
  if (r.kind === "command") return "command";
  return referenced ? "reference" : "literal";
}

/**
 * Variable names a config value references as `$NAME` / `${NAME}`, by pi's rules (`$$` / `$!` escapes, a
 * leading `!command` references nothing, invalid names are literal). Deduplicated, in order.
 * See change: package-provider-setup (D1).
 */
export function envNames(value: string): string[] {
  // Null prototype: `$toString` must read as unset, not as the inherited Object.prototype member.
  const r = resolveBlockValue(value, Object.create(null) as NodeJS.ProcessEnv);
  return r.kind === "unset" ? [...new Set(r.names)] : [];
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: object, k: string): boolean => Object.hasOwn(o, k);

const refuse = (prefix: BlockCodePrefix, status: number, code: string, error: string): BlockRefusal => ({
  status,
  code: `${prefix}.${code}`,
  error,
});

// ── URL userinfo / query parts (string-level, so nothing is re-encoded) ─────────

interface UrlParts {
  scheme: string;
  userinfo: string | null;
  rest: string; // host + path
  query: string | null;
  hash: string;
}

const URL_RE = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*@)?([^?#]*)(\?[^#]*)?(#.*)?$/is;

function splitUrl(url: string): UrlParts | null {
  const m = URL_RE.exec(url);
  if (!m) return null;
  return { scheme: m[1], userinfo: m[2] ? m[2].slice(0, -1) : null, rest: m[3], query: m[4] ? m[4].slice(1) : null, hash: m[5] ?? "" };
}

function joinUrl(p: UrlParts): string {
  return `${p.scheme}${p.userinfo !== null ? `${p.userinfo}@` : ""}${p.rest}${p.query !== null ? `?${p.query}` : ""}${p.hash}`;
}

/** `[name, value|null]` pairs of a raw query string (`null` = no `=`). */
function splitQuery(q: string): Array<[string, string | null]> {
  return q.split("&").map((pair) => {
    const i = pair.indexOf("=");
    return i < 0 ? [pair, null] : [pair.slice(0, i), pair.slice(i + 1)];
  });
}
const joinQuery = (pairs: Array<[string, string | null]>): string =>
  pairs.map(([k, v]) => (v === null ? k : `${k}=${v}`)).join("&");

function maskUrl(url: string): string {
  const p = splitUrl(url);
  if (!p) return url;
  if (p.userinfo !== null && p.userinfo !== "") p.userinfo = ENV_MASK_MARKER;
  if (p.query !== null) {
    p.query = joinQuery(splitQuery(p.query).map(([k, v]) => [k, v ? ENV_MASK_MARKER : v] as [string, string | null]));
  }
  return joinUrl(p);
}

// ── mask ──────────────────────────────────────────────────────────────────────

function maskValue(key: string | undefined, value: unknown): unknown {
  if (Array.isArray(value)) return value.map((v) => maskValue(undefined, v));
  if (!isRec(value)) {
    if (typeof value === "string") {
      if (key === "apiKey" && value !== "" && classifyValue(value) === "literal") return ENV_MASK_MARKER;
      if (key === "baseUrl") return maskUrl(value);
    }
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === "headers" && isRec(v)) {
      const h: Record<string, unknown> = {};
      for (const [name, hv] of Object.entries(v)) {
        h[name] = typeof hv === "string" && hv !== "" && classifyValue(hv) === "literal" ? ENV_MASK_MARKER : hv;
      }
      out[k] = h;
    } else out[k] = maskValue(k, v);
  }
  return out;
}

/** Response form of a stored block: literal `apiKey`/header values, userinfo and query values → `ENV_MASK_MARKER`. */
export function maskBlock(block: ProviderBlock): ProviderBlock {
  return maskValue(undefined, block) as ProviderBlock;
}

// ── raw body ──────────────────────────────────────────────────────────────────

/** 413 `too_large` when the raw body exceeds `PROVIDER_BLOCK_MAX_BYTES`; counted on bytes, before parsing. */
export function checkRawBodySize(rawBytes: number, prefix: BlockCodePrefix): BlockRefusal | null {
  return rawBytes > PROVIDER_BLOCK_MAX_BYTES
    ? refuse(prefix, 413, "too_large", `Request body exceeds ${PROVIDER_BLOCK_MAX_BYTES} bytes`)
    : null;
}

const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function hasPrototypeKey(v: unknown): boolean {
  if (Array.isArray(v)) return v.some(hasPrototypeKey);
  if (!isRec(v)) return false;
  for (const k of Object.keys(v)) if (PROTOTYPE_KEYS.has(k) || hasPrototypeKey(v[k])) return true;
  return false;
}

function hasDuplicateModelId(v: unknown): boolean {
  if (Array.isArray(v)) return v.some(hasDuplicateModelId);
  if (!isRec(v)) return false;
  for (const [k, child] of Object.entries(v)) {
    if (k === "models" && Array.isArray(child)) {
      const seen = new Set<string>();
      for (const m of child) {
        if (isRec(m) && typeof m.id === "string") {
          if (seen.has(m.id)) return true;
          seen.add(m.id);
        }
      }
    }
    if (hasDuplicateModelId(child)) return true;
  }
  return false;
}

// ── restore + refuse ──────────────────────────────────────────────────────────

class Refused extends Error {
  readonly refusal: BlockRefusal;
  constructor(refusal: BlockRefusal) {
    super(refusal.code);
    this.refusal = refusal;
  }
}

interface Ctx {
  prefix: BlockCodePrefix;
  isSelfPointing: (url: string) => boolean;
}

/** Restore a masked / unchanged-checked URL against the stored URL at the same path. */
function restoreUrl(ctx: Ctx, incoming: string, stored: unknown): string {
  const p = splitUrl(incoming);
  if (!p) return incoming;
  const s = typeof stored === "string" ? splitUrl(stored) : null;
  const orphan = () => new Refused(refuse(ctx.prefix, 400, "orphan_mask", "A masked value has no stored value to keep"));
  if (p.userinfo !== null && p.userinfo !== "") {
    if (p.userinfo === ENV_MASK_MARKER) {
      if (!s || !s.userinfo) throw orphan();
      p.userinfo = s.userinfo;
    } else if (!s || s.userinfo !== p.userinfo) {
      throw new Refused(refuse(ctx.prefix, 400, "userinfo_refused", "Credentials in a URL cannot be added or changed here"));
    }
  }
  if (p.query !== null) {
    const stored = s?.query ? splitQuery(s.query) : [];
    p.query = joinQuery(
      splitQuery(p.query).map(([k, v]) => {
        if (v !== ENV_MASK_MARKER) return [k, v] as [string, string | null];
        const sv = stored.find(([sk]) => sk === k)?.[1];
        if (sv === undefined || sv === null) throw orphan();
        return [k, sv] as [string, string | null];
      }),
    );
  }
  const out = joinUrl(p);
  if (ctx.isSelfPointing(out)) {
    throw new Refused({ status: 400, code: "RECURSIVE_PROXY", error: "baseUrl points back at this dashboard" });
  }
  return out;
}

function restoreSecret(ctx: Ctx, incoming: string, stored: unknown): string {
  if (incoming === ENV_MASK_MARKER) {
    if (typeof stored !== "string") {
      throw new Refused(refuse(ctx.prefix, 400, "orphan_mask", "A masked value has no stored value to keep"));
    }
    return stored;
  }
  if (classifyValue(incoming) === "command" && stored !== incoming) {
    throw new Refused(refuse(ctx.prefix, 400, "command_refused", "A command value cannot be added or changed here"));
  }
  return incoming;
}

function restoreHeaders(ctx: Ctx, incoming: Record<string, unknown>, stored: unknown): Record<string, unknown> {
  const sto = isRec(stored) ? stored : {};
  const lookup = (name: string): unknown => {
    const hit = Object.keys(sto).find((k) => k.toLowerCase() === name.toLowerCase());
    return hit === undefined ? undefined : sto[hit];
  };
  const out: Record<string, unknown> = {};
  for (const [name, v] of Object.entries(incoming)) {
    out[name] = typeof v === "string" ? restoreSecret(ctx, v, lookup(name)) : v;
  }
  return out;
}

function restoreNode(ctx: Ctx, key: string | undefined, incoming: unknown, stored: unknown): unknown {
  if (Array.isArray(incoming)) {
    const sto = Array.isArray(stored) ? stored : [];
    return incoming.map((item, i) => {
      // `models[]` entries follow their id; any other array follows position.
      const match =
        key === "models" && isRec(item) && typeof item.id === "string"
          ? sto.find((s) => isRec(s) && s.id === item.id)
          : sto[i];
      return restoreNode(ctx, undefined, item, match);
    });
  }
  if (isRec(incoming)) {
    const sto = isRec(stored) ? stored : {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(incoming)) {
      if (k === "headers" && isRec(v)) out[k] = restoreHeaders(ctx, v, sto[k]);
      else out[k] = restoreNode(ctx, k, v, own(sto, k) ? sto[k] : undefined);
    }
    return out;
  }
  if (typeof incoming === "string") {
    if (key === "apiKey") return restoreSecret(ctx, incoming, stored);
    if (key === "baseUrl") return restoreUrl(ctx, incoming, stored);
  }
  return incoming;
}

const EMPTY_DROPPED = ["headers", "compat", "modelOverrides", "models"] as const;
const isEmpty = (v: unknown): boolean => (Array.isArray(v) ? v.length === 0 : isRec(v) && Object.keys(v).length === 0);

/** Drop empty `headers`/`compat`/`modelOverrides`/`models` and empty per-model overrides; `{}` = nothing left. */
function normalizeBlock(block: ProviderBlock): ProviderBlock {
  const out: Record<string, unknown> = { ...block };
  if (isRec(out.modelOverrides)) {
    const mo: Record<string, unknown> = {};
    for (const [id, o] of Object.entries(out.modelOverrides)) {
      if (!isRec(o)) {
        mo[id] = o;
        continue;
      }
      const one = { ...o };
      for (const f of ["headers", "compat"]) if (isEmpty(one[f])) delete one[f];
      if (Object.keys(one).length > 0) mo[id] = one;
    }
    out.modelOverrides = mo;
  }
  for (const f of EMPTY_DROPPED) if (isEmpty(out[f])) delete out[f];
  return out as ProviderBlock;
}

export interface PrepareBlockOptions {
  /** Block as sent by the browser (already JSON-parsed). */
  incoming: unknown;
  /** Stored (unmasked) block, or undefined. Mask markers are restored from it. */
  stored: ProviderBlock | undefined;
  prefix: BlockCodePrefix;
  /** True when a `baseUrl` points back at the dashboard (see `recursion-guard.ts`). */
  isSelfPointing: (url: string) => boolean;
}

export type PrepareBlockResult = { ok: true; block: ProviderBlock } | { ok: false; refusal: BlockRefusal };

/**
 * Run every pre-pi refusal on `incoming`, restore mask markers from `stored`, and
 * normalise. Order: prototype_key, duplicate_model_id, then restore walk
 * (orphan_mask / userinfo_refused / command_refused / RECURSIVE_PROXY).
 */
export function prepareBlock(opts: PrepareBlockOptions): PrepareBlockResult {
  const { incoming, stored, prefix } = opts;
  if (!isRec(incoming)) return { ok: false, refusal: refuse(prefix, 400, "invalid_block", "block must be an object") };
  if (hasPrototypeKey(incoming)) {
    return { ok: false, refusal: refuse(prefix, 400, "prototype_key", "Keys __proto__, constructor and prototype are not allowed") };
  }
  if (hasDuplicateModelId(incoming)) {
    return { ok: false, refusal: refuse(prefix, 400, "duplicate_model_id", "Two models share the same id") };
  }
  try {
    const restored = restoreNode({ prefix, isSelfPointing: opts.isSelfPointing }, undefined, incoming, stored ?? {});
    return { ok: true, block: normalizeBlock(restored as ProviderBlock) };
  } catch (err) {
    if (err instanceof Refused) return { ok: false, refusal: err.refusal };
    throw err;
  }
}
