/**
 * Wire types for providers that pi packages register (`pi.registerProvider()`).
 *
 * - `GET /api/package-providers` → {@link PackageProvidersResponse}
 * - `POST /api/package-providers/refresh` → 202 {@link PackageProvidersRefreshAccepted}
 * - broadcast {@link PackageProvidersChangedMessage}
 *
 * Never carries a literal key or header value.
 * See change: package-registered-provider-loading (design D8).
 */

/** Global package load state. */
export type PackageProviderLoadState = "idle" | "loading" | "ready" | "failed";

/**
 * Where a package provider comes from:
 * - `package` — registered by the server's own global package load;
 * - `session` — reported by a running session and not otherwise known (folder provider).
 */
export type PackageProviderOrigin = "package" | "session";

/** Who holds a provider name that a package also registered. */
export type PackageProviderOwnerKind = "builtin" | "models_json" | "providers_json" | "package";

/**
 * Why a package registration is not applied on the server:
 * - `name_taken` — a built-in, `models.json`, `providers.json` provider or another package holds the name;
 * - `command_value` — its key, a provider header or a model header is a `!command`;
 * - `rejected` — pi refused the registration (the last good config stays in effect).
 */
export type PackageProviderWarning =
  | { kind: "name_taken"; ownerKind: PackageProviderOwnerKind; owner: string }
  | { kind: "command_value"; field: string }
  | { kind: "rejected"; error: string };

/** Kind of an auth method a package provider offers with a login. */
export type PackageProviderAuthKind = "oauth" | "api_key";

export interface PackageProviderAuthMethod {
  kind: PackageProviderAuthKind;
  /** Display name (`Acme`, `API key`). */
  name: string;
}

export interface PackageProviderModel {
  id: string;
  name?: string;
}

export interface PackageProviderEntry {
  /** Provider id (`acme-llm`). */
  id: string;
  displayName: string;
  origin: PackageProviderOrigin;
  /** Owning package source / group label (`npm:@acme/pi-provider`) — origin `package` only. */
  source?: string;
  /** Folder of the reporting session — origin `session` only. */
  cwd?: string;
  models: PackageProviderModel[];
  /**
   * Where the key comes from, never the key itself: an env variable name (`ACME_API_KEY`),
   * `"set by the package"` (a literal), `"stored credential"` (auth.json),
   * `"resolved by the package"` (a native provider that reports itself configured) or `"none"`.
   */
  keySource: string;
  /** Environment variables `keySource` names that are unset in the server's environment. */
  keySourceUnset?: string[];
  baseUrl?: string;
  api?: string;
  /** Set when the registration is not applied on the server. */
  warning?: PackageProviderWarning;
  /** Package source holding the name, when `warning.kind === "name_taken"` by another package. */
  owner?: string;
  /** ISO time the provider's registration was last applied successfully. */
  lastGoodAt?: string;
  /** Last `refreshModels` error; the previous models stay listed. */
  refreshError?: string;
  /** auth.json holds a credential (api key or OAuth) for this provider id. */
  storedCredential: boolean;
  /** Type of the credential auth.json holds for this provider id. */
  storedCredentialType?: PackageProviderAuthKind;
  /** Auth methods with a login the runtime offers (global entries only). */
  authMethods?: PackageProviderAuthMethod[];
  /** True when the provider registered an OAuth sign-in (sign in with `/login <id>` in a session). */
  hasOAuth?: boolean;
  /** True when the provider implements `refreshModels`. */
  canRefresh?: boolean;
}

export interface PackageLoadFailure {
  /** Package source / group label. */
  source: string;
  error: string;
}

export interface PackageLoadSkipped {
  /** Package source, or a virtual model / invalid native provider the server does not apply. */
  source: string;
  reason: "not_installed" | "native_invalid" | "virtual_model" | string;
  /** Name of the skipped native provider / virtual model, when applicable. */
  name?: string;
}

export interface PackageProvidersResponse {
  state: PackageProviderLoadState;
  /** ISO time of the last finished run. */
  finishedAt?: string;
  /** Error that failed the whole run (state `failed`). */
  error?: string;
  failures: PackageLoadFailure[];
  skipped: PackageLoadSkipped[];
  /** Package sources whose load exceeded the per-package budget. */
  timedOut: string[];
  providers: PackageProviderEntry[];
}

export interface PackageProvidersRefreshAccepted {
  queued: true;
}

/** Broadcast after a run (or a session report) changed the package provider set or the load state. */
export interface PackageProvidersChangedMessage {
  type: "package_providers_changed";
  state: PackageProviderLoadState;
  /** Provider ids added since the previous broadcast. */
  added: string[];
  /** Provider ids removed since the previous broadcast. */
  removed: string[];
  /** Package operation ids this run covered (`package_operation_complete.operationId`). */
  operationIds: string[];
}
