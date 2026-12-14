/**
 * Provider settings pane for an api-key credential (Add dialog + row Edit).
 *
 * One pane from shipped settings components: a "Sign in with" dropdown of the
 * provider's methods (`providerMethods`), then only the inputs the chosen
 * method needs. Values the host already has (gcloud login, AWS profiles, the
 * project inside a key file) are READ from the server and shown, never typed.
 * No variable name is rendered outside the collapsed Advanced section.
 *
 * The pane owns no write: it reports an {@link EnvDraft} (`ready` + the PUT
 * body holding only what changed) through `onChange`; the owner sends it.
 *
 * See change: add-provider-env-config (D1, D3, D6, D7, D10).
 * With `variablesHost` (the Edit dialog) the variables editor is portalled
 * into the dialog's Variables pane instead of an inline Advanced.
 * See change: merge-provider-env-into-advanced (D1, D2).
 */

import { SelectField, SettingsCopyButton, SettingsFacts, SettingsNotice, TextAreaField, TextField } from "@blackbelt-technology/dashboard-plugin-runtime";
import {
  catalogEntry,
  catalogField,
  type EnvField,
  type EnvMethod,
  missingFields,
  providerMethods,
  validateEnvName,
} from "@blackbelt-technology/pi-dashboard-shared/provider-env-catalog.js";
import type { PackageProviderInput } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import type { KeyFileInfo, ProviderAuthStatus, ProviderHostDetect } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getApiBase } from "../../lib/api/api-context.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { PathPickerDialog } from "../primitives/PathPickerDialog.js";
import { VertexEndpointFields } from "./VertexEndpointFields.js";

/** Fixed marker shown in place of a stored secret's value; a line still carrying it is untouched. */
export const ENV_MASK_MARKER = "••••••••";

/** The gcloud command that creates the Application Default Credentials login. */
const GCLOUD_LOGIN_COMMAND = "gcloud auth application-default login";

/** `PUT /api/provider-auth/api-key` body minus the provider id. */
export interface ApiKeySaveBody {
  key?: string | null;
  env?: { set?: Record<string, string>; remove?: string[] };
}

/** What the pane reports to its owner on every change. */
export interface EnvDraft {
  /** Every required input is present (and, for an Edit, something changed): the primary action may be enabled. */
  ready: boolean;
  /** Uncatalogued providers keep the dialog's "key required" message instead of a disabled button. */
  keyMissing: boolean;
  /** The request body, or `null` when there is nothing to send. */
  body: ApiKeySaveBody | null;
  /** The chosen sign-in method's id. */
  method: string;
  /** Project/Region typed but not buildable (Save must stay disabled). */
  endpointInvalid: boolean;
}

/**
 * The provider's endpoint `baseUrl`, for methods with endpoint-targeting
 * fields (Vertex API key: Project + Region). Absent → those fields are not
 * rendered (Add dialog). `onChange(url)`: a Vertex-form URL, `undefined` to
 * remove one, `null` when the input is not buildable (nothing to change).
 * See change: add-provider-advanced-settings (D5).
 */
export interface EnvEndpointBinding {
  baseUrl: string | undefined;
  readOnly?: boolean;
  onChange: (baseUrl: string | undefined | null) => void;
}

/** An inline write failure. `keyCheck`: the key WAS saved but Google refused it (D8). */
export interface ApiKeySaveFailure {
  message: string;
  code?: string;
  /** `vars.name` of the refusal: the variable the message is about. */
  name?: string;
  keyCheck?: boolean;
}

/**
 * A package provider's pane (package-provider-setup D2, D3). `key`: the key and the variables the registration
 * references are saved together (the key is required). `variables`: a signed-in credential — variables only.
 */
export interface PackageEnvConfig {
  mode: "key" | "variables";
  inputs: readonly PackageProviderInput[];
}

/** What the hosted variables editor reports to its host (the Variables row of the dialog's Advanced). */
export interface VariablesMeta {
  /** The chosen method takes variables: the editor is rendered. */
  active: boolean;
  /** Variables that would be stored (kept masked names included; blank package lines excluded). */
  count: number;
  /** The text does not parse. */
  invalid: boolean;
  /** A server refusal names a variable. */
  refused: boolean;
}

const INACTIVE_META: VariablesMeta = { active: false, count: 0, invalid: false, refused: false };

/**
 * Host the variables editor elsewhere: no inline Advanced; the editor is portalled into `target` and
 * `onMeta` fires only when a meta field changes (and inactive on unmount). See change: merge-provider-env-into-advanced (D1).
 */
