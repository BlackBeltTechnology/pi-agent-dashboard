/**
 * Host of the built-in Add / Edit provider dialogs for ONE package provider (Needs setup / Edit on its row).
 *
 * Maps the entry to twin `ProviderAuthStatus` rows (`package-provider-rows.ts`) and wires the dialogs' callbacks to
 * the package routes: save → `PUT /api/package-providers/:id/credential`, remove → `DELETE …/credential`, start →
 * `POST …/sign-in`; flow status / input / cancel stay on `/api/provider-auth/flow/*`. A session-reported entry
 * keeps the generic key route. Owns its flow poll (closing the dialog does not end the flow) and dispatches
 * `provider-auth-event` once per successful write, never on a refusal.
 *
 * See change: package-provider-setup (D3).
 */
import type {
  PackageProviderCredentialView,
  PackageProviderEntry,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import type { OAuthFlowStatus } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PROVIDER_AUTH_EVENT } from "../../hooks/useProvidersReady.js";
import { getApiBase } from "../../lib/api/api-context.js";
import { deletePackageCredential, getPackageCredential, putPackageCredential } from "../../lib/api/package-credential-api.js";
import { testProvider } from "../../lib/api/providers-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { Toast, useToast } from "../primitives/Toast.js";
import { editRow, addRows, type PackageAuthRow } from "./package-provider-rows.js";
import { type AddDialogFlowState, ProviderAddDialog } from "./ProviderAddDialog.js";
import { ProviderEditDialog } from "./ProviderEditDialog.js";
import { type ApiKeySaveBody, type ApiKeySaveFailure, refusalMessage } from "./ProviderEnvFields.js";

const POLL_MS = 2000;
const POLL_MAX_FAILURES = 3;

/** The generic key route (session-reported providers): same body as the built-ins. */
async function putGenericKey(id: string, body: ApiKeySaveBody): Promise<ApiKeySaveFailure | null> {
  try {
    const res = await fetch(`${getApiBase()}/api/provider-auth/api-key`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: id, ...body }),
    });
    if (res.ok) return null;
    const data = await res.json().catch(() => null);
    const name = typeof data?.vars?.name === "string" ? data.vars.name : undefined;
    return {
      message: refusalMessage(data?.code, name) || (typeof data?.error === "string" ? data.error : null) || i18nT("err.apiKeyWriteFailed", undefined, "Failed to save the API key."),
      code: typeof data?.code === "string" ? data.code : undefined,
      name,
    };
  } catch (err) {
    return { message: err instanceof Error ? err.message : i18nT("err.apiKeyWriteFailed", undefined, "Failed to save the API key.") };
  }
}

