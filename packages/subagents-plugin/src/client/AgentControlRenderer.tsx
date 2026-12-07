/**
 * AgentControlRenderer — the plugin's `tool-renderer` claim for the producer's
 * `AgentControl` tool (pi-dashboard-subagents ≥ 0.8.0).
 *
 * Header: verb chip with icon, scope, the scoped per-state summary (above 3 agents),
 * "Stop all running". Body, by dispatch precedence (design D7):
 *   1. error result → error callout (`managed_child` adds a hint); roster rows below if any;
 *   2. `messages` → entry list (range header), "No entries" / "No entries in this range",
 *      else the plain text + "Entries not available here";
 *   3. `details.results` → one `RosterRow` per result, in order, with a result pill;
 *   4. `details.agents` → one row per agent the call names;
 *   5. `details.progress` → progress-line rows while blocking, Unknown rows after;
 *   6. otherwise the plain text. A list the store replaced by a string → plain text +
 *      "Too many agents to list here".
 *
 * `wait` / `list` rows: scope match on `id` / `agentId` (exact, or a unique prefix);
 * order asking → finished in this result → running → older finished (stable within a
 * group); running rows one line each, capped at 5 with "N more running · Show all";
 * queued agents counted, not shown. A finished row takes state, outcome and stats from
 * this call's snapshot; live state only supplies blocking activity and Open (design D7).
 * A blocking wait shows its time budget; a finished wait states timeout / interrupt /
 * nothing-to-wait / clamp in a footer.
 *
 * See change: background-subagent-ux (D5).
 * See change: fix-background-subagent-ux-regressions (D2, D2b).
 * See change: add-designed-subagent-cards (D1, D2, D5, D7).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { SlotProps } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import {
  mdiAlertCircleOutline,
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
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { parseAskLine } from "../ask-line.js";
import type { SubagentState } from "../subagent-types.js";
import { type BackgroundRowState, typeLabel, viewOfSubagent } from "./BackgroundAgentRow.js";
import { useSessionSubagents } from "./pluginState.js";
import {
  BG_RESULT,
  EntryList,
  FINISHED_STATES,
  RosterRow,
  type RosterState,
  type RosterView,
  resolveOpenAgent,
  rosterStateOf,
} from "./RosterRow.js";
import { requestSubagentStop } from "./subagentStop.js";

type Props = SlotProps<"tool-renderer">;
type Data = Record<string, unknown>;

/** Running rows shown before "N more running · Show all". */
export const RUNNING_CAP = 5;
/** The header shows a per-state summary above this many agents. */
const SUMMARY_ABOVE = 3;
/** Wait budget: producer default and cap, seconds. */
const WAIT_DEFAULT_S = 300;
const WAIT_MAX_S = 600;

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const rec = (v: unknown): Data | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Data) : undefined);
const recs = (v: unknown): Data[] | undefined => (Array.isArray(v) ? (v.map(rec).filter(Boolean) as Data[]) : undefined);

export interface ControlRow {
  key: string;
  view: RosterView;
  /** Finished in THIS result (a wait mail entry). */
  inResult: boolean;
}

export interface ControlModel {
  /** `undefined` = no recognisable agent list. */
  rows?: ControlRow[];
  queued: number;
  /** A roster array arrived as a string (the store's 20-item array cap). */
  truncated?: boolean;
}

/** Producer status words; any other word on a progress line reads as running. */
const PRODUCER_STATUSES: ReadonlySet<string> = new Set(["queued", "running", "completed", "idle", "stopped", "error", "aborted"]);
/** `bg-x: running (type — task) …` — anchored, no nested quantifiers (linear time). */
const PROGRESS_LINE = /^(bg-[\w-]+): (\w+)(?: \(([^()]*)\))?/;

/** Status records of a blocking wait's progress ids, read from the tool text (D2). */
function progressRecords(ids: readonly string[], text: string | undefined): Data[] {
  const lines = new Map<string, Data>();
  for (const line of (text ?? "").split("\n")) {
    const m = PROGRESS_LINE.exec(line.trim());
    if (!m || lines.has(m[1])) continue;
    const [type, ...task] = (m[3] ?? "").split(" — ");
    lines.set(m[1], {
      id: m[1],
      status: PRODUCER_STATUSES.has(m[2]) ? m[2] : "running",
      ...(str(type?.trim()) ? { subagent_type: type.trim() } : {}),
      ...(str(task.join(" — ").trim()) ? { description: task.join(" — ").trim() } : {}),
    });
  }
  return ids.map((id) => lines.get(id) ?? { id, status: "running" });
}

