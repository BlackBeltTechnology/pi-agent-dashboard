/**
 * Home-frame bridge protocol v1: the postMessage contract between the dashboard
 * (parent) and a folder home page rendered in a `sandbox="allow-scripts"` iframe.
 * Shared by the client dispatcher and the future welcome SDK so both sides import
 * one set of envelope types, verb allowlists and payload validators.
 *
 * Envelope (both directions): `{ pi: "home", v: 1, type, id?, payload }`.
 * Pure TS, no runtime deps, no DOM/Node imports.
 *
 * See change: add-welcome-tutorial (home-frame-bridge spec, design D4).
 */

export const HOME_BRIDGE_PI = "home" as const;
export const HOME_BRIDGE_VERSION = 1 as const;

/** Trust tier of a frame. `first-party` = the shipped welcome dir with a matching copy manifest. */
export type HomeTier = "first-party" | "other";

/** Dialogs a first-party frame may ask the dashboard to open. */
export const HOME_DIALOG_IDS = ["pin", "providers-add", "pairing-qr", "package-install"] as const;
export type HomeDialogId = (typeof HOME_DIALOG_IDS)[number];

/** Max bytes of an asset delivered through the `asset` verb. */
export const HOME_ASSET_MAX_BYTES = 8 * 1024 * 1024;
/** Max prompt length accepted by `spawn`. */
export const HOME_SPAWN_PROMPT_MAX = 8000;

// ── Frame → parent ────────────────────────────────────────────────────────────

export const HOME_FRAME_VERBS = [
  "ready",
  "navigate",
  "openDialog",
  "spawn",
  "applyRolePreset",
  "refreshShots",
  "asset",
] as const;
export type HomeFrameVerb = (typeof HOME_FRAME_VERBS)[number];

export type HomeFrameMessage =
  | { type: "ready"; id?: string }
  | { type: "navigate"; id?: string; payload: { to: string } }
  | { type: "openDialog"; id?: string; payload: { id: HomeDialogId } }
  | { type: "spawn"; id?: string; payload: { prompt: string; cwd?: string } }
  | { type: "applyRolePreset"; id?: string; payload: { roles: Record<string, string> } }
  | { type: "refreshShots"; id?: string; payload?: { reset: true } }
  | { type: "asset"; id?: string; payload: { path: string } };

/** What a tier may do with a verb. `confirm` = allowed only after an explicit user confirmation. */
export type HomeVerbAccess = "allow" | "confirm" | "deny";

const FIRST_PARTY_ONLY: ReadonlySet<HomeFrameVerb> = new Set(["openDialog", "applyRolePreset", "refreshShots"]);

/** Tier allowlist (design D4 table). */
export function homeVerbAccess(verb: HomeFrameVerb, tier: HomeTier): HomeVerbAccess {
  if (tier === "first-party") return "allow";
  if (verb === "spawn") return "confirm";
  return FIRST_PARTY_ONLY.has(verb) ? "deny" : "allow";
}

/** Why the parent dropped a message. Logged once per (directory, reason); never reported to the frame. */
export type HomeRejectReason =
  | "source-mismatch"
  | "bad-envelope"
  | "bad-version"
  | "unknown-verb"
  | "bad-schema"
  | "verb-not-allowed"
  | "bad-path"
  | "bad-route"
  | "bad-cwd"
  | "asset-queue-full";

export type HomeParse<T> = { ok: true; value: T } | { ok: false; reason: HomeRejectReason };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
/** Bidi overrides / isolates and zero-width marks: can make a confirm dialog show text that differs from what runs. */
const BIDI_OR_ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/;

function isVerb(v: string): v is HomeFrameVerb {
  return (HOME_FRAME_VERBS as readonly string[]).includes(v);
}

const BAD_SCHEMA = { ok: false, reason: "bad-schema" } as const;

type IdPart = { id?: string };

function parseNavigate(id: IdPart, payload: unknown): HomeParse<HomeFrameMessage> {
  if (!isRecord(payload) || typeof payload.to !== "string") return BAD_SCHEMA;
  return { ok: true, value: { type: "navigate", ...id, payload: { to: payload.to } } };
}