export interface VariablesHost {
  target: HTMLElement | null;
  onMeta: (m: VariablesMeta) => void;
}

/** A server refusal naming a variable, rendered next to the Advanced text area. */
export interface EnvRefusal {
  code: string;
  name?: string;
}

const PANE_BUTTON =
  "px-3 py-1.5 text-xs rounded bg-[var(--bg-tertiary)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-secondary)] disabled:opacity-50";

// ── Translated refusals ──────────────────────────────────────────────────────

/** The translated message for a write refusal code, or `null` for an unknown code. */
export function refusalMessage(code: string | undefined, name?: string): string | null {
  const vars = { name: name ?? "" };
  switch (code) {
    case "provider_auth.nothing_to_save":
      return i18nT("err.provider_auth.nothing_to_save", undefined, "Nothing to save — change a setting first.");
    case "provider_auth.key_empty":
      return i18nT("err.provider_auth.key_empty", undefined, "An API key is required.");
    case "provider_auth.env_patch_conflict":
      return i18nT("err.provider_auth.env_patch_conflict", vars, "{name} was both set and removed.");
    case "provider_auth.env_name_invalid":
      return i18nT("err.provider_auth.env_name_invalid", vars, "{name} is not a valid variable name.");
    case "provider_auth.env_value_invalid":
      return i18nT("err.provider_auth.env_value_invalid", vars, "The value of {name} must be text.");
    case "provider_auth.env_name_reserved":
      return i18nT("err.provider_auth.env_name_reserved", vars, "{name} is reserved and cannot be set here.");
    case "provider_auth.env_too_many":
      return i18nT("err.provider_auth.env_too_many", undefined, "Too many variables (at most 64).");
    case "provider_auth.env_value_too_long":
      return i18nT("err.provider_auth.env_value_too_long", vars, "{name} is too long.");
    case "provider_auth.env_key_reference":
      return i18nT("err.provider_auth.env_key_reference", vars, "The API key refers to {name}; keep that variable or change the key.");
    case "provider_auth.package_key_required":
      return i18nT("err.provider_auth.package_key_required", undefined, "Enter the API key too — a package provider's key and variables are saved together.");
    case "provider_auth.package_no_credential":
      return i18nT("err.provider_auth.package_no_credential", undefined, "Sign in first — variables are added to an existing sign-in.");
    case "provider_auth.package_key_variable":
      return i18nT("err.provider_auth.package_key_variable", vars, "{name} is this provider's key variable. Enter the key in the key field instead.");
    default:
      return null;
  }
}

function keyFileMessage(code: string): string {
  switch (code) {
    case "provider_auth.key_file_not_found":
      return i18nT("err.provider_auth.key_file_not_found", undefined, "File not found on the dashboard host.");
    case "provider_auth.key_file_too_large":
      return i18nT("err.provider_auth.key_file_too_large", undefined, "The file is too large for a service-account key.");
    case "provider_auth.key_file_not_service_account":
      return i18nT("err.provider_auth.key_file_not_service_account", undefined, "Not a service-account key.");
    case "provider_auth.key_file_outside_roots":
      return i18nT("err.provider_auth.key_file_outside_roots", undefined, "The file is outside the folders the dashboard shares.");
    default:
      return i18nT("err.provider_auth.key_file_unreadable", undefined, "The file cannot be read.");
  }
}

function methodLabel(m: EnvMethod): string {
  return i18nT(`providerEnv.method.${m.id}`, undefined, m.label);
}

function fieldLabel(f: EnvField): string {
  return i18nT(`providerEnv.field.${f.name}`, undefined, f.label);
}

// ── Advanced text ────────────────────────────────────────────────────────────

interface AdvancedParse {
  /** Names to write (untouched masked lines excluded). */
  set: Record<string, string>;
  /** Names of untouched masked lines: the stored secret is kept. */
  kept: Set<string>;
  /** Every name still present in the text. */
  names: Set<string>;
  error: string | null;
}

