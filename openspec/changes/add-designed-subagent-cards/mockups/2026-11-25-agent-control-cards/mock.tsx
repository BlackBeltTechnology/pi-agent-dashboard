// AgentControl tool rows in ChatView: designed renderer (explore mock, no change yet).
//
// Today: the `AgentControl` tool (pi-dashboard-subagents: wait / list / steer / reply / cancel /
// messages over background subagents) has NO tool-renderer claim. ChatView falls back to the core
// GenericToolRenderer: the row header reads just "AgentControl", the body is the raw args JSON plus
// the producer's plain-text result (progress lines, "(no news within 600s…)", "Background: …").
// The structured `details` the producer already sends are ignored.
//
// Data = the real add-agent-teams-ui session (2026-11-25): two background subagents
// (bg-12f7db general-purpose doubt review, bg-3817a3 nodejs-expert implementation), waited on,
// steered with a follow-up, listed. Detail shapes come from the producer source
// (extensions/agent-control.ts + background-tools.ts):
//   wait     { entries[{seq,id,kind:"outcome"|"question",outcome?,question_id?,text,run,cwd}],
//              agents[statusOf], misses, counts, timedOut?, interrupted?, nothingToWait?, clampedTimeoutS? }
//            progress frames: { progress: [ids], counts }
//   list     { agents[{id,agentId,subagent_type,description,status,cwd,run,asking?,ageMs,tokens,unread}], counts }
//   steer    { mode, results[{id, result: queued|started|not_started|not_alive|not_found|foreground}] }
//   reply    { results[{id, question_id, result: answered|not_pending|not_found|not_alive}] }
//   cancel   { results[{id, outcome: stopped|disposed|already_finished|not_found|ambiguous}], counts }
//   messages { id, agentId, status, total, from, next_from, entries[SubagentTimelineEntry] }
//   error    isError + { error } or missing-params text
//
// Proposed: a subagents-plugin `tool-renderer` claim for AgentControl. One card per call:
// action header (verb + scope), a counts strip, an agent roster (avatar, bg id, status pill,
// activity, turns, tokens, Open), outcomes as clamped markdown, questions as callouts, a footer
// for timeout / interrupt notes. Every value comes from the existing details; the only new
// producer field is `agents` on wait PROGRESS frames (ringed in the live frame).
//
// Status grammar (2026-11-30, hold lifted: add-agent-teams-ui archived 2026-11-26): pills follow its D12
// grammar (packages/agent-teams-plugin/src/client/status-map.ts + pill.tsx): one table per set maps a value to
// {glyph, label, pill}; the glyph is an aria-hidden shape, pairwise distinct inside a set; the capitalized label
// is the accessible name; SettingsStatusPill icon={null}; unknown values fall back to "?" + the raw value.
// The subagents plugin may not import agent-teams code, so the change ships its own tables (BG_STATUS, BG_RESULT).
//
// Real: ChatView, reduceEvent (real event shapes), ToolCallStep, GenericToolRenderer,
// AgentToolRenderer, ui:status-pill, ui:markdown-content.
import { SettingsStatusPill, type SettingsStatusTone, UiPrimitiveProvider, useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { ChatView } from "@app/components/chat/ChatView.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { GenericToolRenderer } from "@app/components/tool-renderers/GenericToolRenderer.tsx";
import type { ToolContext } from "@app/components/tool-renderers/types.ts";
import { createInitialState, reduceEvent, type SessionState } from "@app/lib/chat/event-reducer.ts";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { AgentToolRenderer } from "@subagents/client/AgentToolRenderer.tsx";
import { isAgentResultNotReceived } from "@subagents/client/resultPending.ts";
import { agentRowStatus, agentStop, agentStopLabel } from "@subagents/client/subagentStop.ts";
import { SubagentMailCard, SubagentRunCard } from "@subagents/client/SubagentEntryCards.tsx";
import {
  mdiAccountQuestionOutline,
  mdiAlertCircleOutline,
  mdiChevronDown,
  mdiChevronUp,
  mdiClockOutline,
  mdiCloseOctagonOutline,
  mdiFormatListBulleted,
  mdiMessageTextOutline,
  mdiOpenInNew,
  mdiReplyOutline,
  mdiSteering,
  mdiTimerSandEmpty,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useEffect, useMemo, useState } from "react";

type ToolRendererProps = Parameters<typeof AgentToolRenderer>[0];

// ================================================================ real data (add-agent-teams-ui session)
const SESSION_ID = "01a21297-1550-765f-a7fb-6175cbc47ced";
const CWD = "/Users/robson/Project/pi-agent-dashboard/.worktrees/os-add-agent-teams-ui";
const REVIEW = { id: "bg-12f7db", agentId: "265692db-98f3-486d-b4b8-ac175b8ea946", subagent_type: "general-purpose", description: "Doubt review + core name confirmation (tasks 3.1, 3.2)" };
const IMPL = { id: "bg-3817a3", agentId: "c6cbe8a9-4623-422b-8b2b-39429ace9be5", subagent_type: "nodejs-expert", description: "Implement server/shared tasks §2,4,5,6 + §12 tests" };

const REVIEW_RESULT = `Wrote \`openspec/changes/add-agent-teams-ui/review-gate-notes.md\`.

**3.2 — all 16 names PRESENT, none MISSING.** \`parseEnvelope\`/\`formatEnvelope\`, all four store events, \`teamDelete\`, \`setRouteVisibility\`, \`Team.owner\`/\`leadSessionId\`/\`closeReason\`, \`enqueueLeadNotice\`, \`rev\`/\`mailTotal\`, grammar exports, rate constants, closing-resume, line caps all verified file:line. Two are PRESENT-different (need UI-side handling, §4–§8 already assume it).

**3.1 — 3 blocking, 4 non-blocking:**
- **F1 (blocking):** Stop's \`not_busy\`/\`not_connected\`/\`team_closed\` mapping is UI-side — core returns \`unknown_recipient\`/\`member_gone\`/\`interrupt_unavailable\` and never checks status. Route must pre-check store status.
- **F2 (blocking):** Stop yields *two* waking notices (core's built-in \`ops.ts:707\` + wrapper's task-list item) vs tests demanding exactly one.
- **F3 (blocking):** Without the \`busy\` pre-check, an idle member with a live session can collect a false "stopped by user" notice.
- F4: shutdown repeat needs in-flight guard, not just status check. F5/N1–N3: idle-kind mails never emitted; header-truncation path is defensive.`;

const STEER_MSG = `Owner decisions, please implement (TDD, same constraints, no git add/commit):
(1) 12.39: raise the snapshot size gate to 384 KiB. Update the spec text, design.md Owner decisions A12 line, tasks.md 10.3 wording and the test-plan row, and turn your it.todo into a real passing test.
(2) Owner recording: fix in this change. Core must record ownerKeyOf({iss,sub}) as Team.owner from the host session's principalOwner object.`;

const counts = (running: number, queued: number, idle: number, finishedUnread: number) => ({ running, queued, idle, finishedUnread });

// ---- the producer's real text results (what GenericToolRenderer shows today)
const progress = (r: typeof IMPL, turn: number, act: string, tok: string, tail: string, run = 1) =>
  `${r.id}: running (${r.subagent_type} — ${r.description}) run ${run} turn ${turn} cwd ${CWD} ▸ ${act} ${tok} tokens “${tail}”`;
const TXT_WAIT_REVIEW = `${REVIEW.id}: idle (${REVIEW.subagent_type} — ${REVIEW.description}) run 1 turn 88 cwd ${CWD} 139.4k tokens\n${REVIEW_RESULT}\n\nBackground: 1 running, 0 queued, 1 idle, 0 finished-unread.`;
const TXT_WAIT_IMPL = `${progress(IMPL, 84, "running bash", "347.7k", "Now user-actions.ts and the core ops/telemetry tweaks.")}\n\n(no news within 600s; nothing was cancelled)\n\nBackground: 1 running, 0 queued, 1 idle, 0 finished-unread.`;
const TXT_STEER = `${IMPL.id}: started\n\n${progress(IMPL, 111, "writing", "398.7k", "…the user-shutdown notice is exactly `team shut down by the user`, per the spec.", 2)}`;
const TXT_LIST = `${IMPL.id}  running  nodejs-expert  run 2  12m  412.0k tokens  ${IMPL.description}\n${REVIEW.id}  idle  general-purpose  run 1  31m  139.4k tokens  ${REVIEW.description}\n\nBackground: 1 running, 0 queued, 1 idle, 0 finished-unread.`;

// ---- the producer's real structured details
const D_WAIT_REVIEW = {
  entries: [{ seq: 1, id: REVIEW.id, kind: "outcome", outcome: "done", text: REVIEW_RESULT, run: 1, cwd: CWD }],
  agents: [{ ...REVIEW, status: "idle", cwd: CWD, run: 1, turns: 88, tokens: "139.4k", durationMs: 1_164_000, result: REVIEW_RESULT }],
  misses: [], counts: counts(1, 0, 1, 0),
};
const D_WAIT_IMPL = {
  entries: [],
  agents: [{ ...IMPL, status: "running", cwd: CWD, run: 1, turns: 84, activity: "running bash", tokens: "347.7k" }],
  misses: [], counts: counts(1, 0, 1, 0), timedOut: true,
};
const D_STEER = { mode: "followUp", results: [{ id: IMPL.id, result: "started" }] };
const D_LIST = {
  agents: [
    { ...IMPL, status: "running", cwd: CWD, run: 2, ageMs: 720_000, tokens: "412.0k", unread: false },
    { ...REVIEW, status: "idle", cwd: CWD, run: 1, ageMs: 1_860_000, tokens: "139.4k", unread: true },
  ],
  counts: counts(1, 0, 1, 0),
};

// ---- transcript from real event shapes
let ts = Date.now() - 40 * 60_000;
const at = () => (ts += 1_000);
const user = (text: string): DashboardEvent[] => [
  { eventType: "message_start", timestamp: at(), data: { message: { role: "user", content: [{ type: "text", text }] } } },
  { eventType: "message_end", timestamp: at(), data: { message: { role: "user", content: [{ type: "text", text }] } } },
];
const said = (text: string): DashboardEvent[] => [
  { eventType: "message_start", timestamp: at(), data: { message: { role: "assistant", content: [] } } },
  { eventType: "message_update", timestamp: at(), data: { message: { role: "assistant", content: [{ type: "text", text }] } } },
  { eventType: "message_end", timestamp: at(), data: { message: { role: "assistant", content: [{ type: "text", text }] } } },
];
const tool = (id: string, name: string, args: unknown, result: string, details: unknown): DashboardEvent[] => [
  { eventType: "tool_execution_start", timestamp: at(), data: { toolCallId: id, toolName: name, args } },
  { eventType: "tool_execution_end", timestamp: (ts += 60_000), data: { toolCallId: id, result, isError: false, details } },
];
const bgStart = (r: typeof IMPL, n: number, prompt: string) =>
  tool(`tc-agent-${r.id}`, "Agent", { subagent_type: r.subagent_type, description: r.description, prompt, run_in_background: true },
    `Started background subagent ${r.id} (running). Background: ${n} running, 0 queued, 0 idle, 0 finished-unread. Coordinate with AgentControl: wait (questions + outcomes), reply, steer, status({ ids: ["${r.id}"] }), cancel.`,
    { background: true, id: r.id, status: "running", counts: counts(n, 0, 0, 0) });

function chatState(): SessionState {
  ts = Date.now() - 40 * 60_000;
  const ev: DashboardEvent[] = [
    { eventType: "agent_start", timestamp: at(), data: {} },
    ...user("ship-it add-agent-teams-ui: doubt-review the core names, then implement the server/shared half."),
    ...said("Starting the doubt review and the implementation as background subagents."),
    ...bgStart(REVIEW, 1, "Doubt review of review-gate tasks 3.1 + 3.2 against packages/agent-teams-plugin."),
    ...bgStart(IMPL, 2, "Implement tasks §2, §4, §5, §6 and the §12 tests. TDD, no git add/commit."),
    ...said("Waiting for the review first."),
    ...tool("tc-ac-1", "AgentControl", { action: "wait", ids: [REVIEW.id], until: "all", timeout_s: 600 }, TXT_WAIT_REVIEW, D_WAIT_REVIEW),
    ...said("Review is in: 3 blocking findings. Checking on the implementation."),
    ...tool("tc-ac-2", "AgentControl", { action: "wait", ids: [IMPL.id], until: "all", timeout_s: 600 }, TXT_WAIT_IMPL, D_WAIT_IMPL),
    ...said("Still running. Passing the owner decisions as a follow-up."),
    ...tool("tc-ac-3", "AgentControl", { action: "steer", id: IMPL.id, mode: "followUp", message: STEER_MSG }, TXT_STEER, D_STEER),
    ...tool("tc-ac-4", "AgentControl", { action: "list" }, TXT_LIST, D_LIST),
  ];
  return ev.reduce((acc, e) => reduceEvent(acc, e, { isLive: true }), createInitialState());
}

// ================================================================ proposed renderer
type Counts = { running: number; queued: number; idle: number; finishedUnread: number };
interface AgentRow {
  id: string; agentId?: string; status: string; subagent_type?: string; description?: string; cwd?: string;
  run?: number; turns?: number; asking?: string; activity?: string; queuePosition?: number; tokens?: string;
  durationMs?: number; result?: string; error?: string; stopReason?: string; stoppedBy?: string; ageMs?: number; unread?: boolean;
}
interface MailEntry { seq: number; id: string; kind: "outcome" | "question"; outcome?: "done" | "failed" | "stopped"; question_id?: string; text: string; run: number }
interface TimelineEntry { kind: string; text?: string; toolName?: string; input?: Record<string, unknown>; output?: string }
interface AcDetails {
  entries?: MailEntry[] | TimelineEntry[]; agents?: AgentRow[]; misses?: Array<{ id: string; status: string }>; counts?: Counts;
  timedOut?: boolean; interrupted?: boolean; nothingToWait?: boolean; clampedTimeoutS?: number;
  mode?: string; results?: Array<{ id: string; result?: string; outcome?: string; question_id?: string }>;
  progress?: string[]; healedBy?: string; id?: string; status?: string; total?: number; from?: number; next_from?: number; error?: string;
}

type PillState = "running" | "success" | "error" | "info" | "warn" | "muted";
interface StatusEntry { glyph: string; label: string; pill: PillState }
const TONE: Record<PillState, SettingsStatusTone> = { running: "info", success: "success", error: "error", info: "info", warn: "warning", muted: "neutral" };
const se = (glyph: string, label: string, pill: PillState): StatusEntry => ({ glyph, label, pill });

/** Background child status (+ derived asking / done / failed). Glyphs pairwise distinct. */
const BG_STATUS: Readonly<Record<string, StatusEntry>> = {
  running: se("●", "Running", "running"),
  queued: se("◌", "Queued", "info"),
  idle: se("○", "Idle", "muted"),
  done: se("✓", "Done", "success"),
  failed: se("✖", "Failed", "error"),
  asking: se("◆", "Asking", "warn"),
  stopped: se("■", "Stopped", "warn"),
  aborted: se("⊖", "Aborted", "muted"),
};
/** steer / reply results and cancel outcomes. Glyphs pairwise distinct. */
const BG_RESULT: Readonly<Record<string, StatusEntry>> = {
  started: se("●", "Started", "running"),
  queued: se("◌", "Queued", "info"),
  answered: se("✓", "Answered", "success"),
  stopped: se("■", "Stopped", "warn"),
  disposed: se("⊖", "Disposed", "muted"),
  already_finished: se("□", "Already finished", "muted"),
  not_started: se("◇", "Not started", "warn"),
  not_pending: se("○", "Not pending", "muted"),
  not_found: se("✖", "Not found", "error"),
  not_alive: se("⊘", "Not alive", "muted"),
  foreground: se("⊗", "Foreground", "error"),
  ambiguous: se("⚠", "Ambiguous", "error"),
};
const unknownEntry = (raw: string): StatusEntry => se("?", raw.replaceAll("_", " "), "muted");
const lookup = (table: Readonly<Record<string, StatusEntry>>, v: string) => (Object.hasOwn(table, v) ? table[v] : unknownEntry(v));

function statusKey(a: Pick<AgentRow, "status" | "asking" | "result" | "error" | "unread">): string {
  if (a.asking) return "asking";
  if (a.status === "idle") return a.error ? "failed" : a.result !== undefined || a.unread ? "done" : "idle";
  if (a.status === "completed") return "done";
  if (a.status === "error") return "failed";
  return a.status;
}

function StatusPill({ entry, status, testId, pulse }: { entry: StatusEntry; status: string; testId?: string; pulse?: boolean }) {
  return (
    <SettingsStatusPill tone={TONE[entry.pill]} icon={null} status={status} testId={testId}>
      <span aria-hidden="true" className={pulse ? "animate-pulse motion-reduce:animate-none" : undefined}>{entry.glyph}</span>
      {entry.label}
    </SettingsStatusPill>
  );
}

const ACTION: Record<string, { icon: string; verb: string }> = {
  wait: { icon: mdiTimerSandEmpty, verb: "Wait" },
  list: { icon: mdiFormatListBulleted, verb: "List" },
  steer: { icon: mdiSteering, verb: "Steer" },
  reply: { icon: mdiReplyOutline, verb: "Reply" },
  cancel: { icon: mdiCloseOctagonOutline, verb: "Cancel" },
  messages: { icon: mdiMessageTextOutline, verb: "Messages" },
};

// Static class strings: Tailwind JIT cannot see interpolated names.
const TINTS = [
  "bg-[var(--tint-blue-bg)] text-[var(--tint-blue-fg)] border-[var(--tint-blue-border)]",
  "bg-[var(--tint-purple-bg)] text-[var(--tint-purple-fg)] border-[var(--tint-purple-border)]",
  "bg-[var(--tint-green-bg)] text-[var(--tint-green-fg)] border-[var(--tint-green-border)]",
  "bg-[var(--tint-orange-bg)] text-[var(--tint-orange-fg)] border-[var(--tint-orange-border)]",
] as const;
function Avatar({ type }: { type: string }) {
  const tint = TINTS[[...type].reduce((h, c) => h + c.charCodeAt(0), 0) % TINTS.length];
  const initials = type.split(/[-_\s]/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={`shrink-0 inline-flex h-7 w-7 items-center justify-center rounded-md border text-[10px] font-semibold tracking-wide ${tint}`}
    >
      {initials}
    </span>
  );
}

const fmtDur = (ms?: number) => {
  if (ms === undefined) return undefined;
  const m = Math.floor(ms / 60_000), s = Math.round((ms % 60_000) / 1000);
  return m ? `${m}m ${s}s` : `${s}s`;
};
const shortCwd = (cwd?: string) => (cwd ? cwd.replace(/^.*\/(\.worktrees\/[^/]+)$/, "$1").replace(/^\/Users\/[^/]+\//, "~/") : undefined);

function CountsStrip({ c }: { c?: Counts }) {
  if (!c) return null;
  const items: Array<[number, string, string]> = [
    [c.running, "running", "var(--status-working)"],
    [c.queued, "queued", "var(--severity-neutral-fg)"],
    [c.idle, "idle", "var(--status-idle)"],
    [c.finishedUnread, "unread", "var(--status-unread)"],
  ];
  return (
    <div data-testid="ac-counts" className="flex items-center gap-2.5 text-[11px] tabular-nums" aria-label="Background subagents">
      {items.map(([n, label, color]) => (
        <span key={label} className={`inline-flex items-center gap-1 ${n ? "text-[var(--text-secondary)]" : "text-[var(--text-muted)]"}`}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: n ? color : "var(--border-secondary)" }} />
          {n} {label}
        </span>
      ))}
    </div>
  );
}

function Clamped({ text, tone = "neutral" }: { text: string; tone?: "neutral" | "error" }) {
  const Markdown = useUiPrimitive(UI_PRIMITIVE_KEYS.markdownContent);
  const [open, setOpen] = useState(false);
  const long = text.split("\n").length > 6 || text.length > 420;
  return (
    <div
      className={`mt-2 rounded-md border px-2.5 py-2 text-xs ${tone === "error" ? "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)]" : "border-[var(--border-subtle)] bg-[var(--bg-primary)]"}`}
    >
      <div className="relative overflow-hidden">
        {long && !open ? (
          <div className="whitespace-pre-wrap text-[var(--text-primary)]">{text.split("\n").slice(0, 6).join("\n")}</div>
        ) : (
          <Markdown content={text} />
        )}
        {long && !open && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[var(--bg-primary)] to-transparent" />}
      </div>
      {long && (
        <button
          type="button"
          data-testid="ac-result-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="focus-ring mt-1 inline-flex items-center gap-0.5 rounded text-[11px] font-medium text-[var(--accent-text)] hover:underline"
        >
          <Icon path={open ? mdiChevronUp : mdiChevronDown} size={0.5} aria-hidden="true" />
          {open ? "Show less" : "Show full result"}
        </button>
      )}
    </div>
  );
}

function AgentRowView({ a, outcome, question, compact }: { a: AgentRow; outcome?: MailEntry; question?: MailEntry; compact?: boolean }) {
  const key = statusKey(a);
  const stats = [
    a.run !== undefined ? `run ${a.run}` : undefined,
    a.turns !== undefined ? `turn ${a.turns}` : undefined,
    a.tokens ? `${a.tokens} tokens` : undefined,
    a.status === "queued" && a.queuePosition ? `#${a.queuePosition} in queue` : undefined,
    fmtDur(a.durationMs) ?? (a.ageMs !== undefined ? `${fmtDur(a.ageMs)} old` : undefined),
    shortCwd(a.cwd),
  ].filter(Boolean);
  return (
    <li data-testid="ac-agent" className="py-2 first:pt-1 last:pb-0.5">
      <div className="flex items-start gap-2.5">
        <Avatar type={a.subagent_type ?? "?"} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm font-medium text-[var(--text-primary)] truncate">{a.subagent_type ?? a.id}</span>
            <span className="font-mono text-[11px] text-[var(--text-tertiary)] shrink-0">{a.id}</span>
            {a.unread && <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-unread)]" title="Finished, result not read yet" />}
            <span className="ml-auto shrink-0"><StatusPill entry={lookup(BG_STATUS, key)} status={key} testId="ac-agent-status" pulse={key === "running"} /></span>
            {a.agentId ? (
              <a
                href={`/session/${SESSION_ID}/subagent/${a.agentId}`}
                onClick={(e) => e.preventDefault()}
                aria-label={`Open subagent ${a.subagent_type}: ${a.description}`}
                title="Open full screen"
                className="focus-ring shrink-0 inline-flex items-center rounded p-0.5 text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Icon path={mdiOpenInNew} size={0.55} aria-hidden="true" />
              </a>
            ) : (
              <button
                type="button"
                disabled
                data-testid="ac-open-disabled"
                aria-label={`Open subagent ${a.subagent_type ?? a.id}: not loaded in this view`}
                title="Not loaded in this view"
                className="shrink-0 inline-flex items-center rounded p-0.5 text-[var(--text-muted)] opacity-60 cursor-not-allowed"
              >
                <Icon path={mdiOpenInNew} size={0.55} aria-hidden="true" />
              </button>
            )}
          </div>
          {a.description && <div className="text-xs text-[var(--text-secondary)] truncate">{a.description}</div>}
          {!compact && stats.length > 0 && (
            <div className="mt-0.5 text-[11px] text-[var(--text-tertiary)] tabular-nums truncate">{stats.join(" · ")}</div>
          )}
          {a.status === "running" && a.activity && (
            <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
              <span className="relative inline-flex h-1.5 w-1.5">
                <span className="absolute inset-0 rounded-full bg-[var(--status-working)] opacity-60 motion-safe:animate-ping" />
                <span className="relative h-1.5 w-1.5 rounded-full bg-[var(--status-working)]" />
              </span>
              {a.activity}
            </div>
          )}
          {(question || a.asking) && (
            <div className="mt-2 flex gap-2 rounded-md border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-2.5 py-2 text-xs text-[var(--severity-warning-fg)]">
              <Icon path={mdiAccountQuestionOutline} size={0.6} className="shrink-0 mt-px" aria-hidden="true" />
              <div className="min-w-0">
                <div className="font-medium">Asks the parent{question?.question_id ? <span className="font-mono font-normal opacity-80"> · {question.question_id}</span> : null}</div>
                <div className="text-[var(--text-primary)] mt-0.5">{question?.text ?? a.asking}</div>
              </div>
            </div>
          )}
          {outcome?.outcome === "failed" || a.error ? (
            <Clamped tone="error" text={outcome?.text ?? a.error ?? ""} />
          ) : outcome ? (
            <Clamped text={outcome.text} />
          ) : null}
        </div>
      </div>
    </li>
  );
}

function Footer({ children, icon = mdiClockOutline }: { children: ReactNode; icon?: string }) {
  return (
    <div data-testid="ac-footer" className="mt-2 flex items-center gap-1.5 border-t border-[var(--border-subtle)] pt-1.5 text-[11px] text-[var(--text-tertiary)]">
      <Icon path={icon} size={0.5} aria-hidden="true" />
      {children}
    </div>
  );
}

/** Thin bar: elapsed share of the wait budget (live waits only). */
function WaitBudget({ startedAt, timeoutS }: { startedAt: number; timeoutS: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const elapsed = Math.max(0, (now - startedAt) / 1000);
  const pct = Math.min(100, (elapsed / timeoutS) * 100);
  return (
    <div className="mt-1.5" title={`Waiting up to ${timeoutS}s; nothing is cancelled when it runs out`}>
      <div className="h-1 overflow-hidden rounded-full bg-[var(--bg-tertiary)]">
        <div className="h-full rounded-full bg-[var(--status-working)] transition-[width] duration-1000 ease-linear" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-0.5 text-[10px] text-[var(--text-muted)] tabular-nums">{Math.floor(elapsed)}s of {timeoutS}s</div>
    </div>
  );
}

export function AgentControlCard({ toolInput, status, result, toolDetails, startedAt }: ToolRendererProps & { startedAt?: number }) {
  const args = (toolInput ?? {}) as Record<string, unknown>;
  const d = (toolDetails ?? {}) as AcDetails;
  const action = String(args.action ?? "wait");
  const meta = ACTION[action] ?? { icon: mdiTimerSandEmpty, verb: action };
  const ids = (Array.isArray(args.ids) ? args.ids : args.ids === "all" ? ["all"] : args.id ? [args.id] : []) as string[];
  const effTimeoutS = Math.min(typeof args.timeout_s === "number" && args.timeout_s > 0 ? args.timeout_s : 300, 600);
  const scope = [
    ids.length ? ids.join(", ") : action === "wait" ? "every live child" : undefined,
    action === "wait" ? `until ${String(args.until ?? "any")}` : undefined,
    action === "wait" ? `≤ ${effTimeoutS}s` : undefined,
    action === "steer" ? (args.mode === "followUp" ? "follow-up" : "steer now") : undefined,
  ].filter(Boolean);
  const isErr = status === "error";
  const healed = d.healedBy === "turn_settled" || d.healedBy === "session_ended";

  let body: ReactNode = null;
  if (healed) {
    body = (
      <div data-testid="ac-healed" className="mt-2 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
        <Icon path={mdiClockOutline} size={0.5} aria-hidden="true" />
        Result not received
      </div>
    );
  } else if (isErr) {
    body = (
      <div className="mt-2 flex gap-2 rounded-md border border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] px-2.5 py-2 text-xs text-[var(--severity-error-fg)]">
        <Icon path={mdiAlertCircleOutline} size={0.6} className="shrink-0 mt-px" aria-hidden="true" />
        <div className="min-w-0 text-[var(--text-primary)]">
          {result}
          {(d as { reason?: string }).reason === "managed_child" && (
            <div data-testid="ac-managed-child" className="mt-0.5 text-[var(--text-secondary)]">Managed by another plugin; use its view.</div>
          )}
        </div>
      </div>
    );
  } else if (action === "wait" || action === "list") {
    const mail = (d.entries ?? []) as MailEntry[];
    const agents = d.agents ?? [];
    body = (
      <>
        {agents.length > 0 ? (
          <ul className="mt-1 divide-y divide-[var(--border-subtle)]">
            {agents.map((a) => (
              <AgentRowView
                key={a.id}
                a={a}
                compact={action === "list"}
                outcome={mail.find((e) => e.id === a.id && e.kind === "outcome")}
                question={mail.find((e) => e.id === a.id && e.kind === "question")}
              />
            ))}
          </ul>
        ) : status === "running" ? (
          <ul data-testid="ac-waiting-ids" className="mt-1.5 flex flex-wrap gap-1.5">
            {(ids.length ? ids : d.progress ?? []).map((id) => (
              <li key={id} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">{id}</li>
            ))}
          </ul>
        ) : (
          <div className="mt-2 text-xs text-[var(--text-tertiary)]">No background subagents in this session.</div>
        )}
        {(d.misses ?? []).map((m) => (
          <div key={m.id} className="mt-1 text-[11px] text-[var(--text-tertiary)]"><span className="font-mono">{m.id}</span> · {lookup(BG_RESULT, m.status).label}</div>
        ))}
        {status === "running" && startedAt !== undefined && <WaitBudget startedAt={startedAt} timeoutS={effTimeoutS} />}
        {d.timedOut && <Footer>No news within {effTimeoutS}s · nothing was cancelled</Footer>}
        {d.interrupted && <Footer>Wait interrupted · nothing was cancelled</Footer>}
        {d.nothingToWait && args.until !== "none" && <Footer>Nothing to wait for: nothing queued, running, asking or unread</Footer>}
        {d.clampedTimeoutS !== undefined && <Footer>timeout_s clamped to {d.clampedTimeoutS}s</Footer>}
      </>
    );
  } else if (action === "steer" || action === "reply") {
    const message = String(args.message ?? args.answer ?? "");
    const replies = Array.isArray(args.replies) ? (args.replies as Array<{ id: string; question_id: string; answer: string }>) : undefined;
    body = (
      <div className="mt-1.5 space-y-2">
        {(replies ?? [{ id: String(args.id ?? ids[0] ?? ""), question_id: String(args.question_id ?? ""), answer: message }]).map((r, i) => {
          const res = d.results?.find((x) => x.id === r.id && (!r.question_id || !x.question_id || x.question_id === r.question_id)) ?? d.results?.[i];
          return (
            <div key={`${r.id}-${i}`} data-testid="ac-message" className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-primary)]">
              <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--text-tertiary)]">
                <span>to</span>
                <span className="font-mono text-[var(--text-secondary)]">{r.id}</span>
                {r.question_id && <span className="font-mono">· {r.question_id}</span>}
                {res?.result && <span className="ml-auto"><StatusPill entry={lookup(BG_RESULT, res.result)} status={res.result} testId="ac-result" /></span>}
              </div>
              <div className="whitespace-pre-wrap border-l-2 border-[var(--accent-primary)] mx-2.5 my-2 pl-2.5 text-xs text-[var(--text-primary)] line-clamp-6">{r.answer}</div>
            </div>
          );
        })}
      </div>
    );
  } else if (action === "cancel") {
    body = (
      <>
        <ul className="mt-1.5 space-y-1">
          {(d.results ?? []).map((r) => (
            <li key={r.id} className="flex items-center gap-2 text-xs">
              <span className="font-mono text-[var(--text-secondary)]">{r.id}</span>
              <span className="ml-auto"><StatusPill entry={lookup(BG_RESULT, r.outcome ?? "")} status={r.outcome ?? ""} testId="ac-result" /></span>
            </li>
          ))}
        </ul>
        {!d.results?.length && <div className="mt-2 text-xs text-[var(--text-tertiary)]">Nothing to cancel.</div>}
      </>
    );
  } else if (action === "messages" && !Array.isArray(d.entries)) {
    body = (
      <div data-testid="ac-entries-elided" className="mt-1.5 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
        <span>Entries not available here · <span className="font-mono">{d.id}</span></span>
        {typeof (d as { agentId?: string }).agentId === "string" && (
          <a
            href={`/session/${SESSION_ID}/subagent/${encodeURIComponent((d as { agentId: string }).agentId)}`}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
            className="focus-ring ml-auto inline-flex items-center gap-1 rounded px-1 text-[11px] font-medium text-[var(--accent-text)] hover:underline"
          >
            <Icon path={mdiOpenInNew} size={0.5} aria-hidden="true" />
            Open subagent
          </a>
        )}
      </div>
    );
  } else if (action === "messages") {
    const entries = (d.entries ?? []) as TimelineEntry[];
    body = (
      <>
        <div className="mt-1 text-[11px] text-[var(--text-tertiary)] tabular-nums">
          entries {d.from}–{(d.next_from ?? 0) - 1} of {d.total} · <span className="font-mono">{d.id}</span> · {d.status} · debug view
        </div>
        <ol className="mt-1.5 space-y-0.5 font-mono text-[11px]">
          {entries.map((e, i) => (
            <li key={i} className="flex gap-2 min-w-0">
              <span className="w-6 shrink-0 text-right text-[var(--text-muted)] tabular-nums">{(d.from ?? 0) + i}</span>
              <span className={`w-14 shrink-0 ${e.kind === "error" ? "text-[var(--severity-error-fg)]" : e.kind === "tool" ? "text-[var(--accent-text)]" : "text-[var(--text-tertiary)]"}`}>{e.toolName ?? e.kind}</span>
              <span className="truncate text-[var(--text-secondary)]">{e.text ?? (e.input ? Object.values(e.input).join(" ") : "")}{e.output ? ` → ${e.output}` : ""}</span>
            </li>
          ))}
        </ol>
      </>
    );
  }

  return (
    <div
      data-testid="agent-control-card"
      data-mock-expanded
      className={`rounded-lg border p-2.5 bg-[color-mix(in_srgb,var(--bg-secondary),var(--bg-tertiary))] ${isErr ? "border-[var(--severity-error-border)]" : status === "running" ? "border-[var(--severity-warning-border)]" : "border-[var(--border-subtle)]"}`}
    >
      <div className="flex items-center gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-xs font-semibold text-[var(--text-primary)]">
          <Icon path={meta.icon} size={0.55} aria-hidden="true" />
          {meta.verb}
        </span>
        {scope.length > 0 && <span className="text-[11px] text-[var(--text-tertiary)] truncate">{scope.join(" · ")}</span>}
        <span className="ml-auto"><CountsStrip c={d.counts} /></span>
      </div>
      {body}
    </div>
  );
}