function parseOpenDialog(id: IdPart, payload: unknown): HomeParse<HomeFrameMessage> {
  if (!isRecord(payload) || typeof payload.id !== "string") return BAD_SCHEMA;
  if (!(HOME_DIALOG_IDS as readonly string[]).includes(payload.id)) return BAD_SCHEMA;
  return { ok: true, value: { type: "openDialog", ...id, payload: { id: payload.id as HomeDialogId } } };
}

function parseSpawn(id: IdPart, payload: unknown): HomeParse<HomeFrameMessage> {
  if (!isRecord(payload) || typeof payload.prompt !== "string") return BAD_SCHEMA;
  const prompt = payload.prompt;
  if (prompt.trim().length === 0 || prompt.length > HOME_SPAWN_PROMPT_MAX || BIDI_OR_ZERO_WIDTH.test(prompt)) return BAD_SCHEMA;
  const cwd = payload.cwd;
  if (cwd === undefined) return { ok: true, value: { type: "spawn", ...id, payload: { prompt } } };
  if (typeof cwd !== "string" || cwd.length === 0 || cwd.length > 4096 || CONTROL_CHARS.test(cwd) || BIDI_OR_ZERO_WIDTH.test(cwd)) return BAD_SCHEMA;
  return { ok: true, value: { type: "spawn", ...id, payload: { prompt, cwd } } };
}

function isRoleEntry(name: string, ref: unknown): ref is string {
  return ROLE_NAME_RE.test(name) && typeof ref === "string" && ref.length <= 200 && ROLE_REF_RE.test(ref) && !CONTROL_CHARS.test(ref);
}

function parseApplyRolePreset(id: IdPart, payload: unknown): HomeParse<HomeFrameMessage> {
  if (!isRecord(payload) || !isRecord(payload.roles)) return BAD_SCHEMA;
  const entries = Object.entries(payload.roles);
  if (entries.length === 0 || entries.length > 32) return BAD_SCHEMA;
  const roles: Record<string, string> = {};
  for (const [name, ref] of entries) {
    if (!isRoleEntry(name, ref)) return BAD_SCHEMA;
    roles[name] = ref;
  }
  return { ok: true, value: { type: "applyRolePreset", ...id, payload: { roles } } };
}

/** No payload = refresh; `{ reset: true }` = restore the shipped screenshots instead. Anything else is refused. */
function parseRefreshShots(id: IdPart, payload: unknown): HomeParse<HomeFrameMessage> {
  if (payload === undefined) return { ok: true, value: { type: "refreshShots", ...id } };
  if (!isRecord(payload) || Object.keys(payload).some((k) => k !== "reset")) return BAD_SCHEMA;
  if (payload.reset === undefined || payload.reset === false) return { ok: true, value: { type: "refreshShots", ...id } };
  if (payload.reset !== true) return BAD_SCHEMA;
  return { ok: true, value: { type: "refreshShots", ...id, payload: { reset: true } } };
}

function parseAsset(id: IdPart, payload: unknown): HomeParse<HomeFrameMessage> {
  if (!isRecord(payload) || typeof payload.path !== "string") return BAD_SCHEMA;
  const path = validateHomeAssetPath(payload.path);
  if (path === null) return { ok: false, reason: "bad-path" };
  return { ok: true, value: { type: "asset", ...id, payload: { path } } };
}

/** The generic v1 envelope of a frame message (verb not checked; payload untouched). */
export interface HomeEnvelope {
  type: string;
  id?: string;
  payload: unknown;
}

/**
 * Validate only the generic envelope (`pi`, `v`, string `type`, optional `id`
 * ≤ 128 chars). Plugin-owned verbs (home-verb handler registry) validate their
 * own payload. See change: extract-roles-from-core (D10).
 */
export function parseHomeEnvelope(data: unknown): HomeParse<HomeEnvelope> {
  if (!isRecord(data) || data.pi !== HOME_BRIDGE_PI || typeof data.type !== "string") {
    return { ok: false, reason: "bad-envelope" };
  }
  if (data.v !== HOME_BRIDGE_VERSION) return { ok: false, reason: "bad-version" };
  if (data.id !== undefined && (typeof data.id !== "string" || data.id.length === 0 || data.id.length > 128)) {
    return { ok: false, reason: "bad-envelope" };
  }
  return { ok: true, value: { type: data.type, ...(data.id === undefined ? {} : { id: data.id as string }), payload: data.payload } };
}

