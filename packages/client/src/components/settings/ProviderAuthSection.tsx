/**
 * Provider Authentication section for Settings panel — the CONNECTED LIST.
 *
 * One list of everything credentialed, merged from two independent sources
 * keyed by (source, id) — `auth` rows from GET /api/provider-auth/status and
 * `custom` rows from GET /api/providers — and badged by credential KIND
 * (Subscription / API key / Environment / Custom endpoint). The provider
 * catalogue is never rendered: the Add-provider dialog is the single entry
 * point for anything unconfigured.
 *
 * The section OWNS every flow (design D4): one GET /flow/:flowId poll per
 * flow — its timer and failure budget keyed per provider here, NOT in the
 * dialog — closing the dialog unmounts presentation, never an in-flight flow,
 * and a flow completing (or being refused) after dismissal still lands on this
 * section's handleChanged.
 *
 * Invariants preserved from the pre-redesign structure:
 *   - `handleChanged` is the SINGLE dispatch funnel for PROVIDER_AUTH_EVENT —
 *     exactly one event per successful write, from any control; never
 *     dispatched from `refresh` (a mount must not look like a write).
 *   - every flow's poll aborts after 3 consecutive failed responses — the
 *     old device-code poll's "no budget" asymmetry is unified away.
 *   - a failed or malformed status renders an inline error + Retry and never
 *     reaches an ErrorBoundary.
 *   - an Anthropic subscription sign-in asks to turn on Claude subscription
 *     compat (never installs a package); the anthropic row carries its switch.
 *
 * See changes: redesign-providers-settings-page, fix-corrupt-auth-json-500,
 * dispatch-provider-auth-event, warn-missing-anthropic-messages-peer,
 * retire-anthropic-messages-bridge.
 */

import { catalogEntry } from "@blackbelt-technology/pi-dashboard-shared/provider-env-catalog.js";
import type { CompletionHealth, LegacyProviderIdEntry, OAuthFlowStatus, ProviderAuthStatus } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { parseVertexBaseUrl } from "@blackbelt-technology/pi-dashboard-shared/vertex-regions.js";
import {
  mdiAlert,
  mdiInformationOutline,
  mdiKey,
  mdiKeyPlus,
  mdiLoading,
  mdiRefresh,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAsyncAction } from "../../hooks/useAsyncAction.js";
import { PROVIDER_AUTH_EVENT } from "../../hooks/useProvidersReady.js";
import { getApiBase } from "../../lib/api/api-context.js";
import { type ApiRefusal, getProviderOverride, type PatchProviderEntryBody, patchProviderEntry, putProviderOverride } from "../../lib/api/provider-overrides-api.js";
import { type ProviderHealth, refreshProviderModels, testProvider } from "../../lib/api/providers-api.js";
import { claudeCompatStore } from "../../lib/claude-compat/claude-compat-store.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { logRejection } from "../../lib/report-error.js";
import { copyText } from "../../lib/util/clipboard.js";
import { InlineMessage } from "../primitives/InlineMessage.js";
import { Toast, type ToastVariant, useToast } from "../primitives/Toast.js";
import {
  ClaudeCompatRowControl,
  ClaudeCompatSignInPrompt,
  ClaudeCompatUninstallNotice,
  compatSaveFailedText,
} from "./ClaudeCompatControls.js";
import { BTN, ConfirmDialog, ItemRow, type MenuAction } from "./kit/index.js";
import {
  type AddDialogFlowState,
  type CustomEndpointInput,
  countSelectable,
  isConfiguredRow,
  ProviderAddDialog,
} from "./ProviderAddDialog.js";
import { type EditTarget, ProviderEditDialog } from "./ProviderEditDialog.js";
import {
  type ApiKeySaveBody,
  type ApiKeySaveFailure,
  refusalMessage,
  rowEnvSummary,
  rowEnvWarning,
} from "./ProviderEnvFields.js";
import { derivePillView, type LiveTestResult, ProviderHealthPill } from "./ProviderHealthPill.js";
import { TestButton, TestModelPicker, TestResultLine, useRowCompletionTest } from "./ProviderTestControls.js";
import { rowTestAffordance } from "./provider-completion-view.js";
import { fetchRadiusMcpOffer, RadiusMcpOffer, type RadiusMcpOfferInfo } from "./RadiusMcpOffer.js";
import { useFollowTesting } from "./useFollowTesting.js";

// ── Fetch helpers ────────────────────────────────────────────────────────────

/** Consecutive malformed/non-ok poll responses tolerated before an auth-code login aborts. */
const POLL_MAX_CONSECUTIVE_FAILURES = 3;
/**
 * Mirrors the server's flow lifetime (D7): a flow lives at least 10 minutes, and
 * a device code extends it to `expiresInSeconds + 60 s`. A FLAT client cap would
 * abandon a still-valid 900 s device code while the server kept the flow alive.
 */
const FLOW_DEFAULT_LIFETIME_MS = 10 * 60 * 1000;
const DEVICE_CODE_SLACK_MS = 60 * 1000;

/**
 * The next client-side deadline for a flow: the later of what is already armed
 * and an ABSOLUTE candidate instant.
 *
 * Mirrors the server's D7 rule exactly (`expiresAt = max(expiresAt, deadline + 60 s)`,
 * evaluated once at the device_code EVENT). Both halves matter:
 *   - the candidate is an absolute WALL-CLOCK instant, anchored once per flow.
 *     A `now + expiresInSeconds` candidate recomputed on every 2 s poll drifts
 *     forward by 2 s each tick, so the cap would never fire while the flow was
 *     pending — the flow would then only end when the server pruned it and the
 *     poll 404'd.
 *   - the `max` keeps a SHORTER device code from shortening the flow's 10-minute
 *     floor.
 *
 * Exported for its regression test.
 */
export function nextFlowDeadline(current: number | undefined, candidateAt: number): number {
  return current !== undefined && candidateAt <= current ? current : candidateAt;
}

/** Delay before the single post-write health reconcile read (F10). */
const HEALTH_RECONCILE_DELAY_MS = 2000;

/**
 * Fail closed on BOTH failure classes — a non-ok response and a body that is
 * not an array — instead of feeding a Fastify error envelope (or any object)
 * into `statuses.filter(...)`, which white-screened the whole Settings panel
 * on a corrupt auth.json. See change: fix-corrupt-auth-json-500.
 */
async function fetchStatus(): Promise<ProviderAuthStatus[]> {
  const res = await fetch(`${getApiBase()}/api/provider-auth/status`);
  if (!res.ok) {
    throw new Error(i18nT("err.providerAuthStatusHttp", undefined, `Provider status request failed (${res.status}).`));
  }
  const data: unknown = await res.json();
  // Array.isArray accepts [null] — and a null item would still crash the
  // rows' property access at render. Validate the items too.
  if (!Array.isArray(data) || !data.every((s) => s !== null && typeof s === "object")) {
    throw new Error(i18nT("err.providerAuthStatusShape", undefined, "Provider status response was malformed."));
  }
  return data;
}

/** One entry of GET /api/providers (redacted). */
interface ProviderListEntry {
  baseUrl?: string;
  apiKey?: string;
  api?: string;
  apiKeyResolved?: boolean;
  /** Present on a copy: the built-in provider id it copies. */
  copyOf?: string;
  /** Copy: the user's display name (falls back to the id's slug). */
  displayName?: string;
  /** Row warning the bridge catalogue computes for a copy. */
  warning?: "needs_key" | "command_key" | "name_taken";
}

/** The redacted custom-endpoint map + cached health from GET /api/providers. */
interface ProvidersPayload {
  providers: Record<string, ProviderListEntry>;
  health: Record<string, ProviderHealth>;
  /** Last completion-test result per custom name (add-provider-completion-test); absent on an older server. */
  completion: Record<string, CompletionHealth>;
  /** Custom names with a completion test running or scheduled. */
  testing: Record<string, boolean>;
}

const asRecord = <T,>(v: unknown): Record<string, T> => (v && typeof v === "object" ? (v as Record<string, T>) : {});

