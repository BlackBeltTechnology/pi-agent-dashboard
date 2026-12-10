/**
 * Settings → Providers "From packages": providers that pi packages register
 * (`GET /api/package-providers`), apart from the keys the user added. Rows show name, a model-count
 * pill, a meta line by origin and the load state; Refresh models re-runs the package load; Details
 * runs the package's sign-in methods through `POST /api/package-providers/:id/sign-in` (status / input /
 * cancel on `/api/provider-auth/flow/*`), plus Sign out / Remove key; session-reported entries keep Add key
 * and the `/login <id>` hint. Never a literal key.
 *
 * See change: package-registered-provider-loading (design D5, D6, D8; tasks 8.1-8.4, 8.16).
 */
import { SettingsFacts, SettingsNotice, SettingsStatusPill, SettingsTable } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { OAuthFlowStatus } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import type {
  PackageProviderAuthMethod,
  PackageProviderEntry,
  PackageProvidersResponse,
  PackageProviderWarning,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { mdiAlertCircle, mdiCheck, mdiLoading, mdiPackageVariantClosed, mdiRefresh } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useEffect, useState } from "react";
import type { PackageProvidersApi } from "../../hooks/usePackageProviders.js";
import { PROVIDER_AUTH_EVENT } from "../../hooks/useProvidersReady.js";
import { getApiBase } from "../../lib/api/api-context.js";
import { useI18n } from "../../lib/i18n/i18n.js";
import { BTN, ItemRow, Section } from "./kit/index.js";
import { OAuthFlowView } from "./OAuthFlowView.js";
import { PaneShell } from "./PaneShell.js";

type T = ReturnType<typeof useI18n>["t"];

/** Poll cadence of a running package sign-in; consecutive failures before the pane gives up. */
const SIGN_IN_POLL_MS = 1000;
const SIGN_IN_MAX_FAILURES = 5;

type SignInFlow =
  | { phase: "idle" }
  | { phase: "starting" | "waiting"; status?: OAuthFlowStatus }
  | { phase: "error"; error: string };

const loadedAt = (iso?: string): string | undefined =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : undefined;

const modelCount = (t: T, n: number): string =>
  n === 1 ? t("packageProviders.modelOne", undefined, "1 model") : t("packageProviders.modelMany", { n }, `${n} models`);

/** True for rows the dashboard does not load itself, so no Refresh models. */
const isUnloaded = (e: PackageProviderEntry): boolean => e.warning !== undefined;

function warningText(t: T, e: PackageProviderEntry, w: PackageProviderWarning): string {
  if (w.kind === "name_taken") {
    const owner =
      w.ownerKind === "builtin" ? t("packageProviders.ownerBuiltin", undefined, "a built-in provider")
      : w.ownerKind === "models_json" ? t("packageProviders.ownerModelsJson", undefined, "a models.json provider")
      : w.ownerKind === "providers_json" ? t("packageProviders.ownerSavedEndpoint", undefined, "a saved endpoint")
      : t("packageProviders.ownerPackage", { owner: e.owner ?? w.owner }, `another package (${e.owner ?? w.owner})`);
    return t(
      "packageProviders.warnNameTaken",
      { id: e.id, owner },
      `The name ${e.id} is taken by ${owner}. The dashboard keeps using it and does not load this package's ${e.id}.`,
    );
  }
  if (w.kind === "command_value") {
    return t(
      "packageProviders.warnCommand",
      { field: w.field },
      `This package reads ${w.field} with a command. Sessions can use it, but the dashboard does not run commands for package providers, so it is not in the dashboard's pickers or the model proxy.`,
    );
  }
  return t("packageProviders.warnRejected", { error: w.error }, `pi refused this registration: ${w.error}. The last good configuration stays in effect.`);
}

