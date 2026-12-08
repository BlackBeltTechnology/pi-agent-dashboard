/**
 * System › Other dashboards body (mock settings-other-dashboards): "Known dashboards · N" as
 * `ItemRow`s (Open or the one pair action, a status pill, ⋮ Rename / Forget, a Details disclosure with the
 * route table, refused-route and moved-address callouts), an "Add by address"
 * dialog and the opt-in "Look for dashboards on this network" switch with an Add per found row.
 *
 * Same data and protections as `KnownServersSection`: every route is identity-proven
 * (`useRouteProofs`), a route that proves another identity is refused, mutations are operator-only,
 * discovery is off until switched on and nothing found is added or trusted until Add.
 *
 * See change: redesign-settings-ux-and-onboarding (task 14.3); group-servers-by-identity.
 */

import { formatHostPort } from "@blackbelt-technology/pi-dashboard-shared/host-port.js";
import type { DiscoveredServerInfo, KnownServerListEntry } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { type RouteSource, routeKey } from "@blackbelt-technology/pi-dashboard-shared/server-routes.js";
import { mdiChevronDown, mdiChevronRight, mdiLaptop, mdiLoading, mdiPlus } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addKnownServer, listKnownServersWithAccess } from "../../lib/api/known-servers-api.js";
import { getListServers, getOpenServerWindow } from "../../lib/electron-server-windows.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { openExternalUrl } from "../../lib/nav/safe-navigation.js";
import { logRejection } from "../../lib/report-error.js";
import { buildServerList, type ListEntry, type ListRoute } from "../../lib/server-list-model.js";
import { BTN, BTN_PRIMARY, ConfirmDialog, ItemRow, Row, Section, Switch } from "../settings/kit/index.js";
import { errorMessage, HELP } from "./connectivity-ui.js";
import { savedPortsByFingerprint, storedSourceOf } from "./KnownServersSection.js";
import { useDiscoveryScan } from "./NetworkDiscoverySection.js";
import { AddDashboardDialog, RenameDashboardDialog } from "./OtherDashboardDialogs.js";
import { pairedStateText } from "./paired-state-text.js";
import { MovedCallout, PairFollowUp, pairActionView, RefusedCallout, type ServerCardActions } from "./ServerCard.js";
import { RouteTable, routeAddress, routeUrl } from "./ServerRouteTable.js";
import { createServerCardActions } from "./server-card-actions.js";
import type { RouteExplain } from "./server-route-chips.js";
import { useElectronServers } from "./use-electron-servers.js";
import { isActionable, usePairAction } from "./use-pair-action.js";
import { useRouteProofs } from "./use-route-proofs.js";

const PILL = "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold";
const TONE = {
  success: "border-[var(--severity-success-border)] bg-[var(--severity-success-bg)] text-[var(--severity-success-fg)]",
  warning: "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]",
  info: "border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]",
  error: "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)]",
} as const;

/** The one status pill of a row, from the entry's proven reachability. */
function statusPill(entry: ListEntry): ReactNode {
  const pill = (tone: keyof typeof TONE, text: string) => <span className={`${PILL} ${TONE[tone]}`}>{text}</span>;
  switch (entry.status) {
    case "available":
      return pill("success", i18nT("settings.otherDashboards.reachable", undefined, "Reachable"));
    case "unchecked":
      return pill("info", i18nT("settings.otherDashboards.checking", undefined, "Checking"));
    case "refused":
      return pill("error", i18nT("settings.otherDashboards.refused", undefined, "Different identity"));
    case "network-not-allowed":
      return pill("warning", i18nT("settings.otherDashboards.notAllowed", undefined, "Not allowed from here"));
    default:
      return pill("warning", i18nT("settings.otherDashboards.notAnswering", undefined, "Not answering"));
  }
}

function openDashboard(entry: ListEntry) {
  const r = entry.best;
  if (!r) return;
  const openWindow = getOpenServerWindow();
  if (openWindow) void openWindow({ host: r.host, port: r.port });
  else openExternalUrl(routeUrl(r));
}

interface RouteDetailProps {
  explain: ReadonlyMap<string, RouteExplain>;
  storedSource: ReadonlyMap<string, RouteSource>;
  discovered: ReadonlyMap<string, DiscoveredServerInfo>;
  isAdded(route: ListRoute, fingerprint: string | undefined): boolean;
  actions: ServerCardActions;
}

