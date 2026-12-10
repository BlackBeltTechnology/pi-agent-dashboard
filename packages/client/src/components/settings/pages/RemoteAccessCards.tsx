/**
 * Remote access page parts: the "Opens from" status strip and the three way-in cards (On my Wi-Fi, Only my
 * devices, Anyone with the link). A card shows its state as a word and ONE action; its whole setup expands
 * in place as the inline step list (`StepList`) plus the card's own settings. No dialog.
 * Test ids: `remote-access-card-<way>` (+ `-toggle`, `-collapse`, `-error`, `-state`, `-action`, `-step-<id>`).
 * See change: settings-hotfix (D4, tasks 9.10-9.25; specs remote-access-wizard + qr-code-dialog).
 */
import { SettingsCopyButton } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiChevronDown, mdiChevronRight, mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import type { Way } from "../../../lib/remote-access/open-request.js";
import { disconnectGateway } from "../../../lib/remote-access/ra-api.js";
import {
  newRun,
  openEntries,
  planTask,
  type RunState,
  roads,
  type Snapshot,
  type StepId,
  type TaskId,
  tunnelWays,
  type WayIn,
} from "../../../lib/remote-access/steps.js";
import type { RemoteAccessSnapshot } from "../../../lib/remote-access/use-remote-access-snapshot.js";
import type { StepCtx } from "../../remote-access/ra-context.js";
import { REFUSED_FALLBACK } from "../../remote-access/ra-ui.js";
import { StepList } from "../../remote-access/StepList.js";
import { BTN, BTN_PRIMARY } from "../kit/index.js";

/** Steps whose outcome depends on provider state: while one is current the page polls readiness. */
const PROVIDER_STEPS = new Set<StepId>(["provider", "install", "enable", "connect"]);

const PILL = {
  ok: "border-[var(--severity-success-border)] bg-[var(--severity-success-bg)] text-[var(--severity-success-fg)]",
  warn: "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]",
  off: "border-[var(--severity-neutral-border)] bg-[var(--severity-neutral-bg)] text-[var(--severity-neutral-fg)]",
} as const;