/** Ids the call names, or `undefined` for every agent. */
function scopeOf(input: Data): string[] | undefined {
  if (Array.isArray(input.ids)) {
    const ids = input.ids.filter((x): x is string => typeof x === "string" && !!x);
    return ids.length ? ids : undefined;
  }
  return str(input.id) ? [input.id as string] : undefined;
}

/** A progress record plus the agent id its `bg-` id resolves to (Open rule), when one does. */
function withResolvedAgentId(r: Data, subagents: ReadonlyMap<string, SubagentState>): Data {
  if (str(r.agentId)) return r;
  const agentId = resolveOpenAgent(subagents, { bgId: str(r.id) });
  return agentId ? { ...r, agentId } : r;
}

/** Canonical identity of a result agent record. */
const canonOf = (r: Data): string => str(r.agentId) ?? str(r.id) ?? "";

/**
 * Records a call scope selects (design D7): a scope id matches a record when it equals its
 * `id` / `agentId`, or is a prefix of exactly one record's `id` / `agentId` (deduplicated
 * by canonical agent). An ambiguous prefix matches nothing.
 */
export function scopeMatch(records: readonly Data[], scope: readonly string[]): Set<Data> {
  const out = new Set<Data>();
  for (const s of scope) {
    const exact = records.filter((r) => r.id === s || r.agentId === s);
    if (exact.length) {
      for (const r of exact) out.add(r);
      continue;
    }
    const byCanon = new Map<string, Data>();
    for (const r of records) {
      const hit = str(r.id)?.startsWith(s) || str(r.agentId)?.startsWith(s);
      if (hit && !byCanon.has(canonOf(r))) byCanon.set(canonOf(r), r);
    }
    if (byCanon.size === 1) out.add([...byCanon.values()][0]);
  }
  return out;
}

const LIVE_STATE: Record<BackgroundRowState, RosterState> = {
  queued: "queued",
  running: "running",
  asking: "asking",
  completed: "done",
  stopped: "stopped",
  failed: "failed",
};

/** Mail entries of a `wait` snapshot keyed by `bg-` id. */
interface MailIndex {
  question: Map<string, Data>;
  outcome: Map<string, Data>;
}
function mailIndex(details: Data): MailIndex {
  const idx: MailIndex = { question: new Map(), outcome: new Map() };
  for (const e of recs(details.entries) ?? []) {
    const id = str(e.id);
    if (!id || e.kind === undefined) continue;
    if (e.kind === "question") idx.question.set(id, e);
    else idx.outcome.set(id, e);
  }
  return idx;
}

