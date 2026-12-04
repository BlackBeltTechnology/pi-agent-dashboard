// System › Server: honest ports (the port actually serving), idle shutdown, memory, Restart, and a link out for the Gateway.
// Current = REAL SettingsPanel "server" (shows HTTP Port 8000 while the page is served on :8300). Proposed = NextSettings + field kit.
// Audit: F12 (HTTP Port 8000 on :8300; "Enable Gateway" on while Gateway page says "Not connected"), F11 (jargon), P7 (honest state).
//
// Feature map (every control on today's Server page -> where it is now):
//   HTTP Port                                     -> Ports › "Web port" + a live line "Serving on :8300 · saved value 8000 applies after restart"
//   Pi Gateway Port + "Currently serving bridges on a local socket: …" -> Ports › "pi connection port" + plain live line about the socket
//   Listen Interface (Local only / All interfaces / Specific interface) -> Ports › "Who can connect" (same 3 choices, why in the `?`)
//   Auto Shutdown + Idle before shutdown (s)      -> Idle shutdown section (unchanged, second field appears when on)
//   Gateway: Enable Gateway, Enable Watchdog, Probe interval, Failure Threshold, Probe timeout -> REMOVED here: ItemRow link to Security & access › Remote access › Tunnel (all five kept there)
//   Server memory (V8 heap) › Server heap ceiling + divergence warning -> Memory section "Server memory limit" + the running-vs-saved line
//   Memory Limits: Max Events/Session, Max Bytes/Session, Max string truncation, Max WebSocket buffer, Max Total Event Bytes, Max Cached Sessions, Max Replay Events -> Advanced "Session memory limits" (before Restart; 7 Rows, key + default in the `?`)
//   Header Restart button                          -> "Restart server" ItemRow (facts in the meta line) on this page + Save bar "Saved. Restart the server to apply port changes." + Restart now
import { Advanced, BTN, BTN_PRIMARY, ItemRow, NextPhone, NextSettings, NumberInput, PageHeader, Row, type SaveState, Section, Select, Switch } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiRestart } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 1180;
const noop = () => {};

/** One number Row: hint -> `?`, key -> `?`, unit inside the box. */
function Num({ label, help, keyName, unit, value, onChange = noop, status, note, noteTone, testId, indent }: { label: string; help: string; keyName: string; unit?: string; value: number; onChange?: (v: number) => void; status?: ReactNode; note?: ReactNode; noteTone?: "warning" | "success" | "muted"; testId: string; indent?: boolean }) {
  return (
    <Row indent={indent} label={label} help={help} keyName={keyName} status={status} note={note} noteTone={noteTone} testId={testId}>
      <NumberInput label={label} unit={unit} value={value} onChange={(v) => onChange(Number(v.replace(/\D/g, "")) || 0)} />
    </Row>
  );
}

