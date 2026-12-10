// Bag mode: keep a closed MacBook awake only while pi sessions work (change add-bag-mode-plugin).
// Real components: ComposerDock (today's dock, Context lane built like ContextLane.tsx), CommandInput (today's
// composer), runtime ComposerContextGroup + ui:popover + settings kit, the Toast primitive (what PluginToastHost
// renders for useShellToast), SettingsPanel at /settings/plugins/<id> (DashboardPage / SettingsPage helpers).
// Mock code: BagMode.tsx (the plugin's chip, popover body and settings body) and the Quota stand-in group,
// identical in both panes. See change: add-bag-mode-plugin (design D6, specs/bag-mode).
import { CommandInput } from "@app/components/chat/CommandInput.tsx";
import { ComposerDock } from "@app/components/chat/ComposerDock.tsx";
import type { DockLane, DockLaneKey } from "@app/components/chat/composer-dock-model.ts";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { Toast, type ToastMessage } from "@app/components/primitives/Toast.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import { type ExtraPlugin, SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { ComposerContextGroup } from "@rt/slot-consumers.tsx";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { mdiViewDashboardOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";
import { type BagStatus, BagModeChip, BagModePopoverBody, BagModeSettings, DEFAULT_LIMITS } from "./BagMode.tsx";

const noop = () => {};
const CWD = "/Users/robson/Project/pi-agent-dashboard";
const primitives = createHostPrimitiveRegistry();

// -- Data ----------------------------------------------------------------------------------------