/**
 * Validate an envelope + the verb's payload. Does NOT check origin/source or the tier;
 * the dispatcher does those. `cwd`/route/asset-path confinement checks that need
 * context (self folder) are in `isAllowedHomeNavigation` / the dispatcher.
 */
export function parseHomeFrameMessage(data: unknown): HomeParse<HomeFrameMessage> {
  const env = parseHomeEnvelope(data);
  if (!env.ok) return env;
  const type = env.value.type;
  if (!isVerb(type)) return { ok: false, reason: "unknown-verb" };
  const id: IdPart = env.value.id === undefined ? {} : { id: env.value.id };
  switch (type) {
    case "ready":
      return { ok: true, value: { type, ...id } };
    case "refreshShots":
      return parseRefreshShots(id, env.value.payload);
    case "navigate":
      return parseNavigate(id, env.value.payload);
    case "openDialog":
      return parseOpenDialog(id, env.value.payload);
    case "spawn":
      return parseSpawn(id, env.value.payload);
    case "applyRolePreset":
      return parseApplyRolePreset(id, env.value.payload);
    case "asset":
      return parseAsset(id, env.value.payload);
  }
}

/** Same rule as `role-name-validation.ts` (not imported: that file's contract is the editor UI). */
const ROLE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
/** `provider/id[:level]` — no whitespace (control characters are refused separately). */
const ROLE_REF_RE = /^[^\s/]+\/\S+$/;

// ── Path / route confinement ──────────────────────────────────────────────────

/**
 * Validate an `asset` path: relative, inside the marker directory, no traversal.
 * Returns the normalised path (`/`-joined segments) or `null` when refused.
 *
 * Refused: empty / over 512 chars, absolute, backslash, any `%` (encoded traversal and
 * double-encoding are refused rather than decoded), `?`/`#`, control characters,
 * a URL scheme (`x:`), and any `.` / `..` / empty segment, and any dot-file / dot-directory
 * segment (`.env`, `.git/…`, `.pi/home.json`) or `node_modules` segment (secrets-shaped paths).
 */
export function validateHomeAssetPath(raw: string): string | null {
  if (raw.length === 0 || raw.length > 512) return null;
  if (raw.startsWith("/") || raw.includes("\\") || raw.includes("%") || raw.includes("?") || raw.includes("#")) return null;
  if (CONTROL_CHARS.test(raw)) return null;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(raw)) return null;
  const segments = raw.split("/");
  for (const s of segments) {
    if (s === "" || s === "." || s === "..") return null;
    if (s.includes(":")) return null;
    if (s.startsWith(".") || s === "node_modules") return null;
  }
  return segments.join("/");
}

/** Parent directory of a `/`-joined relative path (`""` for a root-level file). */
function dirOf(rel: string): string {
  const i = rel.lastIndexOf("/");
  return i === -1 ? "" : rel.slice(0, i);
}

/**
 * Is `path` something the marker legitimately serves? True only for a valid asset path
 * (`validateHomeAssetPath`) that lies under the directory of one of the resolved entry files
 * (`entries`, e.g. `en/index.html` → `en/**`) or under `shots/`. A root-level entry
 * (`index.html`) allows root files only, so a marker at a project root cannot expose `src/**`.
 * Shared by the client bridge and the server file route (defence in depth).
 */
export function isHomeAssetServed(path: string, entries: readonly string[]): boolean {
  const safe = validateHomeAssetPath(path);
  if (safe === null) return false;
  const dir = dirOf(safe);
  if (dir === "shots" || dir.startsWith("shots/")) return true;
  return entries.some((entry) => {
    const root = dirOf(entry);
    return root === "" ? dir === "" : dir === root || dir.startsWith(`${root}/`);
  });
}

function safeDecode(s: string): string | null {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
}

