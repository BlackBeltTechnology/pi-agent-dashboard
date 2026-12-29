// Two tool-call display settings (keep the last group open, open the last output) and the regrouped View menu.
// REAL `ToolBurstGroup` / `ToolCallStep` rows, REAL `ChatViewMenu` (Current) and REAL `DisplayPrefsSection`.
// `Held` applies the proposed open rule by clicking the shipped headers once on mount: the rows are never redrawn.
// `NextMenu` is the proposed popover: the shipped shell classes, new headings and short labels, local state only.
import { ChatViewMenu } from "@app/components/chat/ChatViewMenu.tsx";
import { ToolBurstGroup } from "@app/components/chat/ToolBurstGroup.tsx";
import { DisplayPrefsSection } from "@app/components/settings/DisplayPrefsSection.tsx";
import { HelpTip, Row as SettingRow, Segmented, Switch } from "@app/components/settings/kit/index.ts";
import { MobileProvider } from "@app/hooks/useMobile.tsx";
import type { ChatMessage } from "@app/lib/chat/event-reducer.ts";
import type { ToolBurstGroup as Burst } from "@app/lib/chat/group-tool-bursts.ts";
import { DisplayPrefsProvider } from "@app/lib/state/DisplayPrefsContext.tsx";
import { DISPLAY_PRESETS, type DisplayPrefs } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import { mdiCheck, mdiCog } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const CWD = "/Users/dana/work/web-app";
const SID = "s-checkout";
const noop = () => {};
const PREFS: DisplayPrefs = { ...DISPLAY_PRESETS.standard, reasoning: true };
const GROUPS = [
  { id: "memory", label: "Memory telemetry", default: false },
  { id: "search", label: "Web search results", default: true },
  { id: "goals", label: "Goals", default: true },
  { id: "other", label: "Other extension entries", default: true },
];
const fixtures = (): Fixtures => ({ http: { "GET /api/custom-event-groups": () => ({ groups: GROUPS }) } });

function Prefs({ children }: { children: ReactNode }) {
  return <DisplayPrefsProvider value={{ global: PREFS, getSessionOverride: () => undefined }}>{children}</DisplayPrefsProvider>;
}

// ── Tool calls ───────────────────────────────────────────────────────────────
const T0 = Date.parse("2026-12-29T10:00:00Z");
type Status = "running" | "complete";
const call = (id: string, toolName: string, args: Record<string, unknown>, result: string, toolStatus: Status = "complete", duration = 900): ChatMessage =>
  ({ id, role: "toolResult", content: "", toolName, toolCallId: id, args, result: toolStatus === "running" ? undefined : result, toolStatus, timestamp: T0, startedAt: T0, duration: toolStatus === "running" ? undefined : duration }) as ChatMessage;

const TEST_OUT = " RUN  v3.2.4\n\n ✓ src/checkout/total.test.ts (12 tests) 84ms\n ✓ src/checkout/coupon.test.ts (7 tests) 41ms\n\n Test Files  2 passed (2)\n      Tests  19 passed (19)";
const first = (last: Status = "complete"): Burst => ({
  type: "burst", id: "b1", items: [
    call("c1", "read", { path: "src/checkout/total.ts" }, "export function total(items: Item[]) {\n  return items.reduce((s, i) => s + i.price * i.qty, 0);\n}"),
    call("c2", "bash", { command: "rg -n 'applyCoupon' src" }, "src/checkout/coupon.ts:8:export function applyCoupon("),
    call("c3", "bash", { command: "npx vitest run src/checkout" }, TEST_OUT, last, 3200),
  ],
});
const second: Burst = { type: "burst", id: "b2", items: [call("d1", "bash", { command: "npm run build" }, "", "running")] };

/** Shipped group, put in the state the proposed rule gives it (clicks the shipped headers once). */
function Held({ burst, group, last }: { burst: Burst; group?: boolean; last?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (step === 0) {
      if (group && !root.querySelector('[data-testid="tool-burst-body"]')) root.querySelector<HTMLButtonElement>('[data-testid="tool-burst-header"]')?.click();
      setStep(1);
    } else if (step === 1) {
      if (last) [...root.querySelectorAll<HTMLButtonElement>('[data-testid="tool-call-step"] button')].at(-1)?.click();
      setStep(2);
    }
  }, [step, group, last]);
  return <div ref={ref}><ToolBurstGroup burst={burst} toolContext={{ cwd: CWD, sessionId: SID }} /></div>;
}

