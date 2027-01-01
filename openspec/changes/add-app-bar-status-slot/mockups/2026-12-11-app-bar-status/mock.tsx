// App-bar status slot: machine-wide plugin state gets ONE home in the sidebar app bar.
// Current: the real BrowserRelayBadge is claimed on `session-card-badge`, so every card repeats it.
// Proposed: `app-bar-status` chips (header icon-button recipe + tone dot) for the browser relay and OBS,
// an OBS popover, and an OBS group in the chat composer's Context lane (real ComposerContextGroup).
// Proposed chips are mock-local (the slot and AppBarChip do not exist yet). States are drawn, not clicked.
// The app-bar row copies row 1 of `SessionList.tsx` (it is inline there) around the REAL logo, ThemePicker,
// FocusToggle, QuestionStack (bell) and ServerSelector; only the chips and the update badge are drawn.
// See change: add-app-bar-status-slot.
import { ServerSelector } from "@app/components/connectivity/ServerSelector.tsx";
import { HEADER_ICON_BTN, HEADER_ICON_SIZE } from "@app/components/primitives/header-icon-button.ts";
import { PiLogo } from "@app/components/primitives/PiLogo.tsx";
import { QuestionStack } from "@app/components/questions/QuestionStack.tsx";
import { FocusToggle } from "@app/components/session/FocusToggle.tsx";
import { ThemePicker } from "@app/components/settings/ThemePicker.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { QuestionStackStore } from "@app/lib/questions/question-store.ts";
import { CardSectionsProvider } from "@app/lib/state/CardSectionsContext.tsx";
import { BrowserRelayBadge } from "@browser/client/BrowserRelayBadge.tsx";
import { relayTabsOf, setRelayStatus } from "@browser/client/relay-store.ts";
import type { BrowserRelayStatusMessage } from "@browser/protocol.ts";
import { DashboardPage, LOCATE_NOW, locateSession, seedThemeFromSite, sessionTarget } from "@locate/dashboard-page.tsx";
import { ComposerContextGroup } from "@rt/slot-consumers.tsx";
import { mdiArrowUpBold, mdiBroadcast, mdiCog, mdiOpenInNew, mdiRecordCircle, mdiWeb, mdiWebcam } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, Issue, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";

// ── fixtures (server shapes) ─────────────────────────────────────────────

const RELAY: BrowserRelayStatusMessage = {
  type: "browser_relay_status",
  auditSeq: 7,
  instances: [
    {
      instanceId: "inst-1",
      profileDirectory: "Default",
      host: "dashboard",
      state: "connected",
      tabs: [
        { tabId: 42, title: "Pull request #1321 · pi-agent-dashboard", url: "https://github.com/x/pull/1321", state: "live" },
        { tabId: 43, title: "Grafana · server latency", url: "https://grafana.local/d/abc", state: "no-frames" },
      ],
    },
  ],
};
setRelayStatus(RELAY);

const sessions = [
  locateSession("s1", "OBS chip in the header", "/Users/robson/Project/pi-agent-dashboard"),
  locateSession("s2", "Fix flaky relay test", "/Users/robson/Project/pi-agent-dashboard", { status: "streaming" }),
  locateSession("s3", "Docs refresh", "/Users/robson/Project/docs-site"),
];

type Tone = "neutral" | "active" | "attention" | "off";
const DOT: Record<Tone, string> = {
  neutral: "bg-[var(--severity-success-fg)]",
  active: "bg-[var(--severity-error-fg)]",
  attention: "bg-[var(--severity-warning-fg)]",
  off: "bg-[var(--text-muted)]",
};

// ── proposed primitives (mock-local) ─────────────────────────────────────

