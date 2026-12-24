/**
 * Read/write ~/.pi/agent/auth.json for pi provider credentials.
 * Uses lockfile + atomic write to avoid race conditions with running pi sessions.
 *
 * The OAuth provider list derives from the pi runtime's provider registry
 * (`getOAuthRegistry()`), unioned with any id that already holds a stored
 * `{ type: "oauth" }` credential — so a credential pi wrote for a provider the
 * dashboard has no flow for is still visible and removable. The API-key list
 * derives from the bridge-pushed catalogue (provider-catalogue-cache.ts).
 * See changes: replace-hardcoded-provider-lists, delegate-provider-oauth-to-pi-ai.
 */

import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import {
  detectMethod,
  ENV_MAX_NAME_LENGTH,
  ENV_MAX_VALUE_LENGTH,
  isSecretEnv,
  missingFields,
  validateEnvName,
} from "@blackbelt-technology/pi-dashboard-shared/provider-env-catalog.js";
import type {
  ProviderAuthStatus,
  ProviderEnvVarStatus,
  ProviderKeyCheck,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import {
  PACKAGE_KEY_REQUIRED,
  PACKAGE_NO_CREDENTIAL,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { ENV_MASK_MARKER } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import type { ProviderInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { getLatestCatalogue, isCatalogueReady } from "../package/provider-catalogue-cache.js";
import { readProvidersFromDisk } from "../package/provider-probe.js";
import {
  _resetQuarantineDedupForTests as _resetLockedJsonQuarantineDedup,
  type CheckedJsonRead,
  corruptUnbackedRefusal as corruptUnbackedRefusal_,
  LOCK_OPTIONS,
  type NotPromise,
  readJsonChecked,
  tryReadJson,
  withLockedJsonFile,
  writeJsonAtomic,
} from "./locked-json-file.js";
import {
  getOAuthRegistry,
  type OAuthRegistryEntry,
} from "./provider-auth-handlers.js";
import { getPackageProviderIds, getRegistryRuntime } from "./provider-auth-registry.js";
import { computeReadiness, invalidateReadiness } from "./provider-readiness.js";
import { buildRuntimeCatalogue } from "./runtime-provider-catalogue.js";
import { keyCheckSnapshot } from "./vertex-key-check.js";

// ── Constants ────────────────────────────────────────────────────────────────

const AUTH_DIR = path.join(os.homedir(), ".pi", "agent");
const AUTH_PATH = path.join(AUTH_DIR, "auth.json");

/** pi's api-key credential: `key` and `env` are both optional (pi writes all shapes). */
export type ApiKeyCredential = { type: "api_key"; key?: string; env?: Record<string, string> };
export type OAuthCredential = { type: "oauth"; refresh: string; access: string; expires: number; [k: string]: unknown };
export type AuthCredential = ApiKeyCredential | OAuthCredential;
export type AuthData = Record<string, AuthCredential>;

interface OAuthProviderMeta {
  /** See change: update-pi-core-1-0-adopt-apis (D8). */
  subscription?: boolean;
  id: string;
  name: string;
  flowType: "auth_code" | "device_code";
}

// ── Locked file I/O ──────────────────────────────────────────────────────────
//
// Lock (pi-coupled `LOCK_OPTIONS`, contained compromise, sync-only critical
// section), checked read, quarantine and atomic write live in
// locked-json-file.ts, shared with the plugin credential store. auth.json
// behaviour is unchanged. See changes: fix-provider-auth-lock-contention,
// fix-corrupt-auth-json-500, harden-auth-json-lock-coordination,
// expose-plugin-credential-and-oauth-seams (D1).

const LOG_TAG = "provider-auth";

export { LOCK_OPTIONS };

/**
 * Lock window for the internal OAuth refresh path: pi's 15 s refresh timeout
 * signal plus margin, and below `LOCK_OPTIONS.stale`. Long enough that a proxy
 * request waits out a concurrent pi refresh and adopts its result.
 * See change: harden-auth-json-lock-coordination (D4).
 */
const REFRESH_LOCK_BUDGET_MS = 20_000;
let refreshLockBudgetMs = REFRESH_LOCK_BUDGET_MS;

/** Test seam: shorten the refresh-path lock window; `null` restores the default. */
export function _setRefreshLockBudgetForTests(ms: number | null): void {
  refreshLockBudgetMs = ms ?? REFRESH_LOCK_BUDGET_MS;
}

export interface WithLockOptions {
  /** Window the lock-held condition is retried. Default: the 2 s interactive window. */
  budgetMs?: number;
  /** Pre-create an empty 0600 `auth.json` when absent. The refresh path passes `false`. */
  createIfMissing?: boolean;
  /** Abort the lock-retry wait. See change: collapse-model-proxy-onto-modelruntime. */
  signal?: AbortSignal;
}

/**
 * Run `fn` while holding the auth.json lock. `fn` MUST be synchronous
 * (`NotPromise<T>`); see `withLockedJsonFile`.
 * See change: harden-auth-json-lock-coordination (D2).
 */
export function withLock<T>(fn: () => T & NotPromise<T>, opts: WithLockOptions = {}): Promise<T> {
  return withLockedJsonFile(AUTH_PATH, fn, { ...opts, logTag: LOG_TAG });
}

/** Test seam: clear the quarantine dedup between assertions. */
export function _resetQuarantineDedupForTests(): void {
  _resetLockedJsonQuarantineDedup();
}

function readAuthJsonChecked(): CheckedJsonRead<AuthData> {
  return readJsonChecked<AuthData>(AUTH_PATH, LOG_TAG);
}

export function readAuthJson(): AuthData {
  return readAuthJsonChecked().data;
}

/**
 * Unlocked, non-quarantining read for the request path. `null` = unparseable
 * content (possibly a torn in-place pi write); the caller retries under the
 * lock. See change: collapse-model-proxy-onto-modelruntime (D1).
 */
export function tryReadAuthJson(): AuthData | null {
  const read = tryReadJson<AuthData>(AUTH_PATH);
  return read.ok ? read.data : null;
}

/**
 * Whether auth.json holds an `anthropic` credential of any type. Missing file
 * → false; unparseable or unreadable → undefined (unknown). Checks the key
 * only, never reads or logs the credential value.
 * See change: seed-claude-compat-on-upgrade (design D2).
 */
export function hasAnthropicCredential(): boolean | undefined {
  try {
    const data = tryReadAuthJson();
    return data === null ? undefined : Object.hasOwn(data, "anthropic");
  } catch {
    return undefined;
  }
}

function corruptUnbackedRefusal(): Error {
  return corruptUnbackedRefusal_(AUTH_PATH);
}

function writeAuthJson(data: AuthData, forceMode?: number): void {
  writeJsonAtomic(AUTH_PATH, data, forceMode);
}

// ── Internal OAuth refresh: locked snapshot + compare-and-swap ─────────────
//
// The model proxy refreshes OAuth credentials WITHOUT holding the lock across
// its network call (so interactive writes never starve). Its starting point is
// a locked read (pi writes auth.json in place — an unlocked read can be torn),
// and its persist is a compare-and-swap. Neither ever creates auth.json.
// Messages name the provider and the outcome only, never credential material.
// See change: harden-auth-json-lock-coordination (D3, D4).

/** auth.json holds unparseable content; the refresh declines to proceed. */
export class AuthJsonCorruptError extends Error {
  readonly code = "provider_auth.auth_json_corrupt";
  constructor(provider: string) {
    super(`Cannot refresh OAuth credential for "${provider}": auth.json is corrupt (unparseable content)`);
    this.name = "AuthJsonCorruptError";
  }
}

export type LockedCredentialRead =
  | { outcome: "ok"; credential: OAuthCredential }
  | { outcome: "removed" }
  | { outcome: "replaced" }
  | { outcome: "corrupt" };

const refreshLockOptions = (signal?: AbortSignal): WithLockOptions => ({
  budgetMs: refreshLockBudgetMs,
  createIfMissing: false,
  ...(signal ? { signal } : {}),
});

/** Checked read of the whole file under the bounded refresh-path lock (never creates it). */
export async function readAuthJsonLocked(signal?: AbortSignal): Promise<AuthData> {
  return withLock((): AuthData => readAuthJsonChecked().data, refreshLockOptions(signal));
}

export type StoredCredentialRead =
  | { outcome: "ok"; credential: AuthCredential }
  | { outcome: "absent" }
  | { outcome: "corrupt" };

/**
 * Type-agnostic locked read of one provider's credential (refresh-path
 * window, signal-aware, never creates auth.json). Corrupt bytes are
 * quarantined exactly as on every checked read and reported as `corrupt`.
 * See change: collapse-model-proxy-onto-modelruntime (D1).
 */
export async function readStoredCredentialLocked(
  provider: string,
  signal?: AbortSignal,
): Promise<StoredCredentialRead> {
  return withLock((): StoredCredentialRead => {
    const checked = readAuthJsonChecked();
    if (checked.corrupt) return { outcome: "corrupt" };
    const stored = checked.data[provider];
    return stored ? { outcome: "ok", credential: stored } : { outcome: "absent" };
  }, refreshLockOptions(signal));
}

/**
 * Read one provider's credential under the lock (refresh-path window, never
 * creates auth.json). Never throws on content: corrupt bytes are quarantined
 * by `readAuthJsonChecked` exactly as on every read, and reported as `corrupt`.
 * An absent auth.json reads as `{}` → `removed`. I/O and lock errors propagate.
 */
export async function readCredentialLocked(provider: string): Promise<LockedCredentialRead> {
  return withLock((): LockedCredentialRead => {
    const checked = readAuthJsonChecked();
    if (checked.corrupt) return { outcome: "corrupt" };
    const stored = checked.data[provider];
    if (!stored) return { outcome: "removed" };
    if (stored.type !== "oauth") return { outcome: "replaced" };
    return { outcome: "ok", credential: stored };
  }, refreshLockOptions());
}

export type RefreshedOAuthWrite =
  | { outcome: "written"; credential: OAuthCredential }
  | { outcome: "changed"; credential: OAuthCredential }
  | { outcome: "removed" }
  | { outcome: "replaced" };

/**
 * Compare-and-swap persist of a refreshed OAuth credential. Under the lock,
 * writes `next` only when the stored credential is deep-equal — in EVERY field,
 * opaque ones such as `enterpriseUrl` included — to `snapshot`, the credential
 * the refresh started from. Otherwise nothing is written: disk wins.
 * Absent file / missing key → `removed` (never recreated); non-OAuth →
 * `replaced` (never adopted as a token); corrupt → throws, never written over.
 */
export async function writeRefreshedOAuth(
  provider: string,
  next: OAuthCredential,
  snapshot: OAuthCredential,
  signal?: AbortSignal,
): Promise<RefreshedOAuthWrite> {
  return withLock((): RefreshedOAuthWrite => {
    const checked = readAuthJsonChecked();
    if (checked.corrupt) throw new AuthJsonCorruptError(provider);
    const data = checked.data;
    const stored = data[provider];
    if (!stored) return { outcome: "removed" };
    if (stored.type !== "oauth") return { outcome: "replaced" };
    if (!isDeepStrictEqual(stored, snapshot)) return { outcome: "changed", credential: stored };
    data[provider] = next;
    writeAuthJson(data);
    return { outcome: "written", credential: next };
  }, refreshLockOptions(signal));
}

// ── Public API: write/remove ─────────────────────────────────────────────────

/**
 * Thrown when a credential write would replace a stored credential of a
 * DIFFERENT `type` under the same auth.json key (D2): an api-key save over a
 * stored OAuth login, or a completed OAuth sign-in over a stored api key.
 * Throws rather than returning because `writeCredential` is `void` and every
 * call site ignores return values — a return-valued refusal would be silent.
 * `code` is the stable machine code the client translates; `storedType` names
 * the STORED credential's type (what the caller must remove first).
 * See change: redesign-providers-settings-page (D2).
 */
export class CredentialTypeConflictError extends Error {
  readonly code = "provider_auth.credential_type_conflict";
  readonly provider: string;
  readonly storedType: AuthCredential["type"];

  constructor(provider: string, storedType: AuthCredential["type"], attemptedKind: AuthCredential["type"]) {
    super(
      `"${provider}" already holds a ${storedType} credential. ` +
      `Remove it before writing a ${attemptedKind} credential.`,
    );
    this.name = "CredentialTypeConflictError";
    this.provider = provider;
    this.storedType = storedType;
  }
}

/**
 * Persist one provider credential.
 *
 * Async: the lock wait must not block the server's event loop, so a caller has
 * to await it or the write stops being ordered before whatever follows.
 * See change: fix-provider-auth-lock-contention.
 */
export async function writeCredential(provider: string, credential: AuthCredential): Promise<void> {
  await writeCredentialWith(provider, credential.type, () => credential);
}

/**
 * The ONE locked write body: corrupt-unbacked refusal, quarantine mode, and the
 * cross-type refusal, then `transform(stored)` computes the entry to write.
 * `transform` runs inside the lock and may throw to refuse without writing.
 * See change: add-provider-env-config (D3).
 */
async function writeCredentialWith(
  provider: string,
  /** The type being written; a function decides it from the stored entry (inside the lock). */
  attempted: AuthCredential["type"] | ((stored: AuthCredential | undefined) => AuthCredential["type"]),
  transform: (stored: AuthCredential | undefined) => AuthCredential,
): Promise<AuthCredential> {
  return withLock((): AuthCredential => {
    const checked = readAuthJsonChecked();
    if (checked.corrupt && !checked.quarantined) throw corruptUnbackedRefusal();
    const data = checked.data;
    // D2 — refuse the cross-type clobber. Several UI rows resolve to ONE
    // storage key (`anthropic-api` → `anthropic`), so a different-type write
    // here would silently destroy a stored subscription login or key. Same-type
    // writes (api-key overwrite, OAuth token refresh) are unaffected.
    // See change: redesign-providers-settings-page (D2).
    const stored = Object.hasOwn(data, provider) ? data[provider] : undefined;
    const attemptedType = typeof attempted === "function" ? attempted(stored) : attempted;
    if (stored && stored.type !== attemptedType) {
      throw new CredentialTypeConflictError(provider, stored.type, attemptedType);
    }
    const next = transform(stored);
    data[provider] = next;
    writeAuthJson(data, checked.corrupt ? 0o600 : undefined);
    invalidateReadiness();
    return next;
  });
}

/**
 * Persist a package sign-in result under the lock, keeping the stored `env`
 * (the result's own `env` wins per name). The cross-type refusal of
 * `writeCredentialWith` still applies. See change: settings-fixes-r2 (D14).
 */
export async function writeCredentialMergingEnv(provider: string, credential: AuthCredential): Promise<void> {
  await writeCredentialWith(provider, credential.type, (stored) => {
    type WithEnv = { env?: Record<string, string> };
    const env = { ...((stored as WithEnv | undefined)?.env ?? {}), ...((credential as WithEnv).env ?? {}) };
    const next = { ...credential } as AuthCredential & WithEnv;
    for (const [name, value] of Object.entries(env)) {
      const shown = name.slice(0, ENV_MAX_NAME_LENGTH);
      if (name.length > ENV_MAX_NAME_LENGTH) throw new EnvWriteError("provider_auth.env_value_too_long", { name: shown });
      const err = validateEnvName(provider, name);
      if (err) throw new EnvWriteError(err, { name: shown });
      if (typeof value !== "string") throw new EnvWriteError("provider_auth.env_value_invalid", { name: shown });
      if (value.length > ENV_MAX_VALUE_LENGTH) throw new EnvWriteError("provider_auth.env_value_too_long", { name: shown });
    }
    if (Object.keys(env).length > ENV_MAX_VARS_STORED) throw new EnvWriteError("provider_auth.env_too_many");
    if (Object.keys(env).length > 0) next.env = env;
    return next;
  });
}

/** A refused api-key / `env` write (400). `code` is the client's i18n key. */
export class EnvWriteError extends Error {
  readonly code: string;
  readonly vars?: Record<string, string>;
  constructor(code: string, vars?: Record<string, string>) {
    super(code);
    this.name = "EnvWriteError";
    this.code = code;
    if (vars) this.vars = vars;
  }
}

export interface ApiKeyPatch {
  /** string = replace, `null` = remove, absent = keep. */
  key?: string | null;
  /** Patch: `set` names written, `remove` names deleted, every other name kept. */
  env?: { set?: Record<string, string>; remove?: string[] };
}

const ENV_MAX_VARS_STORED = 64;

/** Whether `key` references `name` as `$NAME` or `${NAME}` (conservative, textual). */
function keyReferences(key: string | undefined, name: string): boolean {
  if (!key) return false;
  return key.includes(`\${${name}}`) || new RegExp(`\\$${name}(?![A-Za-z0-9_])`).test(key);
}

/**
 * Merge an api-key write into the stored credential under the auth.json lock
 * (D3). The caller validated names/values statelessly (D4); the checks that
 * need the stored entry run here: `nothing_to_save`, `env_key_reference`,
 * `env_too_many`. The patch is applied onto a null-prototype object.
 * Returns the written entry and whether the key changed.
 */
export async function mergeApiKeyCredential(
  provider: string,
  patch: ApiKeyPatch,
): Promise<{ credential: ApiKeyCredential; keyChanged: boolean }> {
  let keyChanged = false;
  const credential = await writeCredentialWith(provider, "api_key", (storedAny) => {
    // Cross-type entries were refused before the transform runs.
    const stored = storedAny as ApiKeyCredential | undefined;
    const set = patch.env?.set ?? {};
    const remove = patch.env?.remove ?? [];
    const setNames = Object.keys(set);
    const emptyPatch = setNames.length === 0 && remove.length === 0;
    if (patch.key === undefined && emptyPatch) {
      // An empty `env` object creates a bare entry only when nothing is stored
      // (Bedrock Host login); otherwise there is nothing to save.
      if (stored || patch.env === undefined) throw new EnvWriteError("provider_auth.nothing_to_save");
    }
    if (patch.key === null && !stored && setNames.length === 0) {
      throw new EnvWriteError("provider_auth.nothing_to_save");
    }
    const nextKey = patch.key === undefined ? stored?.key : (patch.key ?? undefined);
    for (const name of remove) {
      if (keyReferences(nextKey, name)) throw new EnvWriteError("provider_auth.env_key_reference", { name });
    }
    const env: Record<string, string> = Object.create(null);
    for (const [n, v] of Object.entries(stored?.env ?? {})) env[n] = v;
    for (const n of remove) delete env[n];
    for (const n of setNames) env[n] = set[n];
    if (Object.keys(env).length > ENV_MAX_VARS_STORED) throw new EnvWriteError("provider_auth.env_too_many");
    const next: ApiKeyCredential = { ...(stored ?? {}), type: "api_key" };
    delete next.key;
    delete next.env;
    if (nextKey !== undefined) next.key = nextKey;
    if (Object.keys(env).length > 0) next.env = env;
    keyChanged = nextKey !== stored?.key;
    return next;
  });
  return { credential: credential as ApiKeyCredential, keyChanged };
}

/** Rules of a package provider's credential write. See change: package-provider-setup (D2). */
export interface PackageCredentialRules {
  /** pi built the provider's API-key login (`form: key`): a result without a key is refused. */
  keyRequired: boolean;
  /** The provider offers no API-key method but OAuth: with nothing stored, a write is refused. */
  oauthOnly: boolean;
}

/**
 * Patch a package provider's stored credential under the lock (D2). The mask marker as the key or a
 * variable value keeps the stored value. A stored OAuth credential takes variables only (tokens kept);
 * a `key` for it is a type conflict (409). Refusals (`EnvWriteError`): `package_key_required` (first),
 * `package_no_credential`, `nothing_to_save`, `env_too_many`. The caller validated names / values.
 */
export async function writePackageCredential(
  provider: string,
  patch: ApiKeyPatch,
  rules: PackageCredentialRules,
): Promise<AuthCredential> {
  const keepMasked = (value: string, stored: string | undefined) => (value === ENV_MASK_MARKER ? stored : value);
  const patchEnv = (storedEnv: Record<string, string> | undefined): Record<string, string> => {
    const env: Record<string, string> = Object.create(null);
    for (const [n, v] of Object.entries(storedEnv ?? {})) env[n] = v;
    for (const n of patch.env?.remove ?? []) delete env[n];
    for (const [n, v] of Object.entries(patch.env?.set ?? {})) {
      const next = keepMasked(v, storedEnv?.[n]);
      if (next === undefined) delete env[n];
      else env[n] = next;
    }
    if (Object.keys(env).length > ENV_MAX_VARS_STORED) throw new EnvWriteError("provider_auth.env_too_many");
    return env;
  };
  return writeCredentialWith(
    provider,
    // A key (value or null) is always an api-key write; variables alone follow the stored type.
    (stored) => (patch.key === undefined && stored?.type === "oauth" ? "oauth" : "api_key"),
    (stored) => {
      if (stored?.type === "oauth") {
        const env = patchEnv(stored.env as Record<string, string> | undefined);
        const next: OAuthCredential = { ...stored };
        delete next.env;
        if (Object.keys(env).length > 0) next.env = env;
        return next;
      }
      const storedKey = (stored as ApiKeyCredential | undefined)?.key;
      const nextKey = patch.key === undefined ? storedKey : patch.key === null ? undefined : keepMasked(patch.key, storedKey);
      const env = patchEnv((stored as ApiKeyCredential | undefined)?.env);
      if (rules.keyRequired && !nextKey) throw new EnvWriteError(PACKAGE_KEY_REQUIRED);
      if (!stored && rules.oauthOnly) throw new EnvWriteError(PACKAGE_NO_CREDENTIAL);
      if (!nextKey && Object.keys(env).length === 0) throw new EnvWriteError("provider_auth.nothing_to_save");
      const next: ApiKeyCredential = { type: "api_key" };
      if (nextKey !== undefined) next.key = nextKey;
      if (Object.keys(env).length > 0) next.env = env;
      return next;
    },
  );
}

/**
 * Persist an API-key credential only when the provider holds NO credential. The
 * absence check and the write share one lock acquisition, so a credential saved
 * concurrently through Settings → Providers is never overwritten. Used by the
 * legacy settings.json key move. See change: pi-settings-full-coverage (D4).
 */
export async function writeCredentialIfAbsent(provider: string, credential: ApiKeyCredential): Promise<"written" | "exists"> {
  return withLock(() => {
    const checked = readAuthJsonChecked();
    if (checked.corrupt && !checked.quarantined) throw corruptUnbackedRefusal();
    const data = checked.data;
    if (Object.hasOwn(data, provider)) return "exists" as const;
    data[provider] = credential;
    writeAuthJson(data, checked.corrupt ? 0o600 : undefined);
    return "written" as const;
  });
}

/**
 * Snapshot of auth.json under the bounded lock (never creates it), reporting
 * `corrupt` instead of hiding it — the legacy-credential plan treats a corrupt
 * file as "cannot be relied on". See change: pi-settings-full-coverage (D4).
 */
export async function readAuthSnapshotLocked(signal?: AbortSignal): Promise<{ data: AuthData; corrupt: boolean }> {
  return withLock(() => {
    const checked = readAuthJsonChecked();
    return { data: checked.data, corrupt: checked.corrupt };
  }, refreshLockOptions(signal));
}

/** Remove one provider credential. Async — see `writeCredential`.
 *
 *  `expectedKind` carries the kind of the UI row the removal was addressed to
 *  ("oauth" for a handler id, "api_key" otherwise — including an `<id>-api`
 *  twin). A stored credential of a DIFFERENT type refuses the same way a write
 *  does (D2/X2): a delete addressed to the api-key row must not revoke the
 *  sibling's OAuth login. Removing the credential the row owns — or removing
 *  when nothing is stored — succeeds. Omitting `expectedKind` keeps the
 *  unguarded legacy behavior for any caller that has no row kind.
 */
export async function removeCredential(
  provider: string,
  expectedKind?: AuthCredential["type"],
  opts: Pick<WithLockOptions, "createIfMissing" | "signal"> & {
    /** Called inside the lock, once, only when a stored credential was actually deleted (the DELETE
     *  route audits from it, so the audit decision is atomic with the removal). */
    onRemoved?: () => void;
  } = {},
): Promise<void> {
  // `createIfMissing: false` (the runtime credential store's delete) leaves an
  // absent auth.json absent: nothing to remove, nothing written.
  // See change: collapse-model-proxy-onto-modelruntime (D1).
  await withLock(() => {
    const checked = readAuthJsonChecked();
    if (checked.corrupt && !checked.quarantined) throw corruptUnbackedRefusal();
    const data = checked.data;
    const stored = data[provider];
    if (stored && expectedKind && stored.type !== expectedKind) {
      throw new CredentialTypeConflictError(provider, stored.type, expectedKind);
    }
    if (opts.createIfMissing === false && !stored && !checked.corrupt) return;
    delete data[provider];
    writeAuthJson(data, checked.corrupt ? 0o600 : undefined);
    invalidateReadiness();
    if (stored) opts.onRemoved?.();
  }, opts);
}

// ── Pure status builder (testable) ───────────────────────────────────────────

/**
 * Every id treated as an OAuth row: the runtime registry ∪ any id already
 * holding a stored `{ type: "oauth" }` credential.
 *
 * `_buildAuthStatus`, `resolveAuthJsonKey` and the DELETE route's row-kind
 * check all read THIS ONE union, so a row's kind cannot differ between "what
 * the list shows" and "what a removal addresses". A credential pi wrote for a
 * provider the dashboard has no flow for is therefore visible and removable,
 * not invisible-and-stuck.
 * See change: delegate-provider-oauth-to-pi-ai (D1).
 */
export function oauthIdSet(authData: AuthData = readAuthJson()): Set<string> {
  return oauthIdsFrom(getOAuthRegistry(), authData);
}

/**
 * The same union, from an EXPLICIT registry — keeps `_buildAuthStatus` pure and
 * testable while the production call site ({@link oauthIdSet}) reads the live
 * one. The two must agree: in production `oauthEntries` IS the live registry.
 */
export function oauthIdsFrom(
  entries: readonly OAuthRegistryEntry[],
  authData: AuthData,
): Set<string> {
  const ids = new Set(entries.map((e) => e.id));
  for (const [id, cred] of Object.entries(authData)) {
    if (cred?.type === "oauth") ids.add(id);
  }
  return ids;
}

/**
 * A permanent key obtained through an OAuth handshake (what OpenRouter issues)
 * stores `refresh: ""` and a meaningless `expires`. Emit `null` so clients
 * apply ONE null-check instead of provider-specific knowledge.
 * See change: delegate-provider-oauth-to-pi-ai (D4).
 */
function oauthRowExpires(cred: OAuthCredential): number | null {
  return cred.refresh ? cred.expires : null;
}

/**
 * Pure derivation of `ProviderAuthStatus[]` from auth.json data, the
 * bridge-pushed provider catalogue, and the OAuth registry.
 * No I/O. See change: replace-hardcoded-provider-lists.
 */
export function _buildAuthStatus(
  catalogue: ProviderInfo[],
  authData: AuthData,
  oauthEntries: OAuthRegistryEntry[],
  opts: AuthStatusInputs = {},
): ProviderAuthStatus[] {
  const statuses: ProviderAuthStatus[] = [];
  const oauthIds = oauthIdsFrom(oauthEntries, authData);
  /** auth.json keys a catalogue api-key row already covers. */
  const apiRowKeys = new Set<string>();
  // Package providers are listed as package providers (their stored credential
  // on the package entry), never as a Connected / API-key row.
  // See change: package-registered-provider-loading (D6).
  const packageIds = new Set(opts.packageProviderIds ?? []);

  const pushOAuthRow = (
    id: string,
    name: string,
    flowType: "auth_code" | "device_code",
    subscription?: boolean,
  ): void => {
    const cred = authData[id];
    // `subscription` only when the registry knows it (an unknown stored id
    // leaves it absent → the client's "Subscription" default).
    const sub = subscription === undefined ? {} : { subscription };
    if (cred?.type === "oauth") {
      statuses.push({
        id,
        name,
        flowType,
        authenticated: true,
        expires: oauthRowExpires(cred),
        configured: true,
        source: "stored",
        ...sub,
      });
    } else {
      statuses.push({ id, name, flowType, authenticated: false, configured: false, ...sub });
    }
  };

  // OAuth rows from the runtime registry.
  const registryIds = new Set<string>();
  const signInOnlyIds = new Set(oauthEntries.filter((e) => e.apiKeyLogin === false).map((e) => e.id));
  for (const entry of oauthEntries) {
    registryIds.add(entry.id);
    pushOAuthRow(entry.id, entry.name, entry.flowType, entry.subscription);
  }

  // Stored OAuth credentials the registry does not list: written by pi (or an
  // older dashboard) for a provider with no dashboard flow. Still connected —
  // and still removable — just not re-loginable from here.
  for (const [id, cred] of Object.entries(authData)) {
    if (cred?.type !== "oauth" || registryIds.has(id) || packageIds.has(id)) continue;
    pushOAuthRow(id, id, "device_code");
  }

  // API-key rows from bridge-pushed catalogue.
  // Skip custom providers (registered via pi.registerProvider() from
  // ~/.pi/agent/providers.json) — those are managed by the dedicated
  // LLM Providers settings section. OAuth rows for custom providers
  // were already emitted above when the OAuth handler registry has
  // a matching id.
  for (const entry of catalogue) {
    if (entry.custom || packageIds.has(entry.id)) continue;
    const hasOAuthCollision = oauthIds.has(entry.id);
    const uiId = hasOAuthCollision ? `${entry.id}-api` : entry.id;
    const displayName = hasOAuthCollision
      ? `${entry.displayName} (API Key)`
      : entry.displayName;
    const authJsonKey = entry.id;
    const cred = authData[authJsonKey];
    // Any stored api-key credential counts — key, env, both or neither (D5).
    const hasStoredKey = cred?.type === "api_key";
    // D1 — one rule for EVERY api-key row, twin or not.
    //
    // `source: "stored"` is excluded as catalogue evidence because a stored
    // credential of ANY kind sets `entry.configured` with `source: "stored"`.
    // Without the exclusion, an OAuth credential on a catalogue id with no
    // dashboard handler emits a phantom `api_key` row — `configured: true`, no
    // `maskedKey` — whose Remove would delete that OAuth credential.
    // `hasStoredKey` already covers every stored api-*key* credential, so the
    // exclusion loses nothing.
    //
    // `source == null` is likewise not evidence: the bridge's fallback branch
    // sets `configured` with no `source`, and treating `undefined !== "stored"`
    // as evidence would reopen the clobber against an older pi.
    const rowConfigured =
      hasStoredKey ||
      !!entry.ambient ||
      (entry.configured && entry.source != null && entry.source !== "stored");
    // pi cannot use a key for a sign-in-only provider, and a saved one blocks the real
    // sign-in: offer no row, but keep a configured one so its key can be removed.
    // See change: update-pi-core-1-11-adopt-apis (D6).
    if (!rowConfigured && signInOnlyIds.has(entry.id)) continue;

    // D7 — an environment credential pi resolves ITSELF, with no key variable
    // (e.g. Anthropic workload identity federation), counts as authenticated
    // like `ambient`. pi labels EVERY environment credential (an env-var row's
    // label is the var name), so the rule is gated on "no envVar, not ambient".
    // See change: update-pi-core-1-0-adopt-apis.
    const envLabelAuth =
      !hasStoredKey &&
      entry.configured &&
      entry.source === "environment" &&
      !!entry.authLabel &&
      !entry.envVar &&
      !entry.ambient;

    const row: ProviderAuthStatus = {
      id: uiId,
      name: displayName,
      flowType: "api_key",
      authenticated: hasStoredKey || !!entry.ambient || envLabelAuth,
      configured: rowConfigured,
    };
    // `source` mirrors the catalogue's evidence whenever the row is configured
    // by it; `stored` evidence sets it through `hasStoredKey` instead.
    //
    // A STORED key outranks the catalogue's own `source`. pi-ai reports
    // `source: "environment"` whenever the env var is also set, so a provider
    // with BOTH a key in auth.json and the env var exported would otherwise be
    // labelled `environment` while carrying a `maskedKey` — contradicting the
    // status contract, which reserves `stored` for auth.json-backed rows.
    if (hasStoredKey) row.source = "stored";
    else if (rowConfigured && entry.source != null) row.source = entry.source;
    if (hasStoredKey) {
      addStoredApiKeyFields(row, authJsonKey, cred as ApiKeyCredential, opts);
    } else if (entry.ambient) {
      row.maskedKey = "(ambient)";
    }
    if (entry.envVar) row.envVar = entry.envVar;
    if (entry.ambient) row.ambient = true;
    if (rowConfigured && entry.source === "environment" && entry.authLabel) row.authLabel = entry.authLabel;
    statuses.push(row);
    apiRowKeys.add(authJsonKey);
  }

  // Stored api-key credentials no catalogue row covers (a provider outside the
  // catalogue, an extension-registered one): still listed, so they can be
  // removed. Custom endpoints stay with their own section (D5).
  const customIds = new Set([...(opts.customIds ?? []), ...catalogue.filter((e) => e.custom).map((e) => e.id)]);
  for (const [id, cred] of Object.entries(authData)) {
    if (cred?.type !== "api_key" || apiRowKeys.has(id) || customIds.has(id) || packageIds.has(id)) continue;
    const uiId = oauthIds.has(id) ? `${id}-api` : id;
    const row: ProviderAuthStatus = {
      id: uiId,
      name: oauthIds.has(id) ? `${id} (API Key)` : id,
      flowType: "api_key",
      authenticated: true,
      configured: true,
      source: "stored",
    };
    addStoredApiKeyFields(row, id, cred, opts);
    statuses.push(row);
  }

  return statuses;
}

/** Precomputed, I/O-derived inputs `_buildAuthStatus` stays pure over (D5). */
export interface AuthStatusInputs {
  /** pi readiness by auth.json key (absent = unknown). */
  readiness?: ReadonlyMap<string, boolean>;
  /** Vertex key-check results by auth.json key (D8). */
  keyChecks?: ReadonlyMap<string, ProviderKeyCheck>;
  /** Ids registered from `providers.json` (custom endpoints). */
  customIds?: Iterable<string>;
  /** Package provider ids (loader-owned and session-reported): no row of any kind. */
  packageProviderIds?: Iterable<string>;
}

function maskKey(key: string): string {
  return key.length >= 12 ? `${key.slice(0, 5)}...${key.slice(-3)}` : "****";
}

/**
 * Fields of a row backed by a stored api-key credential: `maskedKey` (only with
 * a key), masked `env`, `piReady`, detected `method`, `missing` (only when pi
 * says not ready) and `keyCheck`. Values never leave the server for secret,
 * uncatalogued or userinfo-URL variables. See change: add-provider-env-config (D5).
 */
function addStoredApiKeyFields(
  row: ProviderAuthStatus,
  authJsonKey: string,
  cred: ApiKeyCredential,
  opts: AuthStatusInputs,
): void {
  if (typeof cred.key === "string" && cred.key) row.maskedKey = maskKey(cred.key);
  const env = cred.env && typeof cred.env === "object" ? cred.env : {};
  const names = Object.keys(env);
  if (names.length > 0) {
    row.env = names.map((name): ProviderEnvVarStatus => {
      const value = typeof env[name] === "string" ? env[name] : "";
      return isSecretEnv(authJsonKey, name, value) ? { name, secret: true } : { name, value };
    });
  }
  const piReady = opts.readiness?.get(authJsonKey);
  if (piReady !== undefined) row.piReady = piReady;
  const method = detectMethod(authJsonKey, { hasKey: !!cred.key, env });
  if (method) {
    row.method = method.id;
    if (piReady === false) row.missing = missingFields(method, env);
  }
  const keyCheck = opts.keyChecks?.get(authJsonKey);
  if (keyCheck) row.keyCheck = keyCheck;
}

// ── Public API: status / OAuth meta / id resolution ─────────────────────────

/**
 * The catalogue the api-key rows derive from: the bridge's push when held,
 * else a fallback built from the server's own runtime (never stored), else
 * `[]`. See change: fix-provider-catalogue-first-run (D2).
 */
export async function resolveCatalogue(): Promise<ProviderInfo[]> {
  if (isCatalogueReady()) return getLatestCatalogue();
  return buildRuntimeCatalogue(getRegistryRuntime(), {
    customIds: Object.keys(readProvidersFromDisk()),
    packageIds: getPackageProviderIds(),
    authData: tryReadAuthJson(),
    env: process.env,
  });
}

/**
 * Status with pi readiness (bounded, cached per auth.json stamp) and the
 * in-memory Vertex key checks. See change: add-provider-env-config (D5, D8).
 */
export async function getAuthStatus(): Promise<ProviderAuthStatus[]> {
  const authData = readAuthJson();
  const [catalogue, readiness] = await Promise.all([
    resolveCatalogue(),
    computeReadiness(authData, { runtime: getRegistryRuntime(), authPath: AUTH_PATH }),
  ]);
  return _buildAuthStatus(catalogue, authData, getOAuthRegistry(), {
    readiness,
    keyChecks: keyCheckSnapshot(),
    customIds: Object.keys(readProvidersFromDisk()),
    packageProviderIds: getPackageProviderIds(),
  });
}

export function getOAuthProvidersMeta(
  entries: readonly OAuthRegistryEntry[] = getOAuthRegistry(),
): OAuthProviderMeta[] {
  return entries.map((e) => ({
    id: e.id,
    name: e.name,
    flowType: e.flowType,
    subscription: e.subscription,
  }));
}

/**
 * Resolve a UI provider ID to the auth.json key.
 *
 * The catalogue encodes API-key rows with `<id>-api` suffix when an
 * OAuth handler exists for the same id. This unwraps the suffix back
 * to the underlying auth.json key. OAuth ids pass through unchanged
 * (their UI id == their auth.json key). Unknown ids pass through too,
 * matching the previous behavior.
 */
export function resolveAuthJsonKey(providerId: string): string {
  // <id>-api suffix → strip suffix iff the bare id is an OAuth id.
  if (providerId.endsWith("-api")) {
    const bare = providerId.slice(0, -"-api".length);
    if (oauthIdSet().has(bare)) return bare;
  }
  return providerId;
}