const INSTALL = `bash "${CWD}/packages/bag-mode-plugin/scripts/install-helper.sh"`;
/** macOS inventory (design D9), all found except the optional screen-lock reader. */
const MAC_TOOLS: BagStatus["tools"] = [
  { id: "pmset", label: "/usr/bin/pmset", purpose: "turns sleep off and on, sleeps the display", kind: "run", found: true },
  { id: "ioreg", label: "/usr/sbin/ioreg", purpose: "battery temperature, charge, lid", kind: "run", found: true },
  { id: "osascript", label: "/usr/bin/osascript", purpose: "macOS thermal state", kind: "run", found: true },
  { id: "sudo", label: "/usr/bin/sudo", purpose: "runs pmset without a password prompt", kind: "run", found: true },
  { id: "sh", label: "/bin/sh", purpose: "crash watchdog, login revert (shipped scripts)", kind: "run", found: true },
  { id: "rule", label: "Sleep permission: Vorssaint's rule", purpose: "passwordless pmset disablesleep 0|1 (Vorssaint is installed, so no bag-mode helper is needed)", kind: "setup", found: true, path: "/etc/sudoers.d/vorssaint-clamshell", note: "Vorssaint's own toggle may show stale state while Bag mode switches sleep" },
  { id: "macmon", label: "macmon", purpose: "CPU/GPU temperature for the heat pause", kind: "optional", found: true, path: "/opt/homebrew/bin/macmon" },
  { id: "ps", label: "/bin/ps", purpose: "finds the build/test process groups to pause", kind: "run", found: true },
  { id: "agent", label: "~/Library/LaunchAgents/com.blackbelt.pi-bag-mode.plist", purpose: "turns sleep back on after a reboot", kind: "setup", found: true },
  { id: "sysadminctl", label: "/usr/sbin/sysadminctl", purpose: "checks the screen-lock delay", kind: "optional", found: false, note: "without it the weak-lock warning is skipped" },
];
/** Linux inventory with two run tools missing (preview of the D9 pattern; Linux states follow the spike). */
const LINUX_MISSING: BagStatus["tools"] = [
  { id: "logind", label: "systemd-logind", purpose: "lid state and the keep-awake lock", kind: "run", found: true, path: "/run/systemd/seats" },
  { id: "inhibit", label: "systemd-inhibit", purpose: "holds the keep-awake lock", kind: "run", found: false },
  { id: "hold", label: "/bin/sh scripts/linux-hold.sh", purpose: "ties the lock to the dashboard process, resumes paused builds after a crash", kind: "run", found: true },
  { id: "ps", label: "ps", purpose: "finds the build/test process groups to pause", kind: "run", found: false, note: "install procps" },
  { id: "loginctl", label: "loginctl", purpose: "locks the session on lid close", kind: "run", found: true, path: "/usr/bin/loginctl" },
];
const base: BagStatus = {
  state: "off",
  tools: MAC_TOOLS,
  readings: { tempC: 31.4, batteryPct: 78, onBattery: true, thermal: "nominal", cpuC: 58.2, gpuC: 49.0 },
  limits: DEFAULT_LIMITS,
  busySessions: 2,
  weakLock: false,
  installCommand: INSTALL,
};
const S = {
  setup: {
    ...base, state: "setup", busySessions: 0,
    tools: MAC_TOOLS.map((t) => (t.id === "rule" ? { ...t, label: "Sleep permission", purpose: "no passwordless pmset rule found (no Vorssaint, no bag-mode helper)", found: false, path: undefined, note: undefined } : t.id === "agent" ? { ...t, found: false } : t)),
  } as BagStatus,
  cooling: { ...base, state: "cooling", timeLeftMin: 51, pausedGroups: 2, readings: { ...base.readings, tempC: 37.9, batteryPct: 58, cpuC: 91.2, gpuC: 71.5 } } as BagStatus,
  outside: { ...base, state: "awake", timeLeftMin: 80, outside: true } as BagStatus,
  cpuStop: {
    ...base, state: "stopped", busySessions: 1, readings: { ...base.readings, cpuC: 95.3, gpuC: 80.1, tempC: 38.4 },
    stop: { reason: "cpu", text: "CPU 95.3 °C ≥ 95 °C", at: "16:20", safety: true },
  } as BagStatus,
  missing: { ...base, state: "setup", busySessions: 0, tools: LINUX_MISSING } as BagStatus,
  off: base,
  armed: { ...base, state: "armed", busySessions: 0 } as BagStatus,
  awake: { ...base, state: "awake", timeLeftMin: 72, readings: { ...base.readings, tempC: 36.8, batteryPct: 64 } } as BagStatus,
  heat: {
    ...base, state: "stopped", busySessions: 1, readings: { ...base.readings, tempC: 40.2, batteryPct: 51 },
    stop: { reason: "temperature", text: "temperature 40.2 °C ≥ 40 °C", at: "14:32", safety: true },
  } as BagStatus,
  battery: {
    ...base, state: "stopped", busySessions: 1, readings: { ...base.readings, tempC: 33.0, batteryPct: 19 },
    stop: { reason: "battery", text: "battery 19 % ≤ 20 %", at: "15:05", safety: true },
  } as BagStatus,
  done: { ...base, busySessions: 0, stop: { reason: "work-done", text: "work done, no session worked for 10 min", at: "13:58", safety: false } } as BagStatus,
  weak: { ...base, state: "awake", timeLeftMin: 104, weakLock: true } as BagStatus,
};

const SESSIONS = [
  locateSession("s-main", "Refactor steer buffer", CWD, { status: "streaming" }),
  locateSession("s-docs", "Docs: bag mode guide", CWD, { status: "streaming" }),
  locateSession("s-old", "Quota retry fix", "/Users/robson/Project/pi-quota", { status: "idle" }),
];

// -- Shared chrome (identical in both panes) -------------------------------------------------------

/** Today's Quota group, as a static stand-in (the real widget needs live /api/quota). */
function QuotaStandIn() {
  return (
    <ComposerContextGroup label="Quota" testId="quota-context-group">
      <span className="inline-flex min-h-6 items-center gap-2 whitespace-nowrap px-1.5 text-[12px] text-[var(--text-primary)]">
        <span className="font-semibold">Anthropic</span>
        <span className="text-[var(--text-secondary)]">5h 34% · 7d 61%</span>
      </span>
    </ComposerContextGroup>
  );
}

function contextLane(bag?: ReactNode): DockLane {
  return {
    key: "context" as DockLaneKey,
    label: "Context",
    icon: <Icon path={mdiViewDashboardOutline} size={0.7} />,
    title: "",
    summary: "Context",
    summaryText: "plugin context",
    expandable: false,
    hideWhenEmpty: true,
    actions: (
      <>
        {/* bag-mode claims priority 500 < quota 600: slot order is priority asc, so it renders first */}
        {bag}
        <QuotaStandIn />
      </>
    ),
  };
}