const Say = ({ children }: { children: ReactNode }) => <div className="mx-4 text-sm text-[var(--text-primary)]">{children}</div>;
function Chat({ children }: { children: ReactNode }) {
  return <Prefs><div className="flex flex-col gap-3 bg-[var(--bg-primary)] py-4 text-[var(--text-primary)]">{children}</div></Prefs>;
}
const ASK = "I'll check how the coupon is applied, then run the checkout tests.";

// ── View menu ────────────────────────────────────────────────────────────────
type GroupMode = "auto" | "keep" | "folded";
interface MenuState { on: Record<string, boolean>; mode: GroupMode; notify: string; changed: string[] }
const START: MenuState = {
  on: { stats: true, context: true, turn: true, files: true, outside: false, reasoning: true, keepReasoning: false, tall: false, lastOutput: true, results: true, read: true, bash: true, edit: true, generic: true, motion: true, reserve: false, debug: false, memory: false, search: true, goals: true, other: true },
  mode: "keep", notify: "all", changed: ["mode", "lastOutput"],
};
const SHELL = "flex w-80 flex-col overflow-hidden rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] text-xs shadow-lg";

/** What the global settings are in this mock: the two new settings off, everything else as START. */
const GLOBAL: MenuState = { on: { ...START.on, lastOutput: false }, mode: "auto", notify: "all", changed: [] };
/** Same rule as the shipped menu: a control is "changed" only while it differs from global. */
const diff = (s: MenuState): MenuState => ({
  ...s,
  changed: [...Object.keys(s.on).filter((k) => s.on[k] !== GLOBAL.on[k]), ...(s.mode !== GLOBAL.mode ? ["mode"] : []), ...(s.notify !== GLOBAL.notify ? ["notify"] : [])],
});
function useMenu() {
  const [s, set] = useState(() => diff(START));
  return {
    s,
    flip: (id: string) => set(diff({ ...s, on: { ...s.on, [id]: !s.on[id] } })),
    mode: (m: string) => set(diff({ ...s, mode: m as GroupMode })),
    notify: (n: string) => set(diff({ ...s, notify: n })),
    reset: () => set(GLOBAL),
  };
}
type Menu = ReturnType<typeof useMenu>;