// ================================================================ panes
function CurrentGeneric(props: ToolRendererProps) {
  return (
    <Issue n={1} tip="Raw args JSON + plain-text dump" block>
      <div data-mock-expanded>
        <GenericToolRenderer toolName="AgentControl" args={props.toolInput} status={props.status as "complete"} result={props.result} context={props.context as never} />
      </div>
    </Issue>
  );
}
function ProposedCard(props: ToolRendererProps) {
  return (
    <Fix n={1} tip="One card: verb, scope, roster, result" block>
      <AgentControlCard {...props} />
    </Fix>
  );
}

function makeRegistry(side: "current" | "proposed") {
  const r = createSlotRegistry();
  r.addClaim({
    pluginId: "subagents", priority: 100, slot: "tool-renderer", toolName: "Agent", Component: AgentToolRenderer,
    expandWhileRunning: true, resultPending: isAgentResultNotReceived, rowStatus: agentRowStatus, stop: agentStop, stopLabel: agentStopLabel,
  } as Parameters<typeof r.addClaim>[0]);
  // Current: no AgentControl claim ships; this wrapper renders the SAME core fallback only to hang ring 1 on it.
  r.addClaim({
    pluginId: "subagents", priority: 100, slot: "tool-renderer", toolName: "AgentControl",
    Component: side === "current" ? CurrentGeneric : ProposedCard, expandWhileRunning: side === "proposed",
  } as Parameters<typeof r.addClaim>[0]);
  return r;
}
const registries = { current: makeRegistry("current"), proposed: makeRegistry("proposed") };
const primitives = createHostPrimitiveRegistry();