function parseAdvanced(providerId: string, text: string, storedSecrets: ReadonlySet<string>, skipEmpty = false): AdvancedParse {
  const set: Record<string, string> = {};
  const names = new Set<string>();
  const errors: string[] = [];
  const kept = new Set<string>();
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (line.trim() === "") continue;
    const eq = line.indexOf("=");
    const name = eq > 0 ? line.slice(0, eq).trim() : "";
    if (!name) {
      errors.push(i18nT("providerEnv.advanced.badLine", undefined, "Each line needs NAME=value."));
      continue;
    }
    // Syntax only: reserved names, limits and conflicts are the server's call.
    if (validateEnvName(providerId, name) === "provider_auth.env_name_invalid") {
      errors.push(refusalMessage("provider_auth.env_name_invalid", name) ?? name);
      continue;
    }
    const value = line.slice(eq + 1);
    names.add(name); // recorded first: a retained blank line is "still present", never a removal
    // A pre-listed package variable left empty is not set (and not sent).
    if (skipEmpty && value.trim() === "") continue;
    if (value === ENV_MASK_MARKER && storedSecrets.has(name)) {
      kept.add(name);
      continue;
    }
    set[name] = value;
  }
  return { set, kept, names, error: errors.length > 0 ? errors.join(" ") : null };
}

// ── Component ────────────────────────────────────────────────────────────────

