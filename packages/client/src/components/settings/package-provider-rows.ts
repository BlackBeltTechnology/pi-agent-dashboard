/**
 * Package provider ⇄ built-in dialog twin rows.
 *
 * `ProviderAddDialog` / `ProviderEditDialog` speak `ProviderAuthStatus` rows. A package provider's auth methods
 * become the same twin rows a built-in gets (`<id>` for the sign-in method, `<id>-api` for the API-key method),
 * carrying an explicit way back to the entry (`pkg.entryId`, never an `-api` regex) and `packageForm`.
 * Rows stay client-side: package providers are not in the OAuth registry or `/api/provider-auth/status`.
 *
 * See change: package-provider-setup (D3).
 */
import type {
  PackageProviderCredentialView,
  PackageProviderEntry,
  PackageProviderInput,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import type { ProviderAuthStatus } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";

/** Where a twin row leads back to. */
export interface PackageRowInfo {
  /** The package entry's provider id (the id every package write uses). */
  entryId: string;
  /** The auth method the row stands for; absent for a provider with no method (JSON / facts only). */
  method?: "oauth" | "api_key";
  /** Variables the registration references. */
  inputs: PackageProviderInput[];
  /** Session-reported entry: writes go to the generic key route, no package routes. */
  generic?: boolean;
  /** Edit row: the entry has a stored credential (a session-reported provider shows no masked view of it). */
  storedCredential?: boolean;
}

export type PackageAuthRow = ProviderAuthStatus & {
  /** `api_key` rows: `key` collects a key; `prompts` runs the provider's own questions in the sign-in pane. */
  packageForm?: "key" | "prompts";
  pkg?: PackageRowInfo;
  /** Picker note when the stored credential type rules this row out. */
  suppressedReason?: string;
};

export const isPackageRow = (row: ProviderAuthStatus): row is PackageAuthRow & { pkg: PackageRowInfo } =>
  (row as PackageAuthRow).pkg !== undefined;

/** True once the entry counts as set up (`setUp`, falling back to a stored credential on an older server). */
export const isSetUp = (e: PackageProviderEntry): boolean => e.warning === undefined && (e.setUp ?? e.storedCredential);

const keyInput = (e: PackageProviderEntry) => e.inputs?.find((i) => i.from === "key" && !i.reserved);

/** The twin rows Needs setup opens the Add dialog with. Never `configured`; the stored type suppresses the other row. */
export function addRows(entry: PackageProviderEntry): PackageAuthRow[] {
  const inputs = entry.inputs ?? [];
  if (entry.origin === "session") {
    return [{
      id: entry.id, name: entry.displayName, flowType: "api_key", authenticated: false, configured: false,
      pkg: { entryId: entry.id, method: "api_key", inputs, generic: true },
    }];
  }
  const rows: PackageAuthRow[] = [];
  const stored = entry.storedCredentialType;
  for (const m of entry.authMethods ?? []) {
    if (m.kind === "oauth") {
      rows.push({
        id: entry.id, name: entry.displayName, flowType: "auth_code", authenticated: false, configured: false,
        pkg: { entryId: entry.id, method: "oauth", inputs },
        suppressedReason: stored === "api_key"
          ? i18nT("providers.pickerSuppressedByKey", { name: entry.displayName }, `Unavailable — a stored API key for ${entry.displayName} must be removed first to sign in.`)
          : undefined,
      });
    } else {
      rows.push({
        id: `${entry.id}-api`,
        name: i18nT("providers.packageApiKeyRow", { name: entry.displayName }, `${entry.displayName} (API key)`),
        flowType: "api_key", authenticated: false, configured: false,
        envVar: keyInput(entry)?.name,
        packageForm: m.form ?? "key",
        pkg: { entryId: entry.id, method: "api_key", inputs },
        suppressedReason: stored === "oauth"
          ? i18nT("providers.pickerSuppressedBySubscription", { name: entry.displayName }, `Unavailable — ${entry.displayName} is connected as a subscription. Sign out first to use a key instead.`)
          : undefined,
      });
    }
  }
  return rows;
}

/** The single row Edit opens the Edit dialog with, built from the entry and its masked credential. */
export function editRow(entry: PackageProviderEntry, cred: PackageProviderCredentialView | null): PackageAuthRow {
  const inputs = entry.inputs ?? [];
  const generic = entry.origin === "session";
  const storedType = cred?.type ?? entry.storedCredentialType;
  const methods = entry.authMethods ?? [];
  const apiMethod = methods.find((m) => m.kind === "api_key");
  const oauthMethod = methods.find((m) => m.kind === "oauth");
  const env = Object.keys(cred?.env ?? {}).map((name) => ({ name, secret: true }));
  const base = { name: entry.displayName, authenticated: true, configured: true, ...(env.length > 0 ? { env } : {}) };
  if (!generic && (storedType === "oauth" || (storedType === undefined && oauthMethod && !apiMethod))) {
    return { ...base, id: entry.id, flowType: "auth_code", pkg: { entryId: entry.id, method: "oauth", inputs } };
  }
  return {
    ...base, id: entry.id, flowType: "api_key",
    envVar: keyInput(entry)?.name,
    ...(cred?.key ? { maskedKey: cred.key } : {}),
    packageForm: apiMethod?.form ?? "key",
    pkg: { entryId: entry.id, method: generic || apiMethod ? "api_key" : undefined, inputs, generic, ...(generic && entry.storedCredential ? { storedCredential: true } : {}) },
  };
}

/** Variable names the row still needs: unset inputs plus an unset key variable. */
export function unsetNames(entry: PackageProviderEntry): string[] {
  const names = (entry.inputs ?? []).filter((i) => !i.set).map((i) => i.name);
  for (const n of entry.keySourceUnset ?? []) if (!names.includes(n)) names.push(n);
  return names;
}
