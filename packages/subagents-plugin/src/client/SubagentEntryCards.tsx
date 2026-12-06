/**
 * The plugin's `custom-entry-renderer` claims for the producer's chat entries
 * (pi-dashboard-subagents 0.8.x):
 *   - `subagents:mail` → `SubagentMailCard`: "Background subagent updates · N events", then one
 *     `RosterRow` per event parsed from the producer's `render()` text.
 *   - `subagents:run`  → `SubagentRunCard`: "Background run ended · run N" with one `RosterRow`;
 *     "Show run details" loads the full persisted entry through the slot's payload seam.
 *
 * The body is producer/model-influenced text (untrusted): parsed with anchored line regexes
 * in linear time. Questions, ids and headers render as text nodes; outcomes only through
 * the host markdown primitive (`OutcomeBlock`). Producer hint lines (`  → continue it:` /
 * `  → reply now:` + `AgentControl(`) and the "answer all at once" line are addressed to the
 * model and dropped. A body that does not parse renders verbatim, preformatted.
 *
 * See change: background-subagent-ux (D6).
 * See change: add-designed-subagent-cards (D3, D5, D6).
 */
import { useT, useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { CustomEntryRendererProps } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { mdiBellOutline, mdiChevronDown, mdiChevronUp, mdiTimerSandEmpty } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useState } from "react";
import type { SubagentState } from "../subagent-types.js";
import { typeLabel } from "./BackgroundAgentRow.js";
import { useSessionSubagents } from "./pluginState.js";
import {
  EntryList,
  OutcomeBlock,
  RosterRow,
  type RosterState,
  type RosterStats,
  type RosterView,
  resolveOpenAgent,
  STORE_CUT_RE,
} from "./RosterRow.js";

type Data = Record<string, unknown>;
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const rec = (v: unknown): Data | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Data) : undefined);

/** One parsed mail event. */
export interface MailEvent {
  bgId: string;
  state: Extract<RosterState, "asking" | "done" | "stopped" | "failed">;
  run?: number;
  cwd?: string;
  /** Outcome summary (all lines) or question text. */
  text?: string;
  questionId?: string;
  /** Question without its closing quote. */
  partial?: boolean;
}