/** Roster view of one agent record (wait/list/progress). */
function agentView(
  r: Data,
  subagents: ReadonlyMap<string, SubagentState>,
  mail: MailIndex,
  blocking: boolean,
): RosterView {
  const bgId = str(r.id);
  const agentId = str(r.agentId);
  const openAgentId = resolveOpenAgent(subagents, { agentId, bgId: bgId ?? agentId });
  const sub = openAgentId ? subagents.get(openAgentId) : undefined;
  const recState = rosterStateOf(r.status, r.asking !== undefined && r.asking !== false);
  const snapshotFinal = FINISHED_STATES.has(recState);
  let state: RosterState = recState;
  let activity = str(r.activity);
  // Snapshot authority: a finished record keeps its own state. Live state drives
  // only rows the snapshot shows as live (or does not know).
  let liveView: ReturnType<typeof viewOfSubagent> | undefined;
  if (!snapshotFinal && sub) {
    liveView = viewOfSubagent(sub);
    state = LIVE_STATE[liveView.state];
    // A finished call keeps the record's question when live state has none; a blocking
    // wait follows live state (an answer moves the row back to running).
    if (!blocking && recState === "asking" && state === "running") state = "asking";
    if (blocking && liveView.state === "running") activity = liveView.latest ?? activity;
  }
  const title = sub?.displayName ?? str(r.subagent_type) ?? (sub ? typeLabel(sub) : undefined) ?? bgId ?? agentId ?? "?";
  const view: RosterView = {
    key: openAgentId ?? agentId ?? bgId ?? title,
    bgId: bgId ?? agentId,
    title,
    type: str(r.subagent_type) ?? sub?.type,
    task: str(r.description) ?? (sub?.description || undefined),
    state,
    openAgentId,
    activity: state === "running" ? activity : undefined,
    stats: {
      run: num(r.run),
      turns: num(r.turns),
      tokens: str(r.tokens),
      durationMs: num(r.durationMs),
      cwd: str(r.cwd),
    },
  };
  // A miss record (`{ id, status: "not_found" | "not_alive" | … }`) shows its word.
  const word = str(r.status);
  if (state === "unknown" && word && Object.hasOwn(BG_RESULT, word)) view.resultWord = word;
  if (state === "asking") {
    const q = bgId ? mail.question.get(bgId) : undefined;
    const parsed = parseAskLine(r.asking);
    const liveAsk = sub ? (sub as { asking?: { questionId?: string; question?: string } }).asking : undefined;
    view.question = {
      text: str(q?.text) ?? parsed.question ?? liveAsk?.question,
      id: str(q?.question_id) ?? parsed.questionId ?? liveAsk?.questionId,
    };
  }
  if (snapshotFinal) {
    const mailOut = bgId ? mail.outcome.get(bgId) : undefined;
    const failed = state === "failed";
    const text = failed ? (str(r.error) ?? str(r.result) ?? str(mailOut?.text)) : (str(r.result) ?? str(mailOut?.text));
    if (text) view.outcome = { text, failed };
  } else if (blocking && sub && liveView && FINISHED_STATES.has(state)) {
    // No terminal snapshot while the wait blocks: the outcome comes from the same live
    // observation as the state. After the call ended the live run may be a later one, and
    // plugin state carries no run number to compare, so a replay never borrows it.
    const failed = state === "failed";
    const text = failed ? (str(sub.error) ?? str(sub.result)) : str(sub.result);
    if (text) view.outcome = { text, failed };
  }
  return view;
}

/**
 * Build the row model of one `wait` / `list` call. Pure: `subagents` is the session's
 * plugin map (dual-indexed). `text` is read for progress lines only while `blocking`.
 */
export function buildControlModel(
  input: Data,
  details: Data | undefined,
  subagents: ReadonlyMap<string, SubagentState>,
  text?: string,
  blocking?: boolean,
): ControlModel {
  if (!details) return { queued: 0 };
  if (typeof details.agents === "string" || (typeof details.progress === "string" && !Array.isArray(details.agents)))
    return { queued: 0, truncated: true };
  const records = recs(details.agents);
  const progress = Array.isArray(details.progress) ? details.progress.filter((x): x is string => typeof x === "string") : undefined;
  if (!records && !progress) return { queued: 0 };

  // An ended wait without final details knows only the ids (→ Unknown unless resolved).
  let list: Data[] = records ?? (blocking ? progressRecords(progress ?? [], text) : (progress ?? []).map((id) => ({ id })));
  // Progress names agents by `bg-` id only: add the resolved agent id so an agent-id scope matches.
  if (!records) list = list.map((r) => withResolvedAgentId(r, subagents));
  const scope = scopeOf(input);
  if (scope) {
    const chosen = scopeMatch(list, scope);
    list = list.filter((r) => chosen.has(r));
  }
  const mail = mailIndex(details);
  const finishedIds = new Set(mail.outcome.keys());

  const rows: ControlRow[] = [];
  let queued = 0;
  const seen = new Set<string>();
  for (const r of list) {
    const view = agentView(r, subagents, mail, blocking === true);
    if (seen.has(view.key)) continue;
    seen.add(view.key);
    if (view.state === "queued") {
      queued++;
      continue;
    }
    const bgId = str(r.id);
    const agentId = str(r.agentId);
    rows.push({ key: view.key, view, inResult: (!!bgId && finishedIds.has(bgId)) || (!!agentId && finishedIds.has(agentId)) });
  }
  return { rows: orderRows(rows), queued };
}

