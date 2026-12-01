// Live mock for adopt-flow-parent-mailbox (pi-flows 0.14). Accepted by the user.
//
// Asking is a state of the EXISTING step (agent, fork, code), not a node: the
// graph node turns purple with a ? icon; the agent card gets a purple border,
// a "question" badge and a Question block styled like the Program log block
// (QUESTION · remaining, clamped text, chevron for full text + context, footer
// with Ask session). The Agent cards line counts open questions. A run whose
// working steps all wait reads as "waiting" (panel header, FLOWS badge).
// Ask session emits flow:ask-session; pi-flows posts the question into the
// session. AUTO and the PromptBus flow-question card are gone.
//
// REAL components: FlowDashboard, FlowGraph (inside it), FlowActivityBadge,
// the agentCard shell. Mock-only overlays (production renders them in place):
// the purple node style, the Agent cards pill, the card badge/border and the
// Question block mounted into the real card.

import { FlowActivityBadge } from "@flows/client/FlowActivityBadge.tsx";
import { FlowDashboard } from "@flows/client/FlowDashboard.tsx";
import { setFlowCollapsed } from "@flows/client/flow-collapse-storage.ts";
import { reduceFlowEvent } from "@flows/flow-reducer.ts";
import type { FlowState } from "@flows/types.ts";
import { UiPrimitiveProvider, useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { mdiCallSplit, mdiCheck, mdiChevronDown, mdiChevronRight, mdiChevronUp, mdiCodeTags, mdiEyeOutline, mdiFileDocumentOutline, mdiHelpCircleOutline, mdiLoading, mdiSend, mdiSourceBranch, mdiStop } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, Issue, type Mock } from "mock-site/kit";
import mermaid from "mermaid";
import { type ReactNode, useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";

const noop = () => {};
const registry = createHostPrimitiveRegistry();
const slots = createSlotRegistry();

// ── Flow + state (real reducer) ─────────────────────────────────────

const STEPS = [
  { id: "plan", stepType: "agent", agent: "planner", blockedBy: [] },
  { id: "implement", stepType: "agent", agent: "implementer", blockedBy: ["plan"] },
  { id: "migrate", stepType: "code-decision", blockedBy: [], branches: { ok: "gate", conflict: "implement" } },
  { id: "gate", stepType: "fork", blockedBy: [], branches: { ship: "release", rework: "implement" } },
  { id: "release", stepType: "agent", agent: "releaser", blockedBy: [] },
];

type Ev = [string, Record<string, unknown>];

/** Agent/flow source file per step (pi-flows sends it as `config.sourcePath` on flow_agent_started). */
const SRC: Record<string, string> = {
  plan: ".pi/flows/agents/planner.md",
  implement: ".pi/flows/agents/implementer.md",
  migrate: ".pi/flows/ship-feature.yaml",
  gate: ".pi/flows/ship-feature.yaml",
  release: ".pi/flows/agents/releaser.md",
};

function fold(events: Ev[]): FlowState {
  let s: FlowState | null = null;
  let seq = 0;
  for (const [eventType, raw] of events) {
    const data = eventType === "flow_agent_started" && !raw.config ? { ...raw, config: { sourcePath: SRC[raw.stepId as string] } } : raw;
    s = reduceFlowEvent(s, { seq: ++seq, timestamp: seq, sessionId: "mock", eventType, data } as never);
  }
  return s as FlowState;
}

const START: Ev = ["flow_started", { flowName: "ship-feature", task: "Add /api/flows/history", steps: STEPS }];
const done = (agentName: string, stepId: string, extra: Record<string, unknown> = {}): Ev[] => [
  ["flow_agent_started", { agentName, stepId, ...extra }],
  ["flow_agent_complete", { agentName, stepId, ...extra, result: { success: true } }],
];

const IDLE = fold([START]);
const ASKING = fold([START, ...done("planner", "plan"), ["flow_agent_started", { agentName: "implementer", stepId: "implement" }]]);
const CODE_ASKING = fold([START, ...done("planner", "plan"), ...done("implementer", "implement"), ["flow_agent_started", { agentName: "migrate", stepId: "migrate", nodeKind: "code-decision", target: ".pi/flows/code/migrate.ts" }]]);
const FORK_ASKING = fold([START, ...done("planner", "plan"), ...done("implementer", "implement"), ...done("migrate", "migrate", { nodeKind: "code-decision", target: ".pi/flows/code/migrate.ts" }), ["flow_agent_started", { agentName: "gate", stepId: "gate", nodeKind: "fork" }]]);

// ── "Awaiting answer" node look (mock-only scoped style over the real graph) ──

const HELP_D = "M11,18H13V16H11V18M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2M12,20C7.59,20 4,16.41 4,12C4,7.59 7.59,4 12,4C16.41,4 20,7.59 20,12C20,16.41 16.41,20 12,20M12,6A4,4 0 0,0 8,10H10A2,2 0 0,1 12,8A2,2 0 0,1 14,10C14,12 11,11.75 11,15H13C13,12.75 16,12.5 16,10A4,4 0 0,0 12,6Z";

/** Purple border + fill + text and a ? icon on each asking node; kind stripe kept. */
function Asking({ scope, ids, children }: { scope: string; ids: string[]; children: ReactNode }) {
  const sel = (tail: string) => ids.map((id) => `[data-asking="${scope}"] g[data-node="${id}"] ${tail}`).join(",");
  const css = ids.length === 0 ? "" : `
${sel("> rect:not([width='4'])")}{fill:#2a0f3a;stroke:#a855f7}
${sel("> path")}{d:path("${HELP_D}");fill:#c084fc}
${sel("> text")}{fill:#c084fc}`;
  return (
    <div data-asking={scope}>
      {css ? <style>{css}</style> : null}
      {children}
    </div>
  );
}

// ── Shell pieces ─────────────────────────────────────────────────────

function Providers({ children }: { children: ReactNode }) {
  return (
    <UiPrimitiveProvider value={registry}>
      <PluginContextProvider registry={slots}>{children}</PluginContextProvider>
    </UiPrimitiveProvider>
  );
}

/** The real FlowDashboard plus the mock-only question overlays. Proposed panels
 *  hide the (dead since pi-flows 0.12) AUTO button with a scoped rule. */
function Panel({ sid, state, collapsed = false, noAuto = true, idle, ask = [], inCard, next, mixed }: {
  sid: string; state: FlowState; collapsed?: boolean; noAuto?: boolean;
  idle?: { rejectionReason?: string }; ask?: string[];
  /** Mounts `content` inside the REAL agent card of `step` (cards section opened). */
  inCard?: { step: string; content: ReactNode };
  /** Nearest timeout shown on the Agent cards question pill. */
  next?: string;
  /** Another step is still working while one waits (spinner stays). */
  mixed?: boolean;
}) {
  setFlowCollapsed(sid, ["dashboard"], collapsed);
  setFlowCollapsed(sid, ["summary"], collapsed);
  setFlowCollapsed(sid, ["cards"], !inCard);
  return (
    <Providers>
      <Asking scope={sid} ids={ask}>
        <div data-no-auto={noAuto ? "1" : undefined}>
          {noAuto ? <style>{`[data-no-auto="1"] button[aria-pressed]{display:none}`}</style> : null}
          <FlowDashboard
            flowState={state}
            sessionId={sid}
            onAbort={noop}
            onToggleAutonomous={noop}
            onDismiss={noop}
            idle={idle ? { onRun: noop, onClose: noop, ...idle } : undefined}
          />
          <AskMarks scope={sid} ids={ask} next={next} inCard={inCard} collapsed={collapsed} mixed={mixed} />
        </div>
      </Asking>
    </Providers>
  );
}

/** Mock-only: mounts `children` into the first element matching `selector`
 *  (appended, or after `after` inside it). Production renders these in place. */
function Into({ selector, after, children }: { selector: string; after?: string; children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    let el: HTMLElement | null = null;
    const find = () => {
      const target = document.querySelector<HTMLElement>(selector);
      if (!target) return false;
      el = document.createElement("span");
      el.style.display = "contents";
      const ref = after ? target.querySelector(after) : null;
      if (ref?.parentElement) ref.parentElement.insertBefore(el, ref.nextSibling);
      else target.appendChild(el);
      setHost(el);
      return true;
    };
    if (find()) return () => el?.remove();
    const t = setInterval(() => { if (find()) clearInterval(t); }, 100);
    return () => { clearInterval(t); el?.remove(); };
  }, [selector, after]);
  return host ? createPortal(children, host) : null;
}

