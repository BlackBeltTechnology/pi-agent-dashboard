// Live mock: `/btw` side thread placement (change add-btw-side-thread, design D7).
// Options: A = composer-dock lane only, B = editor-pane tab only, C = lane for status + pane tab for the thread.
// Real components: ComposerDock + buildQueueLane (today's dock), CommandInput (today's main composer, unchanged
// in every option), SplitWorkspace + EditorTabs (today's editor pane), DashboardPage (Locate).
// Mock-only: the side-thread lane reuses DockLane key "context" because `orderLanes` drops unknown keys;
// promote adds "btw" to DockLaneKey / DOCK_LANE_ORDER. Everything inside the thread is new (Proposed only)
// and drawn from shipped classes: user bubble = ChatView user bubble, composer card / Send / Stop =
// CommandInput.tsx, notices = tint token families.

import { ComposerDock } from "@app/components/chat/ComposerDock.tsx";
import { CommandInput } from "@app/components/chat/CommandInput.tsx";
import { buildQueueLane } from "@app/components/chat/QueueLane.tsx";
import type { DockLane, DockLaneKey } from "@app/components/chat/composer-dock-model.ts";
import { EditorTabs } from "@app/components/editor-pane/EditorTabs.tsx";
import { SplitWorkspace } from "@app/components/split/SplitWorkspace.tsx";
import type { OpenFile } from "@app/lib/layout/editor-pane-state.ts";
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import { mdiAlertCircleOutline, mdiChatQuestionOutline, mdiClose, mdiOpenInNew, mdiSendVariant, mdiStop, mdiSync } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Mock, Tap } from "mock-site/kit";
import { type ReactNode, useEffect, useState } from "react";

const noop = () => {};
const CWD = "/Users/robson/Project/pi-agent-dashboard";

// ---------------------------------------------------------------------------------------------
// Data (real product nouns)
// ---------------------------------------------------------------------------------------------

type Turn = { q: string; a: string; status?: "done" | "streaming" | "aborted" | "error" };

const T1: Turn = {
  q: "Why does the bridge hold steers until turn_end instead of passing them to pi right away?",
  a: "Because once a steer reaches pi's `steeringQueue` it cannot be taken back. Holding it in `steer-buffer.ts` keeps it cancellable until the awaited `turn_end` handler hands it over, just before `steeringQueue.drain()`.",
};
const T2: Turn = {
  q: "Would that break while the agent is in the middle of a tool call?",
  a: "No. The hand-off waits for `turn_end`, so a running tool call finishes first. The only edge is an abort mid-tool: the buffer is then",
  status: "streaming",
};
const T2_DONE: Turn = { ...T2, a: `${T2.a} flushed back to the composer as editable drafts.`, status: "done" };
const FOLLOWUP = [{ text: "When done, run `npm run quality:changed` and summarise the diff.", imageCount: 0 }];

type ThreadState = "empty" | "streaming" | "idle" | "stale" | "error" | "handoff";

const turnsFor = (s: ThreadState): Turn[] =>
  s === "empty" ? [] : s === "streaming" ? [T1, T2] : s === "error" ? [T1, { q: T2.q, a: "", status: "error" }] : [T1, T2_DONE];

// ---------------------------------------------------------------------------------------------
// Shared chrome (identical in both panes)
// ---------------------------------------------------------------------------------------------

function Md({ content, muted }: { content: string; muted?: boolean }) {
  return (
    <div className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${muted ? "text-[var(--text-secondary)]" : "text-[var(--text-primary)]"}`}>
      {content.split(/(`[^`]+`)/).map((part, i) =>
        part.startsWith("`") ? <code key={i} className="px-1 rounded bg-[var(--bg-tertiary)] text-[0.85em]">{part.slice(1, -1)}</code> : part)}
    </div>
  );
}

const USER_BUBBLE = "bg-blue-500/10 border border-blue-500/20 border-l-2 border-l-blue-400 rounded-xl shadow-md px-4 py-2";

/** Main session tail: the agent is streaming (identical in every pane). */
function MainTail() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <div className="flex justify-end"><div className={`${USER_BUBBLE} max-w-[80%]`}><Md content="Move the steer buffer into the bridge and make queued steers cancellable." /></div></div>
      <div className="max-w-[85%]"><Md muted content={"Adding a bridge-owned steer buffer in `bridge.ts`. Running the extension tests now."} /></div>
    </div>
  );
}

/** Real main composer, today's props: streaming session, Steer/Queue control untouched. */
function MainComposer() {
  return (
    <CommandInput commands={[]} onSend={noop} sessionStatus="streaming" onAbort={noop} sessionId="s-main"
      currentCwd={CWD} model="anthropic/claude-sonnet-4-5" />
  );
}