function Shell({ children }: { children: ReactNode }) {
  return <UiPrimitiveProvider value={primitives}><ThemeProvider>{children}</ThemeProvider></UiPrimitiveProvider>;
}

function Pane({ side }: { side: "current" | "proposed" }) {
  const state = useMemo(chatState, []);
  const ctx = useMemo(() => ({ sessionId: SESSION_ID, session: state, send: () => {} }) as unknown as ToolContext, [state]);
  return (
    <Shell>
      <PluginContextProvider registry={registries[side]}>
        <div style={{ height: 1100 }} className="flex flex-col bg-[var(--bg-primary)] rounded-xl overflow-hidden border border-[var(--border-secondary)]">
          <div className="flex-1 min-h-0 flex flex-col">
            <ChatView sessionId={SESSION_ID} state={state} toolContext={ctx} />
          </div>
        </div>
      </PluginContextProvider>
    </Shell>
  );
}

// Completed rows start collapsed inside tool bursts: open every burst, then every AgentControl row.
const CLOSED_BURST = "[data-testid=tool-burst-group]:not(:has([data-testid=tool-burst-body])) [data-testid=tool-burst-header]";
const COLLAPSED = "[data-tool-name='AgentControl']:not(:has([data-mock-expanded])) button[title='AgentControl']";
const openRows = [
  ...[1, 2, 3, 4, 5].map((n) => ({
    say: `Open tool group ${n}`, target: CLOSED_BURST, act: "click" as const, unless: (d: Document) => !d.querySelector(CLOSED_BURST),
  })),
  ...[1, 2, 3, 4].map((n) => ({
    say: `Open AgentControl row ${n}`, target: COLLAPSED, act: "click" as const, unless: (d: Document) => !d.querySelector(COLLAPSED),
  })),
];