/** Question signals inside the real panel:
 *  - header: waiting / mixed state; collapsed → question pill + Ask session;
 *  - Agent cards line: a purple "? N question" pill beside "done" / "running";
 *  - each asking card: purple border + a "? question" header badge (like "decision");
 *  - optional Question block inside one card (`inCard`). */
function AskMarks({ scope, ids, next, inCard, collapsed, mixed }: {
  scope: string; ids: string[]; next?: string; inCard?: { step: string; content: ReactNode };
  collapsed?: boolean; mixed?: boolean;
}) {
  if (ids.length === 0) return null;
  const root = `[data-asking="${scope}"]`;
  const head = `${root} [data-testid="flow-dashboard"] > div:first-child`;
  const n = ids.length;
  return (
    <>
      {/* Whole-flow state in the header. Waiting (every working step is parked on
          a question): the spinner becomes a static purple ?, "waiting for answer".
          Mixed (another step still works): spinner stays, "N waiting for answer". */}
      {mixed ? null : <style>{`${head} > svg.animate-spin{display:none}`}</style>}
      {mixed ? null : (
        <Into selector={head} after=":scope > span:first-child">
          <Icon path={mdiHelpCircleOutline} size={0.55} className="text-purple-400 shrink-0" aria-label="waiting for an answer" />
        </Into>
      )}
      <Into selector={`${head} > span.truncate`}>
        <span className="ml-1.5 text-purple-400 font-medium">· {mixed ? `${n} waiting for answer` : "waiting for answer"}</span>
      </Into>
      {collapsed ? (
        <Into selector={head} after=":scope > span.truncate">
          <span className="inline-flex items-center gap-0.5 rounded-full border border-purple-500/40 bg-purple-500/10 px-1.5 py-px text-[10px] font-medium text-purple-400 shrink-0">
            <Icon path={mdiHelpCircleOutline} size={0.42} /> {n} {n === 1 ? "question" : "questions"}{next ? ` · ${next}` : ""}
          </span>
          <AskButton size="line" />
        </Into>
      ) : null}
      <style>{ids.map((id) => `${root} div[data-step="${id}"] > *{border-color:rgb(168 85 247 / .7)!important;box-shadow:0 0 0 1px rgb(168 85 247 / .35)}`).join("\n")}</style>
      <Into selector={`${root} [data-testid="flow-agent-cards-toggle"] > span:last-child`}>
        <span className="inline-flex items-center gap-0.5 rounded-full border border-purple-500/40 bg-purple-500/10 px-1.5 py-px text-[10px] font-medium text-purple-400">
          <Icon path={mdiHelpCircleOutline} size={0.42} /> <span role="status" aria-live="polite">{ids.length} {ids.length === 1 ? "question" : "questions"}</span>{next ? ` · ${next}` : ""}
        </span>
      </Into>
      {ids.map((id) => (
        <Into key={id} selector={`${root} div[data-step="${id}"] > * > div:first-child`}>
          <span className="text-[9px] text-purple-400 bg-purple-500/10 px-1 rounded flex-shrink-0 inline-flex items-center gap-0.5"><Icon path={mdiHelpCircleOutline} size={0.4} /> question</span>
        </Into>
      ))}
      {inCard ? <Into selector={`${root} div[data-step="${inCard.step}"]`} after={`[data-testid="flow-card-body"]`}>{inCard.content}</Into> : null}
    </>
  );
}

