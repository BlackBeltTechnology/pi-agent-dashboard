// DECISION: one access gate for the agent (file tools + shell commands) and a one-press YOLO mode per session.
//  - Composer: a YOLO button in the shipped settings row (portalled into the real `CommandInput`).
//  - Settings: one "What the agent can use" section on Folder access; today's file check moves in from Advanced.
//  - Session header: one chip in the shipped meta row. Quiet when protected; words + icon, never colour alone.
//  - Approval cards: the SHIPPED `SelectRenderer` unchanged; only the copy and options are new.
//  - Command result: the SHIPPED `BashToolRenderer`; the note is plain text the agent reads too.
// Mock-local markup: `SandboxChip` (portalled into the shipped header's meta row; ships inside SessionHeader).
// See change: sandbox-agent-bash.
import { SelectRenderer } from "@app/components/interactive-renderers/SelectRenderer.tsx";
import { CommandInput } from "@app/components/chat/CommandInput.tsx";
import { SessionHeader } from "@app/components/session/SessionHeader.tsx";
import { CONTROL, Row, Section } from "@app/components/settings/kit/index.ts";
import { Switch } from "@app/components/settings/kit/Switch.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { BashToolRenderer } from "@app/components/tool-renderers/BashToolRenderer.tsx";
import { createInitialState } from "@app/lib/chat/event-reducer.ts";
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import { mdiShieldAlertOutline, mdiShieldCheckOutline, mdiShieldOffOutline, mdiShieldOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const CWD = "/Users/robson/Project/shop-web";
const noop = () => {};

// ---- Session header chip -------------------------------------------------------------------------------

type State = "protected" | "unprotected" | "broken" | "yolo";
const STATES: Record<State, { label: string; icon: string; cls: string; tip: string }> = {
  protected: { label: "Shell protected", icon: mdiShieldCheckOutline, cls: "border-transparent text-[var(--text-secondary)]", tip: "Shell commands can only use this workspace and folders you allowed." },
  unprotected: { label: "Shell not protected", icon: mdiShieldOffOutline, cls: "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]", tip: "The sandbox is on, but it does not work on Windows. Commands can use any file you can." },
  yolo: { label: "YOLO: no limits", icon: mdiShieldOffOutline, cls: "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]", tip: "The agent is not asked about access. Its commands can read and change any file you can, including keys and passwords." },
  broken: { label: "Shell sandbox not working", icon: mdiShieldAlertOutline, cls: "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)]", tip: "bubblewrap is not installed. Commands are refused until it is." },
};

function SandboxChip({ state }: { state: State }) {
  const s = STATES[state];
  return (
    <button type="button" data-testid="sandbox-chip" title={s.tip} className={`focus-ring tap-target inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] font-semibold ${s.cls}`}>
      <Icon path={s.icon} size={0.5} aria-hidden className="shrink-0" />
      {s.label}
    </button>
  );
}

const session = locateSession("s-cart", "Fix flaky cart test", CWD, { startedAt: Date.now() - 42 * 60_000 });

/** The shipped header; `state` adds the proposed chip to its real meta row. */
function Header({ state, ring }: { state?: State; ring?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<Element | null>(null);
  useEffect(() => setSlot(host.current?.querySelector('[data-testid="session-header-meta"]') ?? null), []);
  const chip = state && (ring ? <Fix n={ring} tip="State in words, quiet when fine"><SandboxChip state={state} /></Fix> : <SandboxChip state={state} />);
  return (
    <div ref={host}>
      <SessionHeader session={session} state={createInitialState()} onBack={noop} />
      {slot && chip ? createPortal(chip, slot) : null}
    </div>
  );
}

// ---- Settings section ----------------------------------------------------------------------------------

function ShellSettings({ on, state, local = false }: { on: boolean; state?: State; local?: boolean }) {
  const pill = !on ? undefined
    : state === "broken" ? <SettingsStatusPill tone="error">Not working</SettingsStatusPill>
    : state === "unprotected" ? <SettingsStatusPill tone="warning">Not protected</SettingsStatusPill>
    : <SettingsStatusPill tone="success">Protected</SettingsStatusPill>;
  const note = !on ? "Scripts the agent runs can read and change any file you can."
    : state === "broken" ? "bubblewrap is not installed, so shell commands are refused. Install it with: sudo apt install bubblewrap socat ripgrep"
    : state === "unprotected" ? "Not available on Windows yet. Shell commands can use any file you can."
    : "Commands you type with !, custom tools, MCP servers and extensions are not covered.";
  const tone = !on ? "muted" : state === "broken" ? "error" : state === "unprotected" ? "warning" : "muted";
  return (
    <Section title="What the agent can use" testId="shell-commands" help="One gate for the agent. Both switches use the same allowed folders. YOLO in a session turns both off for that session.">
      <Row label="Check files outside the session folder" testId="path-gate" keyName="agentPathGate.enabled" def="On" help="When pi reads or writes outside the folder of its session, it asks first.">
        <Switch label="Check files outside the session folder" checked onChange={noop} />
      </Row>
      <Row label="Keep shell commands inside allowed folders" testId="bash-sandbox" keyName="agentBashSandbox.enabled" def="Off" status={pill} note={note} noteTone={tone}
        help="Commands can use the session's folder and the folders you allowed. The rest of your home folder is hidden from them.">
        <Switch label="Keep shell commands inside allowed folders" checked={on} onChange={noop} />
      </Row>
      {on && state !== "unprotected" && (
        <Row label="Let commands reach local servers" testId="bash-sandbox-local" keyName="agentBashSandbox.allowLocalServers" def="Off" indent
          note={local ? "Commands can also read your dashboard sessions." : undefined} noteTone="warning"
          help="Some tests start a server on this computer and connect to it. Turning this on also lets commands reach other local servers.">
          <Switch label="Let commands reach local servers" checked={local} onChange={noop} />
        </Row>
      )}
      {on && state !== "unprotected" && (
        <Row label="More folders commands can read" testId="bash-sandbox-extra" keyName="agentBashSandbox.extraReadFolders" def="None" indent stacked
          help="One folder per line, for tools installed in your home folder. Folders with keys or passwords are refused.">
          <textarea aria-label="More folders commands can read" rows={2} className={`${CONTROL} h-auto w-full py-1 font-mono`} defaultValue="~/.sdkman" />
        </Row>
      )}
    </Section>
  );
}

const Pad = ({ children }: { children: ReactNode }) => <div className="flex flex-col gap-3 bg-[var(--bg-secondary)] p-4 text-[var(--text-primary)]">{children}</div>;
/** Chat area with the app's theme context; the stored preference follows the site so mounting never flips it. */
function Chat({ children }: { children: ReactNode }) {
  useState(() => {
    try { localStorage.setItem("dashboard:theme", document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark"); } catch { /* sandboxed frame */ }
  });
  return <ThemeProvider><div className="flex flex-col gap-1 bg-[var(--bg-primary)] py-3 text-[var(--text-primary)]">{children}</div></ThemeProvider>;
}

// ---- Approval cards (shipped renderer, new copy) --------------------------------------------------------

const code = (s: string) => `\`\`\`sh\n${s}\n\`\`\``;
const CARDS = {
  blocked: {
    title: "A shell command was blocked from reading `~/Project/shared-api`",
    message: `${code("bash scripts/sync-types.sh")}\nThe command has already stopped with an error. Your answer applies to the next command. It does not run this one again.`,
    options: ["Allow once · For the next shell command only", "Always allow ~/Project/shared-api · Read and change; you can undo this in Settings", "Deny"],
  },
  access: {
    title: "Let this shell command read `~/Project/shared-api`?",
    message: `${code("bash scripts/sync-types.sh")}\nThe command is waiting and has not started.`,
    options: ["Allow once · Read only, this command", "Always allow ~/Project/shared-api · Read and change; you can undo this in Settings", "Deny"],
  },
  unsandboxed: {
    title: "Run this shell command without protection?",
    message: `${code("pnpm install")}\nThe agent's reason: *Packages contain .idea folders that the sandbox does not let commands create.*\n\n**It can read and change any file you can, including keys and passwords.**`,
    options: ["Run once without protection", "Deny"],
  },
} as const;

function Card({ kind, onDone }: { kind: keyof typeof CARDS; onDone?: (v: string) => void }) {
  const c = CARDS[kind];
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <div data-testid={`card-${kind}`}>
      <SelectRenderer requestId={`mock-${kind}`} method="select" status={picked ? "resolved" : "pending"} result={picked ? { value: picked } : undefined}
        params={{ title: c.title, message: c.message, options: [...c.options], allowOther: false }}
        onRespond={(r) => { const v = (r as { value: string }).value; setPicked(v); onDone?.(v); }} onCancel={noop} />
    </div>
  );
}

const RESULT = (after: string) => `Generating types...
cat: /Users/robson/Project/shared-api/openapi.json: Operation not permitted

[sandbox] Blocked: read /Users/robson/Project/shared-api
[sandbox] ${after}`;
const Result = ({ after }: { after: string }) => (
  <div className="mx-4 rounded-lg border border-[var(--border-secondary)] p-3">
    <BashToolRenderer toolName="bash" args={{ command: "bash scripts/sync-types.sh" }} status="error" result={after ? RESULT(after) : RESULT("Waiting for the operator.")} context={{} as never} />
  </div>
);
const ALLOWED = "The operator allowed this folder for the next command. Nothing was run again. Re-running may repeat steps that already finished.";

function BlockedFlow() {
  const [done, setDone] = useState(false);
  return <Chat><Card kind="blocked" onDone={() => setDone(true)} />{done && <div data-testid="blocked-result"><Result after={ALLOWED} /></div>}</Chat>;
}

// ---- Composer YOLO button --------------------------------------------------------------------------------

function YoloButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button type="button" data-testid="yolo-button" aria-pressed={on} onClick={onClick}
      title={on ? "YOLO is on: no access questions and no sandbox in this session. Press to turn it off." : "Turn off access questions and the sandbox for this session. Commands can then read and change any file you can, including keys and passwords."}
      className={`focus-ring tap-target inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${on ? "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]" : "border-[var(--border-secondary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"}`}>
      <Icon path={on ? mdiShieldOffOutline : mdiShieldOutline} size={0.5} aria-hidden className="shrink-0" />
      {on ? "YOLO on" : "YOLO"}
    </button>
  );
}

/** Shipped composer; the proposed button goes into its real settings row. */
function Composer({ yolo, onToggle, ring }: { yolo?: boolean; onToggle?: () => void; ring?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<Element | null>(null);
  // Left group, right after "+": never beside Send, where a mis-tap would remove the gate.
  useEffect(() => {
    const row = host.current?.querySelector('[data-testid="composer-settings-row"]');
    if (!row) return;
    const el = document.createElement("span");
    el.className = "inline-flex shrink-0";
    row.insertBefore(el, row.children[1] ?? null);
    setSlot(el);
    return () => el.remove();
  }, []);
  const btn = yolo === undefined ? null : <YoloButton on={yolo} onClick={onToggle ?? noop} />;
  return (
    <div ref={host}>
      <CommandInput commands={[]} onSend={noop} sessionStatus="idle" onAbort={noop} sessionId="s-cart" currentCwd={CWD} model="anthropic/claude-sonnet-4-5" />
      {slot && btn ? createPortal(ring ? <Fix n={ring} tip="One press, this session only">{btn}</Fix> : btn, slot) : null}
    </div>
  );
}

const Entry = ({ children }: { children: ReactNode }) => <div data-testid="yolo-entry" className="mx-4 my-2 text-center text-xs text-[var(--text-secondary)]">{children}</div>;

/** Whole session: a waiting card, then YOLO pressed. `start` renders the state after the press. */
function YoloFlow({ header = true, start = false }: { header?: boolean; start?: boolean }) {
  const [on, setOn] = useState(start);
  const c = CARDS.access;
  return (
    <Chat>
      {header && <Header key={`h-${on}`} state={on ? "yolo" : "protected"} />}
      <SelectRenderer key={`q-${on}`} requestId="mock-yolo" method="select" status={on ? "resolved" : "pending"} result={on ? { value: c.options[0] } : undefined}
        params={{ title: c.title, message: c.message, options: [...c.options], allowOther: false }} onRespond={noop} onCancel={noop} />
      {on && <Entry>YOLO turned on from Robson's iPhone. It answered the waiting question.</Entry>}
      <Composer yolo={on} onToggle={() => setOn(!on)} />
    </Chat>
  );
}

const fixtures = (): Fixtures => ({ http: { "GET /api/roles": () => ({ roles: {}, presets: [] }), "GET /api/access/prompts": () => ({ success: false }), "GET /api/plugins/blackhole/status": () => ({ installed: false }), "GET /api/session/:id/vault-bindings": () => ({ bindings: [] }) } });

const sessions = [session, locateSession("s-lint", "Biome ratchet cleanup", CWD)];

const mock: Mock = {
  title: "Agent access gate - YOLO button, settings, approvals",
  category: "Security",
  change: "sandbox-agent-bash",
  locate: {
    page: <DashboardPage sessions={sessions} part={<YoloFlow header={false} />} />,
    fixtures,
    script: [
      { say: "Open the session", target: sessionTarget("s-cart"), act: "click", expect: "yolo-button" },
      { say: "the YOLO button", target: "yolo-button", act: "spot" },
    ],
    phone: {
      page: <DashboardPage phone sessions={sessions} part={<YoloFlow header={false} />} />,
      fixtures,
      script: [
        { say: "Open the session", target: sessionTarget("s-cart"), act: "click", expect: "yolo-button" },
        { say: "the YOLO button", target: "yolo-button", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Composer - the YOLO button", width: 720, fixtures,
      why: "One press, no timer or folder choice, as in T3 Code. Off in every new session.",
      current: <Chat><Issue n="y1" tip="No quick way to stop questions" block><Composer /></Issue></Chat>,
      proposed: <Chat><Composer yolo={false} ring="y1" /><Composer yolo ring="y2" /></Chat>,
    },
    {
      title: "Session - press YOLO while a question waits", width: 720, fixtures,
      why: "The waiting command goes ahead, and the header, button and chat all say who turned it on.",
      proposed: <YoloFlow />,
      script: [
        { say: "Press YOLO", target: "yolo-button", act: "click", expect: "yolo-entry" },
        { say: "Visible in the session", target: "yolo-entry", act: "spot" },
      ],
    },
    {
      title: "Settings > Folder access - one section for the whole gate", width: 520,
      why: "The file check moves here from Advanced, next to shell commands. Both use the same folders.",
      steps: [
        { label: "off (default)", proposed: <Pad><Fix n="1a" tip="Says what off means" block><ShellSettings on={false} /></Fix></Pad> },
        { label: "on, protected", proposed: <Pad><Fix n="1b" tip="State and what is not covered" block><ShellSettings on state="protected" /></Fix></Pad> },
        { label: "local servers on", proposed: <Pad><Fix n="1c" tip="Names the cost beside the switch" block><ShellSettings on state="protected" local /></Fix></Pad> },
        { label: "Linux, package missing", proposed: <Pad><Fix n="1d" tip="Cause and exact remedy" block><ShellSettings on state="broken" /></Fix></Pad> },
        { label: "Windows", proposed: <Pad><Fix n="1e" tip="Never claims protection" block><ShellSettings on state="unprotected" /></Fix></Pad> },
      ],
    },
    {
      title: "Session header - state chip (only while the setting is on)", width: 900,
      why: "Quiet when protected, louder when not. Text and icon carry the state, not colour alone.",
      current: <div className="flex flex-col gap-3"><Issue n={2} tip="No sign of protection" block><Header /></Issue></div>,
      proposed: <div className="flex flex-col gap-3"><Header state="protected" ring="2" /><Header state="unprotected" ring="2b" /><Header state="broken" ring="2c" /></div>,
    },
    {
      title: "Chat - blocked folder: answer, then the result the agent gets", width: 720,
      why: "The command is never run again by itself, so the card and the result both say so.",
      proposed: <BlockedFlow />,
      script: [
        { say: "Allow the folder once", target: "[data-testid=card-blocked] .flex-col > button", act: "click", expect: "blocked-result" },
        { say: "Nothing was run again", target: "blocked-result", act: "spot" },
      ],
    },
    {
      title: "Chat - asked before the command starts", width: 520,
      why: "Folder access is limited to read. Running without protection is a separate, one-time choice.",
      steps: [
        { label: "needs a folder", proposed: <Chat><Fix n="6a" tip="Nothing has run yet" block><Card kind="access" /></Fix></Chat> },
        { label: "needs no sandbox", proposed: <Chat><Fix n="6b" tip="Full risk, never remembered" block><Card kind="unsandboxed" /></Fix></Chat> },
      ],
    },
    { title: "Phone - YOLO on", phone: true, fixtures, why: "Same button; remote devices that may change access settings can use it.", proposed: <YoloFlow start header={false} /> },
    { title: "Phone - run without protection", phone: true, why: "Same card; the risk line stays above the choices.", proposed: <Chat><Card kind="unsandboxed" /></Chat> },
  ],
};
export default mock;
