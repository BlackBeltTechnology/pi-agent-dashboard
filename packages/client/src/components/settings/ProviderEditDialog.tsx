/**
 * The provider Edit dialog — one `sm` Dialog that edits ANY connected provider
 * (subscription, API key, environment, custom endpoint, copy) and navigates
 * INSIDE itself: main pane → Advanced (Endpoint · Models → model · Edit as
 * JSON · Add another <name>), titles `<provider> - <pane>`, Back one level.
 *
 * One draft of the whole block across panes, one Save (with `revision`),
 * disabled until something changed or while any field is invalid. The main
 * pane stays mounted (hidden) under a sub-pane so its fields keep their state.
 *
 * Writes: built-ins / models.json-only providers → `PUT /api/provider-overrides`
 * (block) then the credential; custom endpoints and copies → ONE
 * `PATCH /api/providers/:name`. PRESENTATION + draft only: OAuth flows and the
 * credential write are section-owned (props), so closing the dialog never ends
 * an in-flight "Sign in again".
 *
 * See change: add-provider-advanced-settings (D1, D2, D5, D7).
 * One Advanced only: the variables editor of `ProviderEnvFields` is portalled
 * into an always-mounted Variables pane (row "Variables" in Advanced); a
 * variable refusal on Save navigates there.
 * See change: merge-provider-env-into-advanced (D1–D4).
 */

import { SelectField, SettingsFacts, TextField } from "@blackbelt-technology/dashboard-plugin-runtime";
import { catalogEntry } from "@blackbelt-technology/pi-dashboard-shared/provider-env-catalog.js";
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import type { ProviderAuthStatus } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { parseVertexBaseUrl } from "@blackbelt-technology/pi-dashboard-shared/vertex-regions.js";
import { mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchModelCatalogue } from "../../lib/api/models-api.js";
import {
  type ApiRefusal,
  getProviderEntry,
  getProviderOverride,
  type PatchProviderEntryBody,
  putProviderOverride,
} from "../../lib/api/provider-overrides-api.js";
import type { testProvider } from "../../lib/api/providers-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { OAuthFlowView } from "./OAuthFlowView.js";
import { PaneShell } from "./PaneShell.js";
import { type AddDialogFlowState, API_TYPE_OPTIONS } from "./ProviderAddDialog.js";
import {
  EndpointPane,
  JsonPane,
  ModelPane,
  type ModelPaneTexts,
  ModelsPane,
  PANE_BUTTON,
  PaneLink,
  ReadOnlyNotice,
} from "./ProviderAdvancedPanes.js";
import {
  type ApiKeySaveBody,
  type ApiKeySaveFailure,
  type EnvDraft,
  KeyCheckFailedNotice,
  ProviderEnvFields,
  type VariablesHost,
  type VariablesMeta,
} from "./ProviderEnvFields.js";
import { PackageProviderJson } from "./PackageProviderJson.js";
import { isPackageRow, type PackageRowInfo } from "./package-provider-rows.js";
import { derivePillView, type LiveTestResult, ProviderHealthPill } from "./ProviderHealthPill.js";
import {
  addModel,
  blockModelIds,
  blocksEqual,
  cloneBlock,
  copyId,
  formatHeaders,
  modelSettings,
  parseHeaders,
  parsePositiveInt,
  patchModel,
  slugify,
} from "./provider-edit-draft.js";
import { VertexEndpointFields } from "./VertexEndpointFields.js";

export type EditTarget =
  | { source: "auth"; row: ProviderAuthStatus; kind: "subscription" | "api-key" | "environment"; expiryText?: string }
  | { source: "custom"; name: string; entry: { baseUrl?: string; apiKey?: string; api?: string; copyOf?: string; displayName?: string } };

/**
 * "Add another <name>" is offered for built-ins whose sign-in is an API key
 * and nothing else (a key command included); Vertex's Project/Region are
 * endpoint fields, not extra sign-in inputs. Never for a subscription, a
 * provider needing more than a key, or a copy.
 */
function copyOffered(row: ProviderAuthStatus): boolean {
  if (row.flowType !== "api_key") return false;
  const methods = catalogEntry(row.id)?.methods;
  if (!methods) return true;
  return methods.some((m) => m.key === "required" && m.fields.every((f) => f.endpoint === true));
}

const SAVE_BUTTON = "px-3 py-1.5 text-xs rounded bg-[var(--accent-blue)] hover:opacity-90 text-white font-medium disabled:opacity-50";

type Pane = { at: "main" } | { at: "endpoint" } | { at: "models" } | { at: "model"; id: string } | { at: "variables" } | { at: "json" } | { at: "copy" };

/** An env refusal names a variable: shown under the variables field, not in the dialog error. */
const isVariableRefusal = (code: string | undefined, name: string | undefined): name is string =>
  !!code?.startsWith("provider_auth.env_") && name !== undefined;