type Row = ["user" | "assistant" | "tool", string];
function Chat({ rows }: { rows: Row[] }) {
  const cls = {
    user: "self-end max-w-[75%] rounded-xl bg-[var(--bg-tertiary)] px-3 py-2 text-[var(--text-primary)]",
    assistant: "max-w-[85%] rounded-xl border border-[var(--border-secondary)] px-3 py-2 text-[var(--text-secondary)]",
    tool: "max-w-[85%] rounded-lg border border-[var(--border-subtle)] px-2 py-1 font-mono text-[11px] text-[var(--text-tertiary)] whitespace-pre-wrap",
  };
  return <div className="flex flex-col gap-2 p-3 text-sm">{rows.map(([k, t]) => <div key={t} className={cls[k]}>{t}</div>)}</div>;
}

// ── Question block (inside the real agent card) ─────────────────────

interface Ctx { values: Array<[string, string]>; files: Array<[string, number, number]>; upstream: Array<[string, string]>; payload?: string }
const CTX: Ctx = {
  values: [["api_style", "unset"], ["target_env", "\"staging\""]],
  files: [["packages/server/src/routes/flows.ts", 84, 3], ["packages/server/src/routes/flows.test.ts", 41, 0]],
  upstream: [["plan", "Add a read-only GET /api/flows/history route backed by the run store."]],
  payload: "candidates: REST (matches /api/*), tRPC (needs new client dep)",
};

function ContextBlock({ ctx, open }: { ctx: Ctx; open?: boolean }) {
  return (
    <div className="mt-1 rounded border border-[var(--border-subtle)]">
      <div className="flex items-center gap-1 px-1 py-0.5 text-[10px] text-[var(--text-secondary)]">
        <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.45} />
        <span>Context</span>
        <span className="text-[var(--text-tertiary)]">{ctx.values.length} values · {ctx.files.length} files · {ctx.upstream.length} upstream</span>
      </div>
      {open ? (
        <div className="px-2 pb-1.5 flex flex-col gap-1 text-[10px] leading-[14px]">
          <div className="text-[var(--text-tertiary)]">Run context</div>
          {ctx.values.map(([k, v]) => <div key={k} className="font-mono"><span className="text-cyan-400">{k}</span> = <span className="text-[var(--text-primary)]">{v}</span></div>)}
          <div className="text-[var(--text-tertiary)] mt-0.5">Changed files</div>
          {ctx.files.map(([p, a, r]) => (
            <div key={p} className="font-mono flex gap-2 min-w-0">
              <span className="truncate text-[var(--text-secondary)]">{p}</span>
              <span className="text-green-400 shrink-0">+{a}</span><span className="text-red-400 shrink-0">-{r}</span>
            </div>
          ))}
          <div className="text-[var(--text-tertiary)] mt-0.5">Upstream</div>
          {ctx.upstream.map(([s, t]) => <div key={s}><span className="font-mono text-[var(--text-secondary)]">{s}</span>: {t}</div>)}
          {ctx.payload ? <><div className="text-[var(--text-tertiary)] mt-0.5">From the asker</div><div>{ctx.payload}</div></> : null}
        </div>
      ) : null}
    </div>
  );
}