function ServerBody({ saved = 8000, edit, serving = 8300, pending = false, restartPrimary = false }: { saved?: number; edit?: number; serving?: number; pending?: boolean; restartPrimary?: boolean }) {
  const [web, setWeb] = useState(edit ?? saved);
  const [idle, setIdle] = useState(false);
  const [bind, setBind] = useState("local");
  const differs = saved !== serving;
  return (
    <>
      <PageHeader title="Server" description="How the dashboard server listens, how much memory it may use, and when it stops." />
      <Section title="Ports" help="Changing a port needs a restart, and breaks bookmarked addresses.">
        <Num label="Web port" testId="server-web-port" keyName="port" value={web} onChange={setWeb}
          help="Where the dashboard page and its API listen. Default 8000."
          status={web !== saved ? <SettingsStatusPill tone="info">Changed</SettingsStatusPill> : undefined}
          noteTone={differs ? "warning" : "success"}
          note={<span data-testid="next-serving-line">{differs ? `Serving on :${serving} · ${saved} applies after restart` : `Serving on :${serving} · matches the saved value`}</span>} />
        <Num label="pi connection port" testId="server-pi-port" keyName="piPort" value={9999}
          help="Where pi sessions connect. Must be free on every machine running pi. Default 8001."
          note="pi connects over a local socket now, so this port is not in use." />
        <Row label="Who can connect" testId="server-bind" keyName="bindHost" help="Local only keeps the dashboard private to this computer. Other devices need All interfaces, plus the protections in Security & access.">
          <Select label="Who can connect" value={bind} onChange={setBind} width="w-64"
            options={[{ value: "local", label: "Only this computer (127.0.0.1)" }, { value: "all", label: "Any device on my network (0.0.0.0)" }, { value: "specific", label: "One network interface…" }]} />
        </Row>
      </Section>
      <Section title="Idle shutdown">
        <Row label="Stop the server when idle" testId="server-auto-shutdown" keyName="autoShutdown" help="Stops the server once no session has been active for the time below. Off keeps it running.">
          <Switch label="Stop the server when idle" checked={idle} onChange={setIdle} />
        </Row>
        {idle && <Num indent label="Idle for" unit="s" testId="server-idle-seconds" keyName="shutdownIdleSeconds" value={600} help="Counts from the last session event, not the last page view." />}
      </Section>
      <Section title="Memory" help="Server memory takes effect on the next restart.">
        <Num label="Server memory limit" unit="MB" testId="server-heap" keyName="serverHeap.maxOldSpaceMb" value={4096}
          help="The most memory the server may use for its own heap. Raise it if health shows memory staying high."
          note="Running with 4096 MB. Matches the saved value." />
      </Section>
      <Section title="Remote access">
        <ItemRow title="Tunnel and watchdog" testId="server-remote" meta="Lives in Security & access, Remote access." help="Reach the dashboard from outside. All five tunnel settings are kept there."
          status={<SettingsStatusPill tone="success">Tunnel up</SettingsStatusPill>}
          action={<button type="button" data-testid="next-remote-link" className={BTN}>Open</button>} />
      </Section>
      <Advanced count={7} label="Session memory limits">
        <Num label="Events kept per session" testId="server-max-events" keyName="memoryLimits.maxEventsPerSession" value={200} help="Older events are trimmed from the middle so the start of the chat survives. 0 = unlimited. Needs a restart." />
        <Num label="Size kept per session" unit="MiB" testId="server-max-bytes" keyName="memoryLimits.maxBytesPerSession" value={64} help="Oldest tool and subagent noise goes first. A floor applies; health shows the effective value. 0 = unlimited." />
        <Num label="Longest stored text" unit="chars" testId="server-max-string" keyName="memoryLimits.maxStringFieldSize" value={4000} help="Long strings inside stored events are cut to this length. 0 = never cut." />
        <Num label="Browser send buffer" unit="bytes" testId="server-ws-buffer" keyName="memoryLimits.maxWsBufferBytes" value={4194304} help="If one slow browser falls behind by more than this, messages to it are dropped instead of queued. 0 = no limit." />
        <Num label="Total size across sessions" unit="MiB" testId="server-max-total" keyName="memoryLimits.maxTotalEventBytes" value={512} help="Idle sessions are evicted first and re-read from their transcript when reopened. 0 = unlimited." />
        <Num label="Sessions kept in memory" testId="server-max-cached" keyName="memoryLimits.maxCachedSessions" value={100} help="Beyond this, the least recently used idle session is evicted." />
        <Num label="Events sent when reopening" testId="server-max-replay" keyName="memoryLimits.maxReplayEvents" value={500} help="Keeps the start and the latest messages; earlier ones load on demand. 0 = unlimited." />
      </Advanced>
      <Section title="Restart">
        <ItemRow title="Restart server" testId="server-restart" meta="Running since 09:12 today (up 7 h) · 3 sessions keep going"
          action={<button type="button" className={restartPrimary ? BTN_PRIMARY : BTN} data-testid="settings-restart-button" data-restart-pending={pending ? "true" : "false"}><Icon path={mdiRestart} size={0.6} aria-hidden />Restart server{pending && <span data-testid="settings-restart-pending-dot" role="img" aria-label="Restart pending" className="ml-1 inline-block size-2 rounded-full bg-[var(--severity-warning-fg)]" />}</button>} />
        {pending && <SettingsNotice tone="info">Saved changes to the web port and memory apply when the server restarts.</SettingsNotice>}
      </Section>
    </>
  );
}

const ph = (body: ReactNode, extra: { saveBar?: SaveState; dirty?: string[] } = {}) => <div style={{ height: H }}><NextSettings page="server" setup={null} children={body} {...extra} /></div>;

const mock: Mock = {
  title: "Server - ports, memory, restart",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="server" />, fixtures, width: 1200, height: 800,
    script: [{ say: "Server page", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="server" />, fixtures, script: [{ say: "Server page", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Server - desktop", width: 1200, fixtures,
      why: "Port says 8000 while serving on 8300, Gateway sits here, Restart is in the header -> honest ports, Restart here (F12).",
      current: <Issue n={1} tip="Shows 8000 while on :8300" block><div style={{ height: 800 }}><SettingsPage page="server" /></div></Issue>,
      proposed: <Fix n={1} tip="Serving on :8300, saved 8000" block>{ph(<ServerBody />)}</Fix>,
    },
    {
      title: "Server - restart flow", width: 1200, fixtures,
      why: "Editing a port makes the page dirty; saving offers Restart now in the Save bar; after restart the line turns green.",
      steps: [
        { label: "edited (dirty)", proposed: <Fix n={2} tip="Dirty: count + Save" block>{ph(<ServerBody edit={8400} />, { dirty: ["server"], saveBar: { kind: "dirty", count: 1 } })}</Fix> },
        { label: "saved, restart needed", proposed: <Fix n={3} tip="Save bar: Restart now" block>{ph(<ServerBody saved={8400} pending restartPrimary />, { saveBar: { kind: "restart" } })}</Fix> },
        { label: "after restart", proposed: ph(<ServerBody saved={8400} serving={8400} />) },
      ],
    },
    {
      title: "Server - phone", phone: true, fixtures,
      why: "Same sections as a drill-down page; the Restart card stays at the bottom, not in a header.",
      current: <Issue n={4} tip="Gateway + 20 fields in one list" block><div style={{ height: 760 }}><SettingsPage page="server" /></div></Issue>,
      proposed: <Fix n={4} tip="Grouped, Restart on the page" block><div style={{ height: 760 }}><NextPhone page="server" pages={{ server: <ServerBody /> }} /></div></Fix>,
    },
  ],
};
export default mock;