async function fetchProviders(): Promise<ProvidersPayload> {
  const res = await fetch(`${getApiBase()}/api/providers`);
  if (!res.ok) {
    throw new Error(i18nT("err.providersListHttp", undefined, `Provider list request failed (${res.status}).`));
  }
  const data: any = await res.json();
  if (!data || typeof data !== "object" || !data.providers || typeof data.providers !== "object") {
    throw new Error(i18nT("err.providersListShape", undefined, "Provider list response was malformed."));
  }
  return {
    providers: data.providers,
    health: data.health && typeof data.health === "object" ? data.health : {},
    completion: asRecord<CompletionHealth>(data.completion),
    testing: asRecord<boolean>(data.testing),
  };
}

/**
 * D5 — whether a bridge has pushed a provider catalogue since the last
 * disconnect (`ready`), and whether the server's own runtime supplies api-key
 * rows meanwhile (`fallback`; absent on an older server).
 * See change: fix-provider-catalogue-first-run (D5).
 */
async function fetchCatalogueReady(): Promise<{ ready: boolean; fallback: boolean }> {
  const res = await fetch(`${getApiBase()}/api/provider-auth/catalogue-ready`);
  if (!res.ok) throw new Error(`catalogue-ready ${res.status}`);
  const data: any = await res.json();
  return { ready: data?.ready === true, fallback: data?.fallback === true };
}

/**
 * Provider ids pi renamed that still appear in pi's agent-dir files. Fails
 * quiet to an empty list (older server without the route, malformed body): the
 * notice is advisory, so its absence is the safe default.
 * See change: update-pi-core-1-1-adopt-apis.
 */
async function fetchLegacyProviderIds(): Promise<LegacyProviderIdEntry[]> {
  const res = await fetch(`${getApiBase()}/api/provider-auth/legacy-provider-ids`);
  if (!res.ok) return [];
  const data: any = await res.json();
  const list: unknown = data?.legacyProviderIds;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (e): e is LegacyProviderIdEntry =>
      e !== null && typeof e === "object" && typeof e.legacyId === "string" && typeof e.newId === "string" && Array.isArray(e.locations),
  );
}