const KIND_BADGE: Record<string, ReactNode> = {
  agent: null,
  fork: <span className="text-[9px] text-amber-400/70 bg-amber-400/10 px-1 rounded inline-flex items-center gap-0.5"><Icon path={mdiSourceBranch} size={0.4} /> fork</span>,
  code: <span className="text-[9px] text-cyan-400/80 bg-cyan-400/10 px-1 rounded inline-flex items-center gap-0.5"><Icon path={mdiCodeTags} size={0.4} /> code</span>,
  decision: <span className="text-[9px] text-cyan-400/80 bg-cyan-400/10 px-1 rounded inline-flex items-center gap-0.5"><Icon path={mdiCallSplit} size={0.4} /> decision</span>,
};

/** Question text as pi-flows sends it: `question` (free text, any length) and
 *  optional `options[]` (free strings). There is no short form. */
interface QText { question: string; options?: string[] }

const Q_SHORT: QText = { question: "REST or tRPC for /api/flows/history?", options: ["REST", "tRPC"] };
const Q_FORK: QText = { question: "Ship or rework?", options: ["ship", "rework"] };
const Q_CODE: QText = { question: "Migration 0042 drops column flow_runs.legacy_id. Apply?", options: ["apply", "skip"] };
const Q_ITEM: QText = { question: "Overwrite CHANGELOG.md?", options: ["Yes", "No"] };
const Q_LONG: QText = {
  question: "The new /api/flows/history route needs pagination. The existing /api/sessions route uses offset/limit, but the flow run store is append-only and can hold thousands of runs per project, so cursor pagination would avoid deep-offset scans. Which pagination model should the route use, and should the response include a total count?",
  options: [
    "Cursor pagination (opaque cursor on runId + startedAt), no total count",
    "Offset/limit like /api/sessions, with a total count",
    "Cursor pagination plus an approximate total count",
  ],
};

/** Inline options only when they are few and short; else a count. */
const optionsInline = (o?: string[]) => !!o && o.length >= 1 && o.length <= 4 && o.every((x) => x.length <= 16);

/** The Question block, styled like LogBlock ("Program log"): inset panel,
 *  uppercase header (QUESTION · remaining · chevron), body, footer with
 *  Ask session. Collapsed: 2-line clamp + options inline / "N options" /
 *  "free answer". Expanded: full text, numbered options, context, scrolls. */
function InCardQuestion({ q = Q_SHORT, left = "58m", expanded, sent, ctx }: {
  q?: QText; left?: string; expanded?: boolean; sent?: boolean; ctx?: Ctx;
}) {
  const inline = optionsInline(q.options);
  return (
    <div data-testid="flow-card-question" className="mt-2 border border-purple-500/50 rounded-lg bg-[var(--bg-tertiary)] overflow-hidden">
      <div className="flex items-center gap-1.5 px-2 py-1 border-b border-[var(--border-primary)] text-[9.5px] font-bold uppercase tracking-wider text-purple-400">
        <Icon path={mdiHelpCircleOutline} size={0.45} />
        <span>Question</span>
        <span className="font-normal normal-case tracking-normal text-[var(--text-tertiary)]">· {left}</span>
        <span className="flex-1" />
        <Icon path={expanded ? mdiChevronUp : mdiChevronDown} size={0.6} className="text-[var(--text-muted)]" />
      </div>
      <div className="px-2.5 py-1.5 text-[10px] leading-relaxed text-[var(--text-secondary)]">
        {expanded ? (
          <div className="max-h-32 overflow-auto flex flex-col gap-1">
            <div className="whitespace-pre-wrap break-words text-[var(--text-primary)]">{q.question}</div>
            {q.options ? <ol className="list-decimal pl-4">{q.options.map((o) => <li key={o} className="break-words">{o}</li>)}</ol> : null}
            {ctx ? <ContextBlock ctx={ctx} open /> : null}
          </div>
        ) : (
          <>
            <div className="line-clamp-2 break-words text-[var(--text-primary)]" title={q.question}>{q.question}</div>
            {q.options?.length
              ? <div className="font-mono truncate text-[var(--text-tertiary)]" title={q.options.join("\n")}>{inline ? q.options.join(" · ") : `${q.options.length} options`}</div>
              : <div className="text-[var(--text-tertiary)]">free answer</div>}
          </>
        )}
      </div>
      <div className="flex items-center gap-2 px-2 py-1 border-t border-[var(--border-primary)]">
        <span className="flex-1 min-w-0 truncate text-[10px] text-[var(--text-tertiary)]">{sent ? "sent" : "unread"}</span>
        <AskButton sent={sent} />
      </div>
    </div>
  );
}

