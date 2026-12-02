/**
 * Shared contract for provider "Advanced settings": one provider's pi
 * `models.json` block (or a `providers.json` entry `block`), the routes that
 * read/write it, and the copy fields of a `providers.json` entry.
 *
 * Routes (all `operate` tier):
 *   - `GET  /api/provider-overrides/:provider` → `ProviderOverrideRead`
 *   - `PUT  /api/provider-overrides/:provider` body `ProviderOverrideWrite`
 *        → `ProviderOverrideWriteOk` | `ProviderOverrideRefusal`
 *   - `GET  /api/providers/:name` → `ProviderEntryRead`
 *   - `PATCH /api/providers/:name` accepts `block`, `copyOf` (create only),
 *        `revision` beside the legacy `baseUrl`/`apiKey`/`api`.
 *
 * Refusal codes are `provider_overrides.<code>` on the override routes and
 * `providers.<code>` on the `PATCH /api/providers/:name` block path, except the
 * shared loop-guard code `RECURSIVE_PROXY` which is unprefixed.
 *
 * See change: add-provider-advanced-settings.
 */

/** Mask shown in place of a literal secret value (header, apiKey, userinfo, query value). */
export const ENV_MASK_MARKER = "••••••••";

/** Raw request-body cap for block writes, counted before parsing (bytes). */
export const PROVIDER_BLOCK_MAX_BYTES = 262144;

/** Per-model override fields (pi `modelOverrides.<id>`); other pi fields pass through. */
export interface ProviderModelOverride {
  name?: string;
  contextWindow?: number;
  maxTokens?: number;
  reasoning?: boolean;
  input?: string[];
  headers?: Record<string, string>;
  compat?: Record<string, unknown>;
  [key: string]: unknown;
}

/** An added model (pi `models[]` entry); other pi fields pass through. */
export interface ProviderModelDefinition extends ProviderModelOverride {
  id: string;
  api?: string;
  baseUrl?: string;
}

/** One provider's `models.json` block as pi documents it. Unknown fields are kept verbatim. */
export interface ProviderBlock {
  baseUrl?: string;
  api?: string;
  apiKey?: string;
  headers?: Record<string, string>;
  authHeader?: boolean;
  compat?: Record<string, unknown>;
  modelOverrides?: Record<string, ProviderModelOverride>;
  models?: ProviderModelDefinition[];
  [key: string]: unknown;
}

/** Why a block is read-only (also the 409 code of a refused PUT). */
export type ProviderOverrideReadOnlyReason =
  | "provider_overrides.has_comments"
  | "provider_overrides.set_by_extension"
  | "provider_overrides.unreadable"
  | "provider_overrides.legacy_shape"
  | "provider_overrides.invalid_before";

export interface ProviderOverrideRead {
  /** pi's provider id the block belongs to (a split API-key row id `<id>-api` resolves to `<id>`). */
  provider: string;
  /** Masked block; `{}` when the provider has none. */
  block: ProviderBlock;
  /** Hash of the stored (unmasked) block; echo it on PUT. */
  revision: string;
  writable: boolean;
  reason?: ProviderOverrideReadOnlyReason;
}

export interface ProviderOverrideWrite {
  /** Block to store; masked values are restored server-side. `{}` removes the block. */
  block: ProviderBlock;
  revision: string;
}

export interface ProviderOverrideWriteOk {
  success: true;
  block: ProviderBlock;
  revision: string;
}

export interface ProviderOverrideRefusal {
  success: false;
  /** e.g. `provider_overrides.stale_revision`, `providers.orphan_mask`, `RECURSIVE_PROXY`. */
  code: string;
  /** Human message; for `rejected_by_pi` this is pi's own message. */
  error: string;
}

/** A `providers.json` entry as read through `GET /api/providers/:name`. */
export interface ProviderEntryRead {
  name: string;
  baseUrl: string;
  /** Legacy sentinel `***` when a key is stored. */
  apiKey: string;
  api: string;
  /** Present on copies: the built-in provider id this entry copies. */
  copyOf?: string;
  /** Copies: the user's display name (stored as entry field `name`); the row reads `<base> · <displayName>`. */
  displayName?: string;
  /** Masked like `ProviderOverrideRead.block`; never holds `baseUrl`/`apiKey`/`api` on a non-copy entry. */
  block?: ProviderBlock;
  revision: string;
}
