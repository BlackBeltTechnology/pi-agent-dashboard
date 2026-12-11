/**
 * Settings → Providers "From packages": providers that pi packages register
 * (`GET /api/package-providers`), apart from the keys the user added. Every provider is listed: a set-up one
 * shows a model-count pill, Edit and Refresh models; one that is not set up shows "Not set up", what it needs and
 * Needs setup (or host guidance when the dashboard has no way to set it up). Both open the built-in Add / Edit
 * dialogs through `PackageProviderSetup` (twin rows, package credential route). Warning rows offer neither.
 * Never a literal key.
 *
 * See changes: package-registered-provider-loading (design D5, D6, D8); package-provider-setup (D3).
 */
import { SettingsNotice, SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import type {
  PackageProviderEntry,
  PackageProvidersResponse,
  PackageProviderWarning,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { mdiAlertCircle, mdiCheck, mdiLoading, mdiPackageVariantClosed, mdiRefresh } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useState } from "react";
import type { PackageProvidersApi } from "../../hooks/usePackageProviders.js";
import { useI18n } from "../../lib/i18n/i18n.js";
import { BTN, BTN_PRIMARY, ItemRow, Section } from "./kit/index.js";
import { isSetUp, unsetNames } from "./package-provider-rows.js";
import { PackageProviderSetup } from "./PackageProviderSetup.js";

type T = ReturnType<typeof useI18n>["t"];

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
  if (refreshing && isSetUp(entry)) pill = <SettingsStatusPill tone="neutral" icon={mdiLoading} spinning>{t("packageProviders.refreshing", undefined, "Refreshing")}</SettingsStatusPill>;
  else if (entry.refreshError && isSetUp(entry)) pill = <SettingsStatusPill tone="error" icon={mdiAlertCircle}>{t("packageProviders.refreshFailed", undefined, "Refresh failed")}</SettingsStatusPill>;
  else if (w?.kind === "name_taken") pill = <SettingsStatusPill tone="warning" icon={mdiAlertCircle}>{t("packageProviders.nameTaken", undefined, "Name taken")}</SettingsStatusPill>;
  else if (w?.kind === "command_value") pill = <SettingsStatusPill tone="warning" icon={mdiAlertCircle}>{t("packageProviders.sessionsOnly", undefined, "Sessions only")}</SettingsStatusPill>;
  else if (w) pill = <SettingsStatusPill tone="warning" icon={mdiAlertCircle}>{t("packageProviders.rejected", undefined, "Rejected")}</SettingsStatusPill>;
  else if (!isSetUp(entry)) pill = <SettingsStatusPill tone="warning" icon={mdiAlertCircle}>{t("packageProviders.notSetUp", undefined, "Not set up")}</SettingsStatusPill>;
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

/** What a not-set-up row still needs, and whether the dashboard can set it up. */
function needsText(t: T, e: PackageProviderEntry): string {
  const names = unsetNames(e).join(", ");
  // A stored credential means sign-in / key is done: only the unset inputs remain.
  const signIn = !e.storedCredential && (e.authMethods ?? []).some((m) => m.kind === "oauth");
  if (e.origin === "session") return t("packageProviders.needsKey", undefined, "Needs an API key");
  if (names && signIn) return t("packageProviders.needsNamesOrSignIn", { names }, `Needs ${names} or sign-in`);
  if (names) return t("packageProviders.needsNames", { names }, `Needs ${names}`);
  return t("packageProviders.needsSignIn", undefined, "Needs sign-in");
}

function hostGuidance(t: T, e: PackageProviderEntry): string {
  const names = unsetNames(e).join(", ");
  return names
    ? t("packageProviders.hostSetNames", { names }, `Set ${names} on the dashboard host, then reload.`)
    : t("packageProviders.hostSetup", undefined, "This provider is set up on the dashboard host.");
}

function PackageRow({ entry, refreshing, onRefresh, onSetup }: {
  entry: PackageProviderEntry;
  refreshing: boolean;
  onRefresh: () => void;
  onSetup: (mode: "add" | "edit") => void;
}) {
  const { t } = useI18n();
  const setUp = isSetUp(entry);
  const canSetUp = entry.warning === undefined && !setUp && (entry.origin === "session" || (entry.authMethods?.length ?? 0) > 0);
  // A stored credential not yet set up (e.g. signed in, header variable unset) still needs its variables: Edit.
  const canEdit = setUp || (entry.origin === "package" && entry.warning === undefined && entry.storedCredential);
  const hostOnly = entry.warning === undefined && !setUp && !canSetUp;
  const canRefresh = setUp && entry.origin === "package" && !isUnloaded(entry) && entry.canRefresh !== false;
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
            {canEdit && (
              <button type="button" className={`${BTN} disabled:opacity-50`} data-testid="package-provider-edit" onClick={() => onSetup("edit")}>
                {t("packageProviders.edit", undefined, "Edit")}
              </button>
            )}
            {canSetUp && (
              <button type="button" className={BTN_PRIMARY} data-testid="package-provider-needs-setup" onClick={() => onSetup("add")}>
                {t("packageProviders.needsSetup", undefined, "Needs setup")}
              </button>
            )}
          </>
        }
      />
      {entry.refreshError && setUp && (
        <p data-testid="package-provider-refresh-error" className="pl-[30px] text-[12px] text-[var(--severity-error-fg)]">{entry.refreshError}</p>
      )}
      {entry.warning && (
        <p data-testid="package-provider-warning" className="pl-[30px] text-[12px] text-[var(--severity-warning-fg)]">{warningText(t, entry, entry.warning)}</p>
      )}
      {canSetUp && (
        <p data-testid="package-provider-needs" className="pl-[30px] text-[12px] text-[var(--text-secondary)]">{needsText(t, entry)}</p>
      )}
      {hostOnly && (
        <p data-testid="package-provider-host-guidance" className="pl-[30px] text-[12px] text-[var(--text-secondary)]">{hostGuidance(t, entry)}</p>
      )}
    </div>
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
  const [setup, setSetup] = useState<{ id: string; mode: "add" | "edit" } | null>(null);
  if (!data) return null;
  const problems = data.failures.length + data.timedOut.length + data.skipped.length > 0 || data.state === "failed";
  if (data.providers.length === 0 && data.state !== "loading" && !problems) return null;
  const setupEntry = setup ? data.providers.find((p) => p.id === setup.id) : undefined;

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
          <PackageRow key={p.id} entry={p} refreshing={refreshing.has(p.id)} onRefresh={() => void refreshModels(p.id)} onSetup={(mode) => setSetup({ id: p.id, mode })} />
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
      {setup && setupEntry && (
        <PackageProviderSetup key={`${setup.mode}:${setup.id}`} entry={setupEntry} mode={setup.mode} onClose={() => setSetup(null)} onChanged={() => void refetch()} />
      )}
    </div>
  );
}