/** "Ask session": the primary action of a waiting step. Filled purple; sits
 *  in the Question block's footer (and on the collapsed header / FLOWS badge). After a
 *  click it turns into a disabled "Sent" state so it can't be sent twice. */
function AskButton({ sent, size = "card" }: { sent?: boolean; size?: "card" | "line" }) {
  const pad = size === "card" ? "min-h-6 px-2 py-0.5 text-[11px]" : "px-1.5 py-0.5 text-[11px]";
  return sent ? (
    <span className={`${pad} rounded inline-flex items-center gap-1 border border-purple-500/40 text-purple-400 flex-shrink-0`} title="pi-flows posted this question into the session">
      <Icon path={mdiCheck} size={0.5} /> Sent
    </span>
  ) : (
    <button type="button" className={`${pad} rounded inline-flex items-center gap-1 bg-purple-600 hover:bg-purple-500 text-white font-medium shadow-sm flex-shrink-0`} title="Send this question to the session's model (follow-up prompt)">
      <Icon path={mdiSend} size={0.5} /> Ask session
    </button>
  );
}


/** A real agent-card shell as FlowAgentCard draws it: open question → purple
 *  border, "question" badge, Question block; closed questions → history with
 *  the spec close lines; action row (source, Details) unchanged. */
function QCard({ name, kind = "agent", status = "running", q, left, expanded, sent, ctx, history = [], label }: {
  name: string; kind?: keyof typeof KIND_BADGE; status?: string; q?: QText; left?: string;
  expanded?: boolean; sent?: boolean; ctx?: Ctx; history?: Array<[string, string]>; label?: string;
}) {
  const Shell = useUiPrimitive(UI_PRIMITIVE_KEYS.agentCard);
  // The question badge sits BEFORE the existing kind / loop badge (both kept).
  const badge = (
    <span className="inline-flex items-center gap-1 flex-shrink-0">
      {q ? <span className="text-[9px] text-purple-400 bg-purple-500/10 px-1 rounded inline-flex items-center gap-0.5"><Icon path={mdiHelpCircleOutline} size={0.4} /> question</span> : null}
      {KIND_BADGE[kind]}
    </span>
  );
  return (
    <div className="flex flex-col gap-1">
      {label ? <div className="text-[11px] text-[var(--text-tertiary)] pl-1">{label}</div> : null}
      <div className={q ? "rounded-lg [&>*]:!border-purple-500/70" : "rounded-lg"}>
        <Shell name={name} status={status} headerRight={badge}>
          <div className="flex flex-col">
            {q ? <InCardQuestion q={q} left={left} expanded={expanded} sent={sent} ctx={ctx} /> : null}
            {history.length > 0 ? (
              <div className="mt-2 flex flex-col gap-0.5 border-t border-[var(--border-subtle)] pt-1 text-[10px]">
                <span className="text-[var(--text-tertiary)]">Questions ({history.length})</span>
                {history.map(([text, line]) => (
                  <div key={text} className="flex gap-1 min-w-0 text-[var(--text-secondary)]">
                    <Icon path={mdiHelpCircleOutline} size={0.4} className="shrink-0 mt-0.5 text-[var(--text-tertiary)]" />
                    <span className="truncate flex-1" title={text}>{text}</span>
                    <span className="shrink-0 text-[var(--text-tertiary)]">{line}</span>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="mt-2 flex items-center justify-end gap-1.5">
              <span title="Open source in editor" className="h-6 w-6 rounded inline-flex items-center justify-center text-[var(--text-tertiary)]"><Icon path={mdiFileDocumentOutline} size={0.45} /></span>
              <span className="min-h-6 px-1.5 py-0.5 rounded text-[11px] inline-flex items-center gap-1 border border-[var(--border-subtle)] text-[var(--text-tertiary)]"><Icon path={mdiEyeOutline} size={0.55} /><span className="text-[10px]">Details</span></span>
            </div>
          </div>
        </Shell>
      </div>
    </div>
  );
}

// ── Ask session sequence (pi-flows 0.14) ─────────────────────────────

mermaid.initialize({
  startOnLoad: false, theme: "default", securityLevel: "strict",
  sequence: { mirrorActors: false, actorFontSize: 15, messageFontSize: 15, noteFontSize: 14, width: 110, actorMargin: 30, messageMargin: 34, wrap: true },
});

/** Renders a Mermaid sequence diagram (the repo's mermaid package). */
function Diagram({ src }: { src: string }) {
  const id = `d${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState("");
  useEffect(() => {
    mermaid.render(id, src).then((r) => setSvg(r.svg), (e) => setSvg(`<pre>${String(e)}</pre>`));
  }, [id, src]);
  return <div className="rounded-lg border border-[var(--border-subtle)] bg-white p-2 [&_svg]:max-w-full [&_svg]:h-auto" dangerouslySetInnerHTML={{ __html: svg }} />;
}

const HEAD = `sequenceDiagram
  actor U as User
  participant D as Dashboard panel
  participant S as Session model
  participant F as pi-flows run`;

const SEQ_ASK = `${HEAD}
  U->>D: Run
  D->>F: flow:run {notifyParent: true}
  F-->>D: flow:question q-7f2 (node purple, expiresAt)
  U->>D: click Ask session on the Question block
  D->>F: flow:ask-session {question_id: q-7f2}
  F->>S: flow:ask message (followUp, starts a turn when idle)
  F-->>D: flow:ask-session-result {posted: [q-7f2]} (button: Sent)
  opt model unsure
    S->>U: ask_user
    U-->>S: REST
  end
  S->>F: flow_control reply q-7f2 REST
  F-->>D: flow:answer {via: reply, answer: REST} (node normal)`;

/** Session view + its sequence diagram, side by side. */
function Option({ shell, seq }: { shell: ReactNode; seq: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 p-2 bg-[var(--bg-primary)]">
      <div>{shell}</div>
      <Diagram src={seq} />
    </div>
  );
}


// ── Whole-flow "waiting" state outside the panel (FLOWS subcard badge) ──

const MIXED = fold([START, ...done("planner", "plan"), ["flow_agent_started", { agentName: "implementer", stepId: "implement" }], ["flow_agent_started", { agentName: "migrate", stepId: "migrate", nodeKind: "code-decision", target: ".pi/flows/code/migrate.ts" }]]);

/** Proposed FlowActivityBadge (FLOWS subcard): same row, waiting variant.
 *  waiting = static purple ?, "waiting for answer"; mixed = spinner + "1 waiting". */
function WaitingBadge({ mixed, done: d, total }: { mixed?: boolean; done: number; total: number }) {
  return (
    <div className={`text-[11px] flex items-center gap-1 ${mixed ? "text-[var(--accent-blue-text)]" : "text-purple-400"}`}>
      <span className="inline-flex">{mixed ? <Icon path={mdiLoading} size={0.45} className="animate-spin" /> : <Icon path={mdiHelpCircleOutline} size={0.45} />}</span>
      <span className="truncate flex-1 min-w-0">
        ship-feature
        {mixed
          ? <span className="text-[var(--text-secondary)]"> · {d}/{total} agents</span>
          : <span className="font-medium" title="waiting for an answer"> · waiting</span>}
      </span>
      {mixed ? (
        <span title="1 step waiting for an answer" className="inline-flex items-center gap-0.5 rounded-full border border-purple-500/40 bg-purple-500/10 px-1 text-[10px] font-medium text-purple-400 flex-shrink-0"><Icon path={mdiHelpCircleOutline} size={0.4} />1</span>
      ) : (
        <span className="text-[10px] text-[var(--text-tertiary)] flex-shrink-0">58m</span>
      )}
      <AskButton size="line" />
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[12px] rounded border border-[var(--tint-red-border)] text-[var(--tint-red-fg)] bg-[var(--tint-red-bg)] flex-shrink-0"><Icon path={mdiStop} size={0.4} />Abort</span>
    </div>
  );
}

/** Minimal session-card frame around the FLOWS subcard (context only). */
function SessionCardFrame({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className={`${wide ? "w-[360px]" : "w-[300px]"} rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-2.5 flex flex-col gap-2`}>
      <div className="flex items-center gap-1.5 text-sm font-medium text-[var(--text-primary)]"><span className="h-2 w-2 rounded-full bg-[var(--text-tertiary)]" />flows-history-api<span className="ml-auto text-[10px] font-normal text-[var(--text-tertiary)]">idle</span></div>
      <div className="rounded border border-[var(--border-subtle)] p-1.5">
        <div className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] mb-1">Flows</div>
        {children}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="pl-6 text-[11px] text-[var(--text-tertiary)]">{label}</div>
      {children}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────

const mock: Mock = {
  title: "Flow panel - steps awaiting an answer, Ask session, no AUTO (pi-flows 0.14)",
  category: "Flows",
  change: "adopt-flow-parent-mailbox",
  frames: [
    {
      title: "1 - Agent step awaits an answer (ask_parent)",
      why: "No new node: the asking step turns purple with a ? icon; the Agent cards line counts it.",
      width: 980,
      current: <Issue n={1} tip="Parked looks running; AUTO is dead" block><Panel sid="m1c" state={ASKING} noAuto={false} /></Issue>,
      proposed: <Fix n={1} tip="Purple ? node + question pill" block><Panel sid="m1p" state={ASKING} ask={["implement"]} next="58m" /></Fix>,
    },
    {
      title: "2 - Fork awaits an answer",
      why: "Fork keeps its amber stripe; body and icon go purple while it waits.",
      width: 980,
      current: <Issue n={1} tip="Fork waits invisibly" block><Panel sid="m2c" state={FORK_ASKING} noAuto={false} /></Issue>,
      proposed: <Fix n={1} tip="Fork node purple ?" block><Panel sid="m2p" state={FORK_ASKING} ask={["gate"]} next="15m" /></Fix>,
    },
    {
      title: "3 - Code step awaits an answer (ctx.parent.ask)",
      why: "Code / code-decision steps ask too; same purple ? look, cyan stripe kept.",
      width: 980,
      current: <Issue n={1} tip="Code step waits invisibly" block><Panel sid="m3c" state={CODE_ASKING} noAuto={false} /></Issue>,
      proposed: <Fix n={1} tip="Code node purple ?" block><Panel sid="m3p" state={CODE_ASKING} ask={["migrate"]} next="59m" /></Fix>,
    },
    {
      title: "4 - Two steps awaiting at once (parallel / fan-out)",
      why: "Several questions open together: each asking node purple; the Agent cards line counts them.",
      width: 980,
      proposed: <Fix n={1} tip="Both askers purple, count 2" block><Panel sid="m4p" state={MIXED} ask={["implement", "migrate"]} next="58m" /></Fix>,
    },
    {
      title: "5 - Agent cards: every kind and state",
      why: "Open: Question block + Ask session. Closed: history with the close line from flow:answer.",
      width: 1100,
      proposed: (
        <Providers>
          <div className="grid grid-cols-4 gap-3 p-3 bg-[var(--bg-secondary)]">
            <Fix n={1} tip="Agent, open" block><QCard label="Agent, open" name="implement" q={Q_SHORT} /></Fix>
            <Fix n={2} tip="Fork, open, short timeout" block><QCard label="Fork, open" name="gate" kind="fork" q={Q_FORK} left="15m" /></Fix>
            <Fix n={3} tip="Code ask, open" block><QCard label="Code, open" name="migrate" kind="decision" q={Q_CODE} left="59m" /></Fix>
            <Fix n={4} tip="Item question on the item card" block><QCard label="Fan-out item, open" name="review[2]" q={Q_ITEM} left="41m" /></Fix>
            <Fix n={5} tip="answered / timed out" block><QCard label="Agent, closed" name="implement" status="complete" history={[["REST or tRPC for /api/flows/history?", "answered: REST"], ["Keep the legacy route alive?", "timed out"]]} /></Fix>
            <Fix n={6} tip="Fork default / decider" block><QCard label="Fork, closed" name="gate" kind="fork" status="complete" history={[["Ship or rework?", "timed out, took default: rework"], ["Which reviewers?", "sent to the fork decider"]]} /></Fix>
            <Fix n={7} tip="Cancelled with the run" block><QCard label="Code, run aborted" name="lint" kind="code" status="error" history={[["Run autofix on 14 files?", "cancelled"]]} /></Fix>
            <Fix n={8} tip="Multi-select answer" block><QCard label="Agent, multi-select" name="triage" status="complete" history={[["Which reviewers?", "answered: security, perf"]]} /></Fix>
          </div>
        </Providers>
      ),
    },
    {
      title: "6 - Question block expanded: full text, options, context",
      why: "Chevron: full question, numbered options, then flow:question.context as plain data.",
      width: 520,
      proposed: (
        <Providers>
          <div className="p-3 bg-[var(--bg-secondary)]">
            <Fix n={1} tip="Context shown as data" block><QCard name="implement" q={Q_SHORT} ctx={CTX} expanded /></Fix>
          </div>
        </Providers>
      ),
    },
    {
      title: "7 - Not-started panel: no AUTO, Run attaches",
      why: "AUTO is gone upstream. Run sends notifyParent, so the run can ask and parent: required flows start.",
      width: 980,
      current: <Issue n={1} tip="AUTO toggles nothing" block><Panel sid="m7c" state={IDLE} noAuto={false} idle={{}} /></Issue>,
      proposed: <Fix n={1} tip="No AUTO; Run attaches" block><Panel sid="m7p" state={IDLE} idle={{}} /></Fix>,
    },
    {
      title: "8 - Collapsed panel: waiting, question pill, Ask session",
      why: "A parked run must be visible and actionable without expanding the panel.",
      width: 980,
      current: <Issue n={1} tip="Spinner, no hint" block><Panel sid="m8c" state={ASKING} collapsed noAuto={false} /></Issue>,
      proposed: <Fix n={1} tip="Waiting + pill + Ask session" block><Panel sid="m8p" state={ASKING} collapsed ask={["implement"]} next="58m" /></Fix>,
    },
    {
      title: "9 - Phone",
      why: "375px: purple ? node, waiting header, question pill, no AUTO.",
      phone: true,
      current: <Panel sid="m9c" state={ASKING} noAuto={false} />,
      proposed: <Fix n={1} tip="Purple node + pill" block><Panel sid="m9p" state={ASKING} ask={["implement"]} next="58m" /></Fix>,
    },
    {
      title: "10 - Ask session in the agent card",
      why: "Ask session emits flow:ask-session; pi-flows posts the question; the model replies with flow_control.",
      width: 1280,
      proposed: (
        <Option
          seq={SEQ_ASK}
          shell={
            <div className="flex flex-col gap-2">
              <Fix n={1} tip="Ask session in the Question block" block>
                <Panel sid="m10" state={ASKING} ask={["implement"]} next="58m" inCard={{ step: "implement", content: <InCardQuestion /> }} />
              </Fix>
              <Chat rows={[["tool", "flow:ask - ship-feature asks (implement, agent) q-7f2\nREST or tRPC for /api/flows/history? [REST, tRPC]"], ["tool", "flow_control reply q-7f2 REST -> answered"], ["assistant", "Answered REST - matches the other /api/* routes."]]} />
            </div>
          }
        />
      ),
    },
    {
      title: "11 - Whole flow: waiting, not running",
      why: "Collapsed panel and the session card's FLOWS badge say the run is parked on a question, not spinning.",
      width: 1100,
      current: (
        <Providers>
          <div className="flex flex-col gap-3 p-3 bg-[var(--bg-primary)]">
            <Row label="Collapsed panel"><Issue n={1} tip="Spinner: looks busy" block><Panel sid="m11c" state={ASKING} collapsed /></Issue></Row>
            <Row label="Session card FLOWS badge"><Issue n={2} tip="Spinner: looks busy" block><SessionCardFrame><FlowActivityBadge flowName="ship-feature" agentsDone={1} agentsTotal={4} status="running" onAbort={noop} /></SessionCardFrame></Issue></Row>
          </div>
        </Providers>
      ),
      proposed: (
        <Providers>
          <div className="flex flex-col gap-3 p-3 bg-[var(--bg-primary)]">
            <Row label="Collapsed panel: every working step waits"><Fix n={1} tip="Static ? + waiting + count" block><Panel sid="m11p" state={ASKING} collapsed ask={["implement"]} next="58m" /></Fix></Row>
            <Row label="Collapsed panel: one waits, another still works"><Fix n={2} tip="Spinner stays + N waiting" block><Panel sid="m11m" state={MIXED} collapsed ask={["implement"]} next="58m" mixed /></Fix></Row>
            <Row label="Expanded panel header"><Fix n={3} tip="Status at top; count in cards line" block><Panel sid="m11e" state={ASKING} ask={["implement"]} next="58m" /></Fix></Row>
            <Row label="Session card FLOWS badge"><Fix n={4} tip="Waiting / mixed variants" block><div className="flex gap-3"><SessionCardFrame wide><WaitingBadge done={1} total={4} /></SessionCardFrame><SessionCardFrame wide><WaitingBadge mixed done={1} total={4} /></SessionCardFrame></div></Fix></Row>
          </div>
        </Providers>
      ),
    },
    {
      title: "12 - Long questions, and the Ask session button",
      why: "pi-flows sends the full question and options; no short form. Card clamps, chevron shows all.",
      width: 1100,
      proposed: (
        <Providers>
          <div className="grid grid-cols-4 gap-3 p-3 bg-[var(--bg-secondary)]">
            <Fix n={1} tip="Short: inline options" block><QCard label="Short question, short options" name="implement" q={Q_SHORT} /></Fix>
            <Fix n={2} tip="Long: 2-line clamp, N options" block><QCard label="Long question, long options" name="implement" q={Q_LONG} /></Fix>
            <Fix n={3} tip="Chevron: full text, scrolls" block><QCard label="Expanded (chevron)" name="implement" q={Q_LONG} expanded /></Fix>
            <Fix n={4} tip="After click: Sent, no resend" block><QCard label="After Ask session" name="implement" q={Q_LONG} sent /></Fix>
          </div>
        </Providers>
      ),
    },
  ],
};

export default mock;