interface Failure {
  code?: string;
  message: string;
  /** The block write was refused (the credential may still be saved on its own). */
  step?: "block";
  /** Restore failed: the `baseUrl` now in effect. */
  urlInEffect?: string;
  keyCheck?: boolean;
  /** `vars.name` of an env refusal (shown next to the variable, not here). */
  name?: string;
}

interface Props {
  target: EditTarget;
  /** Section-owned "Sign in again" flow for this provider (presentation only). */
  flow?: AddDialogFlowState;
  /** Display name of a copy's base provider. */
  baseName?: string;
  onClose: () => void;
  onStartFlow: (id: string) => void;
  onSendInput: (flowId: string, value: string) => Promise<void>;
  onCancelFlow: (id: string, flowId: string) => void;
  onSignOut: (id: string) => void;
  onSaveApiKey: (id: string, body: ApiKeySaveBody) => Promise<ApiKeySaveFailure | null>;
  /** One `PATCH /api/providers/:name` (custom edit, copy edit, copy create). Resolves the refusal, or null. */
  onSaveEntry: (name: string, body: PatchProviderEntryBody) => Promise<ApiRefusal | null>;
  /** A block-only write landed: refetch the catalogue and dispatch the credential-change hint. */
  onBlockSaved: () => void;
  onTest: typeof testProvider;
  /** Package provider: a JSON-pane credential write landed (the host dispatches the hint and re-reads the list). */
  onPackageChanged?: () => void;
}