/** Details disclosure of a row: every route with its proof, a refused-route callout and a move suggestion. Opens itself when something needs attention. */
function DashboardDetails({ entry, canManage, detail }: { entry: ListEntry; canManage: boolean; detail: RouteDetailProps }) {
  const refused = entry.routes.filter((r) => r.refused);
  const attention = refused.length > 0 || !!entry.movedTo;
  const [open, setOpen] = useState(attention);
  // Proofs arrive after the first render: open the first time something needs attention.
  useEffect(() => { if (attention) setOpen(true); }, [attention]);
  const label = i18nT("settings.otherDashboards.details", undefined, "Details");
  return (
    <div className="pb-2 pl-7" data-testid={`details-${entry.key}`}>
      <button type="button" aria-expanded={open} data-testid={`details-toggle-${entry.key}`} onClick={() => setOpen(!open)} className="focus-ring inline-flex min-h-[32px] items-center gap-1 rounded text-[12px] font-semibold text-[var(--text-secondary)]">
        <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.55} aria-hidden="true" />
        {label}
      </button>
      {open && (
        <div className="mt-1 space-y-2">
          <RouteTable
            name={entry.title}
            fingerprint={entry.fingerprint}
            routes={entry.routes}
            canManage={canManage}
            explain={detail.explain}
            storedSource={detail.storedSource}
            discovered={detail.discovered}
            isAdded={detail.isAdded}
            onAddRoute={(route, routeLabel) => detail.actions.addRoute(route, routeLabel, entry.fingerprint)}
            onRemoveRoute={detail.actions.removeRoute}
          />
          {refused.length > 0 && <RefusedCallout routes={refused} />}
          {entry.movedTo && (
            <MovedCallout name={entry.title} address={formatHostPort(entry.movedTo.host, entry.movedTo.port)} canManage={canManage} onAccept={() => detail.actions.acceptMove(entry)} />
          )}
        </div>
      )}
    </div>
  );
}