// ================================================================ states gallery (proposed only)
const ctxStub = { sessionId: SESSION_ID, session: {}, send: () => {} } as unknown as ToolContext;
function G({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">{title}</h3>
      <div className="border-l-2 border-[var(--border-secondary)] pl-3">{children}</div>
    </section>
  );
}
const card = (args: Record<string, unknown>, details: AcDetails, opts: { status?: string; result?: string; startedAt?: number } = {}) => (
  <AgentControlCard
    toolInput={args}
    status={(opts.status ?? "complete") as "complete"}
    result={opts.result ?? ""}
    toolDetails={details as Record<string, unknown>}
    context={ctxStub as never}
    startedAt={opts.startedAt}
    {...({} as Omit<ToolRendererProps, "toolInput" | "status" | "result" | "toolDetails" | "context">)}
  />
);

function LiveWait() {
  const [startedAt] = useState(() => Date.now() - 212_000);
  return (
    <Fix n={2} tip="Needs producer: agents[] on progress" block>
      {card(
        { action: "wait", ids: [IMPL.id], until: "all", timeout_s: 600 },
        { progress: [IMPL.id], counts: counts(1, 0, 1, 0), agents: [{ ...IMPL, status: "running", run: 1, turns: 49, activity: "thinking", tokens: "238.2k", cwd: CWD }] },
        { status: "running", startedAt },
      )}
    </Fix>
  );
}