/** The only on/off control: equal cells, a fixed tick slot and a corner dot, so toggling never moves anything. */
function Toggle({ m, id, label, hint, off }: { m: Menu; id: string; label: string; hint?: string; off?: boolean }) {
  const on = m.s.on[id];
  return (
    <button type="button" aria-pressed={on} disabled={off} title={hint} aria-label={label === "Other" ? (id === "generic" ? "Other tools" : "Other entries") : undefined} data-testid={`next-${id}`} onClick={() => m.flip(id)}
      className={`focus-ring relative flex min-h-[28px] min-w-0 items-center gap-1 rounded-md px-1.5 text-left text-[12px] disabled:cursor-not-allowed disabled:opacity-50 max-sm:min-h-[44px] ${on ? "bg-[var(--bg-tertiary)] font-medium text-[var(--text-primary)]" : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"}`}>
      <span className="inline-flex w-3 shrink-0 text-[var(--accent-text)]">{on && <Icon path={mdiCheck} size={0.5} />}</span>
      <span className="truncate">{label}</span>
      {m.s.changed.includes(id) && <span title="Overrides global" className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-400" />}
    </button>
  );
}
/** The only one-of-many control (Tool groups, Notifications). */
function Picker({ label, value, options, changed, onPick }: { label: string; value: string; options: [value: string, label: string][]; changed: boolean; onPick: (v: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }} className="relative grid gap-0.5 rounded-md border border-[var(--border-secondary)] p-0.5">
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} data-testid={`next-pick-${v}`} onClick={() => onPick(v)}
          className={`focus-ring min-h-[24px] min-w-0 truncate rounded px-1 text-[12px] max-sm:min-h-[44px] ${value === v ? "bg-[var(--bg-tertiary)] font-medium text-[var(--text-primary)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>{text}</button>
      ))}
      {changed && <span title="Overrides global" className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-amber-400" />}
    </div>
  );
}
const GroupChoice = ({ m }: { m: Menu }) => (
  <Picker label="Tool groups" value={m.s.mode} changed={m.s.changed.includes("mode")} onPick={m.mode} options={[["auto", "Auto"], ["keep", "Keep last"], ["folded", "Folded"]]} />
);
const Notify = ({ m }: { m: Menu }) => (
  <Picker label="Notifications" value={m.s.notify} changed={m.s.changed.includes("notify")} onPick={m.notify} options={[["all", "All"], ["success", "Outcomes"], ["warnings", "Problems"], ["errors", "Failures"]]} />
);
function Footer({ m }: { m: Menu }) {
  const n = m.s.changed.length;
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-[var(--border-primary)] px-3 py-2">
      <span className="flex-1 text-[11px] text-[var(--text-tertiary)]">{n ? `${n} changed` : null}</span>
      <button type="button" disabled={!n} onClick={m.reset} className="rounded px-1 py-1 text-[var(--accent-text)] hover:underline disabled:opacity-50 max-sm:min-h-[44px]">Reset</button>
      <button type="button" disabled={!n} className="rounded bg-[var(--accent-solid)] px-2.5 py-1 font-medium text-white disabled:opacity-50 max-sm:min-h-[44px]">Set as global</button>
    </div>
  );
}

type Item = [id: string, label: string, hint?: string];
const MESSAGES: Item[] = [["stats", "Tokens", "Token stats bar"], ["context", "Context", "Context usage bar"], ["turn", "Turn info", "Turn metadata"], ["files", "Files", "Files changed per turn"], ["outside", "Outside", "Include files outside the workspace"]];
const REASONING: Item[] = [["reasoning", "Show"], ["keepReasoning", "Keep open", "Keep open until the turn ends"], ["tall", "Full height"]];
const OUTPUT: Item[] = [["results", "Results", "Show what a tool returned"], ["lastOutput", "Open last", "Open the last call's output"]];
const TYPES: Item[] = [["read", "Read"], ["bash", "Bash"], ["edit", "Edit", "Edit / Write"], ["generic", "Other", "Every other tool"]];
const EXT: Item[] = [["memory", "Memory", "Memory telemetry"], ["search", "Web", "Web search results"], ["goals", "Goals"], ["other", "Other", "Other extension entries"]];
const LAYOUT: Item[] = [["motion", "Motion", "Smooth motion"], ["reserve", "Status line", "Keep the status line's space when idle"], ["debug", "Debug", "Debug events"]];

function Cells({ m, items }: { m: Menu; items: Item[] }) {
  const off = (id: string) =>
    (id === "outside" && !m.s.on.files) || ((id === "keepReasoning" || id === "tall") && !m.s.on.reasoning) || (id === "lastOutput" && !m.s.on.results);
  return (
    <div className="grid grid-cols-3 gap-1">
      {items.map(([id, label, hint]) => <Toggle key={id} m={m} id={id} label={label} hint={hint} off={off(id)} />)}
    </div>
  );
}

/** What each short label means; one line per control, read from the heading's "?". */
const HELP: Record<string, [string, string][]> = {
  Messages: [["Tokens", "token counts and cost under each answer"], ["Context", "how full the context window is"], ["Turn info", "model, duration and time between turns"], ["Files", "table of files each turn changed"], ["Outside", "also list files outside the workspace"]],
  Reasoning: [["Show", "the model's thinking"], ["Keep open", "do not fold it until the turn ends"], ["Full height", "no inner scroll box"]],
  "Tool groups": [["Auto", "open while running, fold when done"], ["Keep last", "the newest group stays open until the next one starts or the turn ends"], ["Folded", "never open by itself"], ["Results", "show what a tool returned"], ["Open last", "in an open group, show the last finished call's output"]],
  "Tool types": [["Read, Bash, Edit", "show these calls in the chat"], ["Other", "every other tool, including MCP tools"]],
  Extensions: [["Memory, Web, Goals", "entries these extensions add to the chat"], ["Other", "entries from any other extension"]],
  Notifications: [["All", "every extension message"], ["Outcomes", "results and problems, no chatter"], ["Problems", "warnings and failures"], ["Failures", "failures only; these always show"]],
  Layout: [["Motion", "animate new rows"], ["Status line", "keep its space when idle"], ["Debug", "raw bridge events"]],
};
/** B1: heading with "?" above three even columns. The tip spans the menu's width; `up` opens it above (last sections). */
function Block({ title, up, children }: { title: string; up?: boolean; children: ReactNode }) {
  return (
    <section aria-label={title} data-testid={`next-section-${title.toLowerCase().replace(" ", "-")}`} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
      <div className={`relative flex items-center gap-0.5 pl-1.5 [&>span]:static [&_[role=tooltip]]:inset-x-0 [&_[role=tooltip]]:w-auto ${up ? "[&_[role=tooltip]]:bottom-full [&_[role=tooltip]]:top-auto [&_[role=tooltip]]:mb-1" : ""}`}>
        <h3 className="text-[11px] font-semibold text-[var(--text-secondary)]">{title}</h3>
        <HelpTip label={title}>
          {HELP[title].map(([name, text]) => <span key={name} className="block py-0.5"><b className="font-semibold">{name}</b>: {text}</span>)}
        </HelpTip>
      </div>
      {children}
    </section>
  );
}
function GridBody({ m, ring }: { m: Menu; ring?: boolean }) {
  const groups = <GroupChoice m={m} />;
  const notify = <Notify m={m} />;
  return (
    <div className="flex flex-col divide-y divide-[var(--border-subtle)]">
      <Block title="Messages"><Cells m={m} items={MESSAGES} /></Block>
      <Block title="Reasoning"><Cells m={m} items={REASONING} /></Block>
      <Block title="Tool groups">{ring ? <Fix n={2} tip="New: Keep last" block>{groups}</Fix> : groups}<Cells m={m} items={OUTPUT} /></Block>
      <Block title="Tool types"><Cells m={m} items={TYPES} /></Block>
      <Block title="Extensions" up><Cells m={m} items={EXT} /></Block>
      <Block title="Notifications" up>{ring ? <Fix n={3} tip="Picker instead of a dropdown" block>{notify}</Fix> : notify}</Block>
      <Block title="Layout" up><Cells m={m} items={LAYOUT} /></Block>
    </div>
  );
}

function NextMenu({ body: Body, ring, phone }: { body: typeof GridBody; ring?: boolean; phone?: boolean }) {
  const m = useMenu();
  return (
    <div role="dialog" aria-label="View options" data-testid="next-view-menu" className={phone ? `${SHELL} max-h-[75vh] w-full rounded-b-none` : SHELL}>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3"><Body m={m} ring={ring} /></div>
      <Footer m={m} />
    </div>
  );
}

/** Today's menu, opened once. */
function TodayMenu({ start = true, iconOnly }: { start?: boolean; iconOnly?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (start) ref.current?.querySelector("button")?.click();
  }, [start]);
  return <Prefs><div ref={ref}><ChatViewMenu sessionId={SID} send={noop} currentOverride={undefined} iconOnly={iconOnly} /></div></Prefs>;
}
const Trigger = () => (
  <span className="mb-1 inline-flex min-h-8 items-center gap-1.5 self-end rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2.5 text-xs font-semibold text-[var(--text-primary)]"><Icon path={mdiCog} size={0.67} />View<span className="ml-0.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-400" /></span>
);
const Stage = ({ children, h }: { children: ReactNode; h: number }) => <div style={{ height: h }} className="flex flex-col items-end bg-[var(--bg-primary)] p-3">{children}</div>;

// ── Settings > Chat ──────────────────────────────────────────────────────────
function ToolRows() {
  const [mode, setMode] = useState("keep");
  const [last, setLast] = useState(true);
  return (
    <Fix n={1} tip="One choice, no conflicting switches" block>
      <div className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5">
        <SettingRow label="Tool groups" help="Auto opens a group while it runs and folds it when it is done. Keep last holds the newest group open until the next one starts or the turn ends. Folded never opens a group by itself." keyName="keepLastToolGroupOpen">
          <Segmented label="Tool groups" value={mode} onChange={setMode} options={[{ value: "auto", label: "Auto" }, { value: "keep", label: "Keep last open" }, { value: "folded", label: "Folded" }]} />
        </SettingRow>
        <SettingRow label="Open the last call's output" help="In any open group, the newest finished call shows its output." keyName="openLastToolCall">
          <Switch label="Open the last call's output" checked={last} onChange={setLast} />
        </SettingRow>
      </div>
    </Fix>
  );
}
/** The shipped section; Proposed swaps ONE shipped row (`chat-groups-folded`) for the two new ones. */
function ChatSettings({ next }: { next?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const row = ref.current?.querySelector<HTMLElement>('[data-testid="chat-groups-folded"]');
    if (!next || !row) return;
    const el = document.createElement("div");
    row.style.display = "none";
    row.after(el);
    setSlot(el);
    return () => { el.remove(); row.style.display = ""; };
  }, [next]);
  return <Prefs><div ref={ref} className="bg-[var(--bg-secondary)] p-4 text-[var(--text-primary)]"><DisplayPrefsSection />{slot && createPortal(<ToolRows />, slot)}</div></Prefs>;
}

// ── Locate ───────────────────────────────────────────────────────────────────
const sessions = [
  locateSession(SID, "Coupon totals in checkout", CWD, { status: "streaming" }),
  locateSession("s-docs", "Update the API guide", "/Users/dana/work/docs"),
];
function Page({ phone }: { phone?: boolean }) {
  return (
    <Prefs>
      <DashboardPage phone={phone} sessions={sessions} viewMenu={({ iconOnly }) => <TodayMenu start={false} iconOnly={iconOnly} />}
        part={<div className="flex flex-col gap-3 py-4"><Say>{ASK}</Say><Held burst={first()} group last /></div>} />
    </Prefs>
  );
}
const walk = [
  { say: "Open the session", target: sessionTarget(SID), act: "click" as const, expect: "tool-burst-group" },
  { say: "Open the View menu", target: '[title="View options"]', act: "click" as const, expect: "chat-view-popover" },
  { say: "the View menu", target: "chat-view-popover", act: "spot" as const },
];

const mock: Mock = {
  title: "Tool calls - stay open, View menu groups",
  category: "Chat",
  change: "keep-last-tool-call-open",
  fixtures,
  locate: { page: <Page />, script: walk, phone: { page: <MobileProvider><Page phone /></MobileProvider>, script: walk } },
  frames: [
    { title: "Tool call - the moment it finishes", width: 560,
      why: "With both settings on, the finished call and its output stay readable.",
      current: <Chat><Say>{ASK}</Say><Issue n={1} tip="Folds as soon as the call is done" block><Held burst={first()} /></Issue></Chat>,
      proposed: <Chat><Say>{ASK}</Say><Fix n={1} tip="Group and last output stay open" block><Held burst={first()} group last /></Fix></Chat> },
    { title: "Two settings - how they combine", width: 420,
      why: "The output shows only while its group is open; the group setting decides how long that is.",
      steps: [
        { label: "both off = today (default)", proposed: <Chat><Held burst={first()} /></Chat> },
        { label: "Keep last group", proposed: <Chat><Held burst={first()} group /></Chat> },
        { label: "Open last output, group folded itself", proposed: <Chat><Held burst={first()} /></Chat> },
        { label: "Open last output, you open the group", proposed: <Chat><Held burst={first()} group last /></Chat> },
        { label: "both on", proposed: <Chat><Held burst={first()} group last /></Chat> },
      ] },
    { title: "Both on - through one turn", width: 420,
      why: "Only the newest group is held; it folds when the next one starts or the turn ends.",
      steps: [
        { label: "running", proposed: <Chat><Say>{ASK}</Say><Held burst={first("running")} /></Chat> },
        { label: "done, turn still running", proposed: <Chat><Say>{ASK}</Say><Held burst={first()} group last /></Chat> },
        { label: "next group starts", proposed: <Chat><Say>{ASK}</Say><Held burst={first()} /><Say>All 19 tests pass. Building now.</Say><Held burst={second} /></Chat> },
        { label: "turn ends", proposed: <Chat><Say>{ASK}</Say><Held burst={first()} /><Say>All 19 tests pass.</Say></Chat> },
      ] },
    { title: "View menu - even grid", width: 700,
      why: "Equal cells in three columns under each heading; toggling never moves a neighbour.",
      current: <Stage h={760}><Issue n={2} tip="Long labels, no order"><TodayMenu /></Issue></Stage>,
      proposed: <Stage h={760}><Trigger /><NextMenu body={GridBody} ring /></Stage> },
    { title: "View menu - help on a heading", width: 700,
      why: "Labels stay short; the ? beside each heading explains them.",
      proposed: <Stage h={760}><Trigger /><NextMenu body={GridBody} /></Stage>,
      script: [
        { say: "Open the help of Tool groups", target: '[aria-label="About Tool groups"]', act: "hover", expect: "settings-help-tip" },
        { say: "Pick Problems", target: "next-pick-warnings", act: "click", expect: (d: Document) => d.querySelector('[data-testid="next-pick-warnings"]')?.getAttribute("aria-checked") === "true" },
      ] },
    { title: "View menu - phone sheet", phone: true,
      why: "Same grid with 44 px cells in the shipped bottom sheet.",
      proposed: <div className="flex h-[720px] flex-col justify-end bg-[var(--bg-primary)]"><Fix n={4} tip="44 px cells" block><NextMenu body={GridBody} phone /></Fix></div> },
    { title: "Settings - Chat, Tool calls", width: 680,
      why: "Keep last and Folded contradict each other, so they are one choice.",
      current: <ChatSettings />, proposed: <ChatSettings next /> },
  ],
};
export default mock;