export function ProviderEditDialog(props: Props) {
  const { target, flow, baseName, onClose, onStartFlow, onSendInput, onCancelFlow, onSignOut, onSaveApiKey, onSaveEntry, onBlockSaved, onTest, onPackageChanged } = props;
  const isAuth = target.source === "auth";
  const id = isAuth ? target.row.id : target.name;
  /** Package provider row (twin row of the package-provider-setup mapping): no override block, its own JSON view. */
  const pkg: PackageRowInfo | undefined = isAuth && isPackageRow(target.row) ? target.row.pkg : undefined;
  const [loadedName, setLoadedName] = useState<string | undefined>(undefined);
  const copyLabel = target.source === "custom" ? target.entry.displayName || loadedName || slugName(target.name, target.entry.copyOf ?? "") : "";
  const displayName = isAuth ? target.row.name : target.entry.copyOf ? `${baseName ?? target.entry.copyOf} · ${copyLabel}` : target.name;
  const copyOfId = target.source === "custom" ? target.entry.copyOf : undefined;
  const isCustom = target.source === "custom" && !copyOfId;

  const [pane, setPane] = useState<Pane>({ at: "main" });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // ── The block (Advanced) ───────────────────────────────────────────────
  const [loaded, setLoaded] = useState<{ block: ProviderBlock; revision: string; writable: boolean; reason?: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<{ block: ProviderBlock; revision: string }>({ block: {}, revision: "" });
  const [block, setBlock] = useState<ProviderBlock>({});
  const [headersText, setHeadersText] = useState<string | null>(null);
  const [modelTexts, setModelTexts] = useState<Record<string, ModelPaneTexts>>({});
  const [jsonText, setJsonText] = useState<string | null>(null);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [allModels, setAllModels] = useState<{ provider: string; id: string; reasoning?: boolean; vision?: boolean; contextWindow?: number }[]>([]);
  /** pi's provider id of the block: a split API-key row (`openai-api`) edits `openai`. */
  const [runtimeId, setRuntimeId] = useState(id);
  const catalogue = useMemo(() => allModels.filter((m) => m.provider === runtimeId), [allModels, runtimeId]);

  useEffect(() => {
    if (pkg) return;
    let live = true;
    void (async () => {
      const r = isAuth ? await getProviderOverride(id) : await getProviderEntry(id);
      if (!live) return;
      if (!r.ok) {
        setLoadError(r.error);
        return;
      }
      setLoadedName((r.data as { displayName?: string }).displayName);
      const d = r.data as { provider?: string; block?: ProviderBlock; revision: string; writable?: boolean; reason?: string };
      if (isAuth && d.provider) setRuntimeId(d.provider);
      const read = { block: d.block ?? {}, revision: d.revision, writable: isAuth ? d.writable === true : true, reason: isAuth ? d.reason : undefined };
      setLoaded(read);
      setBaseline({ block: read.block, revision: read.revision });
      setBlock(cloneBlock(read.block));
    })();
    void fetchModelCatalogue().then((c) => {
      if (live && c.status === "ok") setAllModels(c.models.map((m) => ({ provider: m.provider, id: m.id, reasoning: m.reasoning, vision: m.vision, contextWindow: m.contextWindow })));
    });
    return () => { live = false; };
  }, [id, isAuth, pkg]);

  const blockWritable = loaded?.writable === true;
  const readOnly = !blockWritable;
  const blockDirty = !blocksEqual(block, baseline.block);

  /** Any non-JSON edit: apply, and drop the JSON text so the pane re-renders from the block. */
  const editBlock = useCallback((fn: (b: ProviderBlock) => ProviderBlock) => {
    setBlock((b) => fn(b));
    setJsonText(null);
    setJsonError(null);
  }, []);
  const setBaseUrl = useCallback((url: string | undefined) => {
    editBlock((b) => {
      const n = cloneBlock(b);
      if (url) n.baseUrl = url;
      else delete n.baseUrl;
      return n;
    });
  }, [editBlock]);

  const headersShown = headersText ?? formatHeaders(block.headers);
  const headersParse = useMemo(() => parseHeaders(headersShown), [headersShown]);
  const onHeaders = (text: string) => {
    setHeadersText(text);
    const p = parseHeaders(text);
    if (p.error === null) {
      editBlock((b) => {
        const n = cloneBlock(b);
        if (Object.keys(p.headers).length > 0) n.headers = p.headers;
        else delete n.headers;
        return n;
      });
    }
  };

  const onJson = (text: string) => {
    setJsonText(text);
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(i18nT("providerAdvanced.json.notObject", undefined, "The JSON must be an object."));
      setBlock(parsed as ProviderBlock);
      setHeadersText(null);
      setModelTexts({});
      setJsonError(null);
    } catch (err) {
      setJsonError(i18nT("providerAdvanced.json.parseError", { message: err instanceof Error ? err.message : String(err) }, `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`));
    }
  };

  const modelErrors = useMemo(() => {
    const out: Record<string, ModelPaneTexts> = {};
    for (const [mid, t] of Object.entries(modelTexts)) {
      for (const field of ["contextWindow", "maxTokens"] as const) {
        const text = t[field];
        if (text !== undefined && parsePositiveInt(text) === "invalid") {
          (out[mid] ??= {})[field] = i18nT("providerAdvanced.model.positiveInteger", undefined, "Use a whole number above 0, or leave empty.");
        }
      }
    }
    return out;
  }, [modelTexts]);
  const onModelText = (mid: string, field: "contextWindow" | "maxTokens", text: string) => {
    setModelTexts((prev) => ({ ...prev, [mid]: { ...prev[mid], [field]: text } }));
    const n = parsePositiveInt(text);
    if (n !== "invalid") editBlock((b) => patchModel(b, mid, { [field]: n }));
  };

  // ── Main-pane fields ───────────────────────────────────────────────────
  const [draft, setDraft] = useState<EnvDraft | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const refusal = failure?.code && isVariableRefusal(failure.code, failure.name) ? { code: failure.code, name: failure.name } : null;

  // ── Variables pane (the hosted variables editor) ───────────────────────────
  // Callback ref into state: a plain useRef never re-renders, so the portal target would stay null.
  const [varsEl, setVarsEl] = useState<HTMLElement | null>(null);
  const [varsMeta, setVarsMeta] = useState<VariablesMeta>({ active: false, count: 0, invalid: false, refused: false });
  const variablesHost = useMemo<VariablesHost>(() => ({ target: varsEl, onMeta: setVarsMeta }), [varsEl]);
  // Read when the save answers, not when it started: the method may change while the request is in flight.
  const varsActive = useRef(false);
  varsActive.current = varsMeta.active;
  /** A save answered with a variable refusal: show it where the variable is typed (D3). */
  const failCredential = (f: ApiKeySaveFailure) => {
    setFailure({ message: f.message, code: f.code, name: f.name, keyCheck: f.keyCheck });
    if (isVariableRefusal(f.code, f.name) && varsActive.current) setPane({ at: "variables" });
  };

  const entry = target.source === "custom" ? target.entry : undefined;
  const [baseUrl, setBaseUrlField] = useState(entry?.baseUrl ?? "");
  const [apiKey, setApiKey] = useState(entry?.apiKey ?? "");
  const [api, setApi] = useState(entry?.api || API_TYPE_OPTIONS[0].value);
  const [testing, setTesting] = useState(false);
  const [live, setLive] = useState<LiveTestResult | null>(null);
  const [vertexInvalid, setVertexInvalid] = useState(false);
  const entryChanged = entry ? baseUrl !== (entry.baseUrl ?? "") || apiKey !== (entry.apiKey ?? "") || api !== (entry.api || API_TYPE_OPTIONS[0].value) : false;

  const catalogMethods = isAuth ? catalogEntry(target.row.id)?.methods : undefined;
  const useEnvFields = isAuth && !pkg && (target.kind === "api-key" || catalogMethods !== undefined);
  const vertexBase = copyOfId !== undefined && (catalogEntry(copyOfId)?.methods ?? []).some((m) => m.fields.some((f) => f.endpoint));

  const credBody = draft?.ready && draft.body ? draft.body : null;
  const incomplete = !!draft && draft.body !== null && !draft.ready;
  const removeVertexUrl = isAuth && credBody !== null && draft?.method !== "api-key" && !!catalogMethods?.some((m) => m.fields.some((f) => f.endpoint)) && !!block.baseUrl && parseVertexBaseUrl(block.baseUrl) !== null;
  const writeBlock = blockWritable && (blockDirty || removeVertexUrl);

  const errors = [
    headersParse.error,
    jsonError,
    ...Object.values(modelErrors).flatMap((t) => [t.contextWindow, t.maxTokens]),
  ].filter((e): e is string => !!e);
  const hasChange = isAuth ? credBody !== null || writeBlock : entryChanged || writeBlock || (copyOfId !== undefined && apiKey !== (entry?.apiKey ?? ""));
  const canSave = !busy && errors.length === 0 && !incomplete && !draft?.endpointInvalid && !vertexInvalid && hasChange && !(isCustom && (baseUrl.trim() === "" || apiKey.trim() === ""));

  // ── Save ───────────────────────────────────────────────────────────────
  const finishOk = () => {
    if (mounted.current) setBusy(false);
    onClose();
  };

  const saveCredentialOnly = async () => {
    if (!credBody) return;
    setBusy(true);
    setFailure(null);
    const f = await onSaveApiKey(id, credBody);
    if (!mounted.current) return;
    if (f) {
      setBusy(false);
      failCredential(f);
      return;
    }
    finishOk();
  };

  const saveAuth = async () => {
    let wrote: { revision: string } | null = null;
    if (writeBlock) {
      const toWrite = removeVertexUrl ? (() => { const n = cloneBlock(block); delete n.baseUrl; return n; })() : block;
      const r = await putProviderOverride(id, { block: toWrite, revision: baseline.revision });
      if (!mounted.current) return;
      if (!r.ok) {
        setBusy(false);
        setFailure({
          code: r.code,
          step: "block",
          message: removeVertexUrl
            ? i18nT("providerAdvanced.removeEndpointByHand", { reason: r.error }, `The endpoint can't be removed here: ${r.error} Remove it by hand under Advanced, then save again.`)
            : r.error,
        });
        return;
      }
      wrote = { revision: r.data.revision };
      setBaseline({ block: r.data.block, revision: r.data.revision });
      setBlock(cloneBlock(r.data.block));
    }
    if (credBody) {
      const f = await onSaveApiKey(id, credBody);
      if (!mounted.current) return;
      if (f?.keyCheck) {
        // The key IS saved (Google refused it); the endpoint write stands.
        setBusy(false);
        setFailure({ message: f.message, keyCheck: true });
        return;
      }
      if (f) {
        let restoreFailure: ApiRefusal | null = null;
        if (wrote) {
          const back = await putProviderOverride(id, { block: baseline.block, revision: wrote.revision });
          if (!mounted.current) return;
          if (back.ok) {
            setBaseline({ block: back.data.block, revision: back.data.revision });
            setBlock(cloneBlock(back.data.block));
          } else restoreFailure = back;
        }
        setBusy(false);
        if (restoreFailure) {
          setFailure({
            code: f.code,
            message: i18nT("providerAdvanced.restoreFailed", { credential: f.message, restore: restoreFailure.error }, `Saving the key failed (${f.message}) and the previous endpoint could not be restored (${restoreFailure.error}).`),
            urlInEffect: block.baseUrl ?? "",
          });
        } else failCredential({ code: f.code, name: f.name, message: f.message });
        return;
      }
      finishOk();
      return;
    }
    onBlockSaved();
    finishOk();
  };

  const saveEntry = async () => {
    const body: PatchProviderEntryBody = {};
    if (isCustom) {
      body.baseUrl = baseUrl.trim();
      body.apiKey = apiKey.trim();
      body.api = api;
    } else if (apiKey !== (entry?.apiKey ?? "")) {
      body.apiKey = apiKey.trim();
    }
    if (blockDirty) {
      body.block = block;
      body.revision = baseline.revision;
    }
    const r = await onSaveEntry(id, body);
    if (!mounted.current) return;
    if (r) {
      setBusy(false);
      setFailure({ code: r.code, message: r.error });
      return;
    }
    finishOk();
  };

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setFailure(null);
    if (isAuth) await saveAuth();
    else await saveEntry();
  };

  // ── Test (custom endpoint) ─────────────────────────────────────────────
  const canTest = isCustom && baseUrl.trim().length > 0 && apiKey.trim().length > 0 && !testing;
  const runTest = async () => {
    if (!canTest) return;
    setTesting(true);
    const hasAuthFields = block.headers !== undefined || block.authHeader !== undefined;
    const result = await onTest({
      name: id,
      baseUrl: baseUrl.trim(),
      apiKey,
      api,
      ...(hasAuthFields ? { block: { ...(block.headers ? { headers: block.headers } : {}), ...(block.authHeader !== undefined ? { authHeader: block.authHeader } : {}) } } : {}),
    });
    if (!mounted.current) return;
    setTesting(false);
    setLive(result.ok ? { ok: true, modelCount: result.modelCount } : { ok: false, status: result.status, error: result.error ?? "Test failed" });
  };

  // ── Copy create ────────────────────────────────────────────────────────
  const [copyName, setCopyName] = useState("");
  const [copyKey, setCopyKey] = useState("");
  const [copyUrl, setCopyUrl] = useState<string | undefined>(undefined);
  const [copyVertexInvalid, setCopyVertexInvalid] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [copyBusy, setCopyBusy] = useState(false);
  const createCopy = async () => {
    if (!isAuth) return;
    const newId = copyId(runtimeId, copyName);
    if (copyName.trim() === "") {
      setCopyError(i18nT("providerAdvanced.copy.nameRequired", undefined, "A name is required."));
      return;
    }
    if (!newId) {
      setCopyError(i18nT("providerAdvanced.copy.nameInvalid", undefined, "Use a name with letters or digits."));
      return;
    }
    setCopyBusy(true);
    setCopyError(null);
    const r = await onSaveEntry(newId, {
      copyOf: runtimeId,
      name: copyName.trim(),
      ...(copyKey.trim() ? { apiKey: copyKey.trim() } : {}),
      ...(copyUrl ? { block: { baseUrl: copyUrl } } : {}),
    });
    if (!mounted.current) return;
    setCopyBusy(false);
    if (r) {
      setCopyError(`${r.code ? `${r.code}: ` : ""}${r.error}`);
      return;
    }
    onClose();
  };

  // ── Titles / navigation ────────────────────────────────────────────────
  const paneLabel = (p: Pane) =>
    p.at === "endpoint" ? i18nT("providerAdvanced.endpoint.title", undefined, "Endpoint")
      : p.at === "models" ? i18nT("providerAdvanced.models.title", undefined, "Models")
        : p.at === "model" ? p.id
          : p.at === "variables" ? i18nT("providerAdvanced.variables.title", undefined, "Variables")
          : p.at === "json" ? i18nT("providerAdvanced.json.title", undefined, "JSON")
            : p.at === "copy" ? i18nT("providerAdvanced.copy.title", { name: isAuth ? target.row.name : "" }, `Add another ${isAuth ? target.row.name : ""}`)
              : "";
  const title = pane.at === "main" ? i18nT("providerAdvanced.editTitle", { name: displayName }, `Edit ${displayName}`) : `${displayName} - ${paneLabel(pane)}`;
  const back = () => {
    if (pane.at === "main") onClose();
    else if (pane.at === "model") setPane({ at: "models" });
    else setPane({ at: "main" });
  };

  const modelIds = useMemo(() => [...new Set([...catalogue.map((m) => m.id), ...blockModelIds(block)])], [catalogue, block]);
  const effectiveOf = (mid: string) => {
    const c = catalogue.find((m) => m.id === mid);
    return c ? { contextWindow: c.contextWindow, reasoning: c.reasoning, vision: c.vision } : undefined;
  };

  const showCopyRow = isAuth && copyOffered(target.row);
  const variablesRow = varsMeta.active ? (
    <PaneLink label={i18nT("providerAdvanced.variables.title", undefined, "Variables")} testId="open-variables" onClick={() => setPane({ at: "variables" })}
      metaTone={varsMeta.invalid || varsMeta.refused ? "error" : undefined}
      meta={varsMeta.invalid || varsMeta.refused ? i18nT("providerAdvanced.variables.check", undefined, "check")
        : varsMeta.count === 0 ? i18nT("providerAdvanced.variables.none", undefined, "none")
          : i18nT("providerAdvanced.variables.set", { count: varsMeta.count }, `${varsMeta.count} set`)} />
  ) : null;
  const draftError = errors[0] ?? null;
  const offerKeyOnly = failure?.step === "block" && credBody !== null && draft?.method === "api-key" && blockDirty;

  // ── Render ─────────────────────────────────────────────────────────────
  const footer = pane.at === "main" ? (
    <button type="button" data-testid="dialog-submit" onClick={() => void save()} disabled={!canSave} className={SAVE_BUTTON}>
      {busy ? <Icon path={mdiLoading} size={0.45} className="inline animate-spin mr-1" /> : null}
      {i18nT("common.save2", undefined, "Save")}
    </button>
  ) : pane.at === "copy" ? (
    <button type="button" data-testid="copy-create" onClick={() => void createCopy()} disabled={copyBusy || copyVertexInvalid} className={SAVE_BUTTON}>
      {i18nT("providerAdvanced.copy.create", undefined, "Add provider")}
    </button>
  ) : undefined;

  return (
    <div data-testid="provider-edit-dialog">
      <PaneShell title={title} onBack={back} onClose={onClose} size={pane.at === "json" ? "md" : "sm"}
        backLabel={pane.at === "main" ? i18nT("common.cancel", undefined, "Cancel") : undefined} footer={footer}>
        {/* Main pane: stays mounted under a sub-pane so its fields keep their state. */}
        <div hidden={pane.at !== "main"} className="space-y-3" data-testid="pane-main">
          {isAuth ? (
            <AuthMain
              target={target}
              flow={flow}
              useEnvFields={useEnvFields}
              blockBaseUrl={block.baseUrl}
              readOnly={readOnly}
              refusal={refusal}
              onDraft={(d) => { setDraft(d); setFailure(null); }}
              onBaseUrl={(url) => { if (url !== null) setBaseUrl(url); }}
              onStartFlow={() => onStartFlow(id)}
              onSendInput={onSendInput}
              onCancelFlow={(flowId) => onCancelFlow(id, flowId)}
              onSignOut={() => onSignOut(id)}
              pkg={pkg}
              variablesHost={variablesHost}
            />
          ) : isCustom ? (
            <div className="space-y-3" data-testid="custom-endpoint-edit">
              <SettingsFacts rows={[[i18nT("providers.customName", undefined, "Name"), id]]} />
              <TextField label={i18nT("providers.customBaseUrl", undefined, "Base URL")} hint={null} mono value={baseUrl}
                onChange={(v) => { setBaseUrlField(v); setLive(null); }} placeholder="http://localhost:8000/v1" testIds={{ control: "custom-base-url" }} />
              <SelectField label={i18nT("gateway.apiType", undefined, "API Type")} hint={null} value={api} onChange={(v) => { setApi(v); setLive(null); }}
                options={API_TYPE_OPTIONS} testIds={{ control: "custom-api" }} />
              <TextField label={i18nT("gateway.apiKey", undefined, "API Key")} hint={null} mono type="password" autoComplete="off" value={apiKey}
                onChange={(v) => { setApiKey(v); setLive(null); }} placeholder={i18nT("common.skOrEnvVarName", undefined, "sk-... or $ENV_VAR_NAME")} testIds={{ control: "custom-api-key" }} />
              <div className="flex items-center gap-2">
                <button type="button" data-testid="dialog-test" onClick={() => void runTest()} disabled={!canTest}
                  title={!canTest && !testing ? i18nT("settings.baseUrlFirst", undefined, "Enter Base URL and API Key first") : i18nT("settings.pingModels", undefined, "Ping the provider's /models endpoint")}
                  className="text-xs px-2 py-1 rounded bg-[var(--tint-blue-bg)] text-[var(--accent-blue-text)] hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1">
                  {testing ? (<><Icon path={mdiLoading} size={0.45} className="animate-spin" />{i18nT("common.testing", undefined, "Testing...")}</>) : i18nT("common.test", undefined, "Test")}
                </button>
                <ProviderHealthPill view={derivePillView({ testing, live })} />
              </div>
            </div>
          ) : (
            <div className="space-y-3" data-testid="copy-edit">
              <SettingsFacts rows={[
                [i18nT("providers.customName", undefined, "Name"), copyLabel],
                [i18nT("providerAdvanced.copy.of", undefined, "Copy of"), baseName ?? copyOfId ?? ""],
              ]} />
              <TextField label={i18nT("gateway.apiKey", undefined, "API Key")} hint={i18nT("providerAdvanced.copy.keyHint", { name: baseName ?? copyOfId ?? "" }, `Leave empty to use ${baseName ?? copyOfId ?? ""}'s key.`)}
                mono type="password" autoComplete="off" value={apiKey} onChange={setApiKey} testIds={{ control: "copy-api-key" }} />
              {vertexBase ? (
                <VertexEndpointFields baseUrl={block.baseUrl} readOnly={readOnly} onChange={(u) => { if (u !== null) setBaseUrl(u); }} onInvalidChange={setVertexInvalid} />
              ) : null}
            </div>
          )}

          {draftError ? (
            <div className="text-xs text-[var(--severity-error-fg)]" data-testid="draft-error" role="alert">{draftError}</div>
          ) : null}
          {failure?.keyCheck ? <KeyCheckFailedNotice message={failure.message} /> : failure && !refusal ? (
            <div className="space-y-1" data-testid="dialog-error" role="alert">
              <div className="text-xs text-[var(--severity-error-fg)]">{failure.code ? `${failure.code}: ` : ""}{failure.message}</div>
              {failure.urlInEffect !== undefined ? (
                <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span>{i18nT("providerAdvanced.urlInEffect", { url: failure.urlInEffect || "—" }, `Endpoint now in effect: ${failure.urlInEffect || "—"}`)}</span>
                  <button type="button" className={PANE_BUTTON} data-testid="open-endpoint-action" onClick={() => setPane({ at: "endpoint" })}>
                    {i18nT("providerAdvanced.openEndpoint", undefined, "Open Endpoint")}
                  </button>
                </div>
              ) : null}
              {offerKeyOnly ? (
                <button type="button" className={PANE_BUTTON} data-testid="save-key-without-region" onClick={() => void saveCredentialOnly()}>
                  {i18nT("providerAdvanced.saveKeyWithoutRegion", undefined, "Save key without region")}
                </button>
              ) : null}
            </div>
          ) : null}

          {pkg ? (
            pkg.generic && !varsMeta.active ? null : (
              <details>
                <summary className="cursor-pointer text-[11px] text-[var(--text-muted)]">{i18nT("providerEnv.advanced", undefined, "Advanced")}</summary>
                <div className="mt-1" data-testid="advanced-rows">
                  {variablesRow}
                  {pkg.generic ? null : (
                    <PaneLink label={i18nT("packageProviders.viewJson", undefined, "View as JSON")} testId="open-json" onClick={() => setPane({ at: "json" })} />
                  )}
                </div>
              </details>
            )
          ) : (
          <details>
            <summary className="cursor-pointer text-[11px] text-[var(--text-muted)]">{i18nT("providerEnv.advanced", undefined, "Advanced")}</summary>
            <div className="mt-1" data-testid="advanced-rows" data-loaded={loaded ? "1" : "0"}>
              {loadError ? <div className="text-xs text-[var(--severity-error-fg)]" data-testid="advanced-load-error">{loadError}</div> : null}
              {loaded?.writable === false ? <ReadOnlyNotice reason={loaded.reason} /> : null}
              <PaneLink label={i18nT("providerAdvanced.endpoint.title", undefined, "Endpoint")} testId="open-endpoint" onClick={() => setPane({ at: "endpoint" })}
                meta={blockDirty && (block.baseUrl !== baseline.block.baseUrl || headersText !== null) ? i18nT("providerAdvanced.changed", undefined, "changed") : i18nT("providerAdvanced.piDefault", undefined, "pi default")} />
              <PaneLink label={i18nT("providerAdvanced.models.title", undefined, "Models")} testId="open-models" onClick={() => setPane({ at: "models" })} meta={String(modelIds.length)} />
              {variablesRow}
              <PaneLink label={i18nT("providerAdvanced.json.edit", undefined, "Edit as JSON")} testId="open-json" onClick={() => setPane({ at: "json" })} />
              {showCopyRow ? (
                <PaneLink label={i18nT("providerAdvanced.copy.row", { name: target.row.name }, `Add another ${target.row.name}`)} testId="open-copy" onClick={() => setPane({ at: "copy" })} />
              ) : null}
            </div>
          </details>
          )}
        </div>

        {/* Variables pane: always mounted (hidden) so the portalled editor keeps its state (D1). */}
        <div hidden={pane.at !== "variables"} ref={setVarsEl} className="space-y-3" data-testid="pane-variables" />

        {pane.at === "endpoint" ? (
          <EndpointPane showUrl={!isCustom} url={block.baseUrl ?? ""} onUrl={(v) => setBaseUrl(v.trim() === "" ? undefined : v)}
            headersText={headersShown} onHeadersText={onHeaders} headersError={headersParse.error} readOnly={readOnly} reason={loaded?.reason} />
        ) : null}
        {pane.at === "models" ? (
          <ModelsPane ids={modelIds} onOpen={(mid) => setPane({ at: "model", id: mid })} onAdd={(mid) => editBlock((b) => addModel(b, mid))} readOnly={readOnly} reason={loaded?.reason} />
        ) : null}
        {pane.at === "model" ? (
          <ModelPane settings={modelSettings(block, pane.id)} effective={effectiveOf(pane.id)} texts={modelTexts[pane.id] ?? {}}
            onText={(field, v) => onModelText(pane.id, field, v)} errors={modelErrors[pane.id] ?? {}}
            onReasoning={(v) => editBlock((b) => patchModel(b, pane.id, { reasoning: v }))}
            onVision={(v) => editBlock((b) => patchModel(b, pane.id, { input: v ? ["text", "image"] : ["text"] }))}
            readOnly={readOnly} reason={loaded?.reason} />
        ) : null}
        {pane.at === "json" && pkg ? (
          <PackageProviderJson entryId={pkg.entryId} onSaved={() => onPackageChanged?.()} />
        ) : null}
        {pane.at === "json" && !pkg ? (
          <JsonPane text={jsonText ?? JSON.stringify(block, null, 2)} onText={onJson} error={jsonError} readOnly={readOnly} reason={loaded?.reason}
            label={isAuth ? "models.json" : "providers.json"} />
        ) : null}
        {pane.at === "copy" && isAuth ? (
          <div className="space-y-3" data-testid="pane-copy">
            <TextField label={i18nT("providers.customName", undefined, "Name")} hint={null} value={copyName} onChange={(v) => { setCopyName(v); setCopyError(null); }}
              placeholder={i18nT("providerAdvanced.copy.namePlaceholder", undefined, "Global")} testIds={{ control: "copy-name" }} />
            {copyName.trim() !== "" ? (
              <div className="text-[11px] text-[var(--text-muted)]" data-testid="copy-id">{copyId(runtimeId, copyName) ?? ""}</div>
            ) : null}
            <TextField label={i18nT("gateway.apiKey", undefined, "API Key")} hint={i18nT("providerAdvanced.copy.keyHintNew", { name: target.row.name }, `Optional. Leave empty to use ${target.row.name}'s key.`)}
              mono type="password" autoComplete="off" value={copyKey} onChange={setCopyKey} testIds={{ control: "copy-new-key" }} />
            {catalogMethods?.some((m) => m.fields.some((f) => f.endpoint)) ? (
              <VertexEndpointFields baseUrl={copyUrl} onChange={(u) => { if (u !== null) setCopyUrl(u); }} onInvalidChange={setCopyVertexInvalid} />
            ) : null}
            {copyError ? <div className="text-xs text-[var(--severity-error-fg)]" data-testid="copy-error" role="alert">{copyError}</div> : null}
          </div>
        ) : null}
      </PaneShell>
    </div>
  );
}