function DashboardRow({ entry, client, isLocal, canManage, detail, onCheckAgain, onForget, onRename }: {
  entry: ListEntry;
  client: "electron" | "browser";
  isLocal: boolean;
  canManage: boolean;
  detail: RouteDetailProps;
  onCheckAgain: () => void;
  onForget: () => void;
  onRename: () => void;
}) {
  const pair = usePairAction({ client, name: entry.title, fingerprint: entry.fingerprint });
  const primary = entry.routes.find((r) => r.used) ?? entry.routes[0];
  const action = isLocal ? null : entry.pairAction;
  const needsPairing = !!action && isActionable(client, action);
  const down = entry.status !== "available" && entry.status !== "unchecked";
  const menu = [
    ...(needsPairing && action ? [{ label: pairActionView(action).label, onSelect: () => pair.run(action) }] : []),
    ...(canManage && entry.saved
      ? [
          { label: i18nT("settings.otherDashboards.rename", undefined, "Rename"), onSelect: onRename },
          { label: i18nT("settings.otherDashboards.forget", undefined, "Forget"), danger: true, onSelect: onForget },
        ]
      : []),
  ];
  let primaryAction: ReactNode = null;
  if (entry.status === "available" && !entry.isCurrent) {
    primaryAction = (
      <button type="button" className={BTN_PRIMARY} data-testid={`open-${entry.key}`} onClick={() => openDashboard(entry)}>
        {i18nT("settings.otherDashboards.open", undefined, "Open")}
      </button>
    );
  } else if (down) {
    primaryAction = (
      <button type="button" className={BTN} onClick={onCheckAgain}>
        {i18nT("settings.otherDashboards.checkAgain", undefined, "Check again")}
      </button>
    );
  }
  return (
    <>
      <ItemRow
        testId={`dash-${entry.key}`}
        icon={mdiLaptop}
        title={entry.title}
        meta={
          <>
            <span className="font-mono">{primary ? routeAddress(primary) : ""}</span>
            {" · "}
            {isLocal ? i18nT("settings.otherDashboards.thisComputer", undefined, "This computer") : pairedStateText(entry)}
          </>
        }
        status={statusPill(entry)}
        action={primaryAction}
        menu={menu}
      />
      <PairFollowUp entry={entry} action={action} pair={pair} />
      <DashboardDetails entry={entry} canManage={canManage} detail={detail} />
    </>
  );
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one page body: list, discovery, three dialogs
export function OtherDashboards() {
  const [servers, setServers] = useState<KnownServerListEntry[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [forget, setForget] = useState<ListEntry | null>(null);
  const [rename, setRename] = useState<ListEntry | null>(null);
  const [discovery, setDiscovery] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const alive = useRef(true);
  const { discovered, scanning, scanned, scanError, scan } = useDiscoveryScan(alive);
  const electron = useElectronServers(alive);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    try {
      const data = await listKnownServersWithAccess();
      setServers(data.servers);
      setCanManage(data.canManage);
      setLoadError(null);
    } catch (e) {
      setLoadError(errorMessage(e, i18nT("common.requestFailed", undefined, "request failed")));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload().catch(logRejection("OtherDashboards.reload"));
  }, [reload]);

  const client = getOpenServerWindow() || getListServers() ? "electron" : "browser";
  const found = useMemo(() => discovered.map((d) => ({ host: d.host, port: d.port, fingerprint: d.fingerprint, name: d.name })), [discovered]);
  const routes = useMemo(() => buildServerList({ client, saved: servers, discovered: found, electron }), [client, servers, found, electron]);
  const storedSource = useMemo(() => storedSourceOf(servers), [servers]);
  const { checks, explain, recheck } = useRouteProofs(routes.entries, { canManage, storedSource, alive });
  const model = useMemo(() => buildServerList({ client, saved: servers, discovered: found, electron, checks }), [client, servers, found, electron, checks]);
  const localKeys = useMemo(() => new Set(discovered.filter((d) => d.isLocal).map((d) => routeKey({ host: d.host, port: d.port, scheme: "http" }))), [discovered]);
  const savedPortsByFp = useMemo(() => savedPortsByFingerprint(servers), [servers]);
  const refresh = useCallback(async () => {
    await reload();
  }, [reload]);
  const discoveredByKey = useMemo(() => new Map(discovered.map((d) => [routeKey({ host: d.host, port: d.port, scheme: "http" }), d])), [discovered]);
  const actions = useMemo(() => createServerCardActions(storedSource, refresh), [storedSource, refresh]);

  const toggleDiscovery = (on: boolean) => {
    setDiscovery(on);
    if (on) void scan().catch(logRejection("OtherDashboards.scan"));
  };

  if (loading) {
    return (
      <div className={`${HELP} flex items-center gap-1.5`} role="status">
        <Icon path={mdiLoading} size={0.6} className="animate-spin" aria-hidden="true" />
        {i18nT("status.loading2", undefined, "Loading...")}
      </div>
    );
  }
  if (loadError) {
    return (
      <div role="alert" className="text-[13px] text-[var(--severity-error-fg)]">
        {i18nT("connection.loadServersFailed", { error: loadError }, "Could not load known servers: {error}")}{" "}
        <button type="button" className={BTN} onClick={() => { setLoading(true); void reload().catch(logRejection("OtherDashboards.retry")); }}>
          {i18nT("common.retry", undefined, "Retry")}
        </button>
      </div>
    );
  }

  const storedKeys = new Set(storedSource.keys());
  const known = model.entries.filter((e) => e.saved || e.isCurrent || e.routes.some((r) => r.inKeyring));
  const isAdded = (host: string, port: number, fingerprint: string | undefined) =>
    storedKeys.has(routeKey({ host, port, scheme: "http" })) || (!!fingerprint && (savedPortsByFp.get(fingerprint)?.has(port) ?? false));
  const isRouteAdded = (route: ListRoute, fingerprint: string | undefined) =>
    storedKeys.has(route.key) || (!!fingerprint && (savedPortsByFp.get(fingerprint)?.has(route.port) ?? false));
  const detail: RouteDetailProps = { explain, storedSource, discovered: discoveredByKey, isAdded: isRouteAdded, actions };
  const newlyFound = discovered.filter((d) => !d.isLocal && !isAdded(d.host, d.port, d.fingerprint));
  const addBtn = canManage ? (
    <button type="button" className={BTN} onClick={() => setShowAdd(true)} data-testid="add-dashboard">
      <Icon path={mdiPlus} size={0.55} aria-hidden="true" />
      {i18nT("settings.otherDashboards.addByAddress", undefined, "Add by address")}
    </button>
  ) : undefined;

  const addFound = async (d: (typeof discovered)[number]) => {
    try {
      // The advertised fingerprint is a hint: the server pins it only if its challenge proves it.
      await addKnownServer(d.host, d.port, d.name || undefined, d.fingerprint);
      setActionError(null);
      await refresh();
    } catch (e) {
      setActionError(i18nT("connection.addFailed", { error: errorMessage(e) }, "Could not add: {error}"));
    }
  };

  return (
    <div>
      {!canManage && (
        <p className={`${HELP} mb-3`}>{i18nT("connection.readOnlyNote", undefined, "Read-only — an operator credential is needed to change servers.")}</p>
      )}
      <Section title={i18nT("settings.otherDashboards.known", { n: known.length }, "Known dashboards · {n}")} actions={addBtn} testId="known">
        {known.length === 0 && (
          <div className="text-[13px] text-[var(--text-secondary)]">
            {i18nT("settings.otherDashboards.none", undefined, "None yet. Add one by its address, or turn on Find on this network below.")}
          </div>
        )}
        <div className="flex flex-col divide-y divide-[var(--border-secondary)]">
          {known.map((entry) => (
            <DashboardRow
              key={entry.key}
              entry={entry}
              client={client}
              isLocal={entry.isCurrent || entry.routes.some((r) => r.kind === "loopback" || localKeys.has(r.key))}
              canManage={canManage}
              detail={detail}
              onCheckAgain={recheck}
              onForget={() => setForget(entry)}
              onRename={() => setRename(entry)}
            />
          ))}
        </div>
        {actionError && <p role="alert" className="mt-2 text-[13px] text-[var(--severity-error-fg)]">{actionError}</p>}
      </Section>

      <Section title={i18nT("settings.otherDashboards.find", undefined, "Find on this network")} testId="discovery">
        <Row
          label={i18nT("settings.otherDashboards.lookFor", undefined, "Look for dashboards on this network")}
          def={i18nT("common.off", undefined, "Off")}
          testId="discovery-switch"
          help={i18nT("settings.otherDashboards.lookForHelp", undefined, "Shows dashboards running on your Wi-Fi so you can add them. This computer also becomes visible to them. Nothing is added until you choose Add.")}
        >
          <Switch checked={discovery} onChange={toggleDiscovery} label={i18nT("settings.otherDashboards.lookFor", undefined, "Look for dashboards on this network")} />
        </Row>
        {discovery && (
          <div className="flex flex-col divide-y divide-[var(--border-secondary)]" data-testid="found">
            {scanning || !scanned ? (
              <div className="flex items-center gap-2 py-2 text-[13px] text-[var(--text-secondary)]">
                <Icon path={mdiLoading} size={0.6} spin aria-hidden />
                {i18nT("settings.otherDashboards.looking", undefined, "Looking…")}
              </div>
            ) : scanError ? (
              <div role="alert" className="py-2 text-[13px] text-[var(--severity-error-fg)]">
                {i18nT("status.scanFailed", undefined, "Scan failed:")} {scanError}{" "}
                <button type="button" className={BTN} onClick={() => void scan().catch(logRejection("OtherDashboards.scanRetry"))}>
                  {i18nT("common.retry", undefined, "Retry")}
                </button>
              </div>
            ) : newlyFound.length === 0 ? (
              <div className="py-2 text-[13px] text-[var(--text-secondary)]">{i18nT("settings.otherDashboards.noneFound", undefined, "No new dashboards found.")}</div>
            ) : (
              newlyFound.map((d) => (
                <ItemRow
                  key={`${d.host}:${d.port}`}
                  testId={`found-${d.host}-${d.port}`}
                  icon={mdiLaptop}
                  title={d.name || d.host}
                  meta={<span className="font-mono">{d.host}:{d.port}</span>}
                  action={canManage ? <button type="button" className={BTN_PRIMARY} onClick={() => void addFound(d).catch(logRejection("OtherDashboards.addFound"))}>{i18nT("common.add", undefined, "Add")}</button> : undefined}
                />
              ))
            )}
          </div>
        )}
      </Section>

      {showAdd && (
        <AddDashboardDialog
          storedKeys={storedKeys}
          offerHttpsAdd={model.offerHttpsAdd}
          onClose={() => setShowAdd(false)}
          onAdded={() => { setShowAdd(false); void refresh().catch(logRejection("OtherDashboards.refresh")); }}
        />
      )}
      {forget && (
        <ConfirmDialog
          title={i18nT("settings.otherDashboards.forgetTitle", { name: forget.title }, "Forget {name}?")}
          body={i18nT("settings.otherDashboards.forgetBody", undefined, "It leaves this list. The other computer is not changed, and you can add it again.")}
          confirmLabel={i18nT("settings.otherDashboards.forget", undefined, "Forget")}
          onCancel={() => setForget(null)}
          onConfirm={() => {
            const target = forget;
            setForget(null);
            void actions.removeServer(target).then(setActionError).catch(logRejection("OtherDashboards.forget"));
          }}
        />
      )}
      {rename && (
        <RenameDashboardDialog
          current={rename.title}
          onClose={() => setRename(null)}
          onSave={async (name) => {
            const target = rename;
            const r = target.routes.find((x) => storedSource.has(x.key));
            if (!r) return null;
            try {
              await addKnownServer(r.host, r.port, name, undefined, r.scheme);
              setRename(null);
              await refresh();
              return null;
            } catch (e) {
              return i18nT("connection.addFailed", { error: errorMessage(e) }, "Could not add: {error}");
            }
          }}
        />
      )}
    </div>
  );
}
