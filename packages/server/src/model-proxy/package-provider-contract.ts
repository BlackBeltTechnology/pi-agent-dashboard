/**
 * Contract between the global package provider loader (`package-provider-loader.ts`)
 * and the internal registry (`internal-registry.ts`), the ONLY writer of the
 * server runtime's provider map (design D4).
 *
 * - The loader owns package state: which groups loaded, what each registered
 *   (including late registrations), last good registrations of failed groups.
 *   It exposes that as a {@link PackageProviderSource}.
 * - The registry reads the source on every reconcile, computes the desired map
 *   (built-in blocks + custom providers first, then package registrations under
 *   the name guard and the command rule), applies it, and reports per-name
 *   outcomes as {@link PackageProviderApplyState}.
 *
 * See change: package-registered-provider-loading (D4).
 */
import type { PackageProviderWarning } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";

/** pi `ProviderConfigInput` as a package registered it (kept as given; never re-projected). */
export interface PackageProviderConfig {
  name?: string;
  baseUrl?: string;
  apiKey?: string;
  api?: string;
  headers?: Record<string, string>;
  authHeader?: boolean;
  oauth?: unknown;
  models?: Array<{ id: string; name?: string; headers?: Record<string, string>; [k: string]: unknown }>;
  refreshModels?: (...args: unknown[]) => Promise<unknown[]>;
  [k: string]: unknown;
}

/**
 * A complete pi `Provider` object a package registered with `pi.registerProvider(provider)`
 * (shape-gated by the loader: `auth`, `getModels` and `streamSimple` present). Handed to the
 * runtime as given, never copied.
 */
export interface NativeProviderLike {
  id: string;
  name?: string;
  baseUrl?: string;
  /** Provider headers; `$NAME` references are inputs (package-provider-setup D1). */
  headers?: Record<string, string>;
  auth: { oauth?: { name?: string; login?: unknown }; apiKey?: { name?: string; login?: unknown } };
  getModels(): readonly { id: string; name?: string; headers?: Record<string, string>; [k: string]: unknown }[];
  streamSimple: (...args: never[]) => unknown;
}

/**
 * One registration. `native` set = a complete provider object (kind `native`, `config` is an
 * empty placeholder never read); otherwise a name + configuration registration.
 */
export interface PackageRegistration {
  name: string;
  config: PackageProviderConfig;
  native?: NativeProviderLike;
}

/** One load group (one npm/git package source, or one `local` / `auto` entry path). */
export interface PackageGroupSnapshot {
  /** Stable id (the package source, or the entry path). */
  groupId: string;
  /** Human label shown as the provider's owner (`npm:@acme/pi-provider`). */
  label: string;
  /** Current registrations, in registration order (latest config per name). */
  registrations: readonly PackageRegistration[];
}

/** What the registry reads on every reconcile. Group order = first-load order. */
export interface PackageProviderSource {
  getGroups(): readonly PackageGroupSnapshot[];
}

/** Per-name outcome of the last reconcile. */
export interface PackageProviderApplyState {
  name: string;
  groupId: string;
  /** True when the package's config is in effect on the runtime. */
  applied: boolean;
  /** Why it is not applied (or, for `rejected`, why the new config was refused). */
  warning?: PackageProviderWarning;
  /** ISO time this name's config was last applied successfully. */
  lastGoodAt?: string;
}

/**
 * The package-facing slice of `InternalRegistry` (it `implements` this).
 * `registry-singleton.ts` wires the source in via `setPackageProviderSource()`
 * BEFORE constructing the registry, and exposes `reconcilePackageProviders()`
 * (awaits the lazily built registry, then `reconcilePackages()`), which the
 * loader calls after every run and every late registration.
 */
export interface PackageProviderRegistry {
  /** Recompute the desired map from the source and apply it (sync). Also runs inside every providers.json/models.json projection. */
  reconcilePackages(): void;
  /** Per-name outcome of the last reconcile, for every name any group registers. */
  getPackageApplyStates(): readonly PackageProviderApplyState[];
  /** Names whose package config is currently applied on the runtime. */
  getAppliedPackageProviderIds(): ReadonlySet<string>;
}