const BLOCKED_RE = /^⏸ (bg-[\w-]+) is BLOCKED\b/;
// Anchored; `\d+` is followed by a group that cannot start with a digit (linear time).
const OUTCOME_RE = /^([✓■✗]) (bg-[\w-]+) (\w+) \(run (\d+)((?:[^)\d][^)]*)?)\): (.*)$/;
const OUTCOME_STATE: Record<string, MailEvent["state"]> = { "✓": "done", "■": "stopped", "✗": "failed" };
/** The producer's model-addressed hint lines (two-space indent + label + `AgentControl(`). */
const HINT_RE = /^ {2}→ (?:continue it|reply now): AgentControl\(/;
const ALL_AT_ONCE_RE = /^answer all at once: AgentControl\(/;
const QUESTION_START_RE = /^ {2}([\w-]+): "/;
/** The event line's worktree marker (`…, cwd <path>`): located with `indexOf`, no regex (CodeQL js/polynomial-redos). */
const CWD_MARK = ", cwd ";
/** The reducer's display cut marker. */
const DISPLAY_CUT_RE = /«\d+ earlier lines hidden»/;

/** Drop trailing blank lines. */
function trimTrailing(lines: string[]): string[] {
  let end = lines.length;
  while (end > 0 && lines[end - 1].trim() === "") end--;
  return lines.slice(0, end);
}

/**
 * Parse the producer's mail body (design D6). Each event's text runs to the next event
 * line, a producer hint line, the "answer all at once" line, or the end. Linear time.
 */
export function parseMailBody(body: string): MailEvent[] {
  const events: MailEvent[] = [];
  let cur: MailEvent | undefined;
  let buf: string[] = [];
  let collecting = false;
  let inQuestion = false;
  const finish = () => {
    if (!cur) return;
    const lines = trimTrailing(buf);
    if (cur.state === "asking") {
      if (inQuestion || lines.length) {
        const last = lines.length ? lines[lines.length - 1].trimEnd() : "";
        if (last.endsWith('"')) {
          lines[lines.length - 1] = last.slice(0, -1);
          cur.partial = undefined;
        } else cur.partial = true;
        cur.text = lines.join("\n") || undefined;
      }
    } else {
      cur.text = lines.join("\n") || undefined;
    }
    cur = undefined;
    buf = [];
    collecting = false;
    inQuestion = false;
  };
  for (const raw of body.split("\n")) {
    const line = raw.trimEnd();
    const blocked = BLOCKED_RE.exec(line);
    if (blocked) {
      finish();
      cur = { bgId: blocked[1], state: "asking" };
      events.push(cur);
      collecting = true;
      continue;
    }
    const outcome = OUTCOME_RE.exec(line);
    if (outcome) {
      finish();
      const rest = outcome[5] ?? "";
      const at = rest.indexOf(CWD_MARK);
      const cwd = at >= 0 ? rest.slice(at + CWD_MARK.length) : undefined;
      cur = { bgId: outcome[2], state: OUTCOME_STATE[outcome[1]], run: Number(outcome[4]), ...(cwd ? { cwd } : {}) };
      events.push(cur);
      buf = [outcome[6]];
      collecting = true;
      continue;
    }
    if (HINT_RE.test(raw) || ALL_AT_ONCE_RE.test(raw)) {
      finish();
      continue;
    }
    if (!cur || !collecting) continue; // header, or text after a hint
    if (cur.state === "asking" && !inQuestion) {
      const q = QUESTION_START_RE.exec(raw);
      if (q) {
        cur.questionId = q[1];
        inQuestion = true;
        buf.push(raw.slice(q[0].length));
      }
      continue;
    }
    buf.push(raw);
  }
  finish();
  return events;
}

/** The current run of a subagent, when the plugin state tracks one. */
const currentRunOf = (sub: SubagentState | undefined): number | undefined => num((sub as { run?: unknown } | undefined)?.run);

type FormatTokens = (n: number) => string;

/** Live stats of a subagent (only shown when its current run equals the event's run). */
function liveStats(sub: SubagentState, formatTokens: FormatTokens): RosterStats {
  return {
    tokens: sub.tokens?.total !== undefined ? formatTokens(sub.tokens.total) : undefined,
    durationMs: sub.durationMs,
  };
}

function mailView(e: MailEvent, i: number, subagents: ReadonlyMap<string, SubagentState>, formatTokens: FormatTokens): RosterView {
  const openAgentId = resolveOpenAgent(subagents, { bgId: e.bgId });
  const sub = openAgentId ? subagents.get(openAgentId) : undefined;
  const sameRun = sub !== undefined && e.run !== undefined && currentRunOf(sub) === e.run;
  return {
    key: `${e.bgId}-${i}`,
    bgId: e.bgId,
    title: sub ? (sub.displayName ?? typeLabel(sub)) : e.bgId,
    type: sub?.type,
    task: sub?.description || undefined,
    state: e.state,
    openAgentId,
    stats: { ...(sameRun && sub ? liveStats(sub, formatTokens) : {}), run: e.run, cwd: e.cwd },
    ...(e.state === "asking" ? { question: { text: e.text, id: e.questionId, partial: e.partial } } : {}),
    ...(e.state !== "asking" && e.text ? { outcome: { text: e.text, failed: e.state === "failed" } } : {}),
  };
}

function Plain({ body }: { body: string }) {
  return (
    <pre data-testid="subagent-entry-plain" className="whitespace-pre-wrap break-words text-xs text-[var(--text-secondary)]">
      {body}
    </pre>
  );
}

const LIST_CLASS = "grid gap-0.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1.5";

/** `subagents:mail`: the producer's update push, one row per event. */
export function SubagentMailCard({ body, sessionId }: CustomEntryRendererProps) {
  const t = useT();
  const subagents = useSessionSubagents(sessionId ?? "");
  const formatTokens = useUiPrimitive(UI_PRIMITIVE_KEYS.formatTokens);
  const events = parseMailBody(body);
  const count = events.length;
  const cut = STORE_CUT_RE.test(body) || DISPLAY_CUT_RE.test(body);
  return (
    <div className="text-xs" data-testid="subagent-mail-card">
      <div className="flex items-center gap-1.5 px-1 pb-2 text-[var(--text-secondary)]">
        <Icon path={mdiBellOutline} size={0.6} aria-hidden="true" />
        <span className="font-medium text-[var(--text-primary)]">{t("mailHeader", undefined, "Background subagent updates")}</span>
        {count > 0 && (
          <span className="text-[var(--text-tertiary)]">
            {"· "}
            {count === 1 ? t("mailEventOne", { count }, "{count} event") : t("mailEvents", { count }, "{count} events")}
          </span>
        )}
      </div>
      {count === 0 ? (
        <Plain body={body} />
      ) : (
        <div className={LIST_CLASS} style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
          {events.map((e, i) => {
            const view = mailView(e, i, subagents, formatTokens);
            return <RosterRow key={view.key} sessionId={sessionId} view={view} />;
          })}
        </div>
      )}
      {cut && (
        <div data-testid="subagent-mail-cut" className="mt-1.5 px-1 text-[11px] text-[var(--text-tertiary)]">
          {t("mailCutInTransit", undefined, "Part of this update was cut in transit")}
        </div>
      )}
    </div>
  );
}

const RUN_STATE: Record<string, RosterState> = {
  completed: "done",
  idle: "done",
  stopped: "stopped",
  failed: "failed",
  error: "failed",
  aborted: "aborted",
};

/** "Show run details" toggle + the loaded run timeline (design D3). */
function RunDetails({
  expanded,
  onToggle,
  loading,
  shown,
  failed,
}: {
  expanded: boolean;
  onToggle: () => void;
  loading: boolean;
  shown: Data | undefined;
  failed: boolean;
}) {
  const t = useT();
  const details = rec(shown?.details);
  const entries = expanded && Array.isArray(details?.entries) ? (details.entries as unknown[]) : undefined;
  const omitted = num(details?.entriesOmitted);
  return (
    <>
      <button
        type="button"
        data-testid="run-details-toggle"
        aria-expanded={expanded}
        aria-busy={loading ? true : undefined}
        onClick={onToggle}
        className="focus-ring mt-1 inline-flex items-center gap-0.5 rounded px-1 text-[11px] font-medium text-[var(--accent-text)] hover:underline"
      >
        <Icon path={expanded ? mdiChevronUp : mdiChevronDown} size={0.5} aria-hidden="true" />
        {expanded ? t("runHideDetails", undefined, "Hide run details") : t("runShowDetails", undefined, "Show run details")}
        {loading && <span className="ml-1 text-[var(--text-tertiary)]">{t("runLoading", undefined, "Loading…")}</span>}
      </button>
      {failed && expanded && (
        <div data-testid="run-details-unavailable" className="mt-1 px-1 text-[11px] text-[var(--text-tertiary)]">
          {t("runFullEntryUnavailable", undefined, "Full entry unavailable")}
        </div>
      )}
      {entries && !failed && (
        <div className="mt-2 px-1" data-testid="run-timeline">
          <div className="text-[11px] font-medium text-[var(--text-secondary)]">
            {t("runTimeline", undefined, "Run timeline")}
            {omitted ? (
              <span data-testid="run-timeline-omitted" className="font-normal text-[var(--text-tertiary)]">
                {" · "}
                {t("runEntriesOmitted", { count: omitted }, "{count} earlier entries omitted")}
              </span>
            ) : null}
          </div>
          <EntryList entries={entries} testId="run-timeline-entries" />
        </div>
      )}
    </>
  );
}

/** `subagents:run`: one run end (`{ id, agentId, run, status?, result, subagentType?, … }`). */
export function SubagentRunCard({ body, sessionId, entryId, expanded, onToggle, payload, payloadError, payloadLoading }: CustomEntryRendererProps) {
  const t = useT();
  const subagents = useSessionSubagents(sessionId ?? "");
  // The host hook clears `payload` before each refetch: keep the last one visible.
  const [lastPayload, setLastPayload] = useState<Data | undefined>(undefined);
  const fresh = rec(payload);
  useEffect(() => {
    if (fresh) setLastPayload(fresh);
  }, [fresh]);
  const shown = expanded && !payloadError ? (fresh ?? lastPayload) : undefined;
  const failedLoad = expanded && payloadError !== undefined;

  let data: Data | undefined;
  try {
    data = rec(JSON.parse(body));
  } catch {
    data = undefined;
  }
  const result = typeof data?.result === "string" ? data.result : undefined;
  const statusState = typeof data?.status === "string" && Object.hasOwn(RUN_STATE, data.status) ? RUN_STATE[data.status] : undefined;
  const state = statusState ?? (data?.status === undefined && result ? "done" : undefined);
  const details = entryId ? (
    <RunDetails expanded={expanded} onToggle={onToggle} loading={payloadLoading} shown={shown} failed={failedLoad} />
  ) : null;
  if (!data || !state) {
    const plainResult = str(shown?.result);
    return (
      <div data-testid="subagent-run-card-plain">
        <Plain body={body} />
        {plainResult && <OutcomeBlock key="payload" text={plainResult} />}
        {details}
      </div>
    );
  }
  const bgId = str(data.id);
  const agentId = str(data.agentId);
  const openAgentId = resolveOpenAgent(subagents, { agentId, bgId });
  const sub = openAgentId ? subagents.get(openAgentId) : undefined;
  const run = num(data.run);
  // A fetched result replaces the stored one, even when empty.
  const fullResult = typeof shown?.result === "string" ? shown.result : undefined;
  const outcomeText = fullResult ?? result;
  const view: RosterView = {
    key: bgId ?? agentId ?? "run",
    bgId: bgId ?? agentId,
    // Identity from the entry first, session state as the fallback (older entries).
    title: str(data.subagentType) ?? sub?.displayName ?? (sub ? typeLabel(sub) : undefined) ?? bgId ?? agentId ?? "subagent",
    type: str(data.subagentType) ?? sub?.type,
    task: str(data.description) ?? (sub?.description || undefined),
    state,
    openAgentId,
    stats: {
      run,
      turns: num(data.turnCount),
      tokens: str(data.tokens),
      durationMs: num(data.durationMs),
      cwd: str(data.cwd),
    },
  };
  return (
    <div className={LIST_CLASS} data-testid="subagent-run-card">
      <div className="flex items-center gap-1.5 px-1 pt-0.5 text-[var(--text-secondary)]">
        <Icon path={mdiTimerSandEmpty} size={0.6} aria-hidden="true" />
        <span className="font-medium text-[var(--text-primary)]">{t("runHeader", undefined, "Background run ended")}</span>
        {run !== undefined && <span className="text-[var(--text-tertiary)]">· {t("statRun", { n: run }, "run {n}")}</span>}
      </div>
      <RosterRow sessionId={sessionId} view={view} />
      {outcomeText && (
        <div className="-mt-1 pb-1 pl-11 pr-1.5">
          <OutcomeBlock
            key={fullResult ? "payload" : "body"}
            text={outcomeText}
            failed={state === "failed"}
            plain={failedLoad}
            initiallyOpen={fullResult !== undefined}
          />
        </div>
      )}
      {details && <div className="pl-10">{details}</div>}
    </div>
  );
}