/** Proposed `AppBarChip`: header icon-button recipe, label = accessible name + tooltip, decorative tone dot. */
function AppBarChip(props: { label: string; icon: string; tone?: Tone; count?: number; open?: boolean; testId: string }) {
  return (
    <button
      type="button"
      className={HEADER_ICON_BTN}
      aria-label={props.label}
      title={props.label}
      aria-haspopup="menu"
      aria-expanded={props.open ?? false}
      data-testid={props.testId}
    >
      <Icon path={props.icon} size={HEADER_ICON_SIZE} />
      {props.count ? (
        <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 min-w-3.5 rounded-full bg-[var(--accent)] px-0.5 text-center text-[9px] font-semibold leading-3.5 text-[var(--bg-primary)]">
          {props.count}
        </span>
      ) : null}
      {props.tone ? <span aria-hidden="true" className={`absolute bottom-0.5 right-0.5 size-2 rounded-full ring-2 ring-[var(--bg-secondary)] ${DOT[props.tone]}`} /> : null}
    </button>
  );
}

const MENU = "absolute right-0 top-8 z-50 w-64 rounded border border-[var(--border-secondary)] bg-[var(--bg-primary)] py-1 text-xs shadow-lg";
const ITEM = "flex w-full items-center gap-1.5 px-2 py-1.5 text-left hover:bg-[var(--bg-secondary)] disabled:cursor-not-allowed disabled:opacity-50";