function LiveWaitDegraded() {
  const [startedAt] = useState(() => Date.now() - 212_000);
  return (
    <Fix n={3} tip="Today's producer: ids + counts + budget" block>
      {card({ action: "wait", ids: [IMPL.id], until: "all" }, { progress: [IMPL.id], counts: counts(1, 0, 1, 0) }, { status: "running", startedAt })}
    </Fix>
  );
}

function Gallery() {
  return (
    <Shell>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 bg-[var(--bg-primary)] p-4 rounded-xl border border-[var(--border-secondary)]">
        <G title="wait · live, producer 0.8.1 (no agents on progress, default 300s)"><LiveWaitDegraded /></G>
        <G title="wait · live (streaming)"><LiveWait /></G>
        <G title="wait · child asks the parent">
          {card({ action: "wait", until: "any" }, {
            entries: [{ seq: 4, id: "bg-5c21e0", kind: "question", question_id: "q1", text: "tasks.md 12.36 needs a docker harness. Run it now or mark it QA-only?", run: 1 }],
            agents: [{ id: "bg-5c21e0", agentId: "7f3e0a11-2c4b-4d55-9e1a-0b6a5f2d9c10", subagent_type: "ship-it", description: "Ship add-agent-teams-ui in the worktree", status: "running", run: 1, turns: 31, tokens: "96.4k", asking: "12.36 harness: run now or QA-only?", cwd: CWD }],
            misses: [], counts: counts(1, 0, 0, 0),
          })}
        </G>
        <G title="reply · answer settles the question">
          {card({ action: "reply", id: "bg-5c21e0", question_id: "q1", answer: "Mark 12.36 QA-only; the harness runs in ship-change." }, { results: [{ id: "bg-5c21e0", question_id: "q1", result: "answered" }] })}
        </G>
        <G title="wait · failed outcome + queued child">
          {card({ action: "wait", until: "all", timeout_s: 300 }, {
            entries: [{ seq: 2, id: "bg-91d4aa", kind: "outcome", outcome: "failed", text: "Subagent failed: 429 rate_limit_error — the configured review model is out of quota.", run: 1 }],
            agents: [
              { id: "bg-91d4aa", agentId: "fc8b4478-27b2-4ba5-8609-62f2f819e52e", subagent_type: "proposal-author", description: "Reconcile cycle-2 findings, change A", status: "idle", run: 1, turns: 7, tokens: "41.2k", durationMs: 96_000, error: "429 rate_limit_error" },
              { id: "bg-0a7c3f", agentId: "0a7c3f22-1b9e-4f0d-8c55-3e8d1a6b7c90", subagent_type: "Audit", description: "Security pass on the ui-bridge diff", status: "queued", run: 1, queuePosition: 1 },
            ],
            misses: [{ id: "bg-77aa01", status: "not_alive" }], counts: counts(0, 1, 1, 0), clampedTimeoutS: undefined,
          })}
        </G>
        <G title="cancel · per-child outcome">
          {card({ action: "cancel", ids: "all" }, { results: [{ id: IMPL.id, outcome: "stopped" }, { id: REVIEW.id, outcome: "disposed" }, { id: "bg-77aa01", outcome: "not_found" }], counts: counts(0, 0, 0, 0) })}
        </G>
        <G title="list · empty">{card({ action: "list" }, { agents: [], counts: counts(0, 0, 0, 0) })}</G>
        <G title="messages · debug page">
          {card({ action: "messages", id: IMPL.id, from: 40, limit: 6 }, {
            id: IMPL.id, agentId: IMPL.agentId, status: "running", total: 212, from: 40, next_from: 46,
            entries: [
              { kind: "thinking", text: "The route must pre-check store status before calling core stop." },
              { kind: "tool", toolName: "read", input: { path: "packages/agent-teams-plugin/src/server/ops.ts" }, output: "(1,204 lines)" },
              { kind: "tool", toolName: "edit", input: { path: "src/server/user-actions.ts" }, output: "Applied 2 edits." },
              { kind: "tool", toolName: "bash", input: { command: "npx vitest run packages/agent-teams-plugin" }, output: "591 passed" },
              { kind: "error", text: "Attempt 1 failed: 503 service unavailable (pi retried in 4s)" },
              { kind: "text", text: "Now user-actions.test.ts." },
            ],
          } as AcDetails)}
        </G>
        <G title="messages · entries reduced by the store">
          {card({ action: "messages", id: IMPL.id, from: 40, limit: 6 }, { id: IMPL.id, agentId: IMPL.agentId, status: "running", total: 212, from: 40, next_from: 46 } as AcDetails)}
        </G>
        <G title="error · managed child (producer 0.9.0)">
          {card({ action: "steer", id: "bg-team01", message: "stop" }, { reason: "managed_child" } as AcDetails, { status: "error", result: "bg-team01 is managed by agent-teams; AgentControl actions on it are refused." })}
        </G>
        <G title="healed · turn settled during a wait">
          {card({ action: "wait", ids: [IMPL.id], until: "all", timeout_s: 600 }, { progress: [IMPL.id], counts: counts(1, 0, 1, 0), healedBy: "turn_settled" } as AcDetails, { status: "complete" })}
        </G>
        <G title="error · wait already in progress">
          {card({ action: "wait", until: "any" }, { error: "wait_in_progress" }, { status: "error", result: "Another AgentControl wait is already in progress in this session." })}
        </G>
        <G title="wait · interrupted, nothing to wait for">
          {card({ action: "wait" }, { entries: [], agents: [], misses: [], counts: counts(0, 0, 0, 0), nothingToWait: true })}
        </G>
      </div>
    </Shell>
  );
}

