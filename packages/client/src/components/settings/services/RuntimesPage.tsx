/**
 * Settings → Services → Runtimes: what container runtimes and hypervisors this machine has, as one row per
 * runtime (ONE status pill; the facts sit in its `?`). Read-only: there is no control that starts or stops a host
 * VM or hypervisor. Detection cannot hang: after 10 s the page says "Taking longer than usual" with Retry.
 * See change: add-services-settings-ui ("Runtimes page"), redesign-settings-ux-and-onboarding (task 11.3).
 */

import { SettingsNotice, SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { RuntimeReport } from "@blackbelt-technology/pi-dashboard-shared/services/status.js";
import { mdiAlertCircleOutline, mdiLoading, mdiRefresh } from "@mdi/js";
import { useCallback, useEffect, useRef, useState } from "react";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { getRuntimes, type ServicesResult } from "../../../lib/services/services-api.js";
import { BTN, BTN_PRIMARY, ItemRow, Section } from "../kit/index.js";
import { Callout, HELP_CLASS, VIcon } from "../vault/vault-ui.js";

/** How long detection may run before the page gives up and offers Retry. */
export const RUNTIME_DETECT_LIMIT_MS = 10_000;

const yesNo = (v: boolean | undefined): string =>
  v === undefined ? "—" : v ? i18nT("common.yes", undefined, "Yes") : i18nT("common.no", undefined, "No");

const CAPABILITY_EN: Record<string, string> = {
  ok: "ok",
  "ok-destructive": "ok (can delete)",
  "cli-present": "tool present",
  "needs-secret": "needs a secret",
  unavailable: "not now",
  unsupported: "not supported",
};
const capText = (v: string): string => i18nT(`services.capability.${v}`, undefined, CAPABILITY_EN[v] ?? v);
const HOST_VM_EN: Record<string, string> = { running: "running", stopped: "stopped", none: "none", unknown: "unknown" };

function RuntimeRow({ r }: { r: RuntimeReport }) {
  const reachable = r.kind === "container" ? r.reachable : undefined;
  const status = !r.installed
    ? <SettingsStatusPill tone="neutral">{i18nT("services.runtimes.notInstalled", undefined, "Not installed")}</SettingsStatusPill>
    : reachable === false
      ? <SettingsStatusPill tone="warning">{i18nT("services.runtimes.notRunning", undefined, "Not running")}</SettingsStatusPill>
      : <SettingsStatusPill tone="success">{i18nT("services.runtimes.installed", undefined, "Installed")}{r.version ? ` ${r.version}` : ""}</SettingsStatusPill>;
  const caps = Object.entries(r.capabilities).map(([k, v]) => `${k}: ${capText(v)}`).join(", ");
  return (
    <ItemRow
      testId={`runtime-${r.id}`}
      title={r.id}
      meta={r.kind}
      status={status}
      help={(
        <>
          {i18nT("services.runtimes.version", undefined, "Version")}: {r.version ?? "—"}. {i18nT("services.runtimes.reachable", undefined, "Reachable")}: {r.kind === "container" ? yesNo(r.reachable) : "—"}.{" "}
          {i18nT("services.runtimes.hostVm", undefined, "Host VM")}: {r.hostVm ? i18nT(`services.hostVm.${r.hostVm}`, undefined, HOST_VM_EN[r.hostVm] ?? r.hostVm) : "—"}. {caps}
        </>
      )}
    />
  );
}

type Phase = "detecting" | "slow" | "ready" | "failed";

export function RuntimesPage() {
  const [reports, setReports] = useState<RuntimeReport[] | null>(null);
  const [failure, setFailure] = useState<ServicesResult<unknown> | null>(null);
  const [phase, setPhase] = useState<Phase>("detecting");
  // A late answer to an abandoned attempt must not overwrite a newer one.
  const attempt = useRef(0);

  const load = useCallback(async () => {
    const mine = ++attempt.current;
    setPhase("detecting");
    const limit = setTimeout(() => { if (attempt.current === mine) setPhase((p) => (p === "detecting" ? "slow" : p)); }, RUNTIME_DETECT_LIMIT_MS);
    const res = await getRuntimes();
    clearTimeout(limit);
    if (attempt.current !== mine) return;
    if (res.ok && res.data) {
      setReports(res.data);
      setFailure(null);
      setPhase("ready");
    } else {
      setFailure(res);
      setPhase("failed");
    }
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: load once on open
  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-3" data-testid="runtimes-page">
      <div className="flex items-center gap-2">
        <button type="button" className={`${BTN} disabled:opacity-50`} disabled={phase === "detecting"} onClick={() => void load()} data-testid="runtimes-refresh">
          <VIcon path={mdiRefresh} size={0.6} />
          {i18nT("services.refresh", undefined, "Refresh")}
        </button>
      </div>
      {phase === "failed" && failure && (
        <Callout tone="error" icon={mdiAlertCircleOutline} role="alert" testId="runtimes-error">
          {failure.error}
        </Callout>
      )}
      {phase === "detecting" && (
        <div role="status" data-testid="runtimes-detecting" className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
          <div className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]">
            <VIcon path={mdiLoading} size={0.7} className="animate-spin motion-reduce:animate-none" />
            {i18nT("services.runtimes.loading", undefined, "Detecting runtimes…")}
            <span className={HELP_CLASS}>{i18nT("services.runtimes.limit", undefined, "gives up after 10 s")}</span>
          </div>
        </div>
      )}
      {phase === "slow" && (
        <SettingsNotice
          tone="warning"
          testId="runtimes-slow"
          actions={<button type="button" className={BTN_PRIMARY} data-testid="runtimes-retry" onClick={() => void load()}>{i18nT("services.runtimes.retry", undefined, "Retry")}</button>}
        >
          {i18nT("services.runtimes.slow", undefined, "Taking longer than usual. Docker or Podman may still be starting.")}
        </SettingsNotice>
      )}
      {reports && phase === "ready" && (
        <div data-testid="runtimes-list">
          <Section title={i18nT("services.runtimes.title", undefined, "Runtimes")}>
            {reports.map((r) => <RuntimeRow key={r.id} r={r} />)}
          </Section>
        </div>
      )}
    </div>
  );
}
