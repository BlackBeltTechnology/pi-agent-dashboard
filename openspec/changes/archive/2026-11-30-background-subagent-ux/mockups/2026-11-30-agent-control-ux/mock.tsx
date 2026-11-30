// Explore-mode mock: background subagents + AgentControl in the dashboard.
// Grounded in the subagents plugin (packages/subagents-plugin) and the producer's event contract
// (pi-dashboard-subagents 0.8.x, read-only: never edited). Real components: ComposerDockRow (@rt),
// ToolCallStep (@app, the generic card AgentControl falls into today), and the REAL plugin reducer +
// Agent finalizer for the bug repro. Everything "Proposed" is drawn with theme tokens only.
// Pending change: agent control ux + multi-run subagent liveness + one full-screen subagent page for every Open (chat card Open navigates to /session/:sid/subagent/:aid like the dock; drop the 70vh card dialog; rename popout names)

import { CustomEntryCard } from "@app/components/chat/CustomEntryCard";
import { ToolCallStep } from "@app/components/chat/ToolCallStep";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives";
import { UiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime";
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { ThemeProvider } from "@app/components/settings/ThemeProvider";
import { SubagentPopoutPage, sessionEventReducer, toolRowFinalizers } from "@blackbelt-technology/pi-dashboard-subagents-plugin";
import {
  mdiAlertCircleOutline,
  mdiBellOutline,
  mdiCheck,
  mdiHelpCircleOutline,
  mdiOpenInNew,
  mdiStopCircleOutline,
  mdiTrayArrowDown,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import { ComposerDockRow } from "@rt/ComposerDockRow";
import { Fix, Issue, type Mock, Tap } from "mock-site/kit";
import { type ReactNode, useEffect, useRef, useState } from "react";

// ---------------------------------------------------------------------------------------------
// Shared chrome (classes copied from ProcessesLaneBody.tsx / ComposerDock.tsx / SubagentDockGroup.tsx)
// ---------------------------------------------------------------------------------------------

const ACTION_BUTTON =
  "focus-ring inline-flex items-center gap-1 rounded px-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";
const STOP_BUTTON = `${ACTION_BUTTON} hover:bg-[var(--tint-red-bg)] hover:text-[var(--tint-red-fg)]`;
const HEADING = "px-1.5 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]";

const MIN = 60_000;
const NOW = Date.now();

function Dock({ children, count }: { children: ReactNode; count: string }) {
  return (
    <div className="rounded-t-xl border border-b-0 border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1.5">
      <div className="flex items-center gap-2 px-1.5 pb-1 text-xs font-semibold text-[var(--text-primary)]">
        Processes <span className="font-normal text-[var(--text-secondary)]">{count}</span>
      </div>
      <div className="grid gap-0.5" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>{children}</div>
    </div>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <div className={HEADING}>{children}</div>;
}

/** Dock Open: links to the full-screen `/session/:sid/subagent/:aid` page. Today it carries a new-window icon though it opens in the same tab; proposed drops it. */
const Open = ({ plain = false }: { plain?: boolean }) => (
  <span className={ACTION_BUTTON}>
    {!plain && <Icon path={mdiOpenInNew} size={0.6} aria-hidden="true" />}
    <span className={plain ? "" : "max-md:hidden"}>Open</span>
  </span>
);

const tray = <Icon path={mdiTrayArrowDown} size={0.6} />;


/** One-line live tail under a dock row (the open block's last characters). */
const Tail = ({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "orange" }) => (
  <div
    className={`truncate pb-1 pl-7 pr-2 text-[11px] ${tone === "orange" ? "text-[var(--tint-orange-fg)]" : "italic text-[var(--text-tertiary)]"}`}
  >
    {children}
  </div>
);

// ---------------------------------------------------------------------------------------------
// State diagrams (mermaid stateDiagram-v2)
// ---------------------------------------------------------------------------------------------

/** mermaid.initialize/render are global and not concurrency-safe: one render at a time, each capped at 8 s. */
let renderQueue: Promise<unknown> = Promise.resolve();
let diagramSeq = 0;
function serial<T>(job: () => Promise<T>): Promise<T> {
  const capped = () =>
    Promise.race([job(), new Promise<T>((_, reject) => setTimeout(() => reject(new Error("mermaid render timed out")), 8000))]);
  const next = renderQueue.then(capped, capped);
  renderQueue = next.catch(() => undefined);
  return next;
}

/** Theme colours of the element, as mermaid themeVariables. */
function themeVars(el: Element) {
  const cs = getComputedStyle(el);
  const tok = (n: string) => cs.getPropertyValue(n).trim();
  return {
    background: tok("--bg-primary"),
    primaryColor: tok("--bg-tertiary"),
    primaryBorderColor: tok("--border-strong"),
    primaryTextColor: tok("--text-primary"),
    lineColor: tok("--text-tertiary"),
    textColor: tok("--text-primary"),
    edgeLabelBackground: tok("--bg-secondary"),
    noteBkgColor: tok("--tint-orange-bg"),
    noteTextColor: tok("--tint-orange-fg"),
    noteBorderColor: tok("--tint-orange-border"),
    fontSize: "13px",
  };
}

/**
 * Plain mermaid render (the client's MermaidBlock needs host context the mock does not have).
 * Unique id per render (panes are separate React roots, so useId repeats); colours from the
 * pane's theme tokens, re-rendered when they change. Never silent: shows rendering / error text.
 */
function Diagram({ src }: { src: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState("");
  const [err, setErr] = useState("");
  const [sig, setSig] = useState("");
  useEffect(() => {
    const read = () => {
      if (!ref.current) return;
      const v = themeVars(ref.current);
      setSig(`${v.background}|${v.textColor}`);
    };
    read();
    const t = setInterval(read, 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || !sig) return;
    let live = true;
    const vars = themeVars(el);
    serial(async () => {
      const { default: mermaid } = await import("mermaid");
      mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", themeVariables: vars, state: { useMaxWidth: false } });
      return (await mermaid.render(`agent-ux-mmd-${++diagramSeq}`, src.trim())).svg;
    }).then(
      (out) => {
        if (live) {
          setSvg(out);
          setErr("");
        }
      },
      (e) => {
        if (live) setErr(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      live = false;
    };
  }, [src, sig]);
  return (
    <div ref={ref} className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-primary)] p-2">
      {err ? (
        <pre className="whitespace-pre-wrap text-xs text-[var(--accent-red-text)]">Diagram failed: {err}</pre>
      ) : svg ? (
        // biome-ignore lint/security/noDangerouslySetInnerHtml: mermaid strict-mode SVG of a constant in this file
        <div className="[&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <div className="py-6 text-center text-xs text-[var(--text-tertiary)]">rendering diagram…</div>
      )}
    </div>
  );
}

/** Dashboard row state today: one terminal per agent; orchestration events never arrive. */
const STATES_TODAY = `
stateDiagram-v2
  direction LR
  [*] --> created: subagent_created
  created --> running: subagent_started
  running --> running: entry / delta
  running --> completed: subagent_completed
  running --> failed: subagent_failed
  running --> untracked: snapshot omits it (bridge-ready only)
  untracked --> running: started (revive)
  completed --> completed: run 2 started + delta DROPPED, entries appended
`;

/** Proposed: one row per agent, one state per run; producer idle/question/steer/disposed forwarded. */
const STATES_PROPOSED = `
stateDiagram-v2
  direction LR
  [*] --> queued: created
  queued --> running: started (slot granted)
  running --> asking: question (ask_parent)
  asking --> running: answer
  running --> idle: completed + idle (keep-alive)
  running --> done: completed (no keep-alive)
  running --> failed: failed
  running --> stopped: stop
  idle --> running: steer, started run N+1
  idle --> queued: steer, no free slot
  idle --> done: disposed (ttl, cap, cancel)
  running --> untracked: periodic list omits it
  untracked --> running: started (revive)
  done --> [*]
  failed --> [*]
  stopped --> [*]
`;

/** Liveness of one live row (client side): heartbeat from frames, reconcile from the producer list. */
const LIVENESS = `
stateDiagram-v2
  direction LR
  [*] --> live: any frame
  live --> live: frame (resets 2m timer)
  live --> quiet: no frame for 2m
  quiet --> live: frame
  quiet --> reconciling: auto or Reconcile button
  reconciling --> live: list says running or queued
  reconciling --> idle: list says idle
  reconciling --> ended: list says completed, failed, stopped
  reconciling --> untracked: list omits it
  reconciling --> quiet: no answer (retry later)
`;

// ---------------------------------------------------------------------------------------------
// Frame 1: bug repro, run through the REAL plugin reducer + Agent finalizer
// ---------------------------------------------------------------------------------------------

type Ev = { eventType: string; data: Record<string, unknown>; note?: string };
const BG = { background: true, subagentType: "Explore", description: "map auth flow" };
const TRACE: Ev[] = [
  { eventType: "subagent_created", data: { id: "A", type: "Explore", description: "map auth flow", details: { ...BG, status: "queued" } } },
  { eventType: "subagent_started", data: { id: "A", details: { ...BG, status: "running" } } },
  { eventType: "subagent_delta", data: { agentId: "A", blockId: 0, offset: 0, kind: "text", text: "run 1 text" } },
  { eventType: "subagent_entry", data: { agentId: "A", index: 0, blockId: 0, entry: { kind: "text", text: "run 1", ts: 1 } } },
  { eventType: "subagent_completed", data: { id: "A", result: "run 1 done", details: { ...BG, status: "completed" } }, note: "producer parks idle" },
  { eventType: "subagent_started", data: { id: "A", details: { ...BG, status: "running" } }, note: "AgentControl steer" },
  { eventType: "subagent_delta", data: { agentId: "A", blockId: 1, offset: 0, kind: "text", text: "run 2 streaming" } },
  { eventType: "subagent_entry", data: { agentId: "A", index: 1, blockId: 1, entry: { kind: "text", text: "run 2", ts: 2 } } },
  { eventType: "subagent_completed", data: { id: "A", result: "run 2 done", details: { ...BG, status: "completed" } } },
];

type Row = { ev: Ev; status?: string; entries: number; live: string | null };
type St = { messages: unknown[]; pluginState: Map<string, unknown> };
const subA = (s: St) => (s.pluginState.get("subagents") as Map<string, Record<string, unknown>> | undefined)?.get("A");

/** Apply one frame exactly as the shell does: finalizer first (if it claims), else the slice. */
function step(s: St, e: { eventType: string; timestamp: number; data: Record<string, unknown> }): St {
  const fin = toolRowFinalizers[0];
  // biome-ignore lint/suspicious/noExplicitAny: mock harness over the plugin's structural state types
  const claimed = fin.onSessionEvent?.(s as any, e as any, undefined as any) as St | undefined;
  // biome-ignore lint/suspicious/noExplicitAny: same
  return claimed ?? (sessionEventReducer.reduce(s as any, e as any) as St);
}

/**
 * `fixed`: sketch of the proposed per-run rule. A real `subagent_started` after a terminal frame
 * reopens the row (status running, live block cleared) before the real reducer sees the frame.
 */
function applyFrame(s: St, ev: Ev, timestamp: number, fixed: boolean): St {
  if (fixed && ev.eventType === "subagent_started") {
    const a = subA(s);
    if (a && (a.status === "completed" || a.status === "failed" || a.status === "stopped")) {
      const map = new Map(s.pluginState.get("subagents") as Map<string, unknown>);
      map.set("A", { ...a, status: "running", healedBy: undefined, run: ((a.run as number) ?? 1) + 1 });
      s = { ...s, pluginState: new Map(s.pluginState).set("subagents", map) };
    }
  }
  return step(s, { eventType: ev.eventType, timestamp, data: ev.data });
}

function runTrace(fixed: boolean): Row[] {
  let s: St = { messages: [], pluginState: new Map() };
  let t = 1000;
  return TRACE.map((ev) => {
    s = applyFrame(s, ev, t++, fixed);
    const a = subA(s);
    const lb = a?.liveBlock as { text?: string } | undefined;
    return { ev, status: a?.status as string | undefined, entries: (a?.entries as unknown[] | undefined)?.length ?? 0, live: lb?.text ?? null };
  });
}

/**
 * State diagram GENERATED from the real reducer run: each forwarded frame becomes a transition
 * `previous row status --> new row status`, labelled with the frame (run 2 frames marked).
 * A delta whose live text the reducer dropped is labelled `text dropped`.
 */
function traceDiagram(fixed: boolean): string {
  const rows = runTrace(fixed);
  const edges = new Map<string, string[]>();
  let prev = "[*]";
  rows.forEach((r, i) => {
    const to = r.status ?? "missing";
    const kind = r.ev.eventType.replace("subagent_", "");
    const dropped = kind === "delta" && r.live === null ? " (text dropped)" : "";
    const label = `${i >= 5 ? "run 2 " : ""}${kind}${dropped}`;
    const key = `${prev} --> ${to}`;
    edges.set(key, [...(edges.get(key) ?? []), label]);
    prev = to;
  });
  const lines = [...edges].map(([k, labels]) => `  ${k}: ${labels.join(", ")}`);
  return `stateDiagram-v2\n  direction LR\n${lines.join("\n")}`;
}

// ---------------------------------------------------------------------------------------------
// Frame 2: dock Processes lane (idea A)
// ---------------------------------------------------------------------------------------------

function DockToday() {
  return (
    <Dock count="3 background subagents">
      <Heading>Background subagents</Heading>
      <Issue n={1} block tip="bg-a1b2c3 (run 2) missing">
        <div className="px-2 py-1 text-[11px] italic text-[var(--text-faint)]">(no row: steered run 2 is invisible)</div>
      </Issue>
      <Issue n={2} block tip="Asking parent looks like running">
        <ComposerDockRow icon={tray} title="Audit" detail="review diff for secrets" meta="Audit · 7 steps" startedAt={NOW - 3 * MIN} actions={<><span className={STOP_BUTTON}>Stop</span><Open /></>} />
      </Issue>
      <ComposerDockRow icon={tray} title="Explore" detail="find flaky e2e" meta="#1 in queue" actions={<><span className={STOP_BUTTON}>Stop</span><Open /></>} />
      <Issue n={3} block tip="Ghost: ended 40m ago, never healed">
        <ComposerDockRow icon={tray} title="Explore" detail="index docs/ tree" meta="Explore · 2 steps" startedAt={NOW - 41 * MIN} actions={<><span className={STOP_BUTTON}>Stop</span><Open /></>} />
      </Issue>
      <Issue n={4} block tip="Idle agents vanish (AgentControl sees 1)">
        <div className="px-2 py-1 text-[11px] italic text-[var(--text-faint)]">(no row: idle DocScribe, steerable for 8 more min)</div>
      </Issue>
    </Dock>
  );
}

function DockProposed() {
  return (
    <Dock count="3 background subagents · 1 needs you">
      <Heading>Background subagents</Heading>
      <Fix n={1} block tip="Steered run 2 shows and streams">
        <AgentRow a={A_RUN} />
      </Fix>
      <Fix n={2} block tip="Asking: the question in place">
        <AgentRow a={A_ASK} />
      </Fix>
      <Fix n={4} block tip="Finished idle agent stays visible">
        <AgentRow a={A_DOC_DONE} />
      </Fix>
    </Dock>
  );
}

// ---------------------------------------------------------------------------------------------
// Shared row: ONE view for a background agent, used by the dock AND the AgentControl tool card.
// Built from the plugin's own subagent map (structured), joined by the bg- id / agentId that the
// AgentControl result carries; the producer's progress text itself is only a string.
// ---------------------------------------------------------------------------------------------

type AgentView = {
  id: string;
  type: string;
  task: string;
  state: "running" | "asking" | "done" | "failed" | "stopped";
  startedAt?: number;
  durationMs?: number;
  /** Latest printed line: live text tail, the question, or the result's first line. */
  latest?: string;
};

/** Button classes of the subagent card's CardControls (AgentToolRenderer.tsx), tokens for the blue. */
const CARD_BTN =
  "transition-colors px-1.5 py-0.5 rounded text-[11px] inline-flex items-center gap-1 border border-[var(--border-subtle)] text-[var(--text-tertiary)] hover:text-[var(--accent-blue)] hover:bg-[var(--bg-hover)]";

/** Elapsed like the card's ElapsedBadge (static in the mock). */
const fmt = (ms: number) => {
  const sec = Math.max(0, Math.round(ms / 1000));
  return sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, "0")}s`;
};

/** Status icon like the Processes lane: tray while running, ? when asking, tick when finished. */
function rowIcon(state: AgentView["state"]) {
  if (state === "asking") return <Icon path={mdiHelpCircleOutline} size={0.6} className="text-[var(--severity-warning-fg)]" />;
  if (state === "done") return <Icon path={mdiCheck} size={0.6} className="text-[var(--severity-success-fg)]" />;
  if (state === "stopped") return <Icon path={mdiStopCircleOutline} size={0.6} className="text-[var(--text-tertiary)]" />;
  if (state === "failed") return <Icon path={mdiAlertCircleOutline} size={0.6} className="text-[var(--severity-error-fg)]" />;
  return tray;
}

/**
 * One background agent as a Processes-lane row (ComposerDockRow + one latest line), used by the
 * dock AND the AgentControl result. Background agents never get the full Agent card (that is the
 * foreground Agent tool's). `oneLine` drops the latest line (long running lists).
 */
function AgentRow({ a, oneLine = false }: { a: AgentView; oneLine?: boolean }) {
  const meta = a.state === "asking" ? "asking" : a.state === "failed" ? "failed" : a.state === "stopped" ? "stopped" : a.state === "done" && a.durationMs ? fmt(a.durationMs) : undefined;
  return (
    <div className="min-w-0">
      <ComposerDockRow
        icon={rowIcon(a.state)}
        title={a.type}
        detail={a.task}
        meta={meta}
        startedAt={a.state === "running" ? a.startedAt : undefined}
        actions={
          <>
            {a.state === "running" && <span className={STOP_BUTTON}>Stop</span>}
            <Open plain />
          </>
        }
      />
      {a.latest && !oneLine && <Tail tone={a.state === "asking" ? "orange" : "muted"}>{a.latest}</Tail>}
    </div>
  );
}

const A_RUN: AgentView = { id: "bg-a1b2c3", type: "Explore", task: "map auth flow", state: "running", startedAt: NOW - 42_000, latest: "the session token is minted in packages/server/src/auth.ts and refreshed by" };
const A_ASK_RUNNING: AgentView = { id: "bg-9f01de", type: "Audit", task: "review diff for secrets", state: "running", startedAt: NOW - 3 * MIN, latest: "scanning tests/fixtures/*.json for key-shaped strings" };
const A_ASK: AgentView = { ...A_ASK_RUNNING, state: "asking", latest: "Include tests/fixtures in scope? They hold fake API keys." };
const A_DOC_RUNNING: AgentView = { id: "bg-77c0aa", type: "DocScribe", task: "write FAQ entries", state: "running", startedAt: NOW - 5 * MIN, latest: "adding the ports entry: 8000 server, 9999 pi bridge" };
const A_DOC_DONE: AgentView = { ...A_DOC_RUNNING, state: "done", durationMs: 302_000, latest: "Wrote 6 FAQ entries under docs/faq.md: install, reload, ports, worktrees." };

/** AgentControl in chat: one header line (like a tool row), then one Processes-lane row per agent. */
function ControlCard({ action, sub, children }: { action: string; sub: ReactNode; children: ReactNode }) {
  return (
    <div className="text-xs">
      <div className="flex items-center gap-1.5 px-1 pb-3 text-[var(--text-secondary)]">
        <span className="font-medium text-[var(--text-primary)]">AgentControl</span>
        <span>{action}</span>
        <span className="text-[var(--text-tertiary)]">{sub}</span>
      </div>
      <div className="grid gap-0.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1.5" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
        {children}
      </div>
    </div>
  );
}

const WAIT_TEXT = `[bg-77c0aa] DocScribe completed run 1 (5m 02s, 52k tok)
Wrote 6 FAQ entries under docs/faq.md: install, reload, ports, worktrees, …

[bg-9f01de] Audit running, asking q3 (1m)
Include tests/fixtures in scope? They hold fake API keys.

[bg-a1b2c3] Explore running run 2, 9 steps: …the session token is minted in
[bg-3e5d10] Explore queued #1

Background: 2 running · 1 queued · 1 idle (1 unread) · 1 asking.`;

// ---------------------------------------------------------------------------------------------
// Subagent detail page: the REAL SubagentPopoutPage over state folded by the real reducer
// ---------------------------------------------------------------------------------------------

const PAGE_TRACE: Ev[] = [
  { eventType: "subagent_created", data: { id: "A", type: "Explore", description: "map auth flow", details: { ...BG, status: "queued" } } },
  { eventType: "subagent_started", data: { id: "A", details: { ...BG, status: "running" } } },
  { eventType: "subagent_entry", data: { agentId: "A", index: 0, entry: { kind: "tool", toolName: "read", input: { path: "packages/server/src/auth.ts" }, output: "…", ts: 1 } } },
  { eventType: "subagent_entry", data: { agentId: "A", index: 1, entry: { kind: "tool", toolName: "grep", input: { pattern: "mintToken", path: "packages/" }, output: "3 matches", ts: 2 } } },
  { eventType: "subagent_entry", data: { agentId: "A", index: 2, entry: { kind: "text", text: "The auth flow has 3 entry points: login, pairing, refresh.", ts: 3 } } },
  { eventType: "subagent_completed", data: { id: "A", result: "The auth flow has 3 entry points: login, pairing, refresh.", details: { ...BG, status: "completed" } } },
  { eventType: "subagent_started", data: { id: "A", details: { ...BG, status: "running" } } },
  { eventType: "subagent_entry", data: { agentId: "A", index: 3, entry: { kind: "tool", toolName: "read", input: { path: "packages/server/src/session-token.ts" }, output: "…", ts: 4 } } },
  { eventType: "subagent_delta", data: { agentId: "A", blockId: 4, offset: 0, kind: "text", text: "The session token is minted in packages/server/src/auth.ts and refreshed by" } },
];

/** Parent-session state after run 1 finished and a steer started run 2 (still streaming). */
function pageSession(fixed: boolean) {
  let s: St = { messages: [], pluginState: new Map() };
  PAGE_TRACE.forEach((ev, i) => {
    s = applyFrame(s, ev, NOW - (PAGE_TRACE.length - i) * 5_000, fixed);
  });
  return { subagents: s.pluginState.get("subagents") as Map<string, never> };
}

/** The app's real UI primitives (markdown, durations…) the plugin page resolves through `useUiPrimitive`. */
const primitives = createHostPrimitiveRegistry();
const slots = createSlotRegistry();

/** The real full-screen page, sized like a viewport slice. */
function DetailPage({ fixed }: { fixed: boolean }) {
  return (
    <div className="h-[420px] overflow-hidden border border-[var(--border-secondary)] bg-[var(--bg-primary)]">
      <UiPrimitiveProvider value={primitives}>
        <PluginContextProvider registry={slots}>
          <ThemeProvider>
            <SubagentPopoutPage sessionId="s1" agentId="A" session={pageSession(fixed)} subscriptionResolved parentLabel="pi-agent-dashboard" onBack={() => {}} />
          </ThemeProvider>
        </PluginContextProvider>
      </UiPrimitiveProvider>
    </div>
  );
}

/** Kit block rings are `display: grid` (auto column): this keeps ringed content at the pane width. */
const Fit = ({ children }: { children: ReactNode }) => <div className="w-full min-w-0 overflow-hidden">{children}</div>;

// ---------------------------------------------------------------------------------------------
// Event cards: the producer's chat entries. `subagents:mail` push (pi.sendMessage, customType "subagents:mail",
// display: true). Sent when no wait is active, so it is NOT the AgentControl tool result.
// ---------------------------------------------------------------------------------------------

/** Body exactly as the producer's orchestration `render()` writes it (pi-dashboard-subagents 0.8.x). */
const MAIL_BODY = `Background subagent updates:

⏸ bg-9f01de is BLOCKED until you answer (asked 12s ago)
  q3: "Include tests/fixtures in scope? They hold fake API keys."
  → reply now: AgentControl({ action: "reply", id: "bg-9f01de", question_id: "q3", answer: "…" })

✓ bg-77c0aa done (run 1 · 14 turns · 52k tokens): Wrote 6 FAQ entries under docs/faq.md: install, reload, ports, worktrees, …
  → continue it: AgentControl({ action: "steer", id: "bg-77c0aa", message: "…", mode: "followUp" })

✗ bg-50aa21 failed (run 2 · 3 turns · 8k tokens): provider error: 529 overloaded`;

const A_FAIL: AgentView = { id: "bg-50aa21", type: "Explore", task: "trace flow resume", state: "failed", latest: "provider error: 529 overloaded" };

/** Proposed `custom-entry-renderer` claim for "subagents:mail": an event header, then one row per event. */
function MailCard() {
  return (
    <div className="text-xs">
      <div className="flex items-center gap-1.5 px-1 pb-3 text-[var(--text-secondary)]">
        <Icon path={mdiBellOutline} size={0.6} aria-hidden="true" />
        <span className="font-medium text-[var(--text-primary)]">Background subagent updates</span>
        <span className="text-[var(--text-tertiary)]">3 events</span>
      </div>
      <div className="grid gap-0.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1.5" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
        <Fix n={1} block tip="Question: ? and the question">
          <Fit>
            <AgentRow a={A_ASK} />
          </Fit>
        </Fix>
        <Fix n={2} block tip="Finished: tick and result line">
          <Fit>
            <AgentRow a={A_DOC_DONE} />
          </Fit>
        </Fix>
        <Fix n={3} block tip="Failed: red mark and the error">
          <Fit>
            <AgentRow a={A_FAIL} />
          </Fit>
        </Fix>
      </div>
    </div>
  );
}

/**
 * `subagents:run`: the producer's `pi.appendEntry` at every run end (orchestration `persistRun`).
 * The dashboard forwards it as a custom chat row; the generic card lists its raw fields.
 */
const RUN_ENTRIES = [
  { id: "bg-77c0aa", agentId: "a-77c0aa", run: 1, status: "completed", result: "Wrote 6 FAQ entries under docs/faq.md: install, reload, ports, worktrees." },
  { id: "bg-3e5d10", agentId: "a-3e5d10", run: 1, status: "stopped", result: "" },
  { id: "bg-50aa21", agentId: "a-50aa21", run: 2, status: "failed", result: "provider error: 529 overloaded" },
];
const A_STOPPED: AgentView = { id: "bg-3e5d10", type: "Explore", task: "list i18n gaps", state: "stopped" };

function RunEntriesToday() {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
      {RUN_ENTRIES.map((e, i) => (
        <CustomEntryCard key={e.id} customType="subagents:run" body={JSON.stringify(e, null, 2)} timestamp={NOW - (3 - i) * MIN} />
      ))}
    </div>
  );
}

/** Proposed `custom-entry-renderer` claim for "subagents:run": the entry is ONE row, no header. */
function RunEntriesProposed() {
  const one = (a: AgentView, n: number, tip: string) => (
    <Fix n={n} block tip={tip}>
      <Fit>
        <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1.5">
          <AgentRow a={a} />
        </div>
      </Fit>
    </Fix>
  );
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
      {one(A_DOC_DONE, 1, "Run done: tick and result")}
      {one(A_STOPPED, 2, "Stopped: stop mark")}
      {one(A_FAIL, 3, "Failed: red mark and error")}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Many subagents: asking + just finished keep their line; running = one line each, cap 5
// ---------------------------------------------------------------------------------------------

const TASKS = [
  ["Explore", "map auth flow", "the session token is minted in packages/server/src/auth.ts"],
  ["Explore", "trace flow resume", "resume reads flow-state.json before the bridge is ready"],
  ["Audit", "scan dependencies", "checking pnpm-lock.yaml for advisories"],
  ["Explore", "find WS reconnect path", "browser-gateway retries with a 2s backoff"],
  ["DocScribe", "document plugin seams", "listing every composer-dock claim"],
  ["Explore", "list i18n gaps", "hu catalog misses 4 subagent keys"],
  ["Audit", "review store policy", "retain pins created + started per open agent"],
  ["Explore", "map replay carry", "terminal frames of head-visible agents are carried"],
] as const;
/** 22 running agents (deterministic). */
const MANY: AgentView[] = Array.from({ length: 22 }, (_, i) => {
  const [type, task, latest] = TASKS[i % TASKS.length];
  return { id: `bg-${(0xa00 + i).toString(16)}`, type, task: i < TASKS.length ? task : `${task} (${Math.floor(i / TASKS.length) + 1})`, state: "running", startedAt: NOW - (20 + i * 37) * 1000, latest };
});
const CAP = 5;

/** Running agents as one-line rows, capped, with Show all. */
function RunningList({ agents, cap = CAP }: { agents: AgentView[]; cap?: number }) {
  const shown = agents.slice(0, cap);
  const rest = agents.length - shown.length;
  return (
    <div className="grid gap-0.5" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
      {shown.map((a) => (
        <AgentRow key={a.id} a={a} oneLine />
      ))}
      {rest > 0 && (
        <div className="flex items-center px-1.5 py-1 text-[11px] text-[var(--text-tertiary)]">
          {rest} more running
          <span className={`ml-auto ${CARD_BTN}`}>Show all</span>
        </div>
      )}
    </div>
  );
}

/** Header summary + the one bulk action. */
function ManyHeader({ stopAll }: { stopAll?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-1 pb-3 text-xs text-[var(--text-secondary)]">
      <span className="font-medium text-[var(--text-primary)]">AgentControl</span>
      <span>wait</span>
      <span className="text-[var(--text-tertiary)]">all agents · 41s</span>
      {/* Phone: the summary takes its own line under the title row. */}
      <span className="ml-2 text-[var(--text-tertiary)] max-md:order-last max-md:ml-0 max-md:w-full">
        <span className="text-[var(--severity-warning-fg)]">1 asking</span> · 1 done · 22 running
      </span>
      <span className="ml-auto whitespace-nowrap">{stopAll ?? <span className={CARD_BTN}>Stop all running</span>}</span>
    </div>
  );
}

function ManyWait() {
  return (
    <div className="text-xs">
      <ManyHeader />
      <div className="grid gap-0.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1.5" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
        <Fix n={1} block tip="Asking: always shown, with the question">
          <Fit>
            <AgentRow a={A_ASK} />
          </Fit>
        </Fix>
        <Fix n={2} block tip="Finished: tick and result line">
          <Fit>
            <AgentRow a={A_DOC_DONE} />
          </Fit>
        </Fix>
        <Fix n={3} block tip="Running: one line each, cap 5">
          <Fit>
            <RunningList agents={MANY} />
          </Fit>
        </Fix>
      </div>
    </div>
  );
}

/** Today's dock lane with many rows: 200 px scroll (LANE_BODY), asking agent below the fold. */
function ManyDockToday() {
  return (
    <Dock count="24 background subagents">
      <Heading>Background subagents</Heading>
      <Issue n={1} block tip="Asking agent hidden below the fold">
        <div className="grid max-h-[200px] gap-0.5 overflow-auto pr-2" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
          {MANY.slice(0, 12).map((a) => (
            <ComposerDockRow key={a.id} icon={tray} title={a.type} detail={a.task} meta={`${a.type} · 3 steps`} startedAt={a.startedAt} actions={<><span className={STOP_BUTTON}>Stop</span><Open /></>} />
          ))}
          <ComposerDockRow icon={tray} title="Audit" detail="review diff for secrets" meta="Audit · 7 steps" startedAt={NOW - 3 * MIN} actions={<><span className={STOP_BUTTON}>Stop</span><Open /></>} />
        </div>
      </Issue>
    </Dock>
  );
}

function ManyDockProposed() {
  return (
    <Dock count="1 needs you · 22 running · 1 done">
      <Fix n={1} block tip="Needs you pinned on top">
        <Fit>
          <AgentRow a={A_ASK} />
        </Fit>
      </Fix>
      <Heading>Running</Heading>
      <div className="grid max-h-[200px] gap-0.5 overflow-auto pr-2" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
        {MANY.slice(0, 8).map((a) => (
          <AgentRow key={a.id} a={{ ...a, latest: undefined }} />
        ))}
      </div>
    </Dock>
  );
}

const mock: Mock = {
  title: "Background subagents - AgentControl, dock, events, liveness",
  category: "Subagents",
  frames: [
    {
      title: "Subagent states - dashboard row",
      why: "Today one terminal ends the row forever and idle/steer/asking/disposed are never forwarded; proposed tracks each run.",
      width: 900,
      current: (
        <Issue n={1} block tip="Terminal is final; run 2 has no state">
          <Diagram src={STATES_TODAY} />
        </Issue>
      ),
      proposed: (
        <Fix n={1} block tip="Per-run states incl. idle + asking">
          <Diagram src={STATES_PROPOSED} />
        </Fix>
      ),
    },
    {
      title: "Liveness states - heartbeat and reconcile",
      why: "A live row that goes quiet asks the producer's list instead of spinning forever (ghost rows).",
      width: 900,
      current: (
        <Issue n={1} block tip="Reconcile only on bridge-ready">
          <Diagram src={`stateDiagram-v2\n  direction LR\n  [*] --> live: any frame\n  live --> live: frames, or silence forever\n  live --> untracked: snapshot at reconnect omits it\n  live --> ended: terminal frame`} />
        </Issue>
      ),
      proposed: (
        <Fix n={1} block tip="Quiet rows reconcile themselves">
          <Diagram src={LIVENESS} />
        </Fix>
      ),
    },
    {
      title: "Bug repro - steered run, states from the real reducer",
      why: "Diagram generated by feeding the real plugin reducer the producer 0.8 frames of a steered agent.",
      width: 760,
      current: (
        <Issue n={1} block tip="Run 2 frames loop on completed">
          <Diagram src={traceDiagram(false)} />
        </Issue>
      ),
      proposed: (
        <Fix n={1} block tip="Run 2 started reopens to running">
          <Diagram src={traceDiagram(true)} />
        </Fix>
      ),
    },
    {
      title: "Composer dock - Processes lane",
      why: "One row per agent with its latest line; ? asking, tick finished; Open goes to the full-screen page.",
      width: 760,
      current: <DockToday />,
      proposed: <DockProposed />,
    },
    {
      title: "Composer dock - phone",
      phone: true,
      current: <DockToday />,
      proposed: <DockProposed />,
    },
    {
      title: "AgentControl card - wait",
      why: "wait on 2 agents. Today: only text. Proposed: a row for each listed agent only; ? asking, tick finished.",
      width: 760,
      current: (
        <Issue n={1} block tip="Only text, no agents">
          <ToolCallStep
            toolName="AgentControl"
            toolCallId="tc-mock-1"
            args={{ action: "wait", ids: ["bg-9f01de", "bg-77c0aa"], until: "any", timeout_s: 300 }}
            status="complete"
            result={WAIT_TEXT}
            context={{ cwd: "/repo" }}
            duration={41_000}
          />
        </Issue>
      ),
      proposed: (
        <ControlCard action="wait" sub="2 agents · 41s">
          <Fix n={1} block tip="Asking: question in the result">
            <Fit>
              <AgentRow a={A_ASK} />
            </Fit>
          </Fix>
          <Fix n={2} block tip="Finished: result line">
            <Fit>
              <AgentRow a={A_DOC_DONE} />
            </Fit>
          </Fix>
        </ControlCard>
      ),
    },
    {
      title: "AgentControl card - wait, while blocking",
      why: "While wait blocks, it shows only the agents it waits for, each with its latest line.",
      width: 760,
      proposed: (
        <ControlCard action="wait" sub="3 agents · 0:18">
          <AgentRow a={A_RUN} />
          <AgentRow a={A_ASK_RUNNING} />
          <AgentRow a={A_DOC_RUNNING} />
        </ControlCard>
      ),
    },
    {
      title: "AgentControl card - list and steer",
      why: "Other actions render the same rows for the agents they touched.",
      width: 760,
      proposed: (
        <div className="grid gap-2">
          <ControlCard action="list" sub="3 agents">
            <AgentRow a={A_RUN} />
            <AgentRow a={A_ASK} />
            <AgentRow a={A_DOC_DONE} />
          </ControlCard>
          <ControlCard action="steer" sub="">
            <AgentRow a={{ ...A_DOC_RUNNING, startedAt: NOW - 3_000, latest: "reading docs/faq.md to add the reload entry" }} />
          </ControlCard>
        </div>
      ),
    },
    {
      title: "Event card - subagents:mail (updates push)",
      why: "Not the tool result: the producer pushes this message when no wait is active. Proposed: one row per event.",
      width: 760,
      current: (
        <Issue n={1} block tip="Generic custom card, raw text">
          <Fit>
            <CustomEntryCard customType="subagents:mail" body={MAIL_BODY} timestamp={NOW - 12_000} />
          </Fit>
        </Issue>
      ),
      proposed: <MailCard />,
    },
    {
      title: "Event card - subagents:run (one run ended)",
      why: "Appended at every run end. Today: raw fields per entry. Proposed: one row each; tick, stop mark or red mark.",
      width: 760,
      current: (
        <Issue n={1} block tip="Raw fields, one card per run">
          <Fit>
            <RunEntriesToday />
          </Fit>
        </Issue>
      ),
      proposed: <RunEntriesProposed />,
    },
    {
      title: "Subagent detail page",
      why: "The real full-screen page after a steer started run 2. Proposed: the chat card's Open goes here too.",
      width: 760,
      current: (
        <Issue n={1} block tip="Completed while run 2 runs; no live text">
          <Fit>
            <DetailPage fixed={false} />
          </Fit>
        </Issue>
      ),
      proposed: (
        <Fix n={1} block tip="Running again, live text streams">
          <Fit>
            <DetailPage fixed />
          </Fit>
        </Fix>
      ),
    },
    {
      title: "Many subagents - AgentControl wait",
      why: "wait with no ids covers all 24: asking and finished keep their line; running one line each, cap 5.",
      width: 760,
      proposed: <ManyWait />,
    },
    {
      title: "Many subagents - Stop all running",
      why: "The one bulk action; it confirms first because it stops many agents at once.",
      width: 760,
      steps: [
        { label: "header", proposed: <ManyHeader stopAll={<Tap><span className={CARD_BTN}>Stop all running</span></Tap>} /> },
        {
          label: "confirm",
          proposed: (
            <ManyHeader
              stopAll={
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-[var(--text-primary)]">Stop 22 running?</span>
                  <span className={`${CARD_BTN} text-[var(--severity-error-fg)]`}>Stop all</span>
                  <span className={CARD_BTN}>Cancel</span>
                </span>
              }
            />
          ),
        },
      ],
    },
    {
      title: "Many subagents - dock",
      why: "The lane scrolls at 200 px; the agent that needs you is pinned above the scroll, not lost in it.",
      width: 760,
      current: <ManyDockToday />,
      proposed: <ManyDockProposed />,
    },
  ],
};
export default mock;