function Pill({ t, entry, refreshing }: { t: T; entry: PackageProviderEntry; refreshing: boolean }) {
  const w = entry.warning;
  let pill: ReactNode;
  if (refreshing) pill = <SettingsStatusPill tone="neutral" icon={mdiLoading} spinning>{t("packageProviders.refreshing", undefined, "Refreshing")}</SettingsStatusPill>;
  else if (entry.refreshError) pill = <SettingsStatusPill tone="error" icon={mdiAlertCircle}>{t("packageProviders.refreshFailed", undefined, "Refresh failed")}</SettingsStatusPill>;
  else if (w?.kind === "name_taken") pill = <SettingsStatusPill tone="warning" icon={mdiAlertCircle}>{t("packageProviders.nameTaken", undefined, "Name taken")}</SettingsStatusPill>;
  else if (w?.kind === "command_value") pill = <SettingsStatusPill tone="warning" icon={mdiAlertCircle}>{t("packageProviders.sessionsOnly", undefined, "Sessions only")}</SettingsStatusPill>;
  else if (w) pill = <SettingsStatusPill tone="warning" icon={mdiAlertCircle}>{t("packageProviders.rejected", undefined, "Rejected")}</SettingsStatusPill>;
  else pill = <SettingsStatusPill tone="success" icon={mdiCheck}>{modelCount(t, entry.models.length)}</SettingsStatusPill>;
  return <span data-testid="package-provider-pill">{pill}</span>;
}

function metaLine(t: T, e: PackageProviderEntry): string {
  if (e.origin === "session") {
    return t("packageProviders.metaSession", { cwd: e.cwd ?? "" }, `Reported by sessions in ${e.cwd ?? ""}`);
  }
  const parts = [t("packageProviders.metaPackage", { source: e.source ?? "" }, `Package ${e.source ?? ""}`)];
  if (e.warning) parts.push(t("packageProviders.notLoaded", undefined, "not loaded on the server"));
  else {
    parts.push(t("packageProviders.metaKey", { key: e.keySource }, `key: ${e.keySource}`));
    const time = loadedAt(e.lastGoodAt);
    if (time) parts.push(t("packageProviders.metaLoaded", { time }, `loaded ${time}`));
  }
  return parts.join(" · ");
}

function PackageRow({ entry, refreshing, onRefresh, onDetails }: {
  entry: PackageProviderEntry;
  refreshing: boolean;
  onRefresh: () => void;
  onDetails: () => void;
}) {
  const { t } = useI18n();
  const canRefresh = entry.origin === "package" && !isUnloaded(entry) && entry.canRefresh !== false;
  return (
    <div className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0" data-testid="package-provider-row" data-row-id={entry.id}>
      <ItemRow
        icon={mdiPackageVariantClosed}
        title={entry.displayName}
        meta={metaLine(t, entry)}
        status={<Pill t={t} entry={entry} refreshing={refreshing} />}
        action={
          <>
            {canRefresh && (
              <button
                type="button"
                className={`${BTN} disabled:opacity-50`}
                data-testid="package-provider-refresh"
                title={t("providers.refreshModelsHint", undefined, "Re-fetch this provider's model list in every session")}
                disabled={refreshing}
                onClick={onRefresh}
              >
                <Icon path={refreshing ? mdiLoading : mdiRefresh} size={0.45} className={refreshing ? "animate-spin" : undefined} />
                {refreshing ? t("packageProviders.refreshingAction", undefined, "Refreshing…") : t("packageProviders.refreshModels", undefined, "Refresh models")}
              </button>
            )}
            <button type="button" className={`${BTN} disabled:opacity-50`} data-testid="package-provider-details" onClick={onDetails}>
              {t("packageProviders.details", undefined, "Details")}
            </button>
          </>
        }
      />
      {entry.refreshError && (
        <p data-testid="package-provider-refresh-error" className="pl-[30px] text-[12px] text-[var(--severity-error-fg)]">{entry.refreshError}</p>
      )}
      {entry.warning && (
        <p data-testid="package-provider-warning" className="pl-[30px] text-[12px] text-[var(--severity-warning-fg)]">{warningText(t, entry, entry.warning)}</p>
      )}
    </div>
  );
}