/** A state is always text, never colour alone. */
function Pill({ tone, children, testId }: { tone: keyof typeof PILL; children: ReactNode; testId?: string }) {
  return (
    <span data-testid={testId} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[12px] font-semibold ${PILL[tone]}`}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

const Loading = ({ label }: { label: string }) => (
  <span role="status" className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)]">
    <Icon path={mdiLoading} size={0.5} aria-hidden className="animate-spin motion-reduce:animate-none" />
    {label}
  </span>
);

// ── Status strip ─────────────────────────────────────────────────────────────

export function OpensFromStrip({ snapshot, refresh, onOpenTrusted }: { snapshot: Snapshot; refresh: () => Promise<void>; onOpenTrusted: () => void }) {
  const lan = roads(snapshot).lan;
  const net = roads(snapshot).internet;
  const ways = tunnelWays(snapshot);
  const nets = snapshot.config.status === "value" ? openEntries(snapshot.config.value).length : 0;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const place = (label: string, state: "loading" | "unknown" | "off" | "on", onText: string, tone: "ok" = "ok") =>
    state === "loading" ? <Pill tone="off">{label}: {i18nT("remoteAccess.checking", undefined, "Checking…")}</Pill>
    : state === "unknown" ? <Pill tone="warn">{label}: {i18nT("remoteAccess.unknown", undefined, "unknown")}</Pill>
    : state === "on" ? <Pill tone={tone}>{onText}</Pill>
    : <Pill tone="off">{label}: {i18nT("remoteAccess.state.offLower", undefined, "off")}</Pill>;
  const lanState = lan.state === "on" ? "on" : lan.state === "loading" || lan.state === "unknown" ? lan.state : "off";
  const disconnect = async () => {
    setBusy(true);
    const res = await disconnectGateway();
    setBusy(false);
    setError(res.ok ? null : res.kind === "refused" ? REFUSED_FALLBACK : res.message);
    await refresh();
  };
  const unknown = lanState === "unknown" || net.state === "unknown";
  return (
    <div data-testid="remote-strip" className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-4 py-3 text-[13px]">
      <span className="font-semibold">{i18nT("settings.remoteAccessPage.opensFrom", undefined, "Opens from:")}</span>
      <Pill tone="ok">{i18nT("remoteAccess.road.local", undefined, "This computer")}</Pill>
      {place("Wi-Fi", lanState, "Wi-Fi")}
      {place("My devices", ways.mesh.state, `My devices via ${ways.mesh.providers?.join(", ")}`)}
      {place("Public link", ways.public.state, `Public link via ${ways.public.providers?.join(", ")}`)}
      {nets > 0 && (
        <button type="button" data-testid="remote-nets-warning" className="focus-ring rounded px-1 text-[12px] font-semibold text-[var(--severity-warning-fg)] underline" onClick={onOpenTrusted}>
          ⚠ {nets} {nets === 1 ? "network is" : "networks are"} admitted without sign-in
        </button>
      )}
      {unknown && (
        <button type="button" data-testid="status-load-retry" className={BTN} onClick={() => void refresh()}>
          {i18nT("remoteAccess.retry", undefined, "Retry")}
        </button>
      )}
      {net.state === "on" && (
        <span className="ml-auto flex min-w-0 items-center gap-2">
          {net.address && (
            <>
              <span data-testid="remote-link" className="truncate font-mono text-[12px] text-[var(--text-primary)]">{net.address}</span>
              <SettingsCopyButton text={net.address} label="Copy" />
            </>
          )}
          <button type="button" data-testid="remote-access-disconnect" className={BTN} disabled={busy} onClick={() => void disconnect()}>
            {i18nT("remoteAccess.disconnect", undefined, "Disconnect")}
          </button>
        </span>
      )}
      {error && <span role="alert" data-testid="remote-strip-error" className="basis-full text-[12px] text-[var(--severity-error-fg)]">{error}</span>}
    </div>
  );
}

// ── Cards ────────────────────────────────────────────────────────────────────

interface CardState {
  /** The state word; `null` while loading. */
  word: string | null;
  tone: "ok" | "warn" | "off";
  /** The one action; `retry` while unknown. */
  action: "set-up" | "turn-on" | "turn-off" | "retry" | "none";
}

function tunnelCardState(way: WayIn, snapshot: Snapshot, kind: "mesh" | "public"): CardState {
  if (way.state === "loading") return { word: null, tone: "off", action: "none" };
  if (way.state === "unknown") return { word: i18nT("remoteAccess.unknown", undefined, "unknown"), tone: "warn", action: "retry" };
  if (way.state === "on") return { word: i18nT("remoteAccess.provider.connected", undefined, "Connected"), tone: "ok", action: "turn-off" };
  // Off: ready to turn on when the chosen provider is of this kind and installed; otherwise not set up.
  const cfg = snapshot.config.status === "value" ? snapshot.config.value.tunnel : undefined;
  const ready =
    snapshot.readiness.status === "value" &&
    !!cfg?.provider &&
    snapshot.readiness.value.some((r) => r.provider === cfg.provider && (r.state === "disconnected" || r.state === "connected")) &&
    ((cfg.provider === "zerotier" || (cfg.provider === "tailscale" && cfg.mode !== "public")) === (kind === "mesh"));
  return ready ? { word: i18nT("settings.remoteAccessPage.off", undefined, "Off"), tone: "off", action: "turn-on" } : { word: i18nT("remoteAccess.provider.notSetUp", undefined, "Not set up"), tone: "off", action: "set-up" };
}

function wifiCardState(snapshot: Snapshot): CardState {
  const lan = roads(snapshot).lan;
  if (lan.state === "loading") return { word: null, tone: "off", action: "none" };
  if (lan.state === "unknown") return { word: i18nT("remoteAccess.unknown", undefined, "unknown"), tone: "warn", action: "retry" };
  if (lan.state === "on") return { word: i18nT("remoteAccess.state.on", undefined, "On"), tone: "ok", action: "turn-off" };
  if (lan.state === "restart-pending") return { word: i18nT("remoteAccess.lan.restartPending", undefined, "Restart pending"), tone: "warn", action: "turn-on" };
  return { word: i18nT("settings.remoteAccessPage.off", undefined, "Off"), tone: "off", action: "turn-on" };
}

const cardState = (way: Way, snapshot: Snapshot): CardState =>
  way === "wifi" ? wifiCardState(snapshot) : tunnelCardState(tunnelWays(snapshot)[way === "mesh" ? "mesh" : "public"], snapshot, way === "mesh" ? "mesh" : "public");

const COPY: Record<Way, { title: string; reach: string }> = {
  wifi: { title: "On my Wi-Fi", reach: "Phones and laptops on the same network. Each device is paired once." },
  mesh: { title: "Only my devices", reach: "A private network between your own devices. Nothing is public." },
  public: { title: "Anyone with the link", reach: "A public link. People sign in first." },
};

const TASK_OF: Record<Way, TaskId> = { wifi: "lan", mesh: "mesh", public: "share" };

/** The run's own state + the plan it drives; reports whether a provider-dependent step is current (poll need). */
function CardSteps({
  way,
  snapshot,
  ra,
  initialRun,
  goto,
  onPollNeed,
  setError,
  providerLabel,
}: {
  way: Way;
  snapshot: Snapshot;
  ra: RemoteAccessSnapshot;
  initialRun?: RunState | null;
  goto: StepCtx["goto"];
  onPollNeed: (way: Way, need: boolean) => void;
  setError: (m: string | null) => void;
  providerLabel: string;
}) {
  const task = TASK_OF[way];
  const [run, setRun] = useState<RunState>(initialRun ?? newRun(task));
  const plan = planTask(task, snapshot, run);
  const current = plan.current;
  useEffect(() => {
    onPollNeed(way, current !== null && PROVIDER_STEPS.has(current));
    return () => onPollNeed(way, false);
  }, [way, current, onPollNeed]);

  // A step KNOWN unsatisfied while current and satisfied now was completed during THIS run ("done").
  const prev = useRef<{ id: StepId | null; reopened: boolean; unsat: boolean }>({ id: null, reopened: false, unsat: false });
  useEffect(() => {
    const p = prev.current;
    if (p.id && p.id !== current && !p.reopened && p.unsat && !run.done.includes(p.id)) {
      const row = plan.rows.find((r) => r.id === p.id);
      if (row?.sat === true) setRun({ ...run, done: [...run.done, p.id] });
    }
    const row = plan.rows.find((r) => r.id === current);
    prev.current = { id: current, reopened: !!run.open && run.open === current, unsat: row?.sat === false };
  }, [current, run, plan]);

  const patchRun = useCallback((p: Partial<RunState>) => setRun((r) => ({ ...r, ...p })), []);
  const complete = useCallback(
    (id: StepId) => setRun((r) => ({ ...r, done: r.done.includes(id) ? r.done : [...r.done, id], open: r.open === id ? undefined : r.open })),
    [],
  );
  const ctx: StepCtx = { snap: snapshot, ra, run, refresh: ra.refresh, patchRun, complete, goto, setError };
  return <StepList plan={plan} ctx={ctx} prefix={`remote-access-card-${way}`} kind={way === "mesh" ? "mesh" : "public"} provider={providerLabel} />;
}

export function WayInCard({
  way,
  snapshot,
  ra,
  expanded,
  onToggle,
  onTurnOff,
  initialRun,
  goto,
  onPollNeed,
  reveals,
  children,
}: {
  way: Way;
  snapshot: Snapshot;
  ra: RemoteAccessSnapshot;
  expanded: boolean;
  onToggle: () => void;
  onTurnOff: () => void;
  initialRun?: RunState | null;
  goto: StepCtx["goto"];
  onPollNeed: (way: Way, need: boolean) => void;
  /** Field test ids that live inside this card: a search jump to one expands the card first. */
  reveals: string;
  children?: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const st = cardState(way, snapshot);
  const prefix = `remote-access-card-${way}`;
  const provider = snapshot.config.status === "value" ? (snapshot.config.value.tunnel?.provider ?? "zrok") : "zrok";
  const act = st.action;
  return (
    <div data-testid={`remote-access-card-${way}`} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <button
          type="button"
          data-testid={`${prefix}-toggle`}
          aria-expanded={expanded}
          data-reveals={expanded ? undefined : reveals}
          onClick={onToggle}
          className="focus-ring flex min-w-0 flex-1 flex-col items-start text-left"
        >
          <span className="flex items-center gap-1 text-[14px] font-semibold text-[var(--text-primary)]">
            <Icon path={expanded ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden />
            {COPY[way].title}
          </span>
          <span className="text-[12px] text-[var(--text-secondary)]">{COPY[way].reach}</span>
        </button>
        <span data-testid={`${prefix}-state`}>{st.word === null ? <Loading label={i18nT("settings.remoteAccessPage.loading", undefined, "Loading")} /> : <Pill tone={st.tone}>{st.word}</Pill>}</span>
        {act === "retry" && <button type="button" className={BTN} data-testid={`${prefix}-retry`} onClick={() => void ra.refresh()}>{i18nT("remoteAccess.retry", undefined, "Retry")}</button>}
        {act === "turn-off" && <button type="button" className={BTN} data-testid={`${prefix}-turn-off`} onClick={onTurnOff}>{i18nT("settings.remoteAccessPage.turnOff", undefined, "Turn off")}</button>}
        {act === "turn-on" && <button type="button" className={BTN} data-testid={`${prefix}-action`} onClick={() => { if (!expanded) onToggle(); }}>{i18nT("settings.remoteAccessPage.turnOn", undefined, "Turn on")}</button>}
        {act === "set-up" && <button type="button" className={BTN_PRIMARY} data-testid={`${prefix}-action`} onClick={() => { if (!expanded) onToggle(); }}>{i18nT("settings.remoteAccessPage.setUp", undefined, "Set up")}</button>}
      </div>
      {expanded && (
        <div className="flex flex-col gap-1 border-t border-[var(--border-secondary)] px-4 py-2">
          <CardSteps way={way} snapshot={snapshot} ra={ra} initialRun={initialRun} goto={goto} onPollNeed={onPollNeed} setError={setError} providerLabel={provider} />
          {error && <p role="alert" data-testid={`${prefix}-error`} className="py-1 text-[12px] text-[var(--severity-error-fg)]">{error}</p>}
          <div className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5">{children}</div>
          <div className="py-2">
            <button type="button" className={BTN} data-testid={`${prefix}-collapse`} onClick={onToggle}>{i18nT("settings.remoteAccessPage.collapse", undefined, "Collapse")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