// ---------------------------------------------------------------------------------------------
// Proposed thread parts
// ---------------------------------------------------------------------------------------------

const BTN = "focus-ring inline-flex min-h-6 items-center gap-1 rounded px-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] max-md:min-h-11";
// Thread composer buttons are OUTLINED + labelled so they never read as the main composer's filled Send/Stop
// (Gestalt similarity, lawsofux.com/law-of-similarity). Same 44px target as CommandInput.
const THREAD_BTN = "focus-ring flex-none inline-flex items-center justify-center gap-1 min-h-[44px] rounded-lg border border-[var(--border-secondary)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";

function CopyMarker({ state }: { state: ThreadState }) {
  return (
    <div data-testid="btw-copy-marker" className="px-3 pb-2 text-[11px] text-[var(--text-tertiary)]">
      {state === "empty" ? "Your first question copies the conversation up to turn 14. The main agent never sees this thread." : "Copied from turn 14 · 12 min ago · not visible to the main agent"}
    </div>
  );
}

function StaleBanner() {
  return (
    <div role="status" data-testid="btw-stale" className="mx-3 mb-2 flex items-start gap-2 rounded-lg border border-[var(--tint-orange-border)] bg-[var(--tint-orange-bg)] px-2.5 py-1.5 text-xs text-[var(--tint-orange-fg)]">
      <Icon path={mdiSync} size={0.6} className="mt-0.5 flex-none" aria-hidden="true" />
      <span className="flex-1">Main session moved on: 3 turns, 4 files changed since the copy.</span>
      <button type="button" className={BTN}>Re-sync</button>
      <button type="button" className={BTN} aria-label="Dismiss"><Icon path={mdiClose} size={0.55} /></button>
    </div>
  );
}