function Tail() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 text-sm">
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-xl border border-l-2 border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-4 py-2">
          Move the steer buffer into the bridge and run the extension tests. I'm putting the laptop in my bag.
        </div>
      </div>
      <div className="max-w-[85%] text-[var(--text-secondary)]">Running npm test -w packages/extension (412 tests)…</div>
    </div>
  );
}

/** Chat column: tail + dock (Context lane) + today's composer. `bag` = the proposed chip, absent in Current. */
function ChatColumn({ bag, toast }: { bag?: ReactNode; toast?: ReactNode }) {
  return (
    <UiPrimitiveProvider value={primitives}>
      <div className="relative flex h-full min-h-0 flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">
        <Tail />
        <div className="px-3">
          <ComposerDock session={undefined} cwd={CWD} openLane={null} onOpenLaneChange={noop} lanes={[contextLane(bag)]} />
        </div>
        <CommandInput commands={[]} onSend={noop} sessionStatus="streaming" onAbort={noop} sessionId="s-main" currentCwd={CWD} model="anthropic/claude-sonnet-4-5" />
        {toast ? <div className="absolute right-2 top-2 z-10">{toast}</div> : null}
      </div>
    </UiPrimitiveProvider>
  );
}

/** Chip with live state (Arm/Disarm in the popover change it). */
function LiveChip({ initial, ringed, startOpen }: { initial: BagStatus; ringed?: boolean; startOpen?: boolean }) {
  const [s, setS] = useState(initial);
  return (
    <BagModeChip
      status={s}
      onChange={setS}
      startOpen={startOpen}
      ring={ringed ? (n) => <Fix n={1} tip="New: Bag mode chip, opens a popover">{n}</Fix> : undefined}
    />
  );
}

/** A safety stop seen after wake: chip "Stopped" + the persistent toast; "Arm again" arms and closes it. */
function StopToastScene() {
  const [s, setS] = useState(S.heat);
  const [msgs, setMsgs] = useState<ToastMessage[]>([
    {
      id: 1,
      text: "Bag mode stopped: temperature 40.2 °C ≥ 40 °C at 14:32. Sleep is back on.",
      variant: "warning",
      noAutoDismiss: true,
      action: { label: "Arm again", onClick: () => setS({ ...S.heat, state: "armed", stop: undefined }) },
    },
  ]);
  return (
    <ChatColumn
      bag={<BagModeChip status={s} onChange={setS} ring={(n) => <Fix n={2} tip="Stopped chip + persistent toast (top right)">{n}</Fix>} />}
      toast={
        <>
          {/* transform = containing block, so the tray's `fixed top-4 right-4` lands inside the ring */}
          <div className="relative h-[84px] w-[440px] [transform:translateZ(0)]">
            <Toast messages={msgs} onDismiss={(id) => setMsgs((m) => m.filter((x) => x.id !== id))} />
          </div>
        </>
      }
    />
  );
}

/** Popover body on its own (state gallery). */
function Body({ s }: { s: BagStatus }) {
  return (
    <ThemeProvider>
      <I18nProvider>
        <div className="bg-[var(--bg-primary)] p-4">
          <BagModePopoverBody status={s} onArm={noop} onDisarm={noop} onLimits={noop} />
        </div>
      </I18nProvider>
    </ThemeProvider>
  );
}

// -- Settings fixtures (proposed plugin row only in the proposed pane) -------------------------------

