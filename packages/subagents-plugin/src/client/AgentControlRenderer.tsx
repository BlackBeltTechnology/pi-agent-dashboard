/**
 * AgentControlRenderer — the plugin's `tool-renderer` claim for the producer's
 * `AgentControl` tool (pi-dashboard-subagents ≥ 0.8.0).
 *
 * One `BackgroundAgentRow` per agent the call names (`toolInput.ids` / `id`; none or
 * `"all"` = every agent), read from the tool's `details`:
 *   - `wait` / `list`: `details.agents` (producer `statusOf` / list rows);
 *   - `wait` progress (while blocking): `details.progress` ids; an id no row resolves takes
 *     its status, type and task from the tool text's progress line, else renders running;
 *   - `steer` / `reply` / `cancel`: `details.results[].id`.
 * Ids resolve through `details.agents`, then the plugin state's `backgroundId`, then an
 * agent id or name. Unresolved → a minimal row titled with the id and its result text.
 * Name, task and live line come from plugin state (a running row stays live after the
 * tool returned); `details` fills what state lacks.
 *
 * Order: asking → finished in this result → running → older finished; within a group,
 * the order the result lists the agents (a row moves only when its group changes). Queued agents are not rows; the header counts them. Running rows render
 * one line each, capped at 5 with "N more running · Show all". "Stop all running"
 * (≥ 2 running listed) confirms inline, then calls `requestSubagentStop` per agent.
 * `messages`, and any result without an agent list, render the tool text preformatted.
 *
 * See change: background-subagent-ux (D5).
 * See change: fix-background-subagent-ux-regressions (D2, D2b).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { SlotProps } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { useMemo, useState } from "react";
import { parseAskLine } from "../ask-line.js";
import type { SubagentState } from "../subagent-types.js";
import {
  BackgroundAgentRow,
  type BackgroundAgentView,
  type BackgroundRowState,
  viewOfSubagent,
} from "./BackgroundAgentRow.js";
import { useSessionSubagents } from "./pluginState.js";
import type { PluginSubagentState } from "./sessionEventReducer.js";
import { requestSubagentStop } from "./subagentStop.js";

type Props = SlotProps<"tool-renderer">;
type Data = Record<string, unknown>;

/** The claimed tool's name (an identifier, not UI copy). */
const TOOL_NAME = "AgentControl";

/** Running rows shown before "N more running · Show all". */
export const RUNNING_CAP = 5;
/** The header shows a per-state summary above this many agents. */
const SUMMARY_ABOVE = 3;

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const rec = (v: unknown): Data | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Data) : undefined);
const firstLine = (s: string | undefined): string | undefined => s?.trim().split("\n")[0]?.trim() || undefined;

export interface ControlRow {
  key: string;
  view: BackgroundAgentView;
  /** Finished in THIS result (a wait entry, or a steer/reply/cancel result). */
  inResult: boolean;
}

export interface ControlModel {
  /** `undefined` = no recognisable agent list → plain-text fallback. */
  rows?: ControlRow[];
  queued: number;
}