/** Browser relay chip in the app bar: same tab list as today, targets the SELECTED session's pane. */
function BrowserChip({ open, selected }: { open?: boolean; selected?: string }) {
  const tabs = relayTabsOf(RELAY);
  const label = `${tabs.length} browser tabs — open in the pane`;
  return (
    <span className="relative inline-block">
      <AppBarChip label={label} icon={mdiWeb} count={tabs.length} open={open} testId="browser-relay-badge" />
      {open ? (
        <div role="menu" className={MENU} aria-label="Open browser tabs in the pane">
          {tabs.map(({ instanceId, tab }) => (
            <button key={tab.tabId} type="button" role="menuitem" className={ITEM} disabled={!selected} data-testid={`browser-relay-open-${instanceId}-${tab.tabId}`}>
              <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${tab.state === "live" ? "bg-green-500" : "bg-amber-500"}`} />
              <span className="min-w-0 flex-1 truncate">{tab.title}</span>
              <span className="shrink-0 text-[var(--text-tertiary)]">Open in pane</span>
            </button>
          ))}
          <button type="button" role="menuitem" className={`${ITEM} border-t border-[var(--border-secondary)]`} disabled={!selected}>
            Open all in pane
          </button>
          <p className="border-t border-[var(--border-secondary)] px-2 py-1.5 text-[var(--text-secondary)]">
            {selected ? `Opens in “${selected}”` : "Select a session first to open a tab in its pane."}
          </p>
        </div>
      ) : null}
    </span>
  );
}

type ObsState = "recording" | "vcam" | "connected" | "stopped" | "blocked" | "attention";
const OBS: Record<ObsState, { tone: Tone; word: string }> = {
  recording: { tone: "active", word: "recording" },
  vcam: { tone: "active", word: "virtual camera on" },
  connected: { tone: "neutral", word: "connected" },
  stopped: { tone: "off", word: "not running" },
  blocked: { tone: "attention", word: "waiting on the host" },
  attention: { tone: "attention", word: "needs attention (auth failed)" },
};

function ObsChip({ state, open, operator = true }: { state: ObsState; open?: boolean; operator?: boolean }) {
  const live = state === "recording" || state === "vcam" || state === "connected";
  const can = live && operator;
  const reason = !live ? `OBS is ${OBS[state].word}.` : !operator ? "Controls need operate access." : null;
  return (
    <span className="relative inline-block">
      <AppBarChip label={`OBS: ${OBS[state].word}`} icon={mdiBroadcast} tone={OBS[state].tone} open={open} testId="obs-app-bar-chip" />
      {open ? (
        <div role="dialog" aria-label="OBS" className={`${MENU} px-2 py-2`} data-testid="obs-app-bar-popover">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold">OBS · local</span>
            <span className="text-[var(--text-secondary)]">{OBS[state].word}</span>
          </div>
          {live && operator ? (
            <label className="mb-2 flex items-center gap-2">
              <span className="w-12 text-[var(--text-secondary)]">Scene</span>
              <select className="flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-1 py-0.5" defaultValue="Webcam" disabled={!can}>
                <option>Webcam</option>
                <option>Desktop</option>
                <option>Desktop + Webcam PIP</option>
              </select>
            </label>
          ) : null}
          <div className="mb-2 flex gap-1.5">
            <button type="button" disabled={!can} aria-pressed={state === "recording"} className="flex flex-1 items-center justify-center gap-1 rounded border border-[var(--border-subtle)] px-1.5 py-1 aria-pressed:border-[var(--severity-error-border)] aria-pressed:bg-[var(--severity-error-bg)] disabled:opacity-50">
              <Icon path={mdiRecordCircle} size={0.55} /> {state === "recording" ? "Stop rec" : "Record"}
            </button>
            <button type="button" disabled={!can} aria-pressed={state === "vcam"} className="flex flex-1 items-center justify-center gap-1 rounded border border-[var(--border-subtle)] px-1.5 py-1 aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--accent-soft)] disabled:opacity-50">
              <Icon path={mdiWebcam} size={0.55} /> Virtual cam
            </button>
          </div>
          {reason ? <p className="mb-2 text-[var(--text-secondary)]">{reason}</p> : null}
          <button type="button" className="flex w-full items-center justify-center gap-1 rounded px-1.5 py-1 text-[var(--accent-text)] hover:bg-[var(--bg-hover)]">
            Open OBS panel <Icon path={mdiOpenInNew} size={0.5} />
          </button>
        </div>
      ) : null}
    </span>
  );
}

/** Proposed `composer-context-group` claim: real group primitive, OBS state + toggles. */
function ObsGroup({ state }: { state: "recording" | "connected" }) {
  return (
    <ComposerContextGroup label="OBS" testId="obs-context-group">
      <span className="inline-flex items-center gap-1 text-xs">
        <span aria-hidden="true" className={`size-2 rounded-full ${DOT[OBS[state].tone]}`} />
        {state === "recording" ? "Recording" : "Connected"} · Webcam
      </span>
      <button type="button" aria-pressed={state === "recording"} aria-label="Record" className="inline-flex size-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] aria-pressed:text-[var(--severity-error-fg)]">
        <Icon path={mdiRecordCircle} size={0.6} />
      </button>
      <button type="button" aria-pressed={false} aria-label="Virtual camera" className="inline-flex size-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
        <Icon path={mdiWebcam} size={0.6} />
      </button>
    </ComposerContextGroup>
  );
}

// ── pages ────────────────────────────────────────────────────────────────

const H = 520;
const box = (n: ReactNode, h = H) => <div style={{ height: h }}>{n}</div>;

const badgeOnCards = (r: { addClaim: (c: never) => void }) =>
  r.addClaim({ pluginId: "browser", priority: 300, slot: "session-card-badge", Component: BrowserRelayBadge } as never);

/** Same glyph as `SessionList.tsx` (module-local there). */
const DISCORD =
  "M20.317 4.369A19.79 19.79 0 0 0 15.446 3c-.21.375-.455.88-.624 1.28a18.27 18.27 0 0 0-5.644 0A12.6 12.6 0 0 0 8.548 3a19.74 19.74 0 0 0-4.874 1.372C.605 8.98-.232 13.475.186 17.905a19.9 19.9 0 0 0 6.026 3.05c.485-.66.917-1.362 1.29-2.1a12.9 12.9 0 0 1-2.03-.978c.17-.125.337-.256.498-.39a14.2 14.2 0 0 0 12.06 0c.163.135.33.266.5.39-.647.383-1.33.71-2.033.98a15.8 15.8 0 0 0 1.29 2.099 19.86 19.86 0 0 0 6.03-3.05c.49-5.138-.838-9.593-3.5-13.537ZM8.02 15.21c-1.182 0-2.152-1.086-2.152-2.42 0-1.332.95-2.42 2.152-2.42 1.21 0 2.18 1.096 2.16 2.42 0 1.334-.95 2.42-2.16 2.42Zm7.96 0c-1.183 0-2.152-1.086-2.152-2.42 0-1.332.95-2.42 2.152-2.42 1.21 0 2.18 1.096 2.16 2.42 0 1.334-.95 2.42-2.16 2.42Z";

const quietQuestions = new QuestionStackStore();
quietQuestions.set([]);
const busyQuestions = new QuestionStackStore();
busyQuestions.set(
  ["Which version should the lockfile pin?", "Overwrite the generated page?"].map((preview, i) => ({
    id: `q-${i}`, sessionId: "s1", sessionLabel: "OBS chip in the header", preview, type: "confirm", askedAt: LOCATE_NOW - 60_000, briefStatus: "provided",
  })) as Parameters<QuestionStackStore["set"]>[0],
);

const noop = () => {};
const BOTH_CHIPS = <><BrowserChip /><ObsChip state="recording" /></>;

/** Row 1 of the sidebar header. `busy` = the spec's worst case: 2 questions, an update, lost connection, remote access failed. */
function AppBarRow({ chips, busy = false }: { chips?: ReactNode; busy?: boolean }) {
  return (
    <CardSectionsProvider value={{ prefs: {}, send: noop, connected: true } as never}>
      <div className="@container">
        <div className="relative flex flex-wrap items-center gap-x-1 gap-y-1 px-3 py-1.5" data-testid="mock-app-bar-row">
          <div className="flex items-center gap-1">
            <button type="button" className="flex items-center leading-none text-blue-500" title="Home"><PiLogo size={24} /></button>
            <button type="button" className={HEADER_ICON_BTN} aria-label="Join our Discord" title="Join our Discord"><Icon path={DISCORD} size={HEADER_ICON_SIZE} /></button>
            <span aria-hidden="true" className="h-4 w-px bg-[var(--border-secondary)]" />
            <ThemePicker />
            <FocusToggle />
          </div>
          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
            {chips}
            <QuestionStack sessions={sessions} onOpenSession={noop} store={busy ? busyQuestions : quietQuestions} />
            <div className="flex items-center gap-1">
              {busy ? (
                <button type="button" aria-label="1 pi core update available" className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/20 px-2 py-0.5 text-[10px] font-medium text-[var(--accent-primary)]">
                  <Icon path={mdiArrowUpBold} size={0.45} /><span>1</span>
                </button>
              ) : null}
              <ServerSelector
                remoteAccess={busy ? { tone: "failed", state: "failed", pending: 1 } : { tone: "local", state: "this computer only", pending: 0 }}
                currentHost="localhost"
                currentPort={8000}
                connected={!busy}
              />
            </div>
            <button type="button" className={HEADER_ICON_BTN} aria-label="Settings" title="Settings"><Icon path={mdiCog} size={HEADER_ICON_SIZE} /></button>
          </div>
        </div>
      </div>
    </CardSectionsProvider>
  );
}

/** In the page: cancels the Locate sidebar's own padding so the row gets the full 280 px. */
const header = (chips?: ReactNode) => <div className="-mx-4 -my-1.5 w-[280px] shrink-0"><AppBarRow chips={chips} /></div>;

/** The row alone at an exact sidebar width. */
function Strip({ width, ...row }: { width: number; chips?: ReactNode; busy?: boolean }) {
  seedThemeFromSite();
  return (
    <ThemeProvider>
      <div className="border border-[var(--border-primary)] bg-[var(--bg-primary)] text-[var(--text-primary)]" style={{ width }} data-strip={`${width}${row.busy ? "-busy" : ""}`}>
        <AppBarRow {...row} />
      </div>
    </ThemeProvider>
  );
}

const WIDTHS = [
  { width: 500, label: "500 px (default)" },
  { width: 400, label: "400 px" },
  { width: 280, label: "280 px" },
  { width: 180, label: "180 px (minimum)" },
];
const strips = (busy: boolean, chips?: ReactNode) => (
  <div className="flex flex-col gap-4 p-3 text-xs">
    {WIDTHS.map(({ width, label }) => (
      <div key={width}>
        <div className="mb-1 text-[var(--text-secondary)]">{label}</div>
        <Strip width={width} busy={busy} chips={chips} />
      </div>
    ))}
  </div>
);

const mock: Mock = {
  title: "App bar - machine-wide plugin status (browser relay, OBS)",
  category: "Sidebar",
  change: "add-app-bar-status-slot",
  locate: {
    page: (
      <DashboardPage
        sessions={sessions}
        open="s1"
        part={<div className="p-4 text-sm text-[var(--text-secondary)]">Chat view</div>}
        sidebarHeader={header(BOTH_CHIPS)}
      />
    ),
    width: 1100,
    height: 640,
    script: [
      { say: "Open a session", target: sessionTarget("s1"), act: "click" },
      { say: "OBS status in the app bar", target: "obs-app-bar-chip", act: "spot" },
    ],
  },
  frames: [
    {
      title: "Browser relay badge - one place, not every card",
      width: 1100,
      why: "The relay is machine-wide; today the same badge repeats on every session card.",
      current: (
        <Issue n={1} tip="Same 2 tabs on every card" block>
          {box(<DashboardPage sessions={sessions} open="s1" part={null} sidebarHeader={header()} setupRegistry={badgeOnCards} />)}
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="One chip per plugin, before the bell" block>
          {box(<DashboardPage sessions={sessions} open="s1" part={null} sidebarHeader={header(BOTH_CHIPS)} />)}
        </Fix>
      ),
    },
    {
      title: "Browser relay menu - selected session vs none",
      width: 420,
      why: "Pane actions target the selected session; with none selected they are disabled with a hint.",
      steps: [
        { label: "session selected", proposed: box(<div className="flex justify-end p-2"><Fix n={1} tip="Opens in the selected session"><BrowserChip open selected="OBS chip in the header" /></Fix></div>, 230) },
        { label: "no session", proposed: box(<div className="flex justify-end p-2"><Fix n={2} tip="Disabled + hint"><BrowserChip open /></Fix></div>, 230) },
      ],
    },
    {
      title: "OBS chip - states",
      width: 420,
      why: "State is readable at a glance: tone dot plus the word in the accessible name and tooltip.",
      proposed: (
        <ul className="m-0 flex list-none flex-col gap-1 p-3 text-xs">
          {(Object.keys(OBS) as ObsState[]).map((s, i) => (
            <li key={s} className="flex items-center gap-3">
              <Fix n={i + 1} tip={OBS[s].word}>
                <ObsChip state={s} />
              </Fix>
              <span className="text-[var(--text-secondary)]">OBS: {OBS[s].word}</span>
            </li>
          ))}
        </ul>
      ),
    },
    {
      title: "OBS popover - operator, observe-only, not running",
      width: 420,
      why: "Scene, record and virtual camera for operators; others see state with disabled controls and a reason.",
      steps: [
        { label: "operator, recording", proposed: box(<div className="flex justify-end p-2"><Fix n={1} tip="Scene + toggles"><ObsChip state="recording" open /></Fix></div>, 240) },
        { label: "observe-only", proposed: box(<div className="flex justify-end p-2"><Fix n={2} tip="Disabled, reason shown"><ObsChip state="connected" open operator={false} /></Fix></div>, 240) },
        { label: "not running", proposed: box(<div className="flex justify-end p-2"><Fix n={3} tip="No controls, open panel"><ObsChip state="stopped" open /></Fix></div>, 240) },
      ],
    },
    {
      title: "Chat view - OBS group in the Context lane",
      width: 640,
      why: "Beside Flows and Quota; shown only while OBS is healthy with live data; never disabled while streaming.",
      steps: [
        { label: "recording", proposed: <div className="flex flex-wrap gap-2 p-3"><Fix n={1} tip="State, scene, toggles"><ObsGroup state="recording" /></Fix></div> },
        { label: "connected, idle", proposed: <div className="flex flex-wrap gap-2 p-3"><Fix n={2} tip="Idle state"><ObsGroup state="connected" /></Fix></div> },
      ],
    },
    {
      title: "App bar at real sidebar widths - quiet",
      width: 530,
      why: "Both chips beside the real header controls. The row may wrap onto a further line; it never clips a control.",
      current: strips(false),
      proposed: strips(false, BOTH_CHIPS),
    },
    {
      title: "App bar at real sidebar widths - worst case",
      width: 530,
      why: "Two open questions, an update, the connection lost, remote access failed and one waiting device.",
      current: strips(true),
      proposed: strips(true, BOTH_CHIPS),
    },
  ],
};

export default mock;