// ================================================================ event cards: subagents:run + subagents:mail
// Real run entry (session 01a2479e…, 2026-12-05): CodeReviewer round-1 review, multi-line markdown result.
const RUN_REVIEW = {
  id: "bg-f30fa1", agentId: "f9944afd-1f75-49b2-9727-c90f332eac54", run: 1, status: "completed",
  cwd: "/Users/robson/Project/pi-agent-dashboard/.worktrees/os-rehearse-runtime-asset-matrix",
  subagentType: "CodeReviewer", description: "ship-it round 1 review rehearse-runtime-asset-matrix", turnCount: 70, tokens: "119.1k", durationMs: 236_087,
  result: `Review complete. I read the full diff scope, all four intent artifacts (proposal, tasks, design, test-plan), all four delta specs, and verified the touched suites locally.

# Code review — change \`rehearse-runtime-asset-matrix\`, round 1

## Findings

**No blocking findings.** What I verified, per changed area:

- **Callee \`_runtime-asset.yml\`** — all 13 steps present in D1 order with the exact \`if:\` lines; no \`shell:\`, \`cache\`, or \`continue-on-error\` key anywhere.
- **Callers** — \`publish.yml\` keeps \`needs: [resolve, publish]\`, the exact \`if:\`, \`ref\` = tag; \`nightly.yml\` uses \`ref: github.sha\`, loopback \`registry_url\`.
- **Loopback pin** — \`LOOPBACK\` is anchored (\`http://localhost.evil.com:4873\` fails, E23).
- **Test runs** — \`no-bash\` + \`publish-workflow-contract\` (78), \`nightly-workflow-contract\` (74): all pass.

\`issue(non-blocking): Live-verification evidence (P1/P2/X1–X6) is not recorded\`

BLOCKING_COUNT: 0
VERDICT: pass`,
};
const RUN_FAILED = {
  id: "bg-91d4aa", agentId: "fc8b4478-27b2-4ba5-8609-62f2f819e52e", run: 1, status: "error", cwd: CWD,
  subagentType: "proposal-author", description: "Reconcile cycle-2 findings, change A", turnCount: 7, tokens: "41.2k", durationMs: 96_000,
  result: "Subagent failed: 429 rate_limit_error — the configured review model is out of quota.\nRetried 3 times over 48s; giving up.",
};
const RUN_STOPPED = {
  id: "bg-3817a3", agentId: IMPL.agentId, run: 2, status: "stopped", cwd: CWD,
  subagentType: "nodejs-expert", description: IMPL.description, turnCount: 111, tokens: "398.7k", durationMs: 1_412_000, result: "",
};
type RunEntry = typeof RUN_REVIEW;

