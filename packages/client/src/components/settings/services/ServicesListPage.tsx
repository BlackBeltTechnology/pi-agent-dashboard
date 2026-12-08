/**
 * Settings → Services → All services. Rows grouped Needs attention → Running →
 * Stopped (each with its count; an empty group is not rendered). Every row says
 * what is wrong in a plain sentence; the whole row opens the detail.
 * See change: add-services-settings-ui (D1, "Service list page").
 */

import type { ServiceStatus } from "@blackbelt-technology/pi-dashboard-shared/services/status.js";
import { mdiAlertCircleOutline, mdiPlus } from "@mdi/js";
import { useEffect, useState } from "react";
import type { UseServices } from "../../../hooks/useServices.js";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { runVerb } from "../../../lib/services/services-api.js";
import { groupLabel, groupServices, untilText, whySentence } from "../../../lib/services/services-model.js";
import { BTN, BTN_PRIMARY, HelpTip, ItemRow, Section } from "../kit/index.js";
import { Callout, HELP_CLASS, VIcon } from "../vault/vault-ui.js";
import { AddServiceDialog } from "./AddServiceDialog.js";
import { PruneDialog } from "./ServiceDialogs.js";
import { ServicesOperateCallout, StatePill } from "./services-ui.js";

/** Re-render once a second while `active` (the retry countdown) — display only, no request. */
export function useTicker(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/** Start / Stop / Retry for the states that have one; none while a start or stop is in flight. */
const VERB: Record<string, { verb: "start" | "stop" | "retry"; label: string } | undefined> = {
  running: { verb: "stop", label: "Stop" },
  stopped: { verb: "start", label: "Start" },
  failed: { verb: "retry", label: "Retry" },
};

function ServiceRow({ s, now, canOperate, onOpen, onVerb }: { s: ServiceStatus; now: number; canOperate: boolean; onOpen: () => void; onVerb: (verb: "start" | "stop" | "retry") => void }) {
  const why = whySentence(s);
  const endpoints = Object.entries(s.endpoints ?? {});
  const verb = VERB[s.state];
  const facts = [
    endpoints.map(([name, url]) => `${name} ${url}`).join(", "),
    s.leases > 0 ? i18nT("services.leaseCount", { n: s.leases }, "{n} in use") : "",
    s.pinned ? i18nT("services.pinned", undefined, "Pinned") : "",
    s.exposure === "all-interfaces" ? i18nT("services.exposed", undefined, "Reachable from the network") : "",
    s.updateAvailable ? i18nT("services.updateAvailable", undefined, "Update available") : "",
    s.restartRequired ? i18nT("services.restartRequired", undefined, "Restart to apply") : "",
  ].filter(Boolean).join(". ");
  return (
    <li data-state={s.state}>
      <ItemRow
        testId={`service-row-${s.id}`}
        title={s.id}
        meta={[s.mode, s.driver].filter(Boolean).join(" · ") || undefined}
        status={<StatePill state={s.state} />}
        help={facts || undefined}
        action={verb ? (
          <button type="button" className={`${BTN} disabled:opacity-50`} disabled={!canOperate} onClick={() => onVerb(verb.verb)} data-testid={`service-verb-${s.id}`}>
            {i18nT(`services.verb.${verb.verb}`, undefined, verb.label)}
          </button>
        ) : undefined}
        menu={[
          { label: i18nT("services.menu.details", undefined, "Details"), onSelect: onOpen },
          { label: i18nT("services.menu.logs", undefined, "Logs"), onSelect: onOpen },
          { label: i18nT("services.menu.secrets", undefined, "Secrets"), onSelect: onOpen },
        ]}
      />
      {why && (
        <span className="mt-1 block pl-1 text-[13px] text-[var(--text-primary)]" data-testid={`service-why-${s.id}`}>
          {why}
          {s.state === "failed" && s.retryAt && (
            <>
              {" "}
              {i18nT("services.nextRetry", undefined, "Next automatic retry")} <span data-testid="service-retry-countdown">{untilText(s.retryAt, now)}</span>.
            </>
          )}
          {s.hint && <span className={`${HELP_CLASS} block`}>{s.hint}</span>}
        </span>
      )}
    </li>
  );
}

export function ServicesListPage({
  services,
  navigate,
  notFoundId,
}: {
  services: UseServices;
  navigate: (to: string) => void;
  /** A detail URL named an unknown service: show the list with a notice. */
  notFoundId?: string | null;
}) {
  const { list, loading, error, canOperate } = services;
  const [adding, setAdding] = useState(false);
  const [pruning, setPruning] = useState(false);
  const groups = groupServices(list?.services ?? []);
  const failedWithRetry = (list?.services ?? []).some((s) => s.state === "failed" && s.retryAt);
  const now = useTicker(failedWithRetry);

  return (
    <div className="space-y-4" data-testid="services-list-page">
      <div className="flex items-center gap-1.5">
        {(list?.services.length ?? 0) > 0 && (
          <button type="button" className={BTN_PRIMARY} disabled={!canOperate} onClick={() => setAdding(true)} data-testid="services-add-open">
            <VIcon path={mdiPlus} size={0.6} />
            {i18nT("services.add.open", undefined, "Add service")}
          </button>
        )}
        <span className="flex-1" />
        <button type="button" className="focus-ring rounded text-[13px] font-semibold text-[var(--tint-blue-fg)] disabled:opacity-50" disabled={!canOperate} onClick={() => setPruning(true)} data-testid="services-prune-open">
          {i18nT("services.prune.open", undefined, "Clean up leftovers")}
        </button>
        <HelpTip label={i18nT("services.prune.open", undefined, "Clean up leftovers")} align="right">
          {i18nT("services.prune.help", undefined, "Stops helpers that no add-on uses any more.")}
        </HelpTip>
      </div>

      {list && !canOperate && (
        <ServicesOperateCallout
          testId="services-readonly-banner"
          title={i18nT("services.readOnly.title", undefined, "You can look, not change")}
          why={i18nT("services.readOnly.why", undefined, "Starting, stopping and editing services — and reading their output — needs operate access, which this connection does not have.")}
        />
      )}
      {notFoundId && (
        <Callout tone="warning" icon={mdiAlertCircleOutline} role="status" testId="services-not-found">
          {i18nT("services.notFound", { id: notFoundId }, "There is no service named “{id}”. Showing all services.")}
        </Callout>
      )}
      {list?.definitionsCorrupt && (
        <Callout tone="error" icon={mdiAlertCircleOutline} role="alert" testId="services-definitions-corrupt">
          {i18nT("services.definitionsCorrupt", undefined, "services.json could not be read, so no service can be changed.")}{" "}
          {list.backupPath && (
            <>
              {i18nT("services.backup", undefined, "A backup was kept at")} <code className="font-mono">{list.backupPath}</code>
            </>
          )}
        </Callout>
      )}
      {list?.secretsCorrupt && (
        <Callout tone="error" icon={mdiAlertCircleOutline} role="alert" testId="services-secrets-corrupt">
          {i18nT("services.secretsCorrupt", undefined, "The secret store could not be read, so no secret can be saved.")}{" "}
          {list.secretsBackupPath && (
            <>
              {i18nT("services.backup", undefined, "A backup was kept at")} <code className="font-mono">{list.secretsBackupPath}</code>
            </>
          )}
        </Callout>
      )}
      {loading && !list && <p className={HELP_CLASS}>{i18nT("services.loading", undefined, "Loading services…")}</p>}
      {error && !list && (
        <Callout tone="error" icon={mdiAlertCircleOutline} role="alert" testId="services-load-error">
          {error.error}
        </Callout>
      )}

      {list && !list.definitionsCorrupt && list.services.length === 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-[var(--border-secondary)] p-4" data-testid="services-empty">
          <span className="flex items-center gap-1 text-[13px] text-[var(--text-primary)]">
            {i18nT("services.empty.title", undefined, "No services yet")}
            <HelpTip label={i18nT("services.empty.title", undefined, "No services yet")}>
              {i18nT("services.empty.body", undefined, "Nothing you have installed needs a helper program right now. To add one by hand, choose Add service, or run")}{" "}
              <code className="font-mono">pi-dashboard service add &lt;id&gt;</code> {i18nT("services.empty.inTerminal", undefined, "in a terminal.")}
            </HelpTip>
          </span>
          <span className="flex-1" />
          <button type="button" className={BTN_PRIMARY} disabled={!canOperate} onClick={() => setAdding(true)} data-testid="services-add-open">
            <VIcon path={mdiPlus} size={0.6} />
            {i18nT("services.add.open", undefined, "Add service")}
          </button>
        </div>
      )}

      {groups.map(({ group, services: rows }) => (
        <div key={group} data-testid={`services-group-${group}`}>
          <Section title={`${groupLabel(group)} (${rows.length})`}>
            <ul className="m-0 list-none space-y-1 p-0">
              {rows.map((s) => (
                <ServiceRow
                  key={s.id}
                  s={s}
                  now={now}
                  canOperate={canOperate}
                  onOpen={() => navigate(`/settings/services/${encodeURIComponent(s.id)}`)}
                  onVerb={(v) => void runVerb(s.id, v).then(() => services.refetch())}
                />
              ))}
            </ul>
          </Section>
          <span hidden data-testid={`services-group-count-${group}`}>{rows.length}</span>
        </div>
      ))}

      {adding && (
        <AddServiceDialog
          onClose={() => setAdding(false)}
          onAdded={(id) => {
            setAdding(false);
            // Wait for a list that contains the new id, or the detail route shows "no such service".
            void services.refetch().then(() => navigate(`/settings/services/${encodeURIComponent(id)}`));
          }}
        />
      )}
      {pruning && (
        <PruneDialog
          onClose={() => setPruning(false)}
          onDone={() => {
            setPruning(false);
            void services.refetch();
          }}
        />
      )}
    </div>
  );
}