/** One path segment of a navigation target: no `.`/`..`, no slash after decoding. The self-folder segment is compared raw by the caller. */
function isPlainSegment(seg: string): boolean {
  const decoded = safeDecode(seg);
  return decoded !== null && decoded !== "." && decoded !== ".." && !decoded.includes("/") && !decoded.includes("\\");
}

/**
 * Route allowlist for `navigate {to}`: `/`, `/settings`, `/settings/*`, `/folder/:self`,
 * `/folder/:self/*` where `:self` is the frame's OWN folder (already route-encoded by the caller).
 * A query string is allowed (the dashboard uses `?scroll=` etc.); a fragment, scheme,
 * protocol-relative or backslash form, control character, or a `.` / `..` / slash-bearing
 * segment (after decoding) is refused.
 */
export function isAllowedHomeNavigation(to: string, selfEncodedCwd: string): boolean {
  if (to.length === 0 || to.length > 2048 || CONTROL_CHARS.test(to)) return false;
  if (!to.startsWith("/") || to.startsWith("//") || to.includes("\\") || to.includes("#")) return false;
  const q = to.indexOf("?");
  const path = q === -1 ? to : to.slice(0, q);
  if (path === "/") return true;
  const segments = path.slice(1).split("/");
  // A trailing slash yields one empty last segment; any other empty segment is refused.
  if (segments[segments.length - 1] === "") segments.pop();
  if (segments.length === 0 || segments.some((seg) => seg === "")) return false;
  if (segments[0] === "settings") return segments.every(isPlainSegment);
  if (segments[0] === "folder") {
    // `/folder/:self[/*]`: the self segment is route-encoded base64url (compared raw), the rest plain.
    return selfEncodedCwd.length > 0 && segments[1] === selfEncodedCwd && segments.slice(2).every(isPlainSegment);
  }
  return false;
}

// ── Parent → frame ────────────────────────────────────────────────────────────

export type HomeParentMessage =
  | { type: "theme"; payload: HomeThemePayload }
  | { type: "lang"; payload: { lang: string } }
  | { type: "status"; payload: HomeStatusSnapshot }
  | { type: "assetResult"; id: string; payload: HomeAssetResultPayload };

export interface HomeThemePayload {
  mode: "light" | "dark";
  name: string;
  /** The dashboard CSS custom properties the design tokens use (`--bg-primary` → value). */
  vars: Record<string, string>;
}

export type HomeAssetResultPayload =
  | { ok: true; path: string; contentType: string; buffer: ArrayBuffer }
  | { ok: false; path: string; error: "not-found" | "too-large" | "failed" };

/** Envelope builder for parent → frame messages. */
export function homeEnvelope(msg: HomeParentMessage): { pi: "home"; v: 1; type: string; id?: string; payload: unknown } {
  const id = "id" in msg ? msg.id : undefined;
  return { pi: HOME_BRIDGE_PI, v: HOME_BRIDGE_VERSION, type: msg.type, ...(id ? { id } : {}), payload: msg.payload };
}

/**
 * `status` payload (first-party frames only). Explicit field allowlist: adding a field
 * requires a spec change. No URLs, tokens, credentials or filesystem paths — ever.
 */
export interface HomeStatusModelRow {
  id: string;
  family: string;
  input: string[];
  reasoning: boolean;
  contextWindow: number;
  maxOutput: number;
  /** USD per million input tokens. */
  costIn: number;
  /** USD per million output tokens. */
  costOut: number;
}

export interface HomeStatusSnapshot {
  providersConnected: number;
  pinnedCount: number;
  sessionCount: number;
  plugins: Record<string, boolean>;
  tunnel: { status: string; provider: string };
  pairedDevices: number;
  authConfigured: boolean;
  trustedHasLoopback: boolean;
  features: { remoteAccessSafe: boolean };
  models: HomeStatusModelRow[];
  roles: Record<string, string>;
}

/** Top-level `status` keys, in order. Tests pin this list. */
export const HOME_STATUS_FIELDS = [
  "providersConnected",
  "pinnedCount",
  "sessionCount",
  "plugins",
  "tunnel",
  "pairedDevices",
  "authConfigured",
  "trustedHasLoopback",
  "features",
  "models",
  "roles",
] as const satisfies ReadonlyArray<keyof HomeStatusSnapshot>;