/** One row per `details.results` entry, in order (design D7); never filtered by scope. */
export function buildResultRows(details: Data, subagents: ReadonlyMap<string, SubagentState>): RosterView[] {
  const records = recs(details.agents) ?? [];
  return (recs(details.results) ?? []).map((r, i) => {
    const bgId = str(r.id) ?? "?";
    const record = records.find((x) => x.id === bgId || x.agentId === bgId);
    const agentId = str(record?.agentId);
    const openAgentId = resolveOpenAgent(subagents, { agentId, bgId });
    const sub = openAgentId ? subagents.get(openAgentId) : undefined;
    const word = str(r.result) ?? str(r.outcome) ?? "unknown";
    const qid = str(r.question_id);
    return {
      key: `${bgId}-${qid ?? ""}-${i}`,
      bgId,
      title: sub?.displayName ?? str(record?.subagent_type) ?? (sub ? typeLabel(sub) : undefined) ?? bgId,
      type: str(record?.subagent_type) ?? sub?.type,
      task: str(record?.description) ?? (sub?.description || undefined),
      state: "unknown",
      resultWord: word,
      questionRef: qid,
      openAgentId,
    };
  });
}

/**
 * asking → finished in this result → running → older finished; within a group, the listed
 * order (stable). Frames never reorder: a row moves only when its group changes.
 */
function orderRows(rows: ControlRow[]): ControlRow[] {
  const rank = (r: ControlRow) =>
    r.view.state === "asking" ? 0 : FINISHED_STATES.has(r.view.state) && r.inResult ? 1 : r.view.state === "running" ? 2 : 3;
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
    .map(({ r }) => r);
}

const SUMMARY_ORDER: Array<[RosterState, string, string]> = [
  ["asking", "rowSummaryAsking", "{count} asking"],
  ["done", "rowSummaryDone", "{count} done"],
  ["stopped", "rowSummaryStopped", "{count} stopped"],
  ["failed", "rowSummaryFailed", "{count} failed"],
  ["aborted", "rowSummaryAborted", "{count} aborted"],
  ["running", "rowSummaryRunning", "{count} running"],
  ["unknown", "rowSummaryUnknown", "{count} unknown"],
];

const ACTIONS: Record<string, { icon: string; key: string; verb: string }> = {
  wait: { icon: mdiTimerSandEmpty, key: "verbWait", verb: "Wait" },
  list: { icon: mdiFormatListBulleted, key: "verbList", verb: "List" },
  steer: { icon: mdiSteering, key: "verbSteer", verb: "Steer" },
  reply: { icon: mdiReplyOutline, key: "verbReply", verb: "Reply" },
  cancel: { icon: mdiCloseOctagonOutline, key: "verbCancel", verb: "Cancel" },
  messages: { icon: mdiMessageTextOutline, key: "verbMessages", verb: "Messages" },
};

const CARD_BTN =
  "focus-ring inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]";
const LIST_CLASS = "grid gap-0.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1.5";
const NOTE_CLASS = "mt-1.5 px-1 text-[11px] text-[var(--text-tertiary)]";

/** The tool's text result, preformatted (fallback). */
function PlainResult({ text }: { text: string | undefined }) {
  return (
    <pre data-testid="agent-control-plain" className="whitespace-pre-wrap break-words text-xs text-[var(--text-secondary)]">
      {text ?? ""}
    </pre>
  );
}

function Note({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className={NOTE_CLASS}>
      {children}
    </div>
  );
}

function ErrorCallout({ text, managed }: { text: string | undefined; managed: boolean }) {
  const t = useT();
  return (
    <div
      data-testid="agent-control-error"
      className="flex gap-2 rounded-md border border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] px-2.5 py-2 text-xs text-[var(--severity-error-fg)]"
    >
      <Icon path={mdiAlertCircleOutline} size={0.6} className="mt-px shrink-0" aria-hidden="true" />
      <div className="min-w-0 whitespace-pre-wrap break-words text-[var(--text-primary)]">
        {text ?? ""}
        {managed && (
          <div data-testid="agent-control-managed-child" className="mt-0.5 text-[var(--text-secondary)]">
            {t("controlManagedChild", undefined, "Managed by another plugin; use its view.")}
          </div>
        )}
      </div>
    </div>
  );
}