/** Row state of a producer status record (`statusOf` / list row). */
function stateOfRecord(r: Data): BackgroundRowState {
  switch (r.status) {
    case "queued":
      return "queued";
    case "running":
      return r.asking ? "asking" : "running";
    case "completed":
    case "idle":
      return "completed";
    case "stopped":
      return "stopped";
    case "error":
    case "aborted":
      return "failed";
    default:
      return "stopped";
  }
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

/**
 * Build the row model of one AgentControl call. Pure: `subagents` is the session's plugin
 * map (dual-indexed; looked up by key only). `text` is the tool's text result; it is read
 * for progress lines only while `blocking` (the call is still running).
 */
export function buildControlModel(
  input: Data,
  details: Data | undefined,
  subagents: ReadonlyMap<string, SubagentState>,
  text?: string,
  blocking?: boolean,
): ControlModel {
  const action = str(input.action);
  if (!details || action === "messages") return { queued: 0 };
  const records = Array.isArray(details.agents) ? (details.agents.map(rec).filter(Boolean) as Data[]) : undefined;
  const results = Array.isArray(details.results) ? (details.results.map(rec).filter(Boolean) as Data[]) : undefined;
  const progress = Array.isArray(details.progress) ? details.progress.filter((x): x is string => typeof x === "string") : undefined;
  if (!records && !results && !progress) return { queued: 0 };

  const textRecords = !records && !results && progress && blocking ? progressRecords(progress, text) : undefined;
  const recordOf = (id: string) => (records ?? textRecords)?.find((r) => r.id === id || r.agentId === id);
  const distinct = new Map<string, SubagentState>();
  for (const s of subagents.values()) if (!distinct.has(s.id)) distinct.set(s.id, s);
  const subOf = (id: string, r?: Data): SubagentState | undefined => {
    const agentId = str(r?.agentId);
    if (agentId && subagents.get(agentId)) return subagents.get(agentId);
    for (const s of distinct.values()) if ((s as PluginSubagentState).backgroundId === id) return s;
    if (subagents.get(id)) return subagents.get(id);
    for (const s of distinct.values()) if (s.displayName === id || s.type === id) return s;
    return undefined;
  };

  // Which ids this call lists, and which finished in this result.
  let ids: string[];
  const inResult = new Set<string>();
  if (results) {
    ids = results.map((r) => str(r.id)).filter((x): x is string => !!x);
    for (const id of ids) inResult.add(id);
  } else if (records) {
    ids = records.map((r) => str(r.id) ?? str(r.agentId)).filter((x): x is string => !!x);
    const entries = Array.isArray(details.entries) ? (details.entries.map(rec).filter(Boolean) as Data[]) : [];
    for (const e of entries) if (e.kind !== "question" && str(e.id)) inResult.add(e.id as string);
  } else {
    ids = progress ?? [];
  }
  const scope = scopeOf(input);
  if (scope) {
    const wanted = (id: string) => {
      const r = recordOf(id);
      return scope.some((s) => s === id || (r && (s === r.id || s === r.agentId)));
    };
    ids = ids.filter(wanted);
  }

  const rows: ControlRow[] = [];
  let queued = 0;
  const seen = new Set<string>();
  for (const id of ids) {
    const r = recordOf(id);
    const sub = subOf(id, r);
    const key = sub?.id ?? id;
    if (seen.has(key)) continue;
    seen.add(key);
    const result = results?.find((x) => x.id === id);
    let view: BackgroundAgentView;
    if (sub) {
      view = viewOfSubagent(sub);
      if (r) {
        const stateFromRecord = stateOfRecord(r);
        if (view.state === "running" && stateFromRecord === "asking") view = { ...view, state: "asking", latest: undefined };
        view = {
          ...view,
          task: view.task ?? str(r.description),
          latest:
            view.latest ??
            (view.state === "asking"
              ? parseAskLine(r.asking).question
              : view.state === "completed"
                ? firstLine(str(r.result))
                : view.state === "failed"
                  ? firstLine(str(r.error) ?? str(r.result))
                  : undefined),
        };
      }
    } else if (r) {
      const state = stateOfRecord(r);
      view = {
        agentId: str(r.agentId),
        title: str(r.subagent_type) ?? id,
        task: str(r.description),
        state,
        durationMs: typeof r.durationMs === "number" ? r.durationMs : undefined,
        queuePos: typeof r.queuePosition === "number" ? r.queuePosition : undefined,
        latest:
          state === "asking"
            ? parseAskLine(r.asking).question
            : state === "failed"
              ? firstLine(str(r.error) ?? str(r.result))
              : state === "completed"
                ? firstLine(str(r.result))
                : str(r.activity),
      };
    } else {
      view = { title: id, state: "stopped", latest: str(result?.result) };
    }
    if (view.state === "queued") {
      queued++;
      continue;
    }
    rows.push({
      key,
      view,
      inResult: inResult.has(id) || (sub?.id !== undefined && inResult.has(sub.id)),
    });
  }
  return { rows: orderRows(rows), queued };
}

const FINISHED: ReadonlySet<BackgroundRowState> = new Set(["completed", "stopped", "failed"]);

/**
 * asking → finished in this result → running → older finished; within a group, the listed
 * order (stable). Frames never reorder: a row moves only when its group changes.
 */
function orderRows(rows: ControlRow[]): ControlRow[] {
  const rank = (r: ControlRow) =>
    r.view.state === "asking" ? 0 : FINISHED.has(r.view.state) && r.inResult ? 1 : r.view.state === "running" ? 2 : 3;
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
    .map(({ r }) => r);
}

const SUMMARY_ORDER: Array<[BackgroundRowState, string, string]> = [
  ["asking", "rowSummaryAsking", "{count} asking"],
  ["completed", "rowSummaryDone", "{count} done"],
  ["stopped", "rowSummaryStopped", "{count} stopped"],
  ["failed", "rowSummaryFailed", "{count} failed"],
  ["running", "rowSummaryRunning", "{count} running"],
];

const CARD_BTN =
  "focus-ring inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]";

/** The tool's text result, preformatted (fallback). */
function PlainResult({ text }: { text: string | undefined }) {
  return (
    <pre data-testid="agent-control-plain" className="whitespace-pre-wrap break-words text-xs text-[var(--text-secondary)]">
      {text ?? ""}
    </pre>
  );
}

export function AgentControlRenderer({ toolInput, toolDetails, result, status, sessionId, context }: Props) {
  const t = useT();
  const sid = context?.sessionId ?? sessionId;
  const subagents = useSessionSubagents(sid);
  const blocking = status === "running";
  const model = useMemo(
    () => buildControlModel(toolInput ?? {}, toolDetails, subagents, result, blocking),
    [toolInput, toolDetails, subagents, result, blocking],
  );
  const [showAll, setShowAll] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (!model.rows) return <PlainResult text={result} />;

  const rows = model.rows;
  const running = rows.filter((r) => r.view.state === "running");
  const shownRunning = showAll ? running : running.slice(0, RUNNING_CAP);
  const hiddenRunning = running.length - shownRunning.length;
  const total = rows.length + model.queued;
  const counts = new Map<BackgroundRowState, number>();
  for (const r of rows) counts.set(r.view.state, (counts.get(r.view.state) ?? 0) + 1);
  const summary = SUMMARY_ORDER.filter(([s]) => counts.get(s)).map(([s, key, fb]) => ({
    state: s,
    text: t(key, { count: counts.get(s) ?? 0 }, fb),
  }));
  if (model.queued > 0) summary.push({ state: "queued", text: t("rowSummaryQueued", { count: model.queued }, "{count} queued") });
  // Per-state counts above 3 agents; queued agents (never rows) are always counted.
  const shownSummary = total > SUMMARY_ABOVE ? summary : summary.filter((s) => s.state === "queued");
  const action = str(toolInput?.action) ?? "";
  const scope = scopeOf(toolInput ?? {});
  const scopeText = scope
    ? scope.length === 1
      ? scope[0]
      : t("controlScopeAgents", { count: scope.length }, "{count} agents")
    : t("controlScopeAll", undefined, "all agents");
  const stoppable = running.filter((r) => r.view.agentId);
  const stopAll = () => {
    setConfirming(false);
    if (!sid) return;
    for (const r of stoppable) void requestSubagentStop(sid, r.view.agentId!);
  };

  return (
    <div className="text-xs" data-testid="agent-control">
      <div
        data-testid="agent-control-header"
        className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-1 pb-2 text-[var(--text-secondary)]"
      >
        <span className="font-medium text-[var(--text-primary)]">{TOOL_NAME}</span>
        <span>{action}</span>
        <span className="text-[var(--text-tertiary)]">{scopeText}</span>
        {shownSummary.length > 0 && (
          <span data-testid="agent-control-summary" className="ml-2 text-[var(--text-tertiary)] max-md:order-last max-md:ml-0 max-md:w-full">
            {shownSummary.map((s, i) => (
              <span key={s.state}>
                {i > 0 && " · "}
                <span className={s.state === "asking" ? "text-[var(--severity-warning-fg)]" : undefined}>{s.text}</span>
              </span>
            ))}
          </span>
        )}
        {total === 0 && <span className="text-[var(--text-tertiary)]">{t("controlNoAgents", undefined, "no agents")}</span>}
        {stoppable.length >= 2 && sid && (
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
      {rows.length > 0 && (
        <div
          className="grid gap-0.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1.5"
          style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
        >
          {rows.map((r) => {
            if (r.view.state !== "running") return <BackgroundAgentRow key={r.key} sessionId={sid} view={r.view} />;
            if (!shownRunning.includes(r)) return null;
            return <BackgroundAgentRow key={r.key} sessionId={sid} view={r.view} oneLine />;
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
    </div>
  );
}