/** Read-only details: what the package registered. Never shows a literal key. */
function DetailsDialog({ entry, onClose, onChanged }: { entry: PackageProviderEntry; onClose: () => void; onChanged: () => void }) {
  const { t } = useI18n();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flow, setFlow] = useState<SignInFlow>({ phase: "idle" });
  const flowId = flow.phase === "waiting" ? flow.status?.flowId : undefined;

  const credentialChanged = () => {
    window.dispatchEvent(new CustomEvent(PROVIDER_AUTH_EVENT));
    onChanged();
  };
  const run = async (req: () => Promise<Response>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await req();
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? fallback);
        return;
      }
      setKey("");
      credentialChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  };
  /** Sign-in finished: announce the change once (no credential in the event) and refetch. */
  const signInFinished = () => {
    setFlow({ phase: "idle" });
    credentialChanged();
  };
  const startSignIn = async (method: PackageProviderAuthMethod["kind"]) => {
    setFlow({ phase: "starting" });
    setError(null);
    const failed = t("packageProviders.signInFailed", undefined, "Failed to start the sign-in.");
    try {
      const res = await fetch(`${getApiBase()}/api/package-providers/${encodeURIComponent(entry.id)}/sign-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method }),
      });
      const body = (await res.json().catch(() => null)) as (OAuthFlowStatus & { error?: string }) | null;
      if (!res.ok || !body?.flowId) {
        setFlow({ phase: "error", error: body?.error ?? failed });
      } else if (body.status === "complete") signInFinished();
      else if (body.status === "pending") setFlow({ phase: "waiting", status: body });
      else setFlow({ phase: "error", error: body.error ?? failed });
    } catch (err) {
      setFlow({ phase: "error", error: err instanceof Error ? err.message : failed });
    }
  };
  // Poll the running flow; stops on unmount, cancel or any terminal state.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `flowId` is the deliberate trigger; the handlers read only stable setters.
  useEffect(() => {
    if (!flowId) return;
    let stopped = false;
    let failures = 0;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`${getApiBase()}/api/provider-auth/flow/${encodeURIComponent(flowId)}`);
        if (stopped) return;
        const status = (await res.json().catch(() => null)) as (OAuthFlowStatus & { error?: string }) | null;
        if (stopped) return;
        if (!res.ok || !status) {
          setFlow({ phase: "error", error: status?.error ?? t("packageProviders.signInExpired", undefined, "The sign-in expired.") });
          clearInterval(timer);
        } else if (status.status === "complete") {
          clearInterval(timer);
          signInFinished();
        } else if (status.status === "pending") {
          failures = 0;
          setFlow({ phase: "waiting", status });
        } else {
          clearInterval(timer);
          setFlow({ phase: "error", error: status.error ?? t("packageProviders.signInExpired", undefined, "The sign-in expired.") });
        }
      } catch {
        failures += 1;
        if (failures >= SIGN_IN_MAX_FAILURES && !stopped) {
          clearInterval(timer);
          setFlow({ phase: "error", error: t("packageProviders.signInLost", undefined, "Lost contact with the dashboard while signing in.") });
        }
      }
    }, SIGN_IN_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [flowId]);
  const sendFlowInput = async (id: string, value: string): Promise<void> => {
    await fetch(`${getApiBase()}/api/provider-auth/flow/${encodeURIComponent(id)}/input`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value }),
    });
  };
  const cancelSignIn = (id: string) => {
    setFlow({ phase: "idle" });
    void fetch(`${getApiBase()}/api/provider-auth/flow/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
  };
  const addKey = () =>
    run(
      () => fetch(`${getApiBase()}/api/provider-auth/api-key`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: entry.id, key: key.trim() }),
      }),
      t("packageProviders.addKeyFailed", undefined, "Failed to save the API key."),
    );
  const removeCredential = () =>
    run(
      () => fetch(`${getApiBase()}/api/provider-auth/${encodeURIComponent(entry.id)}`, { method: "DELETE" }),
      t("packageProviders.removeFailed", undefined, "Failed to remove the credential."),
    );

  const origin = entry.origin === "package"
    ? [t("packageProviders.factPackage", undefined, "Package"), <span key="p" className="font-mono">{entry.source}</span>] as const
    : [t("packageProviders.factFolder", undefined, "Folder"), <span key="f" className="font-mono">{entry.cwd}</span>] as const;
  const time = loadedAt(entry.lastGoodAt);
  const rows: [ReactNode, ReactNode][] = [
    [origin[0], origin[1]],
    ...(entry.baseUrl ? [[t("packageProviders.factEndpoint", undefined, "Endpoint"), <span key="e" className="font-mono">{entry.baseUrl}</span>] as [ReactNode, ReactNode]] : []),
    ...(entry.api ? [[t("packageProviders.factApi", undefined, "API"), entry.api] as [ReactNode, ReactNode]] : []),
    [t("packageProviders.factKey", undefined, "Key"), entry.keySourceUnset?.includes(entry.keySource)
      ? t("packageProviders.keyNotSet", { name: entry.keySource }, `${entry.keySource} (not set)`)
      : entry.keySource],
    ...(time ? [[t("packageProviders.factLoaded", undefined, "Loaded"), time] as [ReactNode, ReactNode]] : []),
  ];
  const noKey = entry.keySource === "none" && !entry.storedCredential;
  // Global entries sign in through their methods; the /login hint and Add key remain for session-reported
  // entries, and for a global entry whose server reported no methods at all (runtime unavailable).
  const methods = entry.origin === "package" ? (entry.authMethods ?? []) : [];
  const legacyAuth = entry.origin === "session" || (entry.origin === "package" && entry.authMethods === undefined);
  const storedType = entry.storedCredentialType ?? (entry.storedCredential ? (entry.hasOAuth ? "oauth" : "api_key") : undefined);
  const signingIn = flow.phase === "starting" || flow.phase === "waiting";

  return (
    <PaneShell title={entry.displayName} onBack={onClose} onClose={onClose} backLabel={t("common.close", undefined, "Close")} size="md">
      <div className="space-y-3" data-testid="package-provider-dialog">
        <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
          <Pill t={t} entry={entry} refreshing={false} />
        </div>
        <SettingsFacts testId="package-provider-facts" rows={rows} />
        <div className="max-h-[220px] overflow-y-auto">
          <SettingsTable
            testId="package-provider-models"
            caption={t("packageProviders.modelsCaption", { name: entry.displayName }, `Models ${entry.displayName} registers`)}
            columns={[t("packageProviders.colModel", undefined, "Model"), t("packageProviders.colName", undefined, "Name")]}
            rows={entry.models.map((m) => ({ key: m.id, cells: [<span key="i" className="font-mono">{m.id}</span>, m.name ?? ""] }))}
          />
        </div>
        <p className="text-[12px] text-[var(--text-secondary)]">
          {t("packageProviders.readOnlyNote", undefined, "The package sets these. To change them, update or reconfigure the package.")}
        </p>
        {methods.length > 0 && (
          <div className="space-y-2" data-testid="package-provider-signin">
            {signingIn ? (
              <OAuthFlowView flow={flow} onSendInput={sendFlowInput} onCancel={cancelSignIn} />
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {methods.map((m) => {
                  const conflict = storedType !== undefined && storedType !== m.kind;
                  return (
                    <button
                      key={m.kind}
                      type="button"
                      className={BTN}
                      data-testid={`package-provider-signin-${m.kind}`}
                      disabled={busy || conflict}
                      onClick={() => void startSignIn(m.kind)}
                    >
                      {m.kind === "oauth" ? t("packageProviders.signInWith", { name: m.name }, `Sign in with ${m.name}`) : m.name}
                    </button>
                  );
                })}
              </div>
            )}
            {!signingIn && storedType !== undefined && methods.some((m) => m.kind !== storedType) && (
              <p data-testid="package-provider-signin-conflict" className="text-[12px] text-[var(--text-secondary)]">
                {t("packageProviders.removeFirst", { type: storedType === "oauth" ? "sign-in" : "API key" }, `Remove the stored ${storedType === "oauth" ? "sign-in" : "API key"} first to use the other method.`)}
              </p>
            )}
            {flow.phase === "error" && (
              <p data-testid="package-provider-signin-error" role="alert" className="text-[12px] text-[var(--severity-error-fg)]">{flow.error}</p>
            )}
          </div>
        )}
        {legacyAuth && entry.hasOAuth && (
          <p data-testid="package-provider-login-hint" className="text-[12px] text-[var(--text-secondary)]">
            {t("packageProviders.loginHint", { id: entry.id }, `Sign in with /login ${entry.id} in a session.`)}
          </p>
        )}
        {legacyAuth && noKey && (
          <div className="flex items-center gap-2" data-testid="package-provider-add-key">
            <input
              type="password"
              autoComplete="off"
              aria-label={t("packageProviders.apiKeyLabel", undefined, "API key")}
              data-testid="package-provider-key-input"
              className="focus-ring min-h-[32px] flex-1 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[13px] text-[var(--text-primary)]"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <button type="button" className={BTN} data-testid="package-provider-add-key-button" disabled={busy || key.trim() === ""} onClick={() => void addKey()}>
              {t("packageProviders.addKey", undefined, "Add key")}
            </button>
          </div>
        )}
        {entry.storedCredential && (
          <div>
            <button type="button" className={BTN} data-testid="package-provider-remove-credential" disabled={busy} onClick={() => void removeCredential()}>
              {storedType === "oauth" ? t("packageProviders.signOut", undefined, "Sign out") : t("packageProviders.removeKey", undefined, "Remove key")}
            </button>
          </div>
        )}
        {error && <p data-testid="package-provider-dialog-error" role="alert" className="text-[12px] text-[var(--severity-error-fg)]">{error}</p>}
      </div>
    </PaneShell>
  );
}