/** Today's projector (customEntryProjector.ts): id, agentId, run, cwd, status, result — identity + stats dropped. */
const projectedToday = (r: RunEntry) => JSON.stringify({ id: r.id, agentId: r.agentId, run: r.run, cwd: r.cwd, status: r.status, result: r.result }, null, 2);

// Producer push text, built like orchestration.ts render(): outcome text is cut(result, OUTCOME_SUMMARY_CHARS = 500), newlines kept.
const cut500 = (t: string) => (t.length > 500 ? `${t.slice(0, 499)}…` : t);
const MAIL_BODY = [
  "Background subagent updates:",
  "",
  `✓ ${RUN_REVIEW.id} done (run 1 · 70 turns · 119.1k tokens, cwd ${RUN_REVIEW.cwd}): ${cut500(RUN_REVIEW.result)}\n  → continue it: AgentControl({ action: "steer", id: "${RUN_REVIEW.id}", message: "…", mode: "followUp" })`,
  "",
  `⏸ bg-5c21e0 is BLOCKED until you answer (asked 42s ago, cwd ${CWD})\n  q1: "tasks.md 12.36 needs a docker harness. Run it now or mark it QA-only?"\n  → reply now: AgentControl({ action: "reply", id: "bg-5c21e0", question_id: "q1", answer: "…" })`,
  "",
  `✗ ${RUN_FAILED.id} failed (run 1 · 7 turns · 41.2k tokens, cwd ${CWD}): ${RUN_FAILED.result}`,
].join("\n");

const entryProps = (customType: string, body: string) => ({
  customType, body, timestamp: Date.UTC(2026, 11, 5, 19, 32, 35), sessionId: SESSION_ID, entryId: "e1", expanded: true, onToggle: () => {},
}) as Parameters<typeof SubagentRunCard>[0];

const runStatus = (s: string) => (s === "completed" ? "idle" : s);
const runRow = (r: RunEntry): AgentRow => ({
  id: r.id, agentId: r.agentId, status: runStatus(r.status), subagent_type: r.subagentType, description: r.description,
  run: r.run, turns: r.turnCount, tokens: r.tokens, durationMs: r.durationMs, cwd: r.cwd,
  ...(r.status === "error" ? { error: r.result } : { result: r.result }),
});

function EventHeader({ icon, title, meta }: { icon: string; title: string; meta?: string }) {
  return (
    <div className="flex items-center gap-1.5 pb-1.5 text-xs text-[var(--text-secondary)]">
      <Icon path={icon} size={0.6} aria-hidden="true" />
      <span className="font-medium text-[var(--text-primary)]">{title}</span>
      {meta && <span className="text-[var(--text-tertiary)]">· {meta}</span>}
    </div>
  );
}
const EVENT_FRAME = "rounded-lg border border-[var(--border-subtle)] p-2.5 bg-[color-mix(in_srgb,var(--bg-secondary)_60%,var(--bg-tertiary))]";