/** DELETE a provider credential, surfacing the backend error detail on failure. */
async function deleteProvider(id: string, fallback: string): Promise<void> {
  const res = await fetch(`${getApiBase()}/api/provider-auth/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(conflictMessage(body) || (body && typeof body.error === "string" ? body.error : null) || fallback);
  }
}

/** A Vertex key check is re-read once per second while pending, for at most this many reads (12 s). */
const KEY_CHECK_POLL_MS = 1000;
const KEY_CHECK_POLL_MAX = 12;

type PutResult = { ok: true; row?: ProviderAuthStatus } | { ok: false; failure: ApiKeySaveFailure };

/** PUT an api-key credential (key and/or `env` patch). Success carries the fresh status row. */
async function putApiKey(id: string, body: ApiKeySaveBody): Promise<PutResult> {
  const res = await fetch(`${getApiBase()}/api/provider-auth/api-key`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider: id, ...body }),
  });
  if (res.ok) {
    const data: any = await res.json().catch(() => null);
    const row = data && typeof data === "object" && data.row && typeof data.row === "object" ? (data.row as ProviderAuthStatus) : undefined;
    return { ok: true, row };
  }
  const data = await res.json().catch(() => null);
  const name = typeof data?.vars?.name === "string" ? data.vars.name : undefined;
  const message =
    conflictMessage(data) ||
    refusalMessage(data?.code, name) ||
    (data && typeof data.error === "string" ? data.error : null) ||
    i18nT("err.apiKeyWriteFailed", undefined, "Failed to save the API key.");
  return { ok: false, failure: { message, code: typeof data?.code === "string" ? data.code : undefined, name } };
}

/** Resolves after `ms`, or early when `signal` aborts (callers re-check `signal.aborted`). */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

/** Replace `row` in `rows` by id (append when absent). */
function upsertRow(rows: ProviderAuthStatus[], row: ProviderAuthStatus): ProviderAuthStatus[] {
  return rows.some((r) => r.id === row.id) ? rows.map((r) => (r.id === row.id ? row : r)) : [...rows, row];
}

/** PATCH a single custom endpoint (upsert). Returns the inline error message, or null. */
async function patchCustomProvider(name: string, body: { baseUrl?: string; apiKey?: string; api?: string }): Promise<string | null> {
  const res = await fetch(`${getApiBase()}/api/providers/${encodeURIComponent(name)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.ok) return null;
  const data = await res.json().catch(() => null);
  return conflictMessage(data) || (data && typeof data.error === "string" ? data.error : null) || i18nT("err.customProviderWriteFailed", undefined, `Failed to save ${name}.`);
}

/** DELETE a single custom endpoint. Returns the inline error message, or null. */
async function deleteCustomProvider(name: string): Promise<string | null> {
  const res = await fetch(`${getApiBase()}/api/providers/${encodeURIComponent(name)}`, { method: "DELETE" });
  if (res.ok) return null;
  const data = await res.json().catch(() => null);
  return conflictMessage(data) || (data && typeof data.error === "string" ? data.error : null) || i18nT("err.customProviderDeleteFailed", undefined, `Failed to remove ${name}.`);
}

/**
 * Translate the server's cross-type refusal (X1) into the localized message.
 * X15: the code `provider_auth.credential_type_conflict` carries an i18n key
 * in every shipped locale — the raw English `error` never renders for it.
 */
function conflictMessage(body: any): string | null {
  if (!body || body.code !== "provider_auth.credential_type_conflict") return null;
  const storedType = typeof body.vars?.storedType === "string" ? body.vars.storedType : "";
  return i18nT(
    "err.provider_auth.credential_type_conflict",
    { storedType },
    "A credential of a different type ({storedType}) is already stored for this provider — remove it first.",
  );
}

// ── Projection ───────────────────────────────────────────────────────────────

/** The four badge kinds (D1). */
type RowKind = "subscription" | "api-key" | "environment" | "custom-endpoint";

function authRowKind(row: ProviderAuthStatus): Exclude<RowKind, "custom-endpoint"> {
  if (row.flowType !== "api_key") return "subscription";
  // ONLY ambient or an environment-sourced credential earns Environment, and
  // only while no stored key takes precedence (stored beats ambient).
  if ((row.ambient === true || row.source === "environment") && !row.maskedKey) return "environment";
  return "api-key";
}

/**
 * E8 — a custom endpoint counts as configured when its stored key is non-empty
 * AND is not an UNRESOLVED `$NAME` environment reference. A resolved reference
 * IS listed; the key stays a reference (the redacted read passes `$`-refs
 * through verbatim, so sending it back preserves it).
 *
 * Resolution is decided in the SERVER's environment: when the read annotates a
 * `$NAME` entry with `apiKeyResolved` (present ONLY for `$`-refs), that signal
 * is authoritative. Only when the annotation is absent (older server) does the
 * conservative fallback apply — and in a browser, where no environment oracle
 * exists, an unannotated reference is treated as unresolved and stays
 * unlisted: an entry whose key cannot be resolved must not be presented as
 * usable.
 */
export function customEndpointConfigured(entry: { baseUrl?: string; apiKey?: string; api?: string; apiKeyResolved?: boolean } | undefined): boolean {
  const key = entry?.apiKey ?? "";
  if (!key) return false;
  if (!key.startsWith("$")) return true;
  if (typeof entry?.apiKeyResolved === "boolean") return entry.apiKeyResolved;
  const varName = key.slice(1);
  if (!varName) return false;
  if (typeof process === "undefined" || !process.env) return false;
  return process.env[varName] !== undefined && process.env[varName] !== "";
}

// ── Time formatting ──────────────────────────────────────────────────────────

function relativeExpiry(expires: number): string {
  const diff = expires - Date.now();
  if (diff <= 0) return "expired";
  const days = Math.floor(diff / 86_400_000);
  if (days > 0) return `expires in ${days}d`;
  const hours = Math.floor(diff / 3_600_000);
  if (hours > 0) return `expires in ${hours}h`;
  const mins = Math.floor(diff / 60_000);
  return `expires in ${mins}m`;
}

// ── Main component ───────────────────────────────────────────────────────────

export function ProviderAuthSection({ onCredentialsChanged, addOnly, addRequest, inlineAdd = true, onOpenModelProxy, packageProviderIds }: {
  /**
   * Fired after a credential write lands (API-key save/removal, custom-endpoint
   * write, OAuth or device-code completion) so the owner can refetch the model
   * catalogue. See change: settings-default-model-without-session.
   */
  onCredentialsChanged?: () => void;
  /**
   * Setup flow ("Other provider", "Sign in and test"): render ONLY the Add provider dialog, opened at
   * the picker (`initial: null`) or a provider's pane, and call `onClose` when it closes.
   * See change: redesign-settings-ux-and-onboarding (task 17.2).
   */
  addOnly?: { initial: string | null; onClose: () => void };
  /** The Providers page owns the "Add provider" button (page header); each increment opens the picker. */
  addRequest?: number;
  /** `false` hides the in-section Add button (the page header has it). */
  inlineAdd?: boolean;
  /** Shows the "Share these models … Model proxy" link under the list. */
  onOpenModelProxy?: () => void;
  /**
   * Ids listed under "From packages": a status row with one of these ids is not shown as Connected.
   * See change: package-registered-provider-loading (task 8.1).
   */
  packageProviderIds?: ReadonlySet<string>;
} = {}) {
  const [statuses, setStatuses] = useState<ProviderAuthStatus[]>([]);
  // Set when fetchStatus fails (non-ok, non-array, network). The section stays
  // mounted and interactive — the inline error carries a Retry so credentials
  // remain repairable from this state, and a failure of THIS source must not
  // hide custom-endpoint rows (X7). See change: fix-corrupt-auth-json-500.
  const [statusError, setStatusError] = useState<string | null>(null);
  const [providers, setProviders] = useState<ProvidersPayload>({ providers: {}, health: {}, completion: {}, testing: {} });
  // X8 — the inverse per-source degradation: a failed /api/providers read must
  // not hide credential rows.
  const [providersError, setProvidersError] = useState<string | null>(null);
  // D5 — null means "unknown" (no response yet, or the read failed): fail open,
  // consistent with the section's posture toward secondary signals.
  const [catalogueReady, setCatalogueReady] = useState<{ ready: boolean; fallback: boolean } | null>(null);
  // Renamed-provider-id notice (pi 1.0.3 azure rename); advisory, never blocks rows.
  const [legacyIds, setLegacyIds] = useState<LegacyProviderIdEntry[]>([]);
  const [loading, setLoading] = useState(true);
  // undefined = closed · null = picker · string = the selected provider's pane
  // (or the custom-endpoint sentinel).
  const [dialogProvider, setDialogProvider] = useState<string | null | undefined>(addOnly ? addOnly.initial : undefined);
  const addOnlyOnClose = addOnly?.onClose;
  useEffect(() => {
    if (addOnlyOnClose && dialogProvider === undefined) addOnlyOnClose();
  }, [addOnlyOnClose, dialogProvider]);
  useEffect(() => {
    if (addRequest) setDialogProvider(null);
  }, [addRequest]);
  // The Edit dialog's subject (every row's Edit opens it); null = closed.
  const [editing, setEditing] = useState<{ source: "auth" | "custom"; id: string } | null>(null);
  // D4 — section-owned flow state, keyed per provider. Two concurrent flows
  // never share a timer or a failure counter (F3).
  const [flows, setFlows] = useState<Record<string, AddDialogFlowState>>({});
  const flowsTimersRef = useRef(new Map<string, { interval?: ReturnType<typeof setInterval>; timeout?: ReturnType<typeof setTimeout>; failures: number; deadlineAt?: number; deviceCodeAt?: number }>());
  // F10 — names with a write in flight whose detached probe has not landed.
  // The ref mirrors the state so the reconcile timer's failure path can name
  // the entries whose cached health must drop without a stale closure.
  // Post-sign-in Radius MCP offer. See change: add-radius-provider-login (D4).
  const [radiusOffer, setRadiusOffer] = useState<RadiusMcpOfferInfo | null>(null);
  // Bumped on every completion and on dismissal: an offer read older than the
  // latest event is dropped instead of resurrecting a stale offer.
  const radiusOfferSeqRef = useRef(0);
  const providersRef = useRef<Record<string, ProviderListEntry>>({});
  providersRef.current = providers.providers;
  const [pendingHealth, setPendingHealth] = useState<Set<string>>(new Set());
  const pendingHealthRef = useRef<Set<string>>(new Set());
  const addPendingHealth = useCallback((name: string) => {
    pendingHealthRef.current = new Set(pendingHealthRef.current).add(name);
    setPendingHealth(pendingHealthRef.current);
  }, []);
  const clearPendingHealth = useCallback(() => {
    pendingHealthRef.current = new Set();
    setPendingHealth(new Set());
  }, []);
  const reconcileTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Aborted on unmount: ends a pending key-check poll without touching state afterwards.
  const unmountAbortRef = useRef(new AbortController());
  useEffect(() => {
    unmountAbortRef.current = new AbortController();
    const ac = unmountAbortRef.current;
    return () => ac.abort();
  }, []);
  const { messages, showToast, dismissToast } = useToast();
  // Claude subscription compat prompt, asked once per Anthropic subscription
  // sign-in completion. See change: retire-anthropic-messages-bridge.
  const [compatPrompt, setCompatPrompt] = useState(false);
  const showCompatSaveFailed = useCallback(() => showToast(compatSaveFailedText(), "error"), [showToast]);

  const refetchProviders = useCallback(async () => {
    try {
      const data = await fetchProviders();
      setProviders(data);
      setProvidersError(null);
    } catch (err: any) {
      setProvidersError(err?.message || i18nT("err.providersListUnknown", undefined, "The custom-endpoint list is unavailable."));
    }
  }, []);

  const refresh = useCallback(async () => {
    // Each source degrades independently (X7/X8): one failure never hides the
    // other source's rows.
    const statusPromise = fetchStatus()
      .then((data) => {
        setStatuses(data);
        setStatusError(null);
      })
      .catch((err: any) => {
        setStatusError(err?.message || i18nT("err.providerAuthStatusUnknown", undefined, "Provider status is unavailable."));
      });
    const providersPromise = refetchProviders();
    const readyPromise = fetchCatalogueReady()
      .then((availability) => setCatalogueReady(availability))
      .catch(() => setCatalogueReady(null));
    const legacyPromise = fetchLegacyProviderIds()
      .then((list) => setLegacyIds(list))
      .catch(() => setLegacyIds([]));
    await Promise.all([statusPromise, providersPromise, readyPromise, legacyPromise]);
    setLoading(false);
  }, [refetchProviders]);

  // Row-level credential change: dispatch the readiness hint, refresh this
  // section AND notify the owner. Deliberately NOT folded into `refresh`,
  // which also runs on mount — a mount must not look like a credential write.
  // The SINGLE dispatch funnel: every successful write from every control
  // lands here, exactly one event per write (F9). The event carries no
  // payload: it is a hint to refetch, never a claim that the credential count
  // changed. See change: dispatch-provider-auth-event.
  const handleChanged = useCallback(() => {
    window.dispatchEvent(new CustomEvent(PROVIDER_AUTH_EVENT));
    void refresh().catch(logRejection("ProviderAuthSection.refresh"));
    onCredentialsChanged?.();
  }, [refresh, onCredentialsChanged]);

  // ── F10 — exactly ONE health read ~2 s after a custom-endpoint write ───────
  const scheduleHealthReconcile = useCallback(() => {
    const timer = setTimeout(() => {
      reconcileTimersRef.current = reconcileTimersRef.current.filter((t) => t !== timer);
      void fetchProviders()
        .then((data) => {
          setProviders(data);
          clearPendingHealth();
        })
        .catch(() => {
          // The reconcile read failed: the just-written entries' cached health
          // is unknown — drop it to not-tested rather than show a stale pill.
          const stale = pendingHealthRef.current;
          setProviders((p) => {
            const nextHealth = { ...p.health };
            for (const name of stale) delete nextHealth[name];
            return { ...p, health: nextHealth };
          });
          clearPendingHealth();
        });
    }, HEALTH_RECONCILE_DELAY_MS);
    reconcileTimersRef.current.push(timer);
  }, []);

  // ── Flow completion / failure (section-owned, D4) ──────────────────────────
  /** Clear one flow's poll interval + timeout cap; the timers ref stays the single owner. */
  const stopFlowTimers = useCallback((id: string) => {
    const entry = flowsTimersRef.current.get(id);
    if (entry) {
      if (entry.interval) clearInterval(entry.interval);
      if (entry.timeout) clearTimeout(entry.timeout);
      flowsTimersRef.current.delete(id);
    }
  }, []);

  const finishFlow = useCallback((id: string) => {
    stopFlowTimers(id);
    setFlows((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    // A completion closes the dialog (the provider is now configured — the
    // picker entry is gone) and lands the single dispatch.
    setDialogProvider(undefined);
    setEditing(null);
    handleChanged();
    // Anthropic subscription sign-in only: ask to turn on Claude subscription
    // compat, detached so the sign-in is never blocked. A live read decides;
    // an unreadable switch still asks (Turn on is harmless when already on).
    // See change: retire-anthropic-messages-bridge (C2).
    if (id === "anthropic") {
      void claudeCompatStore.read().then((value) => {
        if (value !== true) setCompatPrompt(true);
      });
    }
    // pi 1.0.0 `/login` follow-up: only a completed Radius sign-in asks, and
    // only when the Pi-global mcp.json is not already configured. A failed read
    // (503/409) means no offer — never an error on a sign-in that succeeded.
    const seq = ++radiusOfferSeqRef.current;
    // Every completion first drops the displayed offer: it belongs to the
    // PREVIOUS sign-in and must not stay clickable while this one's read is
    // pending (or when that read reports configured / fails).
    setRadiusOffer(null);
    if (id === "radius") {
      void fetchRadiusMcpOffer()
        .then((offer) => {
          if (seq === radiusOfferSeqRef.current) setRadiusOffer(offer);
        })
        .catch(() => {
          if (seq === radiusOfferSeqRef.current) setRadiusOffer(null);
        });
    }
  }, [handleChanged, stopFlowTimers]);

  const failFlow = useCallback((id: string, error: string) => {
    stopFlowTimers(id);
    setFlows((prev) => ({ ...prev, [id]: { phase: "error", error } }));
  }, [stopFlowTimers]);

  // Unmount (leaving the page) still ends every flow — the abandoned-dialog
  // guarantee is scoped to DIALOG dismissal, not navigation (D4).
  useEffect(() => () => {
    for (const entry of flowsTimersRef.current.values()) {
      if (entry.interval) clearInterval(entry.interval);
      if (entry.timeout) clearTimeout(entry.timeout);
    }
    flowsTimersRef.current.clear();
    for (const timer of reconcileTimersRef.current) clearTimeout(timer);
  }, []);

  // ── Flow starter, poll, input, cancel (ONE of each — the server's
  //    /start + /flow contract replaced the auth-code/device-code pair) ──────

  /**
   * Start a sign-in flow (POST /start) and poll it to a terminal state. A
   * non-ok start (400 unknown provider / 500 failed before any step / 504
   * provider did not respond) is a TERMINAL pane error — no poll begins.
   */
  const startFlow = useCallback(async (id: string, enterpriseDomain?: string) => {
    setFlows((prev) => ({ ...prev, [id]: { phase: "starting" } }));
    let flowId: string;
    try {
      const res = await fetch(`${getApiBase()}/api/provider-auth/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // An EMPTY string is a real pre-answer ("github.com"); only an absent
        // value means "no pre-answer" and must let the flow ask. Collapsing ""
        // to undefined is what made the Copilot pane ask for the domain twice.
        body: JSON.stringify(
          enterpriseDomain === undefined
            ? { provider: id }
            : { provider: id, enterpriseDomain },
        ),
      });
      const data = (await res.json().catch(() => null)) as (OAuthFlowStatus & { error?: string }) | null;
      if (!res.ok || !data?.flowId) {
        throw new Error(data?.error || i18nT("err.authCodeStartFailed", undefined, "Failed to start the sign-in."));
      }
      flowId = data.flowId;
      // The server opens the system browser on the first authUrl; the poll
      // below OBSERVES the flow snapshot to a terminal state.
      setFlows((prev) => ({ ...prev, [id]: { phase: "waiting", status: data } }));
    } catch (err: any) {
      failFlow(id, err?.message ?? i18nT("err.authCodeStartFailed", undefined, "Failed to start the sign-in."));
      return;
    }

    const entry: { interval?: ReturnType<typeof setInterval>; timeout?: ReturnType<typeof setTimeout>; failures: number; deadlineAt?: number; deviceCodeAt?: number } = { failures: 0 };
    flowsTimersRef.current.set(id, entry);
    const stop = () => stopFlowTimers(id);

    /** Arm (or re-arm) the client cap at an absolute instant. Idempotent. */
    const armDeadline = (candidateAt: number) => {
      const at = nextFlowDeadline(entry.deadlineAt, candidateAt);
      if (at === entry.deadlineAt) return; // already armed at least this far out
      entry.deadlineAt = at;
      if (entry.timeout) clearTimeout(entry.timeout);
      entry.timeout = setTimeout(() => {
        stop();
        failFlow(id, i18nT("providers.loginTimedOut", undefined, "Login timed out. Please try again."));
      }, Math.max(0, at - Date.now()));
    };
    armDeadline(Date.now() + FLOW_DEFAULT_LIFETIME_MS);

    entry.interval = setInterval(async () => {
      if (!flowsTimersRef.current.has(id)) return; // stopped — drop the in-flight tick
      try {
        const statusRes = await fetch(`${getApiBase()}/api/provider-auth/flow/${encodeURIComponent(flowId)}`);
        if (statusRes.status === 404) {
          // The flow is gone server-side (invalid/expired) — no budget recovers it.
          const body = await statusRes.json().catch(() => null);
          // Cancelled while this read was in flight: the entry is gone, so
          // failing the flow here would resurrect a dead one on the section.
          if (!flowsTimersRef.current.has(id)) return;
          stop();
          failFlow(id, body?.error || i18nT("providers.authExpired", undefined, "Authorization expired"));
          return;
        }
        if (!statusRes.ok) throw new Error(`provider-auth flow ${statusRes.status}`);
        const status: OAuthFlowStatus = await statusRes.json();
        // Same guard after EVERY await: a cancel mid-read leaves `entry`
        // orphaned, and arming its timer / writing its state would bring the
        // cancelled flow back.
        if (!flowsTimersRef.current.has(id)) return;
        entry.failures = 0;
        // A device code extends the flow's life on the SERVER; the client's own
        // deadline must follow it, or the pane gives up mid-sign-in. The instant
        // is anchored ONCE per flow — `expiresInSeconds` is the code's TOTAL
        // life, echoed unchanged by every poll, so re-deriving it each tick
        // would push expiry forward forever.
        const expiresInSeconds = status.pending?.kind === "device_code" ? status.pending.expiresInSeconds : undefined;
        if (typeof expiresInSeconds === "number" && expiresInSeconds > 0 && entry.deviceCodeAt === undefined) {
          entry.deviceCodeAt = Date.now() + expiresInSeconds * 1000;
        }
        if (entry.deviceCodeAt !== undefined) {
          armDeadline(entry.deviceCodeAt + DEVICE_CODE_SLACK_MS);
        }
        // Keep the pane's snapshot current — never resurrect a flow that
        // already reached a terminal local state.
        setFlows((prev) => (prev[id]?.phase === "waiting" ? { ...prev, [id]: { phase: "waiting", status } } : prev));
        if (status.status === "complete") {
          stop();
          finishFlow(id);
        } else if (status.status === "error") {
          stop();
          failFlow(id, status.error || i18nT("providers.authExpired", undefined, "Authorization expired"));
        } else if (status.status === "expired") {
          stop();
          failFlow(id, i18nT("providers.authExpired", undefined, "Authorization expired"));
        }
      } catch {
        // Transient failures keep polling (a mid-login /api/restart must not
        // kill an in-flight login). Budget note: this is the UNIFIED budget —
        // the old device-code poll deliberately had none; every flow now ends
        // after POLL_MAX_CONSECUTIVE_FAILURES instead of silently waiting for
        // the 5-minute cap.
        entry.failures += 1;
        if (entry.failures >= POLL_MAX_CONSECUTIVE_FAILURES) {
          stop();
          failFlow(id, i18nT("providers.pollLostContact", undefined, "Lost contact with the dashboard while signing in — please try again."));
        }
      }
    }, 2000);

  }, [failFlow, finishFlow, stopFlowTimers]);

  /** POST one prompt answer into a live flow (manual_code / text / select). */
  const sendFlowInput = useCallback(async (flowId: string, value: string): Promise<void> => {
    // Fire-and-forget: 409 (no input pending), 404 (gone) and network errors
    // stay silent — the poll is the source of truth and renders the flow's
    // real state within one 2 s tick.
    await fetch(`${getApiBase()}/api/provider-auth/flow/${encodeURIComponent(flowId)}/input`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value }),
    });
  }, []);

  /** Cancel a pending flow: DELETE it server-side, stop its poll, back to the picker. */
  const cancelFlow = useCallback(async (id: string, flowId: string) => {
    stopFlowTimers(id);
    try {
      // 204 or 404 both end the flow locally — best-effort against the server.
      await fetch(`${getApiBase()}/api/provider-auth/flow/${encodeURIComponent(flowId)}`, { method: "DELETE" });
    } catch {
      // The flow expires server-side on its own; the local state is cleared regardless.
    }
    setFlows((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setDialogProvider(null); // return to the picker
  }, [stopFlowTimers]);

  // ── Write paths (every success funnels into handleChanged) ────────────────

  /**
   * Dialog/row api-key save. Returns the inline failure, or null on success.
   * A Vertex key is re-read once per second while its check is pending (max
   * 12 s), then the write closes as saved; a failed check leaves the pane
   * open with Google's reason (the key IS saved, so the list still refreshes).
   */
  const saveApiKey = useCallback(async (id: string, body: ApiKeySaveBody): Promise<ApiKeySaveFailure | null> => {
    const signal = unmountAbortRef.current.signal;
    const result = await putApiKey(id, body);
    if (signal.aborted) return null;
    if (!result.ok) return result.failure;
    let row = result.row;
    const first = result.row;
    if (first) setStatuses((prev) => upsertRow(prev, first));
    if (row?.keyCheck?.state === "pending") {
      for (let i = 0; i < KEY_CHECK_POLL_MAX && row?.keyCheck?.state === "pending"; i++) {
        await sleep(KEY_CHECK_POLL_MS, signal);
        if (signal.aborted) return null;
        try {
          const rows = await fetchStatus();
          if (signal.aborted) return null;
          setStatuses(rows);
          row = rows.find((r) => r.id === id);
        } catch {
          // A failed read counts against the 12 s budget; the next tick retries.
        }
      }
      if (row?.keyCheck?.state === "failed") {
        handleChanged();
        return { message: row.keyCheck.message ?? "", keyCheck: true };
      }
    }
    setDialogProvider(undefined);
    handleChanged();
    return null;
  }, [handleChanged]);

  /** Dialog custom-endpoint create. Returns the inline error, or null. */
  const saveCustomEndpoint = useCallback(async (input: CustomEndpointInput): Promise<string | null> => {
    const failure = await patchCustomProvider(input.name, { baseUrl: input.baseUrl, apiKey: input.apiKey, api: input.api });
    if (failure) return failure;
    // Optimistic upsert; the ~2 s reconcile read is what lands the pill (F10).
    setProviders((prev) => ({
      ...prev,
      providers: { ...prev.providers, [input.name]: { baseUrl: input.baseUrl, apiKey: input.apiKey, api: input.api } },
    }));
    addPendingHealth(input.name);
    scheduleHealthReconcile();
    setDialogProvider(undefined);
    handleChanged();
    return null;
  }, [handleChanged, scheduleHealthReconcile, addPendingHealth]);

  /**
   * One `PATCH /api/providers/:name` from the Edit dialog (custom edit, copy
   * edit, copy create). Returns the refusal, or null on success. A custom
   * endpoint's name is immutable (D3).
   */
  const saveEntry = useCallback(async (name: string, body: PatchProviderEntryBody): Promise<ApiRefusal | null> => {
    const r = await patchProviderEntry(name, body);
    if (!r.ok) return r;
    const isCopy = body.copyOf !== undefined || providersRef.current[name]?.copyOf !== undefined;
    setProviders((prev) => ({
      ...prev,
      providers: {
        ...prev.providers,
        [name]: {
          ...prev.providers[name],
          ...(body.baseUrl !== undefined ? { baseUrl: body.baseUrl } : {}),
          ...(body.apiKey !== undefined ? { apiKey: body.apiKey } : { apiKey: prev.providers[name]?.apiKey ?? "" }),
          ...(body.api !== undefined ? { api: body.api } : {}),
          ...(body.copyOf !== undefined ? { copyOf: body.copyOf } : {}),
          ...(body.name !== undefined ? { displayName: body.name } : {}),
        },
      },
    }));
    if (!isCopy) {
      addPendingHealth(name);
      scheduleHealthReconcile();
    }
    handleChanged();
    return null;
  }, [handleChanged, scheduleHealthReconcile, addPendingHealth]);

  /** Sign out from the Edit dialog's main pane. */
  const signOutFromDialog = useCallback(async (id: string) => {
    try {
      await deleteProvider(id, "Failed to sign out");
    } catch (err: any) {
      showToast(err?.message ?? "Failed to sign out", "error");
      return;
    }
    setEditing(null);
    handleChanged();
    showToast(i18nT("providers.signedOut", { name: statuses.find((s) => s.id === id)?.name ?? id }, "Signed out"), "success");
  }, [handleChanged, showToast, statuses]);

  /**
   * Removing a Vertex API key also removes a Vertex-form `baseUrl` in the same
   * action; a refused removal refuses the whole removal (D5).
   */
  const removeKey = useCallback(async (id: string, fallback: string) => {
    if (catalogEntry(id)?.methods.some((m) => m.fields.some((f) => f.endpoint))) {
      const o = await getProviderOverride(id);
      if (o.ok && o.data.block.baseUrl && parseVertexBaseUrl(o.data.block.baseUrl) !== null) {
        const block = { ...o.data.block };
        delete block.baseUrl;
        const w = o.data.writable ? await putProviderOverride(id, { block, revision: o.data.revision }) : null;
        if (!w?.ok) {
          const reason = w ? w.error : o.data.reason ?? "";
          throw new Error(i18nT("providerAdvanced.removeEndpointByHand", { reason }, `The endpoint can't be removed here: ${reason} Remove it by hand under Advanced, then remove the key.`));
        }
      }
    }
    await deleteProvider(id, fallback);
  }, []);

  /** Row Remove for a custom endpoint. */
  const [removingCustom, setRemovingCustom] = useState<string | null>(null);
  const removeCustomEndpoint = useCallback(async (name: string) => {
    setRemovingCustom(name);
    try {
      const failure = await deleteCustomProvider(name);
      if (failure) {
        showToast(failure, "error");
        return;
      }
      setProviders((prev) => {
        const nextProviders = { ...prev.providers };
        delete nextProviders[name];
        const nextHealth = { ...prev.health };
        delete nextHealth[name];
        return { ...prev, providers: nextProviders, health: nextHealth };
      });
      handleChanged();
      showToast(i18nT("providers.customRemoved", undefined, "Provider removed"), "success");
    } finally {
      setRemovingCustom(null);
    }
  }, [handleChanged, showToast]);

  useEffect(() => { void refresh().catch(logRejection("ProviderAuthSection.refresh")); }, [refresh]);

  // Follow a running completion test: re-read both sources (never dispatching the credential-change event)
  // while either reports `testing`, bounded. See change: add-provider-completion-test (D8).
  const followRead = useCallback(async () => {
    await Promise.all([
      fetchStatus().then(setStatuses).catch(() => {}),
      refetchProviders(),
    ]);
  }, [refetchProviders]);
  const anyTesting = statuses.some((s) => s.testing === true) || Object.values(providers.testing).some(Boolean);
  const { gaveUp: followGaveUp } = useFollowTesting(anyTesting, followRead);

  if (loading) {
    return <div className="text-[var(--text-muted)] text-sm py-2">{i18nT("providers.loadingProviderStatus", undefined, "Loading provider status…")}</div>;
  }

  // ── List projection ──────────────────────────────────────────────────────
  const configuredAuthRows = statuses.filter(isConfiguredRow).filter((s) => !packageProviderIds?.has(s.id));
  const customRows = Object.entries(providers.providers)
    // A copy lists without its own key: it uses the base's.
    .filter(([, entry]) => entry.copyOf !== undefined || customEndpointConfigured(entry))
    .map(([name, entry]) => ({ name, entry }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const hasRows = configuredAuthRows.length > 0 || customRows.length > 0;
  // Unavailable = no bridge catalogue AND no runtime fallback. With the
  // fallback the normal list/empty state renders plus an info notice.
  const catalogueUnavailable = catalogueReady?.ready === false && !catalogueReady.fallback;
  const catalogueFallback = catalogueReady?.ready === false && catalogueReady.fallback;

  const selectableCount = countSelectable(statuses);

  // The Edit dialog's subject, resolved against the live lists (a vanished row closes it).
  let editTarget: EditTarget | null = null;
  if (editing?.source === "auth") {
    const row = statuses.find((x) => x.id === editing.id);
    if (row) editTarget = { source: "auth", row, kind: authRowKind(row) as "subscription" | "api-key" | "environment", expiryText: row.expires != null ? relativeExpiry(row.expires) : undefined };
  } else if (editing?.source === "custom") {
    const entry = providers.providers[editing.id];
    if (entry) editTarget = { source: "custom", name: editing.id, entry };
  }

  const addDialog = (
    <ProviderAddDialog
      providerId={dialogProvider}
      statuses={statuses}
      flows={flows}
      onClose={() => setDialogProvider(undefined)}
      onSelectProvider={(id) => setDialogProvider(id)}
      onStartFlow={(id, domain) => void startFlow(id, domain).catch(logRejection("ProviderAuthSection.startFlow"))}
      onSendInput={sendFlowInput}
      onCancelFlow={(id, flowId) => void cancelFlow(id, flowId).catch(logRejection("ProviderAuthSection.cancelFlow"))}
      onSaveApiKey={saveApiKey}
      onSaveCustomEndpoint={saveCustomEndpoint}
    />
  );
  if (addOnly) return addDialog;

  return (
    <div className="space-y-4" data-tour="providers-list">
      <Toast messages={messages} onDismiss={dismissToast} />

      {compatPrompt && (
        <ClaudeCompatSignInPrompt onClose={() => setCompatPrompt(false)} onSaveFailed={showCompatSaveFailed} />
      )}
      <ClaudeCompatUninstallNotice />

      {radiusOffer && (
        <RadiusMcpOffer
          info={radiusOffer}
          onDone={(result) => {
            radiusOfferSeqRef.current += 1;
            setRadiusOffer(null);
            if (result) {
              showToast(
                i18nT("providers.radiusMcpDone", { count: result.reloaded }, `Radius MCP configured — ${result.reloaded} session(s) reloaded`),
                "success",
              );
            }
          }}
        />
      )}

      {/* pi renamed a provider id and the old one is still in pi's files. */}
      {legacyIds.length > 0 && (
        <InlineMessage
          severity="warning"
          icon={mdiAlert}
          testId="legacy-provider-rename-notice"
          title={i18nT("providers.legacyRename.title", undefined, "Warning: pi renamed the Azure provider")}
        >
          {legacyIds.map((e) => (
            <div key={e.legacyId} className="text-xs space-y-1">
              <p>
                {i18nT(
                  "providers.legacyRename.found",
                  { legacyId: e.legacyId, newId: e.newId, locations: e.locations.join(", ") },
                  `pi now calls this provider "${e.newId}". The old id "${e.legacyId}" is still in: ${e.locations.join(", ")}.`,
                )}
              </p>
              <p>
                {i18nT(
                  "providers.legacyRename.consequence",
                  undefined,
                  "Sessions that use the old id fall back to another model and do not reuse their prompt cache.",
                )}
              </p>
              <p>
                {i18nT(
                  "providers.legacyRename.fix",
                  { newId: e.newId },
                  `Rename the key or id to "${e.newId}", or sign in again with /login.`,
                )}
              </p>
            </div>
          ))}
        </InlineMessage>
      )}

      {/* Add-provider — the single entry point (provider-add-flow); on the Providers page it is the page action. */}
      {inlineAdd && <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          data-testid="add-provider-button"
          onClick={() => setDialogProvider(null)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded bg-[var(--accent-primary-strong)] hover:brightness-110 text-white font-medium"
        >
          <Icon path={mdiKeyPlus} size={0.5} />
          {i18nT("providers.addProviderAction", undefined, "Add provider")}
          <span data-testid="add-provider-count" className="opacity-80 font-normal">
            {i18nT("providers.availableCount", { count: selectableCount }, `${selectableCount} available`)}
          </span>
        </button>
      </div>}

      {/* X7 — a failed/malformed status renders inline, never an ErrorBoundary,
          and never hides the custom-endpoint source below. */}
      {statusError && (
        <InlineMessage
          severity="error"
          icon={mdiAlert}
          testId="provider-auth-status-error"
          title={statusError}
          actions={
            <button
              type="button"
              onClick={() => void refresh().catch(logRejection("ProviderAuthSection.refresh"))}
              className="focus-ring px-2 py-1 text-[11px] rounded border border-current bg-transparent disabled:opacity-60"
            >
              {i18nT("common.retry", undefined, "Retry")}
            </button>
          }
        />
      )}

      {/* X8 — the inverse per-source error, scoped beside the credential rows. */}
      {providersError && (
        <InlineMessage
          severity="error"
          icon={mdiAlert}
          testId="providers-list-error"
          title={providersError}
          actions={
            <button
              type="button"
              onClick={() => void refetchProviders()}
              className="focus-ring px-2 py-1 text-[11px] rounded border border-current bg-transparent disabled:opacity-60"
            >
              {i18nT("common.retry", undefined, "Retry")}
            </button>
          }
        />
      )}

      {/* D4/X6 — a flow that failed after the dialog closed renders HERE. */}
      {Object.entries(flows).filter(([, f]) => f.phase === "error").map(([id, f]) => {
        const name = statuses.find((s) => s.id === id)?.name ?? id;
        return (
          <InlineMessage
            key={`flow-error-${id}`}
            severity="error"
            icon={mdiAlert}
            testId="provider-flow-error"
            title={`${name}: ${f.error ?? ""}`}
          />
        );
      })}

      {/* D5/F7 — catalogue unavailable is a per-source notice, never a
          replacement for the list, and the empty state is suppressed. */}
      {catalogueFallback && (
        <InlineMessage
          severity="info"
          icon={mdiInformationOutline}
          testId="catalogue-fallback-notice"
          title={i18nT("providers.catalogueFallbackTitle", undefined, "More providers appear after your first session starts.")}
        />
      )}

      {catalogueUnavailable && (
        <InlineMessage
          severity="warning"
          icon={mdiAlert}
          testId="catalogue-unavailable-notice"
          title={i18nT("providers.catalogueUnavailableTitle", undefined, "API-key provider list unavailable.")}
        >
          <div>
            {i18nT(
              "providers.catalogueUnavailableBody",
              undefined,
              "No pi session is connected, so providers configured by API key or environment may be missing from this list — it may be out of date. Subscriptions are unaffected.",
            )}
          </div>
        </InlineMessage>
      )}

      {/* The connected list */}
      {hasRows ? (
        <div className="divide-y divide-[var(--border-secondary)]">
          {configuredAuthRows.map((p) => (
            <AuthRow
              key={`auth:${p.id}`}
              provider={p}
              kind={authRowKind(p)}
              onChanged={handleChanged}
              showToast={showToast}
              onCompatSaveFailed={p.id === "anthropic" ? showCompatSaveFailed : undefined}
              onEdit={() => setEditing({ source: "auth", id: p.id })}
              onRemoveKey={removeKey}
              followGaveUp={followGaveUp}
            />
          ))}
          {customRows.map(({ name, entry }) => (
            <CustomEndpointRow
              key={`custom:${name}`}
              name={name}
              entry={entry}
              baseName={entry.copyOf ? statuses.find((x) => x.id === entry.copyOf)?.name ?? entry.copyOf : undefined}
              health={providers.health[name]}
              completion={providers.completion[name]}
              serverTesting={providers.testing[name] === true}
              followGaveUp={followGaveUp}
              pending={pendingHealth.has(name)}
              onRefreshModels={refreshProviderModels}
              onRefreshed={handleChanged}
              onEdit={() => setEditing({ source: "custom", id: name })}
              onRemove={() => void removeCustomEndpoint(name).catch(logRejection("ProviderAuthSection.removeCustomEndpoint"))}
              removePending={removingCustom === name}
            />
          ))}
        </div>
      ) : !statusError && !providersError && !catalogueUnavailable ? (
        <div className="p-6 rounded bg-[var(--bg-tertiary)] border border-[var(--border-primary)] text-center" data-testid="providers-empty">
          <div className="text-sm font-medium text-[var(--text-primary)]">{i18nT("providers.emptyTitle", undefined, "No providers configured")}</div>
          <div className="text-xs text-[var(--text-muted)] mt-1">
            {i18nT("providers.emptyBody", undefined, "pi needs at least one provider credential before it can run a model.")}
          </div>
        </div>
      ) : null}

      {onOpenModelProxy && (
        <p className="text-[13px] text-[var(--text-secondary)]" data-testid="providers-proxy-link-line">
          {i18nT("providers.shareModels", undefined, "Share these models with other apps in")}{" "}
          <button type="button" data-testid="providers-proxy-link" onClick={onOpenModelProxy} className="focus-ring font-semibold text-[var(--accent-primary)] hover:underline">
            {i18nT("providers.modelProxyLink", undefined, "Model proxy")}
          </button>
          .
        </p>
      )}

      {addDialog}

      {editTarget && (
        <ProviderEditDialog
          key={`${editing?.source}:${editing?.id}`}
          target={editTarget}
          flow={editing ? flows[editing.id] : undefined}
          baseName={editTarget.source === "custom" && editTarget.entry.copyOf ? statuses.find((x) => x.id === editTarget.entry.copyOf)?.name : undefined}
          onClose={() => setEditing(null)}
          onStartFlow={(id) => void startFlow(id).catch(logRejection("ProviderAuthSection.startFlow"))}
          onSendInput={sendFlowInput}
          onCancelFlow={(id, flowId) => void cancelFlow(id, flowId).catch(logRejection("ProviderAuthSection.cancelFlow"))}
          onSignOut={(id) => void signOutFromDialog(id).catch(logRejection("ProviderAuthSection.signOut"))}
          onSaveApiKey={saveApiKey}
          onSaveEntry={saveEntry}
          onBlockSaved={handleChanged}
          onTest={testProvider}
        />
      )}
    </div>
  );
}

// ── Auth rows (subscription / api-key / environment) ─────────────────────────

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one row = credential kinds + menu + confirm
function AuthRow({ provider, kind, onChanged, showToast, onCompatSaveFailed, onEdit, onRemoveKey, followGaveUp }: {
  provider: ProviderAuthStatus;
  kind: Exclude<RowKind, "custom-endpoint">;
  onChanged: () => void;
  showToast: (text: string, variant?: ToastVariant) => void;
  /** Present only on the `anthropic` row: shows the Claude subscription compat switch. */
  onCompatSaveFailed?: () => void;
  /** Edit is on EVERY row: it opens the provider dialog. */
  onEdit: () => void;
  /** Key removal (a Vertex key also removes its Vertex-form endpoint). */
  onRemoveKey: (id: string, fallback: string) => Promise<void>;
  /** The section stopped following a running test (50 s bound): show the last finished result. */
  followGaveUp: boolean;
}) {
  const affordance = rowTestAffordance({ source: "auth", id: provider.id, name: provider.name, kind, envVar: provider.envVar });
  const test = useRowCompletionTest({ source: "auth", id: provider.id, completion: provider.completion, serverTesting: provider.testing, gaveUp: followGaveUp });
  const [picking, setPicking] = useState(false);
  const view = affordance.test ? derivePillView({ completion: test.completion, completionTesting: test.testing }) : ({ kind: "not-testable" } as const);
  const envWarning = kind === "api-key" ? rowEnvWarning(provider) : null;
  const envSummary = kind === "api-key" ? rowEnvSummary(provider) : null;

  // Sign-out / key-removal are synchronous REST deletes — confirm:"http" +
  // success toast. See change: add-async-action-feedback.
  const signOut = useAsyncAction(
    () => deleteProvider(provider.id, "Failed to sign out"),
    { showToast, successToast: i18nT("providers.signedOut", { name: provider.name }, `Signed out of ${provider.name}`), onSuccess: onChanged },
  );
  const remove = useAsyncAction(
    () => onRemoveKey(provider.id, "Failed to remove key"),
    { showToast, successToast: i18nT("providers.keyRemoved", { name: provider.name }, `Removed ${provider.name} key`), onSuccess: onChanged },
  );

  // An OAuth row whose server reports `subscription: false` is an account
  // sign-in (e.g. OpenRouter); absent (older server) keeps "Subscription".
  // See change: update-pi-core-1-0-adopt-apis (D8).
  const badgeLabel = kind === "subscription"
    ? provider.subscription === false
      ? i18nT("providers.badgeAccount", undefined, "Account")
      : i18nT("providers.badgeSubscription", undefined, "Subscription")
    : kind === "environment"
      ? i18nT("providers.badgeEnvironment", undefined, "Environment")
      : i18nT("providers.badgeApiKey", undefined, "API key");

  const [confirming, setConfirming] = useState(false);
  const isSignOut = kind === "subscription" && provider.authenticated;
  const canRemove = kind === "api-key";
  const details = [provider.name, badgeLabel, provider.maskedKey, provider.envVar, provider.id].filter(Boolean).join(" · ");
  const menu: MenuAction[] = [
    ...(affordance.test ? [{ label: i18nT("providers.test.anotherModel", undefined, "Test with another model…"), onSelect: () => setPicking(true) }] : []),
    { label: i18nT("providers.copyDetails", undefined, "Copy details"), onSelect: () => void copyText(details) },
    ...(isSignOut ? [{ label: i18nT("common.signOut", undefined, "Sign Out"), danger: true, onSelect: () => setConfirming(true) }] : []),
    ...(canRemove ? [{ label: i18nT("common.remove", undefined, "Remove"), danger: true, onSelect: () => setConfirming(true) }] : []),
  ];
  const busy = signOut.pending || remove.pending;

  return (
    <div className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0" data-testid="provider-row" data-row-id={provider.id} data-row-source="auth">
      <ItemRow
        icon={mdiKey}
        title={provider.name}
        testId={`provider-${provider.id}`}
        meta={(
          <>
            <span data-testid="provider-badge">{badgeLabel}</span>
            {/* expires === null is a PERMANENT credential (e.g. OpenRouter): it renders NO countdown and NO
                "expired" state, so the null check is explicit rather than truthy. */}
            {kind === "subscription" && provider.expires != null && <> · {relativeExpiry(provider.expires)}</>}
            {kind === "environment" && (
              <> · {provider.envVar
                ? i18nT("providers.fromEnvVar", { envVar: provider.envVar }, `from ${provider.envVar}`)
                : provider.authLabel
                  ? provider.authLabel
                  : i18nT("providers.ambientMechanism", undefined, "application default credentials · not stored by pi")}</>
            )}
            {kind === "api-key" && provider.maskedKey && <> · <code className="font-mono">{provider.maskedKey}</code></>}
            {envSummary && <span data-testid="provider-env-summary">{provider.maskedKey ? ` · ${envSummary}` : ` · ${envSummary}`}</span>}
          </>
        )}
        status={<ProviderHealthPill view={view} />}
        action={(
          <>
            {affordance.test && <TestButton rowId={provider.id} name={provider.name} testing={test.testing} onClick={() => void test.run()} />}
            <EditButton onClick={onEdit} disabled={busy} />
          </>
        )}
        menu={menu}
      />
      <TestResultLine
        rowId={provider.id}
        test={test}
        fromServer={kind === "environment"}
        notTestableText={affordance.test ? undefined : i18nT("providers.test.ambientLine", undefined, "Uses credentials from the dashboard server's environment, which cannot be tested from here.")}
      />
      {envWarning && (
        <div className="flex items-center gap-1 pl-[30px] text-xs text-[var(--severity-warning-fg)]" data-testid="provider-env-not-ready">
          <Icon path={mdiAlert} size={0.45} />
          {envWarning}
        </div>
      )}

      {/* Claude subscription compat — only on the authenticated anthropic subscription row.
          See change: retire-anthropic-messages-bridge. */}
      {onCompatSaveFailed && kind === "subscription" && provider.authenticated && (
        <ClaudeCompatRowControl onSaveFailed={onCompatSaveFailed} />
      )}
      {picking && affordance.test && (
        <TestModelPicker
          rowId={provider.id}
          source="auth"
          id={provider.id}
          onRun={(model) => { setPicking(false); void test.run(model); }}
          onCancel={() => setPicking(false)}
        />
      )}
      {confirming && (
        <ConfirmDialog
          testId="provider-remove-confirm"
          title={isSignOut ? i18nT("providers.signOutConfirmTitle", { name: provider.name }, `Sign out of ${provider.name}?`) : i18nT("providers.removeConfirmTitle", { name: provider.name }, `Remove ${provider.name}?`)}
          body={isSignOut
            ? i18nT("providers.signOutConfirmBody", undefined, "Its models disappear from the model picker. Sessions using them keep running until they end.")
            : i18nT("providers.removeConfirmBody", undefined, "Its models disappear from the model picker. Sessions using them keep running until they end. Your key stays in the vault until you delete it there.")}
          confirmLabel={isSignOut ? i18nT("common.signOut", undefined, "Sign Out") : i18nT("providers.removeProvider", undefined, "Remove provider")}
          cancelLabel={i18nT("providers.keepIt", undefined, "Keep it")}
          onCancel={() => setConfirming(false)}
          onConfirm={() => { setConfirming(false); (isSignOut ? signOut : remove).bind.onClick(); }}
        />
      )}
    </div>
  );
}

/** The row's Edit control — every row has one; it opens the provider dialog. */
function EditButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`${BTN} disabled:opacity-50`}>
      {i18nT("common.edit", undefined, "Edit")}
    </button>
  );
}

/** Row "Refresh models" control. See change: add-provider-models-refresh. */
function RefreshModelsButton({ refreshing, disabled, onClick }: { refreshing: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={refreshing || disabled}
      data-testid="provider-refresh-models"
      title={i18nT("providers.refreshModelsHint", undefined, "Re-fetch this provider's model list in every session")}
      className={`${BTN} disabled:opacity-50`}
    >
      <Icon path={refreshing ? mdiLoading : mdiRefresh} size={0.45} className={refreshing ? "animate-spin" : undefined} />
      {refreshing
        ? i18nT("common.refreshingModels", undefined, "Refreshing…")
        : i18nT("providers.refreshModels", undefined, "Refresh models")}
    </button>
  );
}

// ── Custom-endpoint row ──────────────────────────────────────────────────────

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one row = write state + health + menu
function CustomEndpointRow({ name, entry, baseName, health, completion, serverTesting, followGaveUp, pending, onRefreshModels, onRefreshed, onEdit, onRemove, removePending }: {
  name: string;
  entry: ProviderListEntry;
  /** Display name of a copy's base provider. */
  baseName?: string;
  health?: ProviderHealth;
  /** Last completion-test result of this entry (GET /api/providers `completion[name]`). */
  completion?: CompletionHealth;
  /** GET /api/providers reports a completion test of this entry running or scheduled. */
  serverTesting: boolean;
  /** The section stopped following a running test (50 s bound). */
  followGaveUp: boolean;
  /** A write just landed; its detached probe has not been reconciled yet. */
  pending: boolean;
  /** Re-fetch this provider's model list. See change: add-provider-models-refresh. */
  onRefreshModels: typeof refreshProviderModels;
  /** Funnel a successful refresh (catalogue refetch + provider-auth event). */
  onRefreshed: () => void;
  onEdit: () => void;
  onRemove: () => void;
  removePending: boolean;
}) {
  const isCopy = entry.copyOf !== undefined;
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<LiveTestResult | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Sync guard: a double click lands before the `refreshing` re-render.
  const refreshingRef = useRef(false);
  const mountedRef = useRef(true);
  // Re-arm on (re)mount: StrictMode's dev double-mount runs the cleanup once,
  // which would otherwise strand every later result as "unmounted".
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // See change: add-provider-models-refresh (D6, D6a).
  const refreshModels = async () => {
    if (refreshingRef.current || removePending) return;
    refreshingRef.current = true;
    setRefreshing(true);
    setError(null);
    const result = await onRefreshModels(name);
    refreshingRef.current = false;
    if (!mountedRef.current) return;
    setRefreshing(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // No fresh health → drop any obsolete live count; failed health → inline
    // error too (HTTP 200 still means the endpoint failed). CodeRabbit #894.
    const h = result.health;
    if (!h) setLive(null);
    else if (h.ok) setLive({ ok: true, modelCount: h.modelCount ?? 0 });
    else {
      const msg = h.error ?? "Refresh failed";
      setLive({ ok: false, status: h.status, error: msg });
      setError(msg);
    }
    onRefreshed();
  };

  const [picking, setPicking] = useState(false);
  const test = useRowCompletionTest({ source: "custom", id: name, completion, serverTesting, gaveUp: followGaveUp });
  const view = derivePillView({ testing: refreshing, live, pending, health, completion: test.completion, completionTesting: test.testing });
  const warning = entry.warning === "needs_key"
    ? i18nT("providers.copyWarning.needsKey", undefined, "Needs a key")
    : entry.warning === "command_key"
      ? i18nT("providers.copyWarning.commandKey", { name: baseName ?? entry.copyOf ?? "" }, `Server can't use ${baseName ?? entry.copyOf}'s key command`)
      : entry.warning === "name_taken"
        ? i18nT("providers.copyWarning.nameTaken", undefined, "A built-in provider already uses this id, so this copy is not registered")
        : null;
  const copyName = entry.displayName || (entry.copyOf && name.startsWith(`${entry.copyOf}-`) ? name.slice(entry.copyOf.length + 1) : name);

  const [confirming, setConfirming] = useState(false);
  const title = isCopy ? `${baseName ?? entry.copyOf} · ${copyName}` : name;
  const details = [title, entry.baseUrl, entry.api].filter(Boolean).join(" · ");
  const menu: MenuAction[] = [
    { label: i18nT("providers.test.anotherModel", undefined, "Test with another model…"), onSelect: () => setPicking(true) },
    { label: i18nT("providers.copyDetails", undefined, "Copy details"), onSelect: () => void copyText(details) },
    { label: i18nT("common.remove", undefined, "Remove"), danger: true, onSelect: () => setConfirming(true) },
  ];

  return (
    <div className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0" data-testid="provider-row" data-row-id={name} data-row-source="custom">
      <ItemRow
        icon={mdiKey}
        title={title}
        testId={`provider-${name}`}
        meta={(
          <>
            <span data-testid="provider-badge">{isCopy ? i18nT("providers.badgeCopy", undefined, "Copy") : i18nT("providers.badgeCustom", undefined, "Custom endpoint")}</span>
            {!isCopy && <> · <code className="font-mono">{entry.baseUrl}</code>{entry.api ? <> · {entry.api}</> : null}</>}
          </>
        )}
        status={<ProviderHealthPill view={view} />}
        action={(
          <>
            {!isCopy && <RefreshModelsButton refreshing={refreshing} disabled={removePending} onClick={() => void refreshModels()} />}
            <TestButton rowId={name} name={title} testing={test.testing} onClick={() => void test.run()} />
            <EditButton onClick={onEdit} disabled={refreshing} />
          </>
        )}
        menu={menu}
      />
      <TestResultLine rowId={name} test={test} fromServer={false} />
      {warning && (
        <div className="flex items-center gap-1 pl-[30px] text-xs text-[var(--severity-warning-fg)]" data-testid="provider-copy-warning">
          <Icon path={mdiAlert} size={0.45} />
          {warning}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-1 pl-[30px] text-xs text-[var(--severity-error-fg)]" data-testid="provider-refresh-error">
          <Icon path={mdiAlert} size={0.45} />
          {error}
        </div>
      )}
      {picking && (
        <TestModelPicker rowId={name} source="custom" id={name} onRun={(model) => { setPicking(false); void test.run(model); }} onCancel={() => setPicking(false)} />
      )}
      {confirming && (
        <ConfirmDialog
          testId="provider-remove-confirm"
          title={i18nT("providers.removeConfirmTitle", { name: title }, `Remove ${title}?`)}
          body={i18nT("providers.removeConfirmBody", undefined, "Its models disappear from the model picker. Sessions using them keep running until they end. Your key stays in the vault until you delete it there.")}
          confirmLabel={i18nT("providers.removeProvider", undefined, "Remove provider")}
          cancelLabel={i18nT("providers.keepIt", undefined, "Keep it")}
          onCancel={() => setConfirming(false)}
          onConfirm={() => { setConfirming(false); onRemove(); }}
        />
      )}
    </div>
  );
}