/** Elapsed share of a blocking wait's budget; static under reduced motion. */
function WaitBudget({ startedAt, timeoutS }: { startedAt: number; timeoutS: number }) {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  const pct = Math.min(100, (elapsed / timeoutS) * 100);
  return (
    <div data-testid="agent-control-budget" className="mt-1.5 px-1" title={t("controlBudgetTitle", { s: timeoutS }, "Waiting up to {s}s; nothing is cancelled when it runs out")}>
      <div className="h-1 overflow-hidden rounded-full bg-[var(--bg-tertiary)]">
        <div
          className="h-full rounded-full bg-[var(--status-working)] transition-[width] duration-1000 ease-linear motion-reduce:transition-none"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div data-testid="agent-control-budget-text" className="mt-0.5 text-[11px] tabular-nums text-[var(--text-tertiary)]">
        {t("controlBudget", { elapsed, timeout: timeoutS }, "{elapsed}s of {timeout}s")}
      </div>
    </div>
  );
}

/** Effective wait timeout: `timeout_s` (> 0), default 300, at most 600. */
export function effectiveTimeoutS(input: Data): number {
  const v = num(input.timeout_s);
  return Math.min(v !== undefined && v > 0 ? v : WAIT_DEFAULT_S, WAIT_MAX_S);
}

function MessagesBody({ details, text, sessionId }: { details: Data | undefined; text: string | undefined; sessionId: string | undefined }) {
  const t = useT();
  const subagents = useSessionSubagents(sessionId ?? "");
  const entries = Array.isArray(details?.entries) ? (details.entries as unknown[]) : undefined;
  if (entries && entries.length > 0) {
    const from = num(details?.from) ?? 0;
    const total = num(details?.total);
    const status = str(details?.status);
    return (
      <div data-testid="agent-control-messages">
        <div data-testid="agent-control-messages-header" className="px-1 text-[11px] tabular-nums text-[var(--text-tertiary)]">
          {t("controlEntriesRange", { from, to: from + entries.length - 1, total: total ?? entries.length }, "entries {from}–{to} of {total}")}
          {str(details?.id) && (
            <>
              {" · "}
              <span className="font-mono">{str(details?.id)}</span>
            </>
          )}
          {status && ` · ${status}`}
        </div>
        <EntryList entries={entries} from={from} testId="agent-control-entries" />
      </div>
    );
  }
  if (entries) {
    const total = num(details?.total) ?? 0;
    return (
      <Note testId="agent-control-messages-empty">
        {total === 0 ? t("controlNoEntries", undefined, "No entries") : t("controlNoEntriesInRange", undefined, "No entries in this range")}
      </Note>
    );
  }
  const bgId = str(details?.id);
  const openAgentId = resolveOpenAgent(subagents, { agentId: str(details?.agentId), bgId });
  return (
    <>
      <PlainResult text={text} />
      <div data-testid="agent-control-entries-unavailable" className={`${NOTE_CLASS} flex items-center gap-2`}>
        <span>{t("controlEntriesUnavailable", undefined, "Entries not available here")}</span>
        {sessionId && openAgentId ? (
          <Link
            href={`/session/${encodeURIComponent(sessionId)}/subagent/${encodeURIComponent(openAgentId)}`}
            data-testid="roster-open"
            className="focus-ring ml-auto inline-flex items-center gap-1 rounded px-1 font-medium text-[var(--accent-text)] hover:underline"
          >
            <Icon path={mdiOpenInNew} size={0.5} aria-hidden="true" />
            {t("dockOpen", undefined, "Open")}
          </Link>
        ) : null}
      </div>
    </>
  );
}