async function deleteGeneric(id: string): Promise<string | null> {
  try {
    const res = await fetch(`${getApiBase()}/api/provider-auth/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) return null;
    const data = await res.json().catch(() => null);
    return typeof data?.error === "string" ? data.error : i18nT("packageProviders.removeFailed", undefined, "Failed to remove the credential.");
  } catch (err) {
    return err instanceof Error ? err.message : i18nT("packageProviders.removeFailed", undefined, "Failed to remove the credential.");
  }
}

export function PackageProviderSetup({ entry, mode, onClose, onChanged }: {
  entry: PackageProviderEntry;
  mode: "add" | "edit";
  onClose: () => void;
  /** A write landed (key, removal, sign-in, JSON save): the section re-reads the list. */
  onChanged: () => void;
}) {
  const generic = entry.origin === "session";
  const { messages, showToast, dismissToast } = useToast();
  const rows = useMemo(() => (mode === "add" ? addRows(entry) : []), [mode, entry]);
  // Add: a single method opens its pane directly; several open the picker (null).
  const [providerId, setProviderId] = useState<string | null>(rows.length === 1 ? rows[0].id : null);
  const [flows, setFlows] = useState<Record<string, AddDialogFlowState>>({});
  const timers = useRef(new Map<string, ReturnType<typeof setInterval>>());
  const mounted = useRef(true);
  const editRowRef = useRef<PackageAuthRow | undefined>(undefined);
  const [credential, setCredential] = useState<PackageProviderCredentialView | null | undefined>(mode === "edit" && !generic ? undefined : null);

  // The Edit dialog needs the masked credential (variable names, stored type) before it renders.
  useEffect(() => {
    if (mode !== "edit" || generic) return;
    let live = true;
    void getPackageCredential(entry.id).then((c) => { if (live) setCredential(c); });
    return () => { live = false; };
  }, [mode, generic, entry.id]);

  const stopTimer = useCallback((rowId: string) => {
    const t = timers.current.get(rowId);
    if (t) clearInterval(t);
    timers.current.delete(rowId);
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const t of timers.current.values()) clearInterval(t);
      timers.current.clear();
    };
  }, []);

  /** One success = one event, then the list re-read and the dialog closed. */
  const succeeded = useCallback(() => {
    window.dispatchEvent(new CustomEvent(PROVIDER_AUTH_EVENT));
    onChanged();
    // A save resolving after its dialog closed must not close a replacement dialog.
    if (mounted.current) onClose();
  }, [onChanged, onClose]);

  const failFlow = useCallback((rowId: string, error: string) => {
    stopTimer(rowId);
    if (mounted.current) setFlows((p) => ({ ...p, [rowId]: { phase: "error", error } }));
  }, [stopTimer]);

  const startFlow = useCallback(async (rowId: string) => {
    const row = (mode === "add" ? rows : []).find((r) => r.id === rowId) ?? (editRowRef.current?.id === rowId ? editRowRef.current : undefined);
    const method = row?.pkg?.method;
    if (!method) return;
    setFlows((p) => ({ ...p, [rowId]: { phase: "starting" } }));
    const failed = i18nT("packageProviders.signInFailed", undefined, "Failed to start the sign-in.");
    let status: (OAuthFlowStatus & { error?: string }) | null;
    try {
      const res = await fetch(`${getApiBase()}/api/package-providers/${encodeURIComponent(entry.id)}/sign-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method }),
      });
      status = (await res.json().catch(() => null)) as (OAuthFlowStatus & { error?: string }) | null;
      if (!res.ok || !status?.flowId) {
        failFlow(rowId, status?.error ?? failed);
        return;
      }
    } catch (err) {
      failFlow(rowId, err instanceof Error ? err.message : failed);
      return;
    }
    if (status.status === "complete") {
      succeeded();
      return;
    }
    if (status.status !== "pending") {
      failFlow(rowId, status.error ?? failed);
      return;
    }
    const flowId = status.flowId;
    if (mounted.current) setFlows((p) => ({ ...p, [rowId]: { phase: "waiting", status } }));
    let failures = 0;
    stopTimer(rowId);
    // This flow's own timer: a late response from a replaced (cancelled) flow on the same row must not touch the
    // new flow's state or stop its poll.
    const handle: ReturnType<typeof setInterval> = setInterval(async () => {
      const live = () => timers.current.get(rowId) === handle;
      if (!live()) return;
      try {
        const res = await fetch(`${getApiBase()}/api/provider-auth/flow/${encodeURIComponent(flowId)}`);
        const next = (await res.json().catch(() => null)) as (OAuthFlowStatus & { error?: string }) | null;
        if (!live()) return;
        if (res.status === 404 || !next) {
          failFlow(rowId, next?.error ?? i18nT("packageProviders.signInExpired", undefined, "The sign-in expired."));
          return;
        }
        if (!res.ok) throw new Error(`flow ${res.status}`);
        failures = 0;
        if (next.status === "complete") {
          stopTimer(rowId);
          succeeded();
        } else if (next.status === "pending") {
          setFlows((p) => (p[rowId]?.phase === "waiting" ? { ...p, [rowId]: { phase: "waiting", status: next } } : p));
        } else {
          failFlow(rowId, next.error ?? i18nT("packageProviders.signInExpired", undefined, "The sign-in expired."));
        }
      } catch {
        if (!live()) return;
        failures += 1;
        if (failures >= POLL_MAX_FAILURES) failFlow(rowId, i18nT("packageProviders.signInLost", undefined, "Lost contact with the dashboard while signing in."));
      }
    }, POLL_MS);
    timers.current.set(rowId, handle);
  }, [entry.id, mode, rows, failFlow, stopTimer, succeeded]);

  const sendInput = useCallback(async (flowId: string, value: string): Promise<void> => {
    const res = await fetch(`${getApiBase()}/api/provider-auth/flow/${encodeURIComponent(flowId)}/input`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value }),
    });
    if (!res.ok) throw new Error(`flow input ${res.status}`);
  }, []);

  const cancelFlow = useCallback(async (rowId: string, flowId: string) => {
    stopTimer(rowId);
    try {
      await fetch(`${getApiBase()}/api/provider-auth/flow/${encodeURIComponent(flowId)}`, { method: "DELETE" });
    } catch {
      // Expires server-side on its own.
    }
    if (!mounted.current) return;
    setFlows((p) => {
      const next = { ...p };
      delete next[rowId];
      return next;
    });
    if (rows.length !== 1) setProviderId(null); // back to the picker
  }, [rows.length, stopTimer]);

  const saveKey = useCallback(async (_rowId: string, body: ApiKeySaveBody): Promise<ApiKeySaveFailure | null> => {
    if (generic) {
      const failure = await putGenericKey(entry.id, body);
      if (failure) return failure;
    } else {
      const result = await putPackageCredential(entry.id, body);
      if (!result.ok) return result.failure;
    }
    succeeded();
    return null;
  }, [generic, entry.id, succeeded]);

  const removeCredential = useCallback(async () => {
    const failure = generic ? await deleteGeneric(entry.id) : await (async () => {
      const r = await deletePackageCredential(entry.id);
      return r.ok ? null : r.failure.message;
    })();
    if (failure) {
      showToast(failure, "error");
      return;
    }
    succeeded();
  }, [generic, entry.id, showToast, succeeded]);

  const editTarget = useMemo(
    () => (mode === "edit" && credential !== undefined ? editRow(entry, credential) : undefined),
    [mode, entry, credential],
  );
  editRowRef.current = editTarget;

  const toast = <Toast messages={messages} onDismiss={dismissToast} />;
  if (mode === "add") {
    return (
      <>
        {toast}
        <ProviderAddDialog
          providerId={providerId}
          statuses={rows}
          flows={flows}
          onClose={onClose}
          onSelectProvider={setProviderId}
          onStartFlow={(id) => void startFlow(id)}
          onSendInput={sendInput}
          onCancelFlow={(id, flowId) => void cancelFlow(id, flowId)}
          onSaveApiKey={saveKey}
          onSaveCustomEndpoint={async () => null}
          hideCustomEndpoint
        />
      </>
    );
  }
  if (!editTarget) return null;
  return (
    <>
      {toast}
      <ProviderEditDialog
        target={{ source: "auth", row: editTarget, kind: editTarget.flowType === "auth_code" ? "subscription" : "api-key" }}
        flow={flows[editTarget.id]}
        onClose={onClose}
        onStartFlow={(id) => void startFlow(id)}
        onSendInput={sendInput}
        onCancelFlow={(id, flowId) => void cancelFlow(id, flowId)}
        onSignOut={() => void removeCredential()}
        onSaveApiKey={saveKey}
        onSaveEntry={async () => null}
        onBlockSaved={onChanged}
        onTest={testProvider}
        onPackageChanged={() => {
          window.dispatchEvent(new CustomEvent(PROVIDER_AUTH_EVENT));
          onChanged();
          // The JSON save changed the stored variables: refresh the masked credential behind the main pane.
          void getPackageCredential(entry.id).then((c) => { if (mounted.current) setCredential(c); });
        }}
      />
    </>
  );
}