function skippedText(t: T, s: PackageProvidersResponse["skipped"][number]): string {
  if (s.reason === "not_installed") return t("packageProviders.skipNotInstalled", { source: s.source }, `${s.source}: not installed`);
  if (s.reason === "native_invalid") return t("packageProviders.skipNativeInvalid", { source: s.source, name: s.name ?? "" }, `${s.source}: ${s.name ?? ""} is not a complete native provider, not applied`);
  if (s.reason === "virtual_model") return t("packageProviders.skipVirtual", { source: s.source, name: s.name ?? "" }, `${s.source}: ${s.name ?? ""} is a virtual model, not applied`);
  return `${s.source}: ${s.reason}`;
}

export function PackageProvidersSection({ api }: { api: PackageProvidersApi }) {
  const { t } = useI18n();
  const { data, refreshing, refetch, refreshModels } = api;
  const [detailsId, setDetailsId] = useState<string | null>(null);
  if (!data) return null;
  const problems = data.failures.length + data.timedOut.length + data.skipped.length > 0 || data.state === "failed";
  if (data.providers.length === 0 && data.state !== "loading" && !problems) return null;
  const details = data.providers.find((p) => p.id === detailsId);

  return (
    <div className="mt-4">
      <Section
        title={t("packageProviders.title", undefined, "From packages")}
        help={t("packageProviders.help", undefined, "Installed pi packages added these providers. The package owns the endpoint and the model list.")}
        testId="package-providers-section"
      >
        {data.state === "loading" && (
          <div data-testid="package-providers-loading" className="py-2 text-[13px] text-[var(--text-muted)]">
            {t("packageProviders.loading", undefined, "Loading packages…")}
          </div>
        )}
        {data.providers.map((p) => (
          <PackageRow key={p.id} entry={p} refreshing={refreshing.has(p.id)} onRefresh={() => void refreshModels(p.id)} onDetails={() => setDetailsId(p.id)} />
        ))}
        {problems && (
          <div className="flex flex-col gap-2 py-2" data-testid="package-providers-problems">
            {data.state === "failed" && (
              <SettingsNotice tone="error" testId="package-providers-error">
                {t("packageProviders.runFailed", { error: data.error ?? "" }, `Loading packages failed: ${data.error ?? ""}`)}
              </SettingsNotice>
            )}
            {data.failures.map((f) => (
              <SettingsNotice key={`f-${f.source}`} tone="error" testId="package-providers-failure">
                {t("packageProviders.pkgFailed", { source: f.source, error: f.error }, `${f.source} failed to load: ${f.error}`)}
              </SettingsNotice>
            ))}
            {data.timedOut.map((s) => (
              <SettingsNotice key={`t-${s}`} tone="warning" testId="package-providers-timeout">
                {t("packageProviders.pkgTimedOut", { source: s }, `${s} took too long to load and was skipped.`)}
              </SettingsNotice>
            ))}
            {data.skipped.map((s) => (
              <SettingsNotice key={`s-${s.source}-${s.name ?? s.reason}`} tone="warning" testId="package-providers-skipped">
                {skippedText(t, s)}
              </SettingsNotice>
            ))}
          </div>
        )}
      </Section>
      {details && <DetailsDialog entry={details} onClose={() => setDetailsId(null)} onChanged={() => void refetch()} />}
    </div>
  );
}