function WaitFooter({ details, input }: { details: Data; input: Data }) {
  const t = useT();
  const lines: Array<[string, string]> = [];
  if (details.timedOut === true)
    lines.push([
      "timedOut",
      t("controlTimedOut", { s: effectiveTimeoutS(input) }, "No news within {s}s · nothing was cancelled"),
    ]);
  if (details.interrupted === true) lines.push(["interrupted", t("controlInterrupted", undefined, "Wait interrupted · nothing was cancelled")]);
  if (details.nothingToWait === true && input.until !== "none")
    lines.push(["nothingToWait", t("controlNothingToWait", undefined, "Nothing to wait for: nothing queued, running, asking or unread")]);
  const clamped = num(details.clampedTimeoutS);
  if (clamped !== undefined) lines.push(["clamped", t("controlClamped", { s: clamped }, "timeout_s clamped to {s}s")]);
  if (!lines.length) return null;
  return (
    <>
      {lines.map(([k, text]) => (
        <div
          key={k}
          data-testid="agent-control-footer"
          data-flag={k}
          className="mt-2 flex items-center gap-1.5 border-t border-[var(--border-subtle)] px-1 pt-1.5 text-[11px] text-[var(--text-tertiary)]"
        >
          <Icon path={mdiClockOutline} size={0.5} aria-hidden="true" />
          {text}
        </div>
      ))}
    </>
  );
}