function TurnView({ t }: { t: Turn }) {
  return (
    <>
      <div className="flex justify-end"><div className={`${USER_BUBBLE} max-w-[85%]`}><Md content={t.q} /></div></div>
      {t.status === "error" ? (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-[var(--tint-red-border)] bg-[var(--tint-red-bg)] px-2.5 py-1.5 text-xs text-[var(--tint-red-fg)]">
          <Icon path={mdiAlertCircleOutline} size={0.6} className="mt-0.5 flex-none" aria-hidden="true" />
          <span className="flex-1">No answer: the provider returned 529 (overloaded).</span>
          <button type="button" className={BTN}>Retry</button>
        </div>
      ) : (
        <div className="max-w-[95%]">
          <Md content={t.a} />
          {t.status === "streaming" ? <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-[var(--text-secondary)] align-middle" aria-hidden="true" /> : null}
        </div>
      )}
    </>
  );
}

function ThreadComposer({ streaming, onSend, onStop }: { streaming: boolean; onSend?: (t: string) => void; onStop?: () => void }) {
  const [text, setText] = useState("");
  return (
    <div className="p-3 pt-1">
      <div data-testid="btw-composer" className="@container flex items-end gap-2 bg-[var(--bg-tertiary)] border border-[var(--border-secondary)] rounded-xl px-2.5 pt-2 pb-1.5">
        <textarea aria-label="Ask in the side thread" data-testid="btw-input" rows={1} value={text}
          onChange={(e) => setText(e.target.value)} disabled={streaming}
          placeholder={streaming ? "Answering…" : "Ask in the side thread"}
          className="block flex-1 min-w-0 bg-transparent px-1.5 py-1 text-sm text-[var(--text-primary)] placeholder-gray-500 resize-none outline-none" />
        {streaming ? (
          <button type="button" data-testid="btw-stop" aria-label="Stop side-thread answer" title="Stops only the side thread" onClick={onStop} className={THREAD_BTN}>
            <Icon path={mdiStop} size={0.6} aria-hidden="true" />Stop answer
          </button>
        ) : (
          <button type="button" data-testid="btw-send" aria-label="Ask" onClick={() => { if (text.trim()) { onSend?.(text); setText(""); } }} className={THREAD_BTN}>
            <Icon path={mdiSendVariant} size={0.6} aria-hidden="true" />Ask
          </button>
        )}
      </div>
    </div>
  );
}

function HandoffPreview({ onSend, onCancel }: { onSend?: () => void; onCancel?: () => void }) {
  const [mode, setMode] = useState<"inject" | "summarize">("summarize");
  return (
    <section aria-label="Send side thread to the main session" data-testid="btw-handoff" className="mx-3 mb-2 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 text-sm">
      <h3 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">Send to main session</h3>
      <fieldset className="mb-2 flex gap-4 text-xs text-[var(--text-primary)]">
        <legend className="sr-only">What to send</legend>
        <label className="inline-flex items-center gap-1.5"><input type="radio" checked={mode === "summarize"} onChange={() => setMode("summarize")} /> Summary</label>
        <label className="inline-flex items-center gap-1.5"><input type="radio" checked={mode === "inject"} onChange={() => setMode("inject")} /> Whole thread (2 exchanges)</label>
      </fieldset>
      <div className="mb-2 max-h-28 overflow-y-auto rounded-lg bg-[var(--bg-tertiary)] p-2 text-xs text-[var(--text-secondary)] whitespace-pre-wrap">
        {mode === "summarize"
          ? "Side-thread summary: steers stay cancellable because the bridge holds them until turn_end. An abort mid-tool flushes the buffer back to the composer as drafts. Keep that behaviour when moving the buffer."
          : `User: ${T1.q}\nAssistant: ${T1.a}\n---\nUser: ${T2_DONE.q}\nAssistant: ${T2_DONE.a}`}
      </div>
      <p className="mb-3 text-xs text-[var(--text-tertiary)]">Queued: the agent is working, so it gets this after its current turn. The side thread is cleared after sending.</p>
      <div className="flex justify-end gap-2">
        <button type="button" data-testid="btw-handoff-cancel" onClick={onCancel} className={BTN}>Cancel</button>
        <button type="button" data-testid="btw-handoff-send" onClick={onSend} className="focus-ring inline-flex min-h-8 items-center rounded-lg bg-[var(--text-primary)] px-3 text-xs font-semibold text-[var(--bg-primary)] hover:opacity-90 max-md:min-h-11">Send to main</button>
      </div>
    </section>
  );
}

/** The whole thread surface (used as lane body, pane tab body, phone sheet). */
function ThreadPanel({ state, compact, onHandoff, turns: turnsProp, onSend, onStop, onHandoffSend, onHandoffCancel }: {
  state: ThreadState; compact?: boolean; turns?: Turn[]; onHandoff?: () => void;
  onSend?: (t: string) => void; onStop?: () => void; onHandoffSend?: () => void; onHandoffCancel?: () => void;
}) {
  const turns = turnsProp ?? turnsFor(state);
  const streaming = turns.some((t) => t.status === "streaming");
  return (
    <div data-testid="btw-thread" className="flex h-full min-h-0 flex-col bg-[var(--bg-primary)]">
      {!compact ? (
        <div className="flex items-center gap-2 px-3 pt-2 pb-1">
          <Icon path={mdiChatQuestionOutline} size={0.65} className="text-[var(--text-secondary)]" aria-hidden="true" />
          <h2 className="flex-1 text-sm font-semibold text-[var(--text-primary)]">Side thread</h2>
          {turns.length > 0 && !streaming ? <button type="button" data-testid="btw-handoff-open" onClick={onHandoff} className={BTN}>Send to main…</button> : null}
          {turns.length > 0 ? <button type="button" className={BTN}>Clear</button> : null}
        </div>
      ) : null}
      <CopyMarker state={state} />
      {state === "stale" ? <StaleBanner /> : null}
      {state === "handoff" ? <HandoffPreview onSend={onHandoffSend} onCancel={onHandoffCancel} /> : null}
      <div aria-live="polite" className={`flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 ${compact ? "max-h-56" : ""}`}>
        {turns.map((t, i) => <TurnView key={i} t={t} />)}
      </div>
      <ThreadComposer streaming={streaming} onSend={onSend} onStop={onStop} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Dock + lane
// ---------------------------------------------------------------------------------------------

type LaneMode = "body" | "open";
const openBtn = (onOpen?: () => void) => (
  <button type="button" data-testid="btw-lane-open" onClick={onOpen} className={BTN}><Icon path={mdiOpenInNew} size={0.55} aria-hidden="true" />Open</button>
);
function btwLane(mode: LaneMode, state: ThreadState, onOpen?: () => void, tapOpen?: boolean): DockLane {
  const streaming = state === "streaming";
  const title = <span data-testid="btw-lane-title">Side thread</span>;
  return {
    key: "context" as DockLaneKey, // mock-only, see header
    label: "Side thread",
    icon: <Icon path={mdiChatQuestionOutline} size={0.6} />,
    title: <Fix n={mode === "body" ? "A1" : "C1"} tip="New lane: side-thread status">{title}</Fix>,
    meta: streaming ? "2 exchanges · answering…" : "2 exchanges",
    summary: "2",
    summaryText: "Side thread, 2 exchanges",
    announce: streaming ? "Side thread answering" : undefined,
    testId: "composer-btw-container",
    expandable: mode === "body",
    actions: (
      <>
        {streaming ? <button type="button" className={BTN} aria-label="Stop side-thread answer"><Icon path={mdiStop} size={0.55} aria-hidden="true" />Stop answer</button> : null}
        {mode === "open" ? (tapOpen ? <Tap>{openBtn(onOpen)}</Tap> : openBtn(onOpen)) : null}
      </>
    ),
    renderBody: mode === "body" ? () => <Fix n="A2" tip="Thread + own composer in the lane" block><ThreadPanel state={state} compact /></Fix> : undefined,
  };
}

function Dock({ lane, initiallyOpen }: { lane?: DockLane; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState<DockLaneKey | null>(initiallyOpen && lane ? lane.key : null);
  const queue = buildQueueLane({ followUp: FOLLOWUP, onEdit: noop, onRemove: noop, onPromote: noop, onClearAll: noop });
  return <ComposerDock session={undefined} cwd={undefined} openLane={open} onOpenLaneChange={setOpen} lanes={lane ? [queue, lane] : [queue]} />;
}

function ChatColumn({ lane, laneOpen }: { lane?: DockLane; laneOpen?: boolean }) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-primary)]">
      <MainTail />
      <div className="px-3"><Dock lane={lane} initiallyOpen={laneOpen} /></div>
      <MainComposer />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Editor pane (real SplitWorkspace + EditorTabs)
// ---------------------------------------------------------------------------------------------

const FILE_TAB: OpenFile = { path: "packages/extension/src/steer-buffer.ts", viewer: "monaco", addedAt: 1 };
const BTW_TAB = { path: "btw:thread", viewer: "plugin", addedAt: 2 } as unknown as OpenFile;

function FileStandIn() {
  return (
    <pre className="m-0 flex-1 overflow-auto p-3 font-mono text-xs text-[var(--text-secondary)]">{`export class SteerBuffer {\n  private held: PendingSteer[] = [];\n  hold(s: PendingSteer) { this.held.push(s); }\n  drainAtTurnEnd(pi: PiApi) { /* ... */ }\n}`}</pre>
  );
}

function Pane({ withThread, state }: { withThread: boolean; state: ThreadState }) {
  const files = withThread ? [FILE_TAB, BTW_TAB] : [FILE_TAB];
  const [active, setActive] = useState(withThread ? 1 : 0);
  const tabs = (
    <EditorTabs openFiles={files} activeIndex={active} onActivate={setActive} onClose={noop} onReorder={noop}
      pluginLabel={(p) => (p === "btw:thread" ? <span>Side thread</span> : p)} />
  );
  return (
    <div className="flex h-full min-h-0 flex-col border-l border-[var(--border-secondary)] bg-[var(--bg-secondary)]">
      <div className="flex min-w-0 items-center border-b border-[var(--border-secondary)]">
        {withThread ? <Fix n="B1" tip="Side thread as a pane tab">{tabs}</Fix> : tabs}
      </div>
      {withThread && active === 1 ? <ThreadPanel state={state} /> : <FileStandIn />}
    </div>
  );
}

function Split({ chat, editor }: { chat: ReactNode; editor: ReactNode }) {
  return (
    <div className="flex h-[600px] flex-col">
      <SplitWorkspace mode="split" ratio={0.52} orientation="h" onRatioChange={noop} onModeChange={noop} chat={chat} editor={editor} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Scripted flow (option C pane): ask → answer → hand-off → queued
// ---------------------------------------------------------------------------------------------

function LiveFlow() {
  const [turns, setTurns] = useState<Turn[]>([T1]);
  const [handoff, setHandoff] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    const last = turns[turns.length - 1];
    if (last?.status !== "streaming") return;
    const id = setTimeout(() => setTurns((ts) => ts.map((t, i) => (i === ts.length - 1 ? T2_DONE : t))), 1200);
    return () => clearTimeout(id);
  }, [turns]);
  const state: ThreadState = handoff ? "handoff" : "idle";
  return (
    <div className="h-[520px]">
      {sent ? (
        <div data-testid="btw-sent" className="flex h-full flex-col items-center justify-center gap-2 bg-[var(--bg-primary)] text-sm text-[var(--text-secondary)]">
          <span>Summary queued for the main agent.</span>
          <span className="text-xs text-[var(--text-tertiary)]">Queue lane: 2 queued follow-ups · side thread cleared</span>
        </div>
      ) : (
        <ThreadPanel state={state} turns={turns} onHandoff={() => setHandoff(true)}
          onSend={(q) => setTurns((ts) => [...ts, { q, a: T2.a, status: "streaming" }])}
          onHandoffCancel={() => setHandoff(false)} onHandoffSend={() => setSent(true)} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Locate
// ---------------------------------------------------------------------------------------------

const SESSIONS = [
  locateSession("s-main", "Bridge steer buffer refactor", CWD, { status: "streaming" }),
  locateSession("s-docs", "Docs: composer dock", CWD),
];
const locatePart = (
  <ChatColumn lane={btwLane("open", "streaming")} />
);

// ---------------------------------------------------------------------------------------------

const mock: Mock = {
  title: "Side thread (/btw) - placement",
  category: "Chat",
  change: "add-btw-side-thread",
  locate: {
    page: <DashboardPage sessions={SESSIONS} part={locatePart} />,
    script: [
      { say: "Open the working session", target: sessionTarget("s-main"), act: "click", expect: "composer-btw-container" },
      { say: "the side-thread lane", target: "composer-btw-container", act: "spot" },
    ],
    phone: {
      page: <DashboardPage phone sessions={SESSIONS} part={locatePart} />,
      script: [
        { say: "Open the working session", target: sessionTarget("s-main"), act: "click" },
        { say: "the side-thread lane", target: "composer-btw-container", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "A - dock lane only", width: 820,
      why: "Thread lives in a new dock lane with its own composer; the main composer is unchanged.",
      current: <div className="h-[760px]"><ChatColumn /></div>,
      proposed: <div className="h-[760px]"><ChatColumn lane={btwLane("body", "streaming")} laneOpen /></div>,
    },
    {
      title: "B - editor-pane tab only", width: 1100,
      why: "Thread is a pane tab next to files; nothing in the chat column shows it while the pane is closed.",
      current: <Split chat={<ChatColumn />} editor={<Pane withThread={false} state="idle" />} />,
      proposed: <Split chat={<ChatColumn />} editor={<Pane withThread state="streaming" />} />,
    },
    {
      title: "C - lane for status, pane tab for the thread", width: 1100,
      why: "Lane always shows status + Stop; Open shows the thread in the pane (like Changes → Review).",
      current: <Split chat={<ChatColumn />} editor={<Pane withThread={false} state="idle" />} />,
      proposed: <Split chat={<ChatColumn lane={btwLane("open", "streaming")} />} editor={<Pane withThread state="streaming" />} />,
    },
    {
      title: "Thread states", width: 460,
      why: "Every state the thread surface must draw (design D4-D6).",
      steps: [
        { label: "first ask", proposed: <div className="h-[420px]"><ThreadPanel state="empty" /></div> },
        { label: "answering", proposed: <div className="h-[420px]"><ThreadPanel state="streaming" /></div> },
        { label: "idle", proposed: <div className="h-[420px]"><ThreadPanel state="idle" onHandoff={noop} /></div> },
        { label: "stale", proposed: <div className="h-[420px]"><ThreadPanel state="stale" /></div> },
        { label: "error", proposed: <div className="h-[420px]"><ThreadPanel state="error" /></div> },
        { label: "hand-off preview", proposed: <div className="h-[520px]"><ThreadPanel state="handoff" /></div> },
      ],
    },
    {
      title: "Phone - lane Open shows the thread", phone: true,
      why: "Phone: the lane row keeps status + Stop; Open shows the thread full height (pane = full mode).",
      steps: [
        { label: "chat + lane", proposed: <div className="h-[700px]"><ChatColumn lane={btwLane("open", "streaming", undefined, true)} /></div> },
        { label: "thread open", proposed: <div className="h-[700px]"><ThreadPanel state="streaming" /></div> },
      ],
    },
    {
      title: "Ask, answer, hand off - scripted", width: 520,
      why: "Real clicks: ask a follow-up, wait for the answer, send a summary to the main agent.",
      proposed: <LiveFlow />,
      script: [
        { say: "Type a follow-up", target: "btw-input", act: "type", text: "Would that break while the agent is in the middle of a tool call?" },
        { say: "Ask", target: "btw-send", act: "click" },
        { say: "Answer arrives", target: "btw-handoff-open", act: "wait" },
        { say: "Send to main…", target: "btw-handoff-open", act: "click" },
        { say: "Confirm the summary", target: "btw-handoff-send", act: "click" },
        { say: "Queued for the main agent", target: "btw-sent", act: "wait", expect: "btw-sent" },
      ],
    },
  ],
};
export default mock;