/** The copy's own name: its id without the `<base>-` prefix. */
function slugName(copyIdValue: string, base: string): string {
  return base && copyIdValue.startsWith(`${base}-`) ? copyIdValue.slice(base.length + 1) : slugify(copyIdValue) || copyIdValue;
}

// ── Main pane of a built-in / models.json-only provider ──────────────────────

function AuthMain({ target, flow, useEnvFields, blockBaseUrl, readOnly, refusal, onDraft, onBaseUrl, onStartFlow, onSendInput, onCancelFlow, onSignOut, pkg, variablesHost }: {
  target: Extract<EditTarget, { source: "auth" }>;
  flow?: AddDialogFlowState;
  useEnvFields: boolean;
  blockBaseUrl: string | undefined;
  readOnly: boolean;
  refusal: { code: string; name: string } | null;
  onDraft: (d: EnvDraft) => void;
  onBaseUrl: (url: string | undefined | null) => void;
  onStartFlow: () => void;
  onSendInput: (flowId: string, value: string) => Promise<void>;
  onCancelFlow: (flowId: string) => void;
  onSignOut: () => void;
  pkg?: PackageRowInfo;
  /** The dialog's Variables pane: every `ProviderEnvFields` mount renders its variables there. */
  variablesHost: VariablesHost;
}) {
  const { row, kind } = target;
  const pkgVariables = pkg?.inputs.some((i) => !i.reserved && i.from !== "key") ?? false;
  if (kind === "subscription") {
    return (
      <div className="space-y-3" data-testid="edit-subscription">
        <SettingsFacts rows={[
          [i18nT("providerAdvanced.signedIn", undefined, "Signed in"), row.name],
          ...(target.expiryText ? [[i18nT("providerAdvanced.expires", undefined, "Expires"), target.expiryText] as const] : []),
        ]} />
        {flow ? (
          <>
            <OAuthFlowView flow={flow} onSendInput={onSendInput} onCancel={onCancelFlow} />
            {flow.phase === "error" ? (
              <div data-testid="dialog-flow-error">
                <div className="text-xs text-[var(--severity-error-fg)]">{flow.error}</div>
                <button type="button" className={`${PANE_BUTTON} mt-2`} data-testid="dialog-try-again" onClick={onStartFlow}>
                  {i18nT("providers.tryAgain", undefined, "Try Again")}
                </button>
              </div>
            ) : null}
          </>
        ) : (
          <div className="flex gap-2">
            {row.subscription !== false ? (
              <button type="button" className={PANE_BUTTON} data-testid="sign-in-again" onClick={onStartFlow}>
                {i18nT("providerAdvanced.signInAgain", undefined, "Sign in again")}
              </button>
            ) : null}
            <button type="button" className={PANE_BUTTON} data-testid="sign-out" onClick={onSignOut}>
              {i18nT("common.signOut", undefined, "Sign Out")}
            </button>
          </div>
        )}
        {pkg && pkgVariables ? (
          <ProviderEnvFields providerId={pkg.entryId} stored={row} refusal={refusal} onChange={onDraft}
            packageEnv={{ mode: "variables", inputs: pkg.inputs }} variablesHost={variablesHost} />
        ) : null}
      </div>
    );
  }
  if (pkg) {
    if (!pkg.method) {
      return (
        <p className="text-xs text-[var(--text-secondary)]" data-testid="edit-package-managed">
          {i18nT("packageProviders.managedByPackage", undefined, "The package manages this provider's access. Its registration is under Advanced.")}
        </p>
      );
    }
    return (
      <div className="space-y-3" data-testid="provider-edit">
        <ProviderEnvFields providerId={pkg.entryId} stored={row} refusal={refusal} onChange={onDraft}
          packageEnv={{ mode: (row as { packageForm?: string }).packageForm === "prompts" ? "variables" : "key", inputs: pkg.inputs }}
          variablesHost={variablesHost} />
        {row.maskedKey || (row.env?.length ?? 0) > 0 || pkg.storedCredential ? (
          <button type="button" className={PANE_BUTTON} data-testid="package-remove-credential" onClick={onSignOut}>
            {i18nT("packageProviders.removeKey", undefined, "Remove key")}
          </button>
        ) : null}
      </div>
    );
  }
  if (useEnvFields) {
    return (
      <div data-testid="provider-edit">
        <ProviderEnvFields providerId={row.id} stored={row} refusal={refusal} onChange={onDraft}
          endpoint={{ baseUrl: blockBaseUrl, readOnly, onChange: onBaseUrl }} variablesHost={variablesHost} />
      </div>
    );
  }
  return (
    <SettingsFacts rows={[[
      i18nT("providerAdvanced.keyFrom", undefined, "Key from"),
      row.envVar ? <code key="e" className="font-mono">{row.envVar}</code> : (row.authLabel ?? i18nT("providers.ambientMechanism", undefined, "application default credentials · not stored by pi")),
    ]]} />
  );
}