type Row = { id: string };
const harPlugins = (): Row[] => {
  const e = (har as { entries: { path: string; body: string }[] }).entries.find((x) => x.path === "/api/plugins");
  return e ? ((JSON.parse(e.body) as { plugins: Row[] }).plugins ?? []) : [];
};
const BAG_ROW = {
  id: "bag-mode", displayName: "Bag mode", priority: 500, firstParty: true, hasServer: true, hasBridge: false, hasClient: true,
  claims: [{ slot: "composer-context-group", component: "BagModeChip" }, { slot: "settings-section", component: "BagModeSettings" }, { slot: "shell-headless", component: "BagModeStopToaster" }],
  requires: {}, dependsOn: [], dependents: [],
  status: {
    id: "bag-mode", displayName: "Bag mode", enabled: true, loaded: true, claims: 3, source: "workspace",
    requirements: { piExtensions: [], binaries: [], services: [], paths: [] }, missingRequirements: [], client: { delivery: "bundled" },
  },
};
const pane = { proposed: false };
function ProposedSide({ children }: { children: ReactNode }) {
  pane.proposed = true;
  return <>{children}</>;
}
const fx = (): Fixtures => ({
  http: { "GET /api/plugins": () => ({ success: true, plugins: pane.proposed ? [...harPlugins(), BAG_ROW] : harPlugins() }) },
  har,
});
const settingsClaim = (status: BagStatus, ringed?: boolean): ExtraPlugin[] => [
  {
    id: "bag-mode",
    displayName: "Bag mode",
    claims: [
      {
        pluginId: "bag-mode", priority: 500, slot: "settings-section",
        Component: () => <BagModeSettings status={status} ring={ringed ? (n) => <Fix n={3} tip="New: Bag mode page (Add-on settings)" block>{n}</Fix> : undefined} />,
      } as ExtraPlugin["claims"][number],
    ],
  },
];
const PLAIN_SETTINGS = settingsClaim(S.off);
const settingsPage = (extra: ExtraPlugin[]) => (
  <ProposedSide>
    <SettingsPage path="/settings/plugins/bag-mode" extraPlugins={extra} />
  </ProposedSide>
);

// -- Locate ------------------------------------------------------------------------------------------

const locatePart = <ChatColumn bag={<LiveChip initial={S.awake} />} />;

