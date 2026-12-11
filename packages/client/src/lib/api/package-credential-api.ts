/**
 * Package-provider credential + registration REST helpers (`/api/package-providers/:id/…`).
 * Writes resolve to an inline failure (translated message + refusal code) instead of throwing.
 * Never carries a literal key outside the PUT body; reads are masked server-side.
 *
 * See change: package-provider-setup (D2, D5).
 */
import type {
  PackageProviderCredentialPatch,
  PackageProviderCredentialView,
  PackageProviderRegistrationView,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { type ApiKeySaveFailure, refusalMessage } from "../../components/settings/ProviderEnvFields.js";
import { t as i18nT } from "../i18n/i18n.js";
import { getApiBase } from "./api-context.js";

export type PackageWriteResult = { ok: true } | { ok: false; failure: ApiKeySaveFailure };

const url = (id: string, tail: string) => `${getApiBase()}/api/package-providers/${encodeURIComponent(id)}/${tail}`;

/** The translated failure of a refusal body `{ error, code, vars? }`. */
async function failureOf(res: Response, fallback: string): Promise<ApiKeySaveFailure> {
  const data = await res.json().catch(() => null);
  const code = typeof data?.code === "string" ? data.code : undefined;
  const name = typeof data?.vars?.name === "string" ? data.vars.name : undefined;
  const storedType = typeof data?.vars?.storedType === "string" ? data.vars.storedType : "";
  const message =
    (code === "provider_auth.credential_type_conflict"
      ? i18nT("err.provider_auth.credential_type_conflict", { storedType }, "A credential of a different type ({storedType}) is already stored for this provider — remove it first.")
      : refusalMessage(code, name)) ||
    (data && typeof data.error === "string" ? data.error : null) ||
    fallback;
  return { message, code, name };
}

/** `PUT …/credential` with a patch (key and/or variables). */
export async function putPackageCredential(id: string, patch: PackageProviderCredentialPatch): Promise<PackageWriteResult> {
  const fallback = i18nT("err.apiKeyWriteFailed", undefined, "Failed to save the API key.");
  try {
    const res = await fetch(url(id, "credential"), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    return res.ok ? { ok: true } : { ok: false, failure: await failureOf(res, fallback) };
  } catch (err) {
    return { ok: false, failure: { message: err instanceof Error ? err.message : fallback } };
  }
}

/** `DELETE …/credential`. */
export async function deletePackageCredential(id: string): Promise<PackageWriteResult> {
  const fallback = i18nT("packageProviders.removeFailed", undefined, "Failed to remove the credential.");
  try {
    const res = await fetch(url(id, "credential"), { method: "DELETE" });
    return res.ok ? { ok: true } : { ok: false, failure: await failureOf(res, fallback) };
  } catch (err) {
    return { ok: false, failure: { message: err instanceof Error ? err.message : fallback } };
  }
}

async function getJson<T>(u: string): Promise<T | null> {
  try {
    const res = await fetch(u);
    if (!res.ok) return null;
    const body = await res.json();
    return body && typeof body === "object" ? (body as T) : null;
  } catch {
    return null;
  }
}

/** `GET …/credential` — masked; `{}` when nothing is stored; null when the read failed. */
export const getPackageCredential = (id: string) => getJson<PackageProviderCredentialView>(url(id, "credential"));
/** `GET …/registration` — allowlisted, masked; null when the read failed (404 for a non-applied id). */
export const getPackageRegistration = (id: string) => getJson<PackageProviderRegistrationView>(url(id, "registration"));
