/**
 * Edit dialog JSON view of a package provider: what the package registered (read-only, masked allowlisted view)
 * and the saved credential (masked; editable for an API-key credential, variables only for a sign-in).
 * Saving diffs the text against the masked read and sends a `PUT …/credential` patch: a masked value is kept
 * (a `key` absent from the patch is kept), deleted `env` lines go to `env.remove`, a deleted `key` line is `key: null`.
 *
 * See change: package-provider-setup (D2, D5).
 */
import type {
  PackageProviderCredentialPatch,
  PackageProviderCredentialView,
  PackageProviderRegistrationView,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { getPackageCredential, getPackageRegistration, putPackageCredential } from "../../lib/api/package-credential-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { ENV_MASK_MARKER, refusalMessage } from "./ProviderEnvFields.js";
import { JsonPane, PANE_BUTTON } from "./ProviderAdvancedPanes.js";

const pretty = (v: unknown) => JSON.stringify(v, null, 2);

type Parsed = { ok: true; value: Record<string, unknown> } | { ok: false; error: string };

function parseText(text: string): Parsed {
  try {
    const value: unknown = JSON.parse(text);
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, error: i18nT("providerAdvanced.json.notObject", undefined, "The JSON must be an object.") };
    }
    return { ok: true, value: value as Record<string, unknown> };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: i18nT("providerAdvanced.json.parseError", { message }, `Invalid JSON: ${message}`) };
  }
}

/** The patch that turns the masked read into the edited text; `null` when nothing changed. Exported for tests. */
function credentialPatch(orig: PackageProviderCredentialView, next: Record<string, unknown>): PackageProviderCredentialPatch | null | "invalid" {
  const patch: PackageProviderCredentialPatch = {};
  // A sign-in credential's key / tokens are not editable here: variables only.
  if (orig.type !== "oauth") {
    const hadKey = orig.key !== undefined;
    const key = next.key;
    if (key !== undefined && key !== null && typeof key !== "string") return "invalid";
    if (typeof key === "string") {
      if (!(hadKey && key === ENV_MASK_MARKER)) patch.key = key;
    } else if (hadKey) patch.key = null;
  }
  const origEnv = orig.env ?? {};
  // An absent / null `env` means every variable was deleted; any other non-object is invalid.
  if (next.env !== undefined && next.env !== null && (typeof next.env !== "object" || Array.isArray(next.env))) return "invalid";
  const nextEnv = (next.env ?? {}) as Record<string, unknown>;
  const set: Record<string, string> = {};
  for (const [name, value] of Object.entries(nextEnv)) {
    if (typeof value !== "string") return "invalid";
    const text = value;
    if (name in origEnv && text === ENV_MASK_MARKER) continue;
    set[name] = text;
  }
  const remove = Object.keys(origEnv).filter((n) => !(n in nextEnv));
  if (Object.keys(set).length > 0 || remove.length > 0) {
    patch.env = { ...(Object.keys(set).length > 0 ? { set } : {}), ...(remove.length > 0 ? { remove } : {}) };
  }
  return patch.key === undefined && patch.env === undefined ? null : patch;
}

export function PackageProviderJson({ entryId, onSaved }: { entryId: string; onSaved: () => void }) {
  const [registration, setRegistration] = useState<PackageProviderRegistrationView | null | undefined>(undefined);
  const [credential, setCredential] = useState<PackageProviderCredentialView | null | undefined>(undefined);
  const [text, setText] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const loadCredential = useCallback(async () => {
    const c = await getPackageCredential(entryId);
    if (!mounted.current) return;
    setCredential(c);
    setText(pretty(c ?? {}));
    setParseError(null);
  }, [entryId]);
  useEffect(() => {
    let live = true;
    void getPackageRegistration(entryId).then((r) => { if (live) setRegistration(r); });
    void loadCredential();
    return () => { live = false; };
  }, [entryId, loadCredential]);

  const stored = credential ? Object.keys(credential).length > 0 : false;
  const isOauth = credential?.type === "oauth";
  const original = pretty(credential ?? {});

  const save = async () => {
    if (!credential) return;
    const parsed = parseText(text);
    if (!parsed.ok) {
      setParseError(parsed.error);
      return;
    }
    setParseError(null);
    const patch = credentialPatch(credential, parsed.value);
    if (patch === "invalid") {
      setParseError(i18nT("packageProviders.json.invalidValues", undefined, "The key and every variable value must be a string, and env must be an object."));
      return;
    }
    if (!patch) {
      setSaveError(refusalMessage("provider_auth.nothing_to_save"));
      return;
    }
    setBusy(true);
    setSaveError(null);
    const result = await putPackageCredential(entryId, patch);
    if (!mounted.current) return;
    if (!result.ok) {
      setBusy(false);
      setSaveError(result.failure.message);
      return;
    }
    onSaved();
    await loadCredential();
    if (mounted.current) setBusy(false);
  };

  return (
    <div className="space-y-4" data-testid="package-json">
      <JsonPane
        testId="pane-json-registration"
        label={i18nT("packageProviders.json.registration", undefined, "Registered by the package")}
        hint={i18nT("packageProviders.json.registrationHint", undefined, "What the package registered. Keys and header values other than $NAME references are masked; functions show as ƒ.")}
        text={registration === undefined ? "" : registration === null ? i18nT("packageProviders.json.unavailable", undefined, "Not available.") : pretty(registration)}
        onText={() => {}}
        error={null}
        readOnly
        reason="provider_overrides.set_by_extension"
      />
      <JsonPane
        testId="pane-json-credential"
        label={i18nT("packageProviders.json.credential", undefined, "Saved credential (auth.json)")}
        hint={isOauth
          ? i18nT("packageProviders.json.credentialOauthHint", undefined, "A sign-in credential: tokens are never shown. Only its variables can be edited here.")
          : i18nT("packageProviders.json.credentialHint", undefined, "The saved key and variables. Values stay masked; a masked value is kept unless you edit it, and a deleted line removes it.")}
        text={text}
        onText={(v) => { setText(v); setParseError(null); setSaveError(null); }}
        error={parseError}
        readOnly={!stored}
        disabled={busy}
        reason="package_credential_empty"
      />
      {stored ? (
        <div className="flex flex-col items-start gap-2">
          <button type="button" className={PANE_BUTTON} data-testid="package-json-save" disabled={busy || text === original} onClick={() => void save()}>
            {i18nT("common.save2", undefined, "Save")}
          </button>
          {saveError ? <div className="text-xs text-[var(--severity-error-fg)]" role="alert" data-testid="package-json-error">{saveError}</div> : null}
        </div>
      ) : null}
    </div>
  );
}