export function AgentControlRenderer({ toolInput, toolDetails, result, status, sessionId, context, startedAt }: Props) {
  const t = useT();
  const sid = context?.sessionId ?? sessionId;
  const subagents = useSessionSubagents(sid);
  const blocking = status === "running";
  const input = toolInput ?? {};
  const action = str(input.action) ?? "";
  const isError = status === "error";
  const isMessages = action === "messages";
  const hasResults = Array.isArray(toolDetails?.results);
  const resultsTruncated = typeof toolDetails?.results === "string";
  const model = useMemo(
    () => (isMessages || hasResults ? { queued: 0 } : buildControlModel(toolInput ?? {}, toolDetails, subagents, result, blocking)),
    [isMessages, hasResults, toolInput, toolDetails, subagents, result, blocking],
  );
  const resultRows = useMemo(
    () => (hasResults && toolDetails && !isMessages ? buildResultRows(toolDetails, subagents) : undefined),
    [hasResults, toolDetails, isMessages, subagents],
  );
  const [showAll, setShowAll] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const truncated = !isMessages && (model.truncated === true || resultsTruncated);
  const managed = toolDetails?.reason === "managed_child";
  // Nothing recognisable: the plain text (an error still renders as the callout). A
  // blocking wait keeps the card so its budget bar shows.
  const plainOnly = !isError && !isMessages && !resultRows && !model.rows && !truncated;
  const budget = blocking && action === "wait" && typeof startedAt === "number";
  const footer =
    !blocking &&
    action === "wait" &&
    (toolDetails?.timedOut === true ||
      toolDetails?.interrupted === true ||
      toolDetails?.nothingToWait === true ||
      typeof toolDetails?.clampedTimeoutS === "number");
  if (plainOnly && !budget && !footer) return <PlainResult text={result} />;

  const rows = model.rows ?? [];
  const running = rows.filter((r) => r.view.state === "running");
  const shownRunning = showAll ? running : running.slice(0, RUNNING_CAP);
  const hiddenRunning = running.length - shownRunning.length;
  const total = rows.length + model.queued;
  const counts = new Map<RosterState, number>();
  for (const r of rows) counts.set(r.view.state, (counts.get(r.view.state) ?? 0) + 1);
  const summary = SUMMARY_ORDER.filter(([s]) => counts.get(s)).map(([s, key, fb]) => ({
    state: s as string,
    text: t(key, { count: counts.get(s) ?? 0 }, fb),
  }));
  if (model.queued > 0) summary.push({ state: "queued", text: t("rowSummaryQueued", { count: model.queued }, "{count} queued") });
  // Per-state counts above 3 agents; queued agents (never rows) are always counted.
  const shownSummary = total > SUMMARY_ABOVE ? summary : summary.filter((s) => s.state === "queued");
  const scope = scopeOf(input);
  const scopeText = scope
    ? scope.length === 1
      ? scope[0]
      : t("controlScopeAgents", { count: scope.length }, "{count} agents")
    : t("controlScopeAll", undefined, "all agents");
  // Only rows whose agent resolves (Open rule) can be stopped.
  const stoppable = running.filter((r) => r.view.openAgentId);
  const stopAll = () => {
    setConfirming(false);
    if (!sid) return;
    for (const r of stoppable) void requestSubagentStop(sid, r.view.openAgentId!);
  };
  const verb = ACTIONS[action];
  const roster = !isMessages && !resultRows && !truncated && model.rows;

  return (
    <div className="text-xs" data-testid="agent-control" data-action={action}>
      <div
        data-testid="agent-control-header"
        className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-1 pb-2 text-[var(--text-secondary)]"
      >
        <span
          data-testid="agent-control-verb"
          className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-tertiary)] px-1.5 py-0.5 font-semibold text-[var(--text-primary)]"
        >
          {verb && <Icon path={verb.icon} size={0.55} aria-hidden="true" />}
          {verb ? t(verb.key, undefined, verb.verb) : action || "AgentControl"}
        </span>
        <span className="text-[var(--text-tertiary)]">{scopeText}</span>
        {roster && shownSummary.length > 0 && (
          <span data-testid="agent-control-summary" className="ml-2 text-[var(--text-tertiary)] max-md:order-last max-md:ml-0 max-md:w-full">
            {shownSummary.map((s, i) => (
              <span key={s.state}>
                {i > 0 && " · "}
                <span className={s.state === "asking" ? "text-[var(--severity-warning-fg)]" : undefined}>{s.text}</span>
              </span>
            ))}
          </span>
        )}
        {roster && total === 0 && <span className="text-[var(--text-tertiary)]">{t("controlNoAgents", undefined, "no agents")}</span>}
        {roster && stoppable.length >= 2 && sid && (
          <span className="ml-auto inline-flex items-center gap-1 whitespace-nowrap">
            {confirming ? (
              <>
                <span>{t("controlStopAllConfirm", { count: stoppable.length }, "Stop {count} running?")}</span>
                <button type="button" className={CARD_BTN} onClick={stopAll}>
                  {t("controlStopAll", undefined, "Stop all")}
                </button>
                <button type="button" className={CARD_BTN} onClick={() => setConfirming(false)}>
                  {t("controlCancel", undefined, "Cancel")}
                </button>
              </>
            ) : (
              <button type="button" className={CARD_BTN} onClick={() => setConfirming(true)}>
                {t("controlStopAllRunning", undefined, "Stop all running")}
              </button>
            )}
          </span>
        )}
      </div>
      {isError && <ErrorCallout text={result} managed={managed} />}
      {!isError && isMessages && <MessagesBody details={toolDetails} text={result} sessionId={sid} />}
      {truncated && !isError && (
        <>
          <PlainResult text={result} />
          <Note testId="agent-control-too-many">{t("controlTooMany", undefined, "Too many agents to list here")}</Note>
        </>
      )}
      {resultRows && resultRows.length > 0 && (
        <div className={`${LIST_CLASS} ${isError ? "mt-1.5" : ""}`} style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
          {resultRows.map((v) => (
            <RosterRow key={v.key} sessionId={sid} view={v} />
          ))}
        </div>
      )}
      {roster && rows.length > 0 && (
        <div className={`${LIST_CLASS} ${isError ? "mt-1.5" : ""}`} style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
          {rows.map((r) => {
            if (r.view.state !== "running") return <RosterRow key={r.key} sessionId={sid} view={r.view} />;
            if (!shownRunning.includes(r)) return null;
            return <RosterRow key={r.key} sessionId={sid} view={r.view} compact />;
          })}
          {hiddenRunning > 0 && (
            <div data-testid="agent-control-more" className="flex items-center px-1.5 py-1 text-[11px] text-[var(--text-tertiary)]">
              {t("controlMoreRunning", { count: hiddenRunning }, "{count} more running")}
              <button type="button" className={`ml-auto ${CARD_BTN}`} onClick={() => setShowAll(true)}>
                {t("controlShowAll", undefined, "Show all")}
              </button>
            </div>
          )}
        </div>
      )}
      {plainOnly && <PlainResult text={result} />}
      {budget && typeof startedAt === "number" && <WaitBudget startedAt={startedAt} timeoutS={effectiveTimeoutS(input)} />}
      {!blocking && action === "wait" && toolDetails && <WaitFooter details={toolDetails} input={input} />}
    </div>
  );
}