/** Run timeline from the lazily fetched full entry (payload.details.entries), same mono grammar as messages. */
const RUN_TIMELINE: TimelineEntry[] = [
  { kind: "thinking", text: "Read the diff scope first, then the four intent artifacts." },
  { kind: "tool", toolName: "bash", input: { command: "git diff --stat origin/develop...HEAD" }, output: "14 files changed" },
  { kind: "tool", toolName: "read", input: { path: ".github/workflows/_runtime-asset.yml" }, output: "(212 lines)" },
  { kind: "tool", toolName: "read", input: { path: "openspec/changes/rehearse-runtime-asset-matrix/design.md" }, output: "(388 lines)" },
  { kind: "tool", toolName: "bash", input: { command: "npx vitest run scripts/__tests__/no-bash.test.ts" }, output: "78 passed" },
  { kind: "error", text: "Attempt 1 failed: 503 service unavailable (pi retried in 4s)" },
  { kind: "text", text: "Review complete. I read the full diff scope, all four intent artifacts…" },
];
function RunTimeline({ entries, omitted }: { entries: TimelineEntry[]; omitted?: number }) {
  return (
    <div className="mt-2" data-testid="run-timeline">
      <div className="text-[11px] font-medium text-[var(--text-secondary)]">Run timeline{omitted ? <span className="font-normal text-[var(--text-tertiary)]"> · {omitted} earlier entries omitted</span> : null}</div>
      <ol className="mt-1 space-y-0.5 font-mono text-[11px]">
        {entries.map((e, i) => (
          <li key={i} className="flex gap-2 min-w-0">
            <span className="w-6 shrink-0 text-right text-[var(--text-muted)] tabular-nums">{(omitted ?? 0) + i}</span>
            <span className={`w-14 shrink-0 ${e.kind === "error" ? "text-[var(--severity-error-fg)]" : e.kind === "tool" ? "text-[var(--accent-text)]" : "text-[var(--text-tertiary)]"}`}>{e.toolName ?? e.kind}</span>
            <span className="truncate text-[var(--text-secondary)]">{e.text ?? (e.input ? Object.values(e.input).join(" ") : "")}{e.output ? ` → ${e.output}` : ""}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Proposed `subagents:run`: the same roster row as AgentControl, outcome expandable, Open always (agentId is in the entry). */
function RunCardProposed({ r, notLoaded = false, expandedTimeline = false }: { r: RunEntry; notLoaded?: boolean; expandedTimeline?: boolean }) {
  const outcome: MailEntry | undefined = r.result && r.status !== "error"
    ? { seq: 0, id: r.id, kind: "outcome", outcome: "done", text: r.result, run: r.run }
    : undefined;
  const row = notLoaded ? { ...runRow(r), agentId: undefined } : runRow(r);
  return (
    <div className={EVENT_FRAME} data-testid="run-card-proposed">
      <EventHeader icon={mdiTimerSandEmpty} title="Background run ended" meta={`run ${r.run}`} />
      <ul>
        <AgentRowView a={r.status === "stopped" ? { ...row, status: "stopped" } : row} outcome={outcome} />
      </ul>
      {expandedTimeline && <RunTimeline entries={RUN_TIMELINE} omitted={63} />}
    </div>
  );
}

/** Proposed `subagents:mail`: one roster row per event; full outcome text; bg id resolved to agentId by the plugin index. */
function MailCardProposed({ unresolved = false }: { unresolved?: boolean }) {
  const rows: Array<{ a: AgentRow; outcome?: MailEntry; question?: MailEntry }> = [
    { a: { ...runRow(RUN_REVIEW), ...(unresolved ? { agentId: undefined, subagent_type: undefined, description: undefined, tokens: undefined, turns: undefined, durationMs: undefined } : {}) },
      outcome: { seq: 3, id: RUN_REVIEW.id, kind: "outcome", outcome: "done", text: cut500(RUN_REVIEW.result), run: 1 } },
    { a: { id: "bg-5c21e0", agentId: "7f3e0a11-2c4b-4d55-9e1a-0b6a5f2d9c10", status: "running", subagent_type: "ship-it", description: "Ship add-agent-teams-ui in the worktree", run: 1, turns: 31, tokens: "96.4k", cwd: CWD },
      question: { seq: 4, id: "bg-5c21e0", kind: "question", question_id: "q1", text: "tasks.md 12.36 needs a docker harness. Run it now or mark it QA-only?", run: 1 } },
    { a: runRow(RUN_FAILED) },
  ];
  return (
    <div className={EVENT_FRAME} data-testid="mail-card-proposed">
      <EventHeader icon={mdiMessageTextOutline} title="Background subagent updates" meta={`${rows.length} events`} />
      <ul className="divide-y divide-[var(--border-subtle)]">
        {rows.map((r) => <AgentRowView key={r.a.id} a={r.a} outcome={r.outcome} question={r.question} />)}
      </ul>
      {unresolved && (
        <div className="mt-1.5 text-[11px] text-[var(--text-tertiary)]">
          {RUN_REVIEW.id} has no background-id alias in this view, so Open is disabled; its summary is still shown.
        </div>
      )}
    </div>
  );
}

function EventsPane({ side }: { side: "current" | "proposed" }) {
  return (
    <Shell>
      <div className="grid gap-4 bg-[var(--bg-primary)] p-4 rounded-xl border border-[var(--border-secondary)]">
        <G title="subagents:run · completed, long markdown result">
          {side === "current" ? (
            <Issue n={1} tip="First line only; Open needs plugin state" block>
              <SubagentRunCard {...entryProps("subagents:run", projectedToday(RUN_REVIEW))} />
            </Issue>
          ) : (
            <Fix n={1} tip="Full result, stats, Open when loaded" block>
              <RunCardProposed r={RUN_REVIEW} />
            </Fix>
          )}
        </G>
        <G title="subagents:mail · done + asking + failed">
          {side === "current" ? (
            <Issue n={2} tip="Multi-line results cut to line 1" block>
              <SubagentMailCard {...entryProps("subagents:mail", MAIL_BODY)} />
            </Issue>
          ) : (
            <Fix n={2} tip="Whole 500-char summary per event" block>
              <MailCardProposed />
            </Fix>
          )}
        </G>
      </div>
    </Shell>
  );
}

function EventsGallery() {
  return (
    <Shell>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 bg-[var(--bg-primary)] p-4 rounded-xl border border-[var(--border-secondary)]">
        <G title="run · failed (error result)"><RunCardProposed r={RUN_FAILED} /></G>
        <G title="run · stopped (no result)"><RunCardProposed r={RUN_STOPPED} /></G>
        <G title="run · agent not loaded in this view">
          <Fix n={4} tip="Not loaded: timeline from payload" block><RunCardProposed r={RUN_REVIEW} notLoaded expandedTimeline /></Fix>
        </G>
        <G title="mail · bg id not resolvable (out of loaded history)">
          <Fix n={3} tip="Unresolved id: no Open, full text" block><MailCardProposed unresolved /></Fix>
        </G>
        <G title="run · completed, short result">
          <RunCardProposed r={{ ...RUN_REVIEW, id: "bg-fdccea", agentId: "6255d77e-f686-4d2f-8131-5bc401cde5b8", subagentType: "general-purpose", description: "Doubt review c1 r2 refine-eng", turnCount: 41, tokens: "76.6k", result: "Review written: 2 blockers, 4 majors, 7 minors with evidence" }} />
        </G>
      </div>
    </Shell>
  );
}

// ================================================================ frames
const mock: Mock = {
  title: "AgentControl rows in chat: designed card instead of raw JSON",
  category: "Chat",
  frames: [
    {
      title: "Real session replay: wait · wait (timed out) · steer · list",
      why: "Same add-agent-teams-ui transcript. Today raw args + text; proposed reads the details already sent.",
      width: 1200,
      current: <Pane side="current" />,
      proposed: <Pane side="proposed" />,
      script: openRows,
      side: "both",
      loop: false,
    },
    {
      title: "Every action and detail shape the producer emits",
      why: "One card grammar for wait, reply, cancel, list, messages and errors; live wait shows its budget.",
      width: 1200,
      proposed: <Gallery />,
    },
    {
      title: "Phone: wait result",
      why: "Roster row wraps; result stays clamped with Show full result.",
      phone: true,
      proposed: <Shell><div className="p-2 bg-[var(--bg-primary)]">{card({ action: "wait", ids: [REVIEW.id], until: "all", timeout_s: 600 }, D_WAIT_REVIEW)}</div></Shell>,
    },
    {
      title: "Event cards: subagents:run and subagents:mail",
      why: "Today the run and mail cards show one line and lose Open when plugin state lacks the agent. Proposed reuses the roster row: full result, question, Open.",
      width: 1200,
      current: <EventsPane side="current" />,
      proposed: <EventsPane side="proposed" />,
      side: "both",
    },
    {
      title: "Event card states",
      why: "Failed, stopped, short result, and a bg id the view cannot resolve.",
      width: 1200,
      proposed: <EventsGallery />,
    },
    {
      title: "Phone: run card",
      why: "Row wraps; long result stays clamped with Show full result.",
      phone: true,
      proposed: <Shell><div className="p-2 bg-[var(--bg-primary)]"><RunCardProposed r={RUN_REVIEW} /></div></Shell>,
    },
  ],
};
export default mock;