const mock: Mock = {
  title: "Bag mode - composer chip, stop toast, settings",
  category: "Chat",
  change: "add-bag-mode-plugin",
  locate: {
    page: <DashboardPage sessions={SESSIONS} part={locatePart} />,
    script: [
      { say: "Open a working session", target: sessionTarget("s-main"), act: "click", expect: "bag-context-group" },
      { say: "the Bag mode chip in the Context lane", target: "bag-context-group", act: "spot" },
    ],
    phone: {
      page: <DashboardPage phone sessions={SESSIONS} part={locatePart} />,
      script: [
        { say: "Open a working session", target: sessionTarget("s-main"), act: "click" },
        { say: "the Bag mode chip", target: "bag-context-group", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Composer - Bag mode chip",
      width: 900,
      why: "Today nothing keeps a closed MacBook awake. Proposed: a Bag mode group first in the Context lane (before Quota), showing the state in a word.",
      current: <div className="h-[520px]"><ChatColumn /></div>,
      proposed: <div className="h-[520px]"><ChatColumn bag={<LiveChip initial={S.awake} ringed />} /></div>,
    },
    {
      title: "Arm from the chip",
      width: 900,
      why: "The chip opens a popover with the readings and one button. Arming changes the chip at once.",
      script: [
        { say: "Open the chip", target: "bag-chip", act: "click", expect: "bag-popover" },
        { say: "Readings and limits", target: "bag-facts", act: "spot" },
        { say: "Arm", target: "bag-arm", act: "click", expect: (d) => d.querySelector('[data-testid="bag-chip"]')?.getAttribute("data-state") === "armed" },
        { say: "Armed: sleep stays on until a session works", target: "bag-popover-pill", act: "spot" },
        { say: "Esc closes the popover", target: "bag-disarm", act: "press", key: "Escape" },
      ],
      proposed: <div className="h-[620px]"><ChatColumn bag={<LiveChip initial={S.off} />} /></div>,
    },
    {
      title: "Heat pause - builds paused, pi keeps running",
      width: 900,
      why: "At CPU ≥ 90 °C the sessions' build/test process groups get SIGSTOP; they resume at ≤ 75 °C. Resume now overrides once.",
      script: [
        { say: "Cooling: 2 paused", target: "bag-chip", act: "click", expect: "bag-resume" },
        { say: "CPU / GPU and what is paused", target: "bag-facts", act: "spot" },
        { say: "Resume now", target: "bag-resume", act: "click", expect: (d) => d.querySelector('[data-testid="bag-chip"]')?.getAttribute("data-state") === "awake" },
      ],
      proposed: <div className="h-[660px]"><ChatColumn bag={<LiveChip initial={S.cooling} />} /></div>,
    },
    {
      title: "Setup required",
      width: 900,
      why: "Before the one-time helper is installed, Arm is disabled and the popover shows the exact command to copy.",
      script: [
        { say: "Open the chip", target: "bag-chip", act: "click", expect: "bag-install-cmd" },
        { say: "The command, with a copy button", target: "bag-setup", act: "spot" },
      ],
      proposed: <div className="h-[620px]"><ChatColumn bag={<LiveChip initial={S.setup} />} /></div>,
    },
    {
      title: "Safety stop - seen after wake",
      width: 900,
      why: "With the lid closed nobody watches the chip. A persistent toast names the reason; Arm again re-arms in one step.",
      script: [
        { say: "Why the Mac slept", target: "toast-action", act: "spot" },
        { say: "Arm again", target: "toast-action", act: "click", expect: (d) => d.querySelector('[data-testid="bag-chip"]')?.getAttribute("data-state") === "armed" },
      ],
      proposed: <div className="h-[520px]"><StopToastScene /></div>,
    },
    {
      title: "Popover states",
      width: 380,
      why: "Every state says what happens next; colour is never the only signal (word + icon + pill).",
      steps: [
        { label: "setup required", proposed: <Body s={S.setup} /> },
        { label: "tool missing (Linux preview)", proposed: <Body s={S.missing} /> },
        { label: "off", proposed: <Body s={S.off} /> },
        { label: "off after work done", proposed: <Body s={S.done} /> },
        { label: "armed", proposed: <Body s={S.armed} /> },
        { label: "keeping awake", proposed: <Body s={S.awake} /> },
        { label: "already on (set outside)", proposed: <Body s={S.outside} /> },
        { label: "cooling: builds paused", proposed: <Body s={S.cooling} /> },
        { label: "weak screen lock", proposed: <Body s={S.weak} /> },
        { label: "stopped: CPU", proposed: <Body s={S.cpuStop} /> },
        { label: "stopped: heat", proposed: <Body s={S.heat} /> },
        { label: "stopped: battery", proposed: <Body s={S.battery} /> },
      ],
    },
    {
      title: "Settings - Add-on settings ▸ Bag mode",
      width: 1200,
      fixtures: fx,
      why: "Limits live on the plugin's own page (default placement). Bounds are shown in each hint; out-of-range values cannot be saved.",
      current: <SettingsPage path="/settings/plugins" />,
      proposed: settingsPage(settingsClaim(S.off, true)),
    },
    {
      title: "Required tools - check again",
      width: 1200,
      fixtures: fx,
      why: "Every tool Bag mode uses is listed with its path and purpose; after installing a missing one, Check again re-probes without a restart.",
      script: [
        { say: "The optional screen-lock reader is missing", target: "bag-tool-sysadminctl", act: "spot" },
        { say: "Check again", target: "bag-tools-check", act: "click", expect: (d) => d.querySelector('[data-testid="bag-tool-sysadminctl"]')?.textContent?.includes("Found") === true },
        { say: "Found", target: "bag-tool-sysadminctl", act: "spot" },
      ],
      proposed: settingsPage(PLAIN_SETTINGS),
    },
    {
      title: "Out-of-range limit",
      width: 1200,
      fixtures: fx,
      why: "60 °C is refused next to the field (spec: Bounded limits); the server clamps again on write.",
      script: [
        { say: "Clear the limit", target: "bag-tempLimitC", act: "clear" },
        { say: "Type 60 °C", target: "bag-tempLimitC", act: "type", text: "60" },
        { say: "Explained next to the field", target: "bag-tempLimitC", act: "spot" },
      ],
      proposed: settingsPage(PLAIN_SETTINGS),
    },
    {
      title: "Phone - chip and popover",
      phone: true,
      why: "375 px: the Context lane does not wrap, so Bag mode goes first (priority 500 < Quota 600) and stays visible; the popover fits the viewport.",
      script: [{ say: "Open the chip", target: "bag-chip", act: "click", expect: "bag-popover" }],
      proposed: <div className="h-[700px]"><ChatColumn bag={<LiveChip initial={S.weak} />} /></div>,
    },
  ],
};
export default mock;