export function ProviderEnvFields({ providerId, stored, refusal, onChange, endpoint, packageEnv, variablesHost }: {
  providerId: string;
  /** The stored row, for an Edit; absent on Add. */
  stored?: ProviderAuthStatus;
  refusal?: EnvRefusal | null;
  onChange: (draft: EnvDraft) => void;
  endpoint?: EnvEndpointBinding;
  /** Package provider: pre-lists the referenced variables and applies the key-with-variables rule. */
  packageEnv?: PackageEnvConfig;
  /** Edit dialog: render the variables editor in the host's pane, not in an inline Advanced. */
  variablesHost?: VariablesHost;
}) {
  const isEdit = stored !== undefined;
  const catalogued = catalogEntry(providerId) !== undefined;
  const allMethods = useMemo(() => providerMethods(providerId), [providerId]);
  const needsDetect = allMethods.some((m) => m.fields.some((f) => f.source === "adc" || f.source === "awsProfile"));

  // Stored, non-secret values by name; stored secret names.
  const storedValues = useMemo(() => {
    const out: Record<string, string> = {};
    for (const e of stored?.env ?? []) if (!e.secret && typeof e.value === "string") out[e.name] = e.value;
    return out;
  }, [stored]);
  const storedSecrets = useMemo(() => new Set((stored?.env ?? []).filter((e) => e.secret).map((e) => e.name)), [stored]);
  const storedMethodId = stored?.method;
  const storedHasKey = !!stored?.maskedKey;

  // ── Host detection (D6) ────────────────────────────────────────────────
  const [found, setFound] = useState<ProviderHostDetect | null>(needsDetect ? null : {});
  const [checking, setChecking] = useState(false);
  const detectAbort = useRef<AbortController | null>(null);
  const runDetect = useCallback(() => {
    detectAbort.current?.abort();
    const ac = new AbortController();
    detectAbort.current = ac;
    setChecking(true);
    void fetch(`${getApiBase()}/api/provider-auth/detect?provider=${encodeURIComponent(providerId)}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((d: unknown) => {
        if (ac.signal.aborted) return;
        setFound(d && typeof d === "object" ? (d as ProviderHostDetect) : {});
        setChecking(false);
      });
  }, [providerId]);
  useEffect(() => {
    if (!needsDetect) return;
    runDetect();
    return () => detectAbort.current?.abort();
  }, [needsDetect, runDetect]);

  // ── Method ─────────────────────────────────────────────────────────────
  const [methodId, setMethodId] = useState<string | null>(null);
  const visible = useMemo(
    () =>
      allMethods.filter((m) => {
        // No AWS profiles on the host: never offer a dead end (a stored profile row keeps its method).
        const profileMethod = m.fields.some((f) => f.source === "awsProfile");
        return !(profileMethod && found && !found.profiles?.length && storedMethodId !== m.id);
      }),
    [allMethods, found, storedMethodId],
  );
  const preferredId = useMemo(() => {
    if (storedMethodId && visible.some((m) => m.id === storedMethodId)) return storedMethodId;
    const suggested = found?.suggested;
    if (suggested && visible.some((m) => m.id === suggested)) return suggested;
    if (found?.chain && visible.some((m) => m.id === "credential-chain")) return "credential-chain";
    return (visible.find((m) => m.key === "required") ?? visible[0]).id;
  }, [storedMethodId, found, visible]);
  const method = visible.find((m) => m.id === methodId) ?? visible.find((m) => m.id === preferredId) ?? visible[0];

  // ── Inputs ─────────────────────────────────────────────────────────────
  const [values, setValues] = useState<Record<string, string>>(storedValues);
  const setValue = (name: string, v: string) => setValues((prev) => ({ ...prev, [name]: v }));
  const [apiKey, setApiKey] = useState("");
  const [typedProject, setTypedProject] = useState("");
  const [profileSel, setProfileSel] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [endpointInvalid, setEndpointInvalid] = useState(false);
  const valueOf = (f: EnvField) => values[f.name] ?? (f.kind === "select" ? (f.default ?? "") : "");

  // ── Key-file inspection (D7) ───────────────────────────────────────────
  const inspectField = method.fields.some((f) => f.source === "keyFile") ? method.fields.find((f) => f.kind === "file") : undefined;
  const inspectPath = inspectField ? (values[inspectField.name] ?? "").trim() : "";
  const [keyInfo, setKeyInfo] = useState<{ path: string; res: KeyFileInfo } | null>(null);
  useEffect(() => {
    if (!inspectPath) return;
    const ac = new AbortController();
    fetch(`${getApiBase()}/api/provider-auth/key-file?path=${encodeURIComponent(inspectPath)}`, { signal: ac.signal })
      .then((r) => (r.ok ? (r.json() as Promise<KeyFileInfo>) : Promise.reject(new Error("key-file"))))
      .then((res) => {
        if (!ac.signal.aborted) setKeyInfo({ path: inspectPath, res });
      })
      .catch(() => {
        if (!ac.signal.aborted) setKeyInfo({ path: inspectPath, res: { ok: false, error: "provider_auth.key_file_unreadable" } });
      });
    return () => ac.abort();
  }, [inspectPath]);
  const info = inspectPath && keyInfo?.path === inspectPath ? keyInfo.res : null;

  // ── Advanced ───────────────────────────────────────────────────────────
  const managedAtMount = useRef<Set<string> | null>(null);
  managedAtMount.current ??= new Set(preferredManaged(allMethods, storedMethodId));
  const advancedInitial = useMemo(
    () => (stored?.env ?? []).filter((e) => !managedAtMount.current?.has(e.name)),
    [stored],
  );
  // Keyed by content, not identity: callers rebuild the config object on every render.
  const hasPackage = packageEnv !== undefined;
  const pkgKeyMode = packageEnv?.mode === "key";
  const pkgSig = JSON.stringify(packageEnv?.inputs ?? []);
  const pkgInputs = useMemo<PackageProviderInput[]>(() => JSON.parse(pkgSig), [pkgSig]);
  const pkgVariables = useMemo(() => pkgInputs.filter((i) => !i.reserved && i.from !== "key"), [pkgInputs]);
  const pkgReserved = useMemo(() => pkgInputs.filter((i) => i.reserved), [pkgInputs]);
  const pkgHostKey = pkgInputs.find((i) => i.from === "key" && !i.reserved);
  const [advancedText, setAdvancedText] = useState(() => {
    const lines = advancedInitial.map((e) => `${e.name}=${e.secret ? ENV_MASK_MARKER : (e.value ?? "")}`);
    const have = new Set(advancedInitial.map((e) => e.name));
    for (const v of pkgVariables) if (!have.has(v.name) && !(stored?.env ?? []).some((e) => e.name === v.name)) lines.push(`${v.name}=`);
    return lines.join("\n");
  });
  const [advancedOpen, setAdvancedOpen] = useState(hasPackage);
  const advancedActive = method.envPassthrough;
  const advanced = useMemo(() => parseAdvanced(providerId, advancedText, storedSecrets, hasPackage), [providerId, advancedText, storedSecrets, hasPackage]);
  const refusalKey = refusal?.name !== undefined && advancedActive ? `${refusal.code}:${refusal.name}` : "";
  useEffect(() => {
    if (refusalKey) setAdvancedOpen(true);
  }, [refusalKey]);

  // ── Derived values ─────────────────────────────────────────────────────
  const adc = found?.adc;
  const profiles = found?.profiles ?? [];
  const keepStored = isEdit && method.id === storedMethodId;
  const endpointActive = endpoint !== undefined && method.fields.some((f) => f.endpoint);
  const profile = profileSel ?? storedValues.AWS_PROFILE ?? profiles[0]?.name ?? "";
  const profileRegion = profiles.find((p) => p.name === profile)?.region;

  const want = useMemo(() => {
    const out: Record<string, string> = {};
    for (const f of method.fields) {
      if (f.endpoint) continue;
      let v = "";
      if (f.source === "keyFile") v = info?.ok ? info.project : keepStored ? (storedValues[f.name] ?? "") : "";
      else if (f.source === "adc") v = keepStored && storedValues[f.name] ? storedValues[f.name] : (adc?.project || typedProject.trim());
      else if (f.source === "awsProfile") v = f.name === "AWS_PROFILE" ? profile : (profileRegion ?? (keepStored ? (storedValues[f.name] ?? "") : ""));
      else v = values[f.name] ?? (f.kind === "select" ? (f.default ?? "") : "");
      if (v !== "") out[f.name] = v;
    }
    return out;
  }, [method, info, keepStored, storedValues, adc, typedProject, profile, profileRegion, values]);

  const draft = useMemo<EnvDraft>(() => {
    const merged = { ...want, ...(advancedActive ? advanced.set : {}) };
    const set: Record<string, string> = {};
    for (const [name, v] of Object.entries(merged)) if (v !== storedValues[name]) set[name] = v;
    const remove = advancedActive
      ? advancedInitial.map((e) => e.name).filter((n) => !advanced.names.has(n) && !(n in want))
      : [];
    // An explicit switch away from the stored method drops that method's own
    // fields the new one does not use (e.g. key file → gcloud login removes the
    // key-file path); handwritten variables stay. See CodeRabbit on #1230.
    if (isEdit && storedMethodId && method.id !== storedMethodId) {
      const newNames = new Set(method.fields.map((f) => f.name));
      const storedNames = new Set((stored?.env ?? []).map((e) => e.name));
      const old = allMethods.find((m) => m.id === storedMethodId)?.fields ?? [];
      for (const f of old) {
        if (!storedNames.has(f.name) || newNames.has(f.name) || f.name in want || remove.includes(f.name)) continue;
        if (advancedActive && advanced.names.has(f.name)) continue;
        remove.push(f.name);
      }
    }
    const typedKey = apiKey.trim();
    const key: string | null | undefined =
      method.key !== "none" ? (typedKey ? typedKey : undefined) : storedHasKey ? null : undefined;
    const env: NonNullable<ApiKeySaveBody["env"]> = {};
    if (Object.keys(set).length > 0) env.set = set;
    if (remove.length > 0) env.remove = remove;
    const hasEnv = env.set !== undefined || env.remove !== undefined;
    const bareChain = !isEdit && method.id === "credential-chain";
    const changed = key !== undefined || hasEnv || bareChain;
    const body: ApiKeySaveBody | null = changed
      ? { ...(key !== undefined ? { key } : {}), ...(hasEnv ? { env } : bareChain ? { env: {} } : {}) }
      : null;

    const keyRequired = hasPackage ? pkgKeyMode : method.key === "required";
    const keyOk = !keyRequired || typedKey !== "" || (isEdit && storedHasKey);
    const fileOk = !inspectField || info?.ok === true;
    const chainOk = method.id !== "credential-chain" || isEdit || !!found?.chain;
    const adcOk = !method.fields.some((f) => f.source === "adc") || keepStored || !!adc;
    const fieldsOk = missingFields(method, merged).length === 0;
    const ready =
      found !== null &&
      fieldsOk &&
      fileOk &&
      chainOk &&
      adcOk &&
      advanced.error === null &&
      (isEdit ? changed : true) &&
      (catalogued || isEdit || hasPackage ? keyOk : true);
    const endpointBad = endpointActive && endpointInvalid;
    return { ready: ready && !endpointBad, keyMissing: !keyOk, body, method: method.id, endpointInvalid: endpointBad };
  }, [endpointActive, endpointInvalid, want, advanced, advancedActive, advancedInitial, storedValues, apiKey, method, storedHasKey, isEdit, inspectField, info, found, keepStored, adc, catalogued, storedMethodId, stored, allMethods, hasPackage, pkgKeyMode]);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    onChangeRef.current(draft);
  }, [draft]);

  // ── Hosted editor meta (edge-triggered; inactive on unmount) ───────────────
  const onMetaRef = useRef(variablesHost?.onMeta);
  onMetaRef.current = variablesHost?.onMeta;
  const lastMeta = useRef<VariablesMeta>(INACTIVE_META);
  const metaActive = advancedActive && found !== null;
  // Each name once: a masked line plus an edited line of the same name store one variable.
  const metaCount = metaActive ? new Set([...Object.keys(advanced.set), ...advanced.kept]).size : 0;
  const metaInvalid = metaActive && advanced.error !== null;
  const metaRefused = metaActive && refusalKey !== "";
  useEffect(() => {
    const m = { active: metaActive, count: metaCount, invalid: metaInvalid, refused: metaRefused };
    const p = lastMeta.current;
    if (p.active === m.active && p.count === m.count && p.invalid === m.invalid && p.refused === m.refused) return;
    lastMeta.current = m;
    onMetaRef.current?.(m);
  }, [metaActive, metaCount, metaInvalid, metaRefused]);
  useEffect(() => () => {
    if (lastMeta.current === INACTIVE_META) return;
    lastMeta.current = INACTIVE_META;
    onMetaRef.current?.(INACTIVE_META);
  }, []);

  // ── Render ─────────────────────────────────────────────────────────────
  if (found === null) {
    return (
      <p role="status" data-testid="env-detecting" className="text-xs text-[var(--text-muted)]">
        {i18nT("providerEnv.detecting", undefined, "Checking this host…")}
      </p>
    );
  }

  const renderField = (f: EnvField) => {
    if (f.endpoint || f.source === "keyFile" || f.source === "adc" || f.source === "awsProfile") return null;
    const label = fieldLabel(f);
    const testIds = { control: `env-field-${f.name}` };
    if (f.kind === "select") {
      const options = [...(f.options ?? [])];
      const current = valueOf(f);
      if (current && !options.includes(current)) options.unshift(current);
      return (
        <SelectField key={f.name} label={label} hint={null} value={current} onChange={(v) => setValue(f.name, v)} testIds={testIds}
          options={options.map((o) => ({ value: o, label: o }))} />
      );
    }
    if (f.kind === "file") {
      const inspected = f === inspectField;
      return (
        <div key={f.name}>
          <TextField label={label} mono hint={inspected && info?.ok ? <span data-testid="env-keyfile-ok">{info.project} · {info.account}</span> : null}
            error={inspected && info && !info.ok ? keyFileMessage(info.error) : null}
            value={valueOf(f)} onChange={(v) => setValue(f.name, v)} placeholder={i18nT("providerEnv.filePlaceholder", undefined, "/path/to/file")} testIds={testIds} />
          <button type="button" className={`${PANE_BUTTON} mt-1`} onClick={() => setPicking(f.name)} data-testid={`env-browse-${f.name}`}>
            {i18nT("providerEnv.browse", undefined, "Browse…")}
          </button>
        </div>
      );
    }
    return (
      <TextField key={f.name} label={label} hint={null} mono type={f.kind === "secret" ? "password" : "text"} autoComplete="off"
        value={valueOf(f)} onChange={(v) => setValue(f.name, v)} testIds={testIds} />
    );
  };

  const adcField = method.fields.find((f) => f.source === "adc");
  const profileField = method.fields.find((f) => f.source === "awsProfile");
  const pickingField = picking ? method.fields.find((f) => f.name === picking) : undefined;
  const advancedError = parseError(advanced.error, refusal, advancedActive);
  const variablesEditor = (
    <TextAreaField label={hasPackage ? i18nT("providerEnv.package.variables", undefined, "Variables") : i18nT("providerEnv.extraVariables", undefined, "Extra variables")} mono
      hint={hasPackage
        ? i18nT("providerEnv.package.variablesHint", undefined, "Variables this package reads. One NAME=value per line; empty ones are skipped. Values are stored in auth.json; a masked value is kept unless you edit it.")
        : i18nT("providerEnv.advancedHint", undefined, "One NAME=value per line. Values are stored in auth.json; a masked value is kept unless you edit it.")}
      value={advancedText} onChange={setAdvancedText} error={advancedError} testIds={{ control: "env-advanced-input", error: "env-advanced-error" }} />
  );

  return (
    <div className="space-y-3" data-testid="env-fields">
      {visible.length > 1 ? (
        <SelectField label={i18nT("providerEnv.signInWith", undefined, "Sign in with")} hint={null} value={method.id}
          onChange={setMethodId} testIds={{ control: "env-method" }}
          options={visible.map((m) => ({ value: m.id, label: methodLabel(m) }))} />
      ) : null}

      {(hasPackage ? pkgKeyMode : method.key !== "none") ? (
        <TextField label={i18nT("gateway.apiKey", undefined, "API Key")} hint={null} type="password" mono autoComplete="off"
          placeholder={isEdit && storedHasKey ? i18nT("providerEnv.keyReplace", undefined, "Paste a new key to replace the stored one") : "sk-…"}
          value={apiKey} onChange={setApiKey} testIds={{ control: "env-api-key" }} />
      ) : null}

      {hasPackage && pkgKeyMode ? (
        <div className="space-y-1 text-[11px] text-[var(--text-muted)]" data-testid="env-package-note">
          <p>{variablesHost
            ? i18nT("providerEnv.package.savedTogetherAdvanced", undefined, "The key and the variables under Advanced → Variables are saved together.")
            : i18nT("providerEnv.package.savedTogether", undefined, "The key and the variables below are saved together.")}</p>
          {pkgHostKey ? (
            <p data-testid="env-package-hostkey">
              {i18nT("providerEnv.package.hostKey", { name: pkgHostKey.name }, "The key is otherwise read from {name} on the dashboard host. A key saved here is stored with the variables and used instead.")}
            </p>
          ) : null}
        </div>
      ) : null}
      {pkgKeyMode && draft.keyMissing && Object.keys(advanced.set).length > 0 ? (
        <div className="text-xs text-[var(--severity-error-fg)]" data-testid="env-key-required">
          {i18nT("providerEnv.package.keyRequired", undefined, "An API key is required — it is saved together with the variables.")}
        </div>
      ) : null}
      {pkgReserved.length > 0 ? (
        <div className="text-[11px] text-[var(--text-muted)]" data-testid="env-package-reserved">
          {pkgReserved.map((i) => (
            <p key={i.name}>
              <code className="font-mono">{i.name}</code>{" "}
              {i18nT("providerEnv.package.reserved", undefined, "is reserved — set it on the dashboard host.")}
            </p>
          ))}
        </div>
      ) : null}
      {endpointActive && endpoint ? (
        <VertexEndpointFields baseUrl={endpoint.baseUrl} readOnly={endpoint.readOnly} onChange={endpoint.onChange} onInvalidChange={setEndpointInvalid} />
      ) : null}

      {adcField ? (
        adc && (adc.project || keepStored) ? (
          <SettingsFacts testId="env-adc-ok" rows={[
            [i18nT("providerEnv.project", undefined, "Project"), adc.project || (storedValues[adcField.name] ?? "")],
            ...(adc.account ? [[i18nT("providerEnv.account", undefined, "Account"), adc.account] as const] : []),
          ]} />
        ) : adc ? (
          <TextField label={i18nT("providerEnv.project", undefined, "Project")} hint={null} mono value={typedProject} onChange={setTypedProject}
            placeholder="my-project-123" testIds={{ control: "env-project" }} />
        ) : (
          <SettingsNotice tone="warning" testId="env-adc-missing" actions={
            <>
              <SettingsCopyButton text={GCLOUD_LOGIN_COMMAND} label={i18nT("providerEnv.copyCommand", undefined, "Copy command")} testId="env-adc-copy" />
              <button type="button" className={PANE_BUTTON} disabled={checking} onClick={runDetect} data-testid="env-check-again">
                {i18nT("providerEnv.checkAgain", undefined, "Check again")}
              </button>
            </>
          }>
            {i18nT("providerEnv.adcMissing", undefined, "No gcloud login on the dashboard host. Run this command there, then check again:")}{" "}
            <code className="font-mono">{GCLOUD_LOGIN_COMMAND}</code>
          </SettingsNotice>
        )
      ) : null}

      {profileField ? (
        profiles.length > 0 || profile ? (
          profiles.length > 0 ? (
            <SelectField label={i18nT("providerEnv.profile", undefined, "Profile")} hint={null} value={profile} onChange={setProfileSel}
              testIds={{ control: "env-profile" }}
              options={[
                ...(profile && !profiles.some((p) => p.name === profile) ? [{ value: profile, label: profile }] : []),
                ...profiles.map((p) => ({ value: p.name, label: p.region ? `${p.name} (${p.region})` : p.name })),
              ]} />
          ) : (
            <TextField label={i18nT("providerEnv.profile", undefined, "Profile")} hint={null} mono value={profile} onChange={setProfileSel}
              testIds={{ control: "env-profile" }} />
          )
        ) : (
          <SettingsNotice tone="warning" testId="env-no-profiles">
            {i18nT("providerEnv.noProfiles", undefined, "No AWS profiles on the dashboard host.")}
          </SettingsNotice>
        )
      ) : null}

      {method.id === "credential-chain" ? (
        found.chain ? (
          <SettingsFacts testId="env-chain-ok" rows={[[
            i18nT("providerEnv.found", undefined, "Found"),
            chainLabel(found.chain),
          ]]} />
        ) : (
          <SettingsNotice tone="warning" testId="env-no-chain">
            {i18nT("providerEnv.noChain", undefined, "No AWS credentials on the dashboard host.")}
          </SettingsNotice>
        )
      ) : null}

      {method.fields.map(renderField)}

      {advancedActive && variablesHost ? (
        variablesHost.target ? createPortal(variablesEditor, variablesHost.target) : null
      ) : advancedActive ? (
        <details open={advancedOpen} onToggle={(e) => setAdvancedOpen(e.currentTarget.open)} data-testid="env-advanced">
          <summary className="cursor-pointer text-[11px] text-[var(--text-muted)]">{i18nT("providerEnv.advanced", undefined, "Advanced")}</summary>
          {variablesEditor}
        </details>
      ) : null}

      {pickingField ? (
        <PathPickerDialog open mode="file" accept={[".json"]} title={i18nT("providerEnv.chooseFile", undefined, "Choose the file")}
          initialPath={dirOf(values[pickingField.name])}
          onCancel={() => setPicking(null)}
          onSelect={(p) => { setValue(pickingField.name, p); setPicking(null); }} />
      ) : null}
    </div>
  );
}

function parseError(parse: string | null, refusal: EnvRefusal | null | undefined, advancedActive: boolean): string | null {
  if (parse) return parse;
  if (refusal?.name !== undefined && advancedActive) return refusalMessage(refusal.code, refusal.name);
  return null;
}

/** Names the initial method's pane manages (everything else stored shows under Advanced). */
function preferredManaged(methods: readonly EnvMethod[], storedMethodId: string | undefined): string[] {
  const m = methods.find((x) => x.id === storedMethodId) ?? methods[0];
  return m.fields.map((f) => f.name);
}

function dirOf(path: string | undefined): string | undefined {
  if (!path) return undefined;
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return i > 0 ? path.slice(0, i) : undefined;
}

function chainLabel(chain: NonNullable<ProviderHostDetect["chain"]>): string {
  switch (chain) {
    case "container role":
      return i18nT("providerEnv.chain.container", undefined, "container role");
    case "web identity":
      return i18nT("providerEnv.chain.webIdentity", undefined, "web identity");
    default:
      return i18nT("providerEnv.chain.environment", undefined, "environment");
  }
}

// ── Key check failure + row summary ──────────────────────────────────────────

/** Pane notice for a Vertex key Google refused: its reason and what to do about it. */
export function KeyCheckFailedNotice({ message }: { message: string }) {
  return (
    <SettingsNotice tone="warning" testId="env-key-check-failed">
      <div>{i18nT("providerEnv.keyCheck.refused", { message }, "Google refused this key: {message}")}</div>
      <div className="mt-1">
        {i18nT(
          "providerEnv.keyCheck.guidance",
          undefined,
          "The key is saved. Vertex AI only accepts a key bound to a service account; if this is a Gemini API key, add it under Google (Gemini) instead.",
        )}
      </div>
    </SettingsNotice>
  );
}

/** The one-line warning of a stored row (`piReady` false or a failed key check), or `null`. Never a pill. */
export function rowEnvWarning(row: ProviderAuthStatus): string | null {
  const lines: string[] = [];
  if (row.piReady === false) {
    const labels = (row.missing ?? []).map((name) => {
      const f = catalogField(row.id, name);
      return f ? fieldLabel(f) : name;
    });
    lines.push(
      labels.length > 0
        ? i18nT("providerEnv.row.missing", { fields: labels.join(", ") }, "pi cannot use this setup yet — missing: {fields}.")
        : i18nT("providerEnv.row.notReady", undefined, "pi cannot use this setup."),
    );
  }
  if (row.keyCheck?.state === "failed") {
    lines.push(i18nT("providerEnv.row.keyCheckFailed", { message: row.keyCheck.message ?? "" }, "Key check failed: {message}"));
  }
  return lines.length > 0 ? lines.join(" ") : null;
}

/** Non-secret summary of a stored row: detected method and values (file paths by file name), no variable names. */
export function rowEnvSummary(row: ProviderAuthStatus): string | null {
  const parts: string[] = [];
  const methods = catalogEntry(row.id)?.methods;
  const method = methods?.find((m) => m.id === row.method);
  if (method && methods && methods.length > 1) parts.push(methodLabel(method));
  for (const e of row.env ?? []) {
    if (e.secret || !e.value) continue;
    const f = catalogField(row.id, e.name);
    parts.push(f?.kind === "file" ? (e.value.split(/[\\/]/).pop() ?? e.value) : e.value);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}
