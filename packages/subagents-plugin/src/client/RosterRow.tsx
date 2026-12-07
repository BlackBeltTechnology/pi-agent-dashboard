/**
 * RosterRow — the one row grammar of the plugin's chat cards (`AgentControl`,
 * `subagents:run`, `subagents:mail`) and of the composer dock's background rows
 * (`DockRosterRow` wraps it with dock-owned elapsed + Stop).
 *
 * Full row: avatar, title (`displayName` → type → `bg-` id), mono `bg-` id, status pill,
 * Open, task, stats line, live activity, question callout, outcome block. The compact
 * row (running rows) is ONE line: avatar, title, id, pill, `task · activity`, Open.
 *
 * Open follows one rule (`resolveOpenAgent`, design D5): enabled only when exactly one
 * subagent in session state is selected, else disabled "Not loaded in this view". A view's
 * `openDisabledReason` disables Open with that stated reason instead (the dock's queued rows).
 *
 * Inert `data-roster-id` / `data-roster-title` / `data-roster-question` hooks let a wrapper
 * (the dock) style the id, title and question text; the row itself never reads them.
 *
 * Outcomes are model-authored: rendered only through the host `markdownContent`
 * primitive (untrusted-content policy) when expanded; the collapsed preview is plain
 * text. Questions, ids and headers are plain text nodes.
 *
 * See change: add-designed-subagent-cards (D1, D2, D5); dock-background-roster-rows (D3, D4).
 */
import { type PillState, StatusPillView, useT, useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { mdiAccountQuestionOutline, mdiChevronDown, mdiChevronUp, mdiOpenInNew } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useState } from "react";
import { Link } from "wouter";
import type { SubagentState } from "../subagent-types.js";
import type { PluginSubagentState } from "./sessionEventReducer.js";

type Translate = ReturnType<typeof useT>;

/** A row's status key (`BG_STATUS`). */
export type RosterState = "running" | "queued" | "idle" | "done" | "failed" | "asking" | "stopped" | "aborted" | "unknown";

interface PillDef {
  glyph: string;
  pill: PillState;
  key: string;
  label: string;
}
const def = (glyph: string, pill: PillState, key: string, label: string): PillDef => ({ glyph, pill, key, label });

/** Background status pills. Glyphs pairwise distinct. */
const BG_STATUS: Readonly<Record<RosterState, PillDef>> = {
  running: def("●", "running", "pillRunning", "Running"),
  queued: def("◌", "info", "pillQueued", "Queued"),
  idle: def("○", "muted", "pillIdle", "Idle"),
  done: def("✓", "success", "pillDone", "Done"),
  failed: def("✖", "error", "pillFailed", "Failed"),
  asking: def("◆", "warn", "pillAsking", "Asking"),
  stopped: def("■", "warn", "pillStopped", "Stopped"),
  aborted: def("⊖", "muted", "pillAborted", "Aborted"),
  unknown: def("?", "muted", "pillUnknown", "Unknown"),
};

/** `steer` / `reply` results and `cancel` outcomes. Glyphs pairwise distinct. */
export const BG_RESULT: Readonly<Record<string, PillDef>> = {
  started: def("●", "running", "resultStarted", "Started"),
  queued: def("◌", "info", "resultQueued", "Queued"),
  answered: def("✓", "success", "resultAnswered", "Answered"),
  stopped: def("■", "warn", "resultStopped", "Stopped"),
  disposed: def("⊖", "muted", "resultDisposed", "Disposed"),
  already_finished: def("□", "muted", "resultAlreadyFinished", "Already finished"),
  not_started: def("◇", "warn", "resultNotStarted", "Not started"),
  not_pending: def("○", "muted", "resultNotPending", "Not pending"),
  not_found: def("✖", "error", "resultNotFound", "Not found"),
  not_alive: def("⊘", "muted", "resultNotAlive", "Not alive"),
  foreground: def("⊗", "error", "resultForeground", "Foreground"),
  ambiguous: def("⚠", "error", "resultAmbiguous", "Ambiguous"),
};

/** Producer status word → row state (`completed` / `idle` → done). Unknown words → `unknown`. */
export function rosterStateOf(status: unknown, asking?: boolean): RosterState {
  switch (status) {
    case "running":
      return asking ? "asking" : "running";
    case "queued":
      return "queued";
    case "completed":
    case "idle":
    case "done":
      return "done";
    case "stopped":
      return "stopped";
    case "error":
    case "failed":
      return "failed";
    case "aborted":
      return "aborted";
    default:
      return "unknown";
  }
}

/** Finished states (the "finished" ordering groups). */
export const FINISHED_STATES: ReadonlySet<RosterState> = new Set(["done", "stopped", "failed", "aborted", "idle"]);

export interface RosterStats {
  run?: number;
  turns?: number;
  tokens?: string;
  durationMs?: number;
  cwd?: string;
}

export interface RosterView {
  /** React key. */
  key: string;
  bgId?: string;
  title: string;
  /** Avatar seed (type, else title). */
  type?: string;
  task?: string;
  state: RosterState;
  /** A result-table pill word (`steer` / `reply` / `cancel` rows); overrides the state pill. */
  resultWord?: string;
  /** Question id a `reply` result row answers (mono, after the `bg-` id). */
  questionRef?: string;
  stats?: RosterStats;
  activity?: string;
  question?: { text?: string; id?: string; partial?: boolean };
  outcome?: { text: string; failed?: boolean };
  /** Agent id Open navigates to; absent → Open disabled. */
  openAgentId?: string;
  /** Set → Open disabled with this stated reason, whatever `openAgentId` holds. */
  openDisabledReason?: string;
}

/** Display-only compact duration, e.g. `3m 56s`, `12s`. */
function formatRosterDuration(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  return m ? `${m}m ${sec % 60}s` : `${sec}s`;
}

/** `~/…` / `.worktrees/<name>` short form of a cwd. */
function shortCwd(cwd: string): string {
  return cwd.replace(/^.*\/(\.worktrees\/[^/]+)$/, "$1").replace(/^\/(?:Users|home)\/[^/]+\//, "~/");
}

function statsLine(stats: RosterStats | undefined, t: Translate): string | undefined {
  if (!stats) return undefined;
  const parts = [
    stats.run !== undefined ? t("statRun", { n: stats.run }, "run {n}") : undefined,
    stats.turns !== undefined ? t("statTurn", { n: stats.turns }, "turn {n}") : undefined,
    stats.tokens ? t("statTokens", { tokens: stats.tokens }, "{tokens} tokens") : undefined,
    stats.durationMs !== undefined ? formatRosterDuration(stats.durationMs) : undefined,
    stats.cwd ? shortCwd(stats.cwd) : undefined,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}

/**
 * Open resolution (design D5), exhaustive and fail-closed. `subagents` is the session's
 * dual-indexed plugin map. Returns the agent id Open may navigate to, else `undefined`.
 *   - with `agentId`: that subagent (A) exists and no OTHER subagent carries `bgId`;
 *   - without: exactly one subagent carries `bgId`; if none, a map key equal to `bgId`.
 * Never matches by display name or type.
 */
export function resolveOpenAgent(
  subagents: ReadonlyMap<string, SubagentState>,
  row: { agentId?: string; bgId?: string },
): string | undefined {
  const carriers = new Set<string>();
  if (row.bgId) {
    for (const s of subagents.values()) if ((s as PluginSubagentState).backgroundId === row.bgId) carriers.add(s.id);
  }
  if (row.agentId) {
    const a = subagents.get(row.agentId);
    if (!a) return undefined;
    for (const c of carriers) if (c !== a.id) return undefined;
    return a.id;
  }
  if (carriers.size === 1) return [...carriers][0];
  if (carriers.size > 1 || !row.bgId) return undefined;
  return subagents.get(row.bgId)?.id;
}

/** The store's per-string cut marker (`…[N chars hidden]…`). */
export const STORE_CUT_RE = /…\[\d+ chars hidden\]…/;

/** Collapse threshold (design D2). */
const PREVIEW_LINES = 6;
const PREVIEW_CHARS = 420;
const isLongOutcome = (text: string): boolean =>
  text.length > PREVIEW_CHARS || text.split("\n").length > PREVIEW_LINES;

const TINTS = [
  "bg-[var(--tint-blue-bg)] text-[var(--tint-blue-fg)] border-[var(--tint-blue-border)]",
  "bg-[var(--tint-purple-bg)] text-[var(--tint-purple-fg)] border-[var(--tint-purple-border)]",
  "bg-[var(--tint-green-bg)] text-[var(--tint-green-fg)] border-[var(--tint-green-border)]",
  "bg-[var(--tint-orange-bg)] text-[var(--tint-orange-fg)] border-[var(--tint-orange-border)]",
] as const;

function Avatar({ seed, compact }: { seed: string; compact?: boolean }) {
  let h = 0;
  for (const c of seed) h = (h + c.charCodeAt(0)) % TINTS.length;
  const initials =
    seed
      .replace(/^bg-/, "")
      .split(/[-_\s]/)
      .filter(Boolean)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-md border font-semibold tracking-wide ${
        compact ? "h-5 w-5 text-[11px]" : "h-7 w-7 text-[11px]"
      } ${TINTS[h]}`}
    >
      {initials}
    </span>
  );
}

/** Pill for a row: result word (result table) or row state (status table). */
function RosterPill({ view }: { view: Pick<RosterView, "state" | "resultWord"> }) {
  const t = useT();
  const word = view.resultWord;
  const d = word !== undefined ? (Object.hasOwn(BG_RESULT, word) ? BG_RESULT[word] : undefined) : BG_STATUS[view.state];
  if (!d) {
    // Unknown result word: the Unknown pill, titled with the raw word.
    const u = BG_STATUS.unknown;
    return (
      <span title={word} data-testid="roster-pill-unknown">
        <StatusPillView entry={u} label={t(u.key, undefined, u.label)} status="unknown" testId="roster-pill" />
      </span>
    );
  }
  return (
    <StatusPillView
      entry={d}
      label={t(d.key, undefined, d.label)}
      status={word ?? view.state}
      testId="roster-pill"
      pulse={view.state === "running" && word === undefined}
    />
  );
}

const OPEN_CLASS =
  "focus-ring inline-flex shrink-0 items-center rounded p-0.5 text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]";

function OpenControl({ sessionId, view }: { sessionId: string | undefined; view: RosterView }) {
  const t = useT();
  if (sessionId && view.openAgentId && !view.openDisabledReason) {
    const label = t("dockOpenSubagent", { name: view.title, task: view.task ?? "" }, "Open subagent {name}: {task}");
    return (
      <Link
        href={`/session/${encodeURIComponent(sessionId)}/subagent/${encodeURIComponent(view.openAgentId)}`}
        aria-label={label}
        title={label}
        data-testid="roster-open"
        className={OPEN_CLASS}
      >
        <Icon path={mdiOpenInNew} size={0.55} aria-hidden="true" />
      </Link>
    );
  }
  const reason = view.openDisabledReason;
  return (
    <button
      type="button"
      disabled
      data-testid="roster-open-disabled"
      aria-label={
        reason
          ? t("rowOpenDisabledReason", { name: view.title, reason }, "Open subagent {name}: {reason}")
          : t("rowOpenNotLoaded", { name: view.title }, "Open subagent {name}: not loaded in this view")
      }
      title={reason ?? t("rowNotLoaded", undefined, "Not loaded in this view")}
      className="inline-flex shrink-0 cursor-not-allowed items-center rounded p-0.5 text-[var(--text-tertiary)] opacity-60"
    >
      <Icon path={mdiOpenInNew} size={0.55} aria-hidden="true" />
    </button>
  );
}

export interface OutcomeBlockProps {
  text: string;
  failed?: boolean;
  /** Plain text only, never markdown (payload miss: "degrade to the stored body"). */
  plain?: boolean;
  /** Start expanded (a just-loaded full result). */
  initiallyOpen?: boolean;
}

/**
 * Outcome: full when short; over 6 lines / 420 chars a plain 6-line preview with
 * "Show full result" (`aria-expanded`), markdown in place when expanded.
 */
export function OutcomeBlock({ text, failed, plain, initiallyOpen = false }: OutcomeBlockProps) {
  const t = useT();
  const Markdown = useUiPrimitive(UI_PRIMITIVE_KEYS.markdownContent);
  const [open, setOpen] = useState(initiallyOpen);
  const long = isLongOutcome(text);
  const cut = STORE_CUT_RE.test(text);
  const collapsed = long && !open;
  return (
    <div
      data-testid="roster-outcome"
      data-failed={failed ? "true" : undefined}
      className={`mt-1.5 rounded-md border px-2.5 py-2 text-xs ${
        failed
          ? "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-primary)]"
      }`}
    >
      <div className="relative overflow-hidden">
        {collapsed ? (
          <div data-testid="roster-outcome-preview" className="max-h-[7.5rem] whitespace-pre-wrap break-words text-[var(--text-primary)]">
            {text.split("\n").slice(0, PREVIEW_LINES).join("\n")}
          </div>
        ) : plain ? (
          <div data-testid="roster-outcome-plain" className="whitespace-pre-wrap break-words text-[var(--text-primary)]">
            {text}
          </div>
        ) : (
          <div data-testid="roster-outcome-markdown" className="min-w-0 break-words text-[var(--text-primary)]">
            <Markdown content={text} />
          </div>
        )}
        {collapsed && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-[var(--bg-primary)] to-transparent" />
        )}
      </div>
      {long && (
        <button
          type="button"
          data-testid="roster-outcome-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="focus-ring mt-1 inline-flex items-center gap-0.5 rounded text-[11px] font-medium text-[var(--accent-text)] hover:underline"
        >
          <Icon path={open ? mdiChevronUp : mdiChevronDown} size={0.5} aria-hidden="true" />
          {open ? t("rowShowLess", undefined, "Show less") : t("rowShowFullResult", undefined, "Show full result")}
        </button>
      )}
      {cut && (
        <div data-testid="roster-outcome-cut" className="mt-1 text-[11px] text-[var(--text-tertiary)]">
          {t("rowCutInTransit", undefined, "Cut in transit")}
        </div>
      )}
    </div>
  );
}

export interface RosterRowProps {
  sessionId: string | undefined;
  view: RosterView;
  /** One-line running row. */
  compact?: boolean;
}

export function RosterRow({ sessionId, view, compact = false }: RosterRowProps) {
  const t = useT();
  const seed = view.type || view.title;
  const showId = view.bgId && view.bgId !== view.title;
  if (compact) {
    const detail = [view.task, view.activity].filter(Boolean).join(" · ");
    return (
      <div
        data-testid="roster-row"
        data-state={view.state}
        data-compact="true"
        className="flex min-w-0 items-center gap-2 px-1.5 py-1 text-xs"
      >
        <Avatar seed={seed} compact />
        <span
          data-testid="roster-row-title"
          data-roster-title=""
          title={view.title}
          className="min-w-0 max-w-[40%] truncate font-medium text-[var(--text-primary)]"
        >
          {view.title}
        </span>
        {showId && (
          <span data-roster-id="" className="shrink-0 font-mono text-[11px] text-[var(--text-tertiary)]">
            {view.bgId}
          </span>
        )}
        <span className="shrink-0">
          <RosterPill view={view} />
        </span>
        {detail && (
          <span data-testid="roster-row-detail" title={detail} className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">
            {detail}
          </span>
        )}
        <span className={detail ? "shrink-0" : "ml-auto shrink-0"}>
          <OpenControl sessionId={sessionId} view={view} />
        </span>
      </div>
    );
  }
  const stats = statsLine(view.stats, t);
  return (
    <div data-testid="roster-row" data-state={view.state} data-result={view.resultWord} className="min-w-0 px-1.5 py-2 text-xs">
      <div className="flex items-start gap-2.5">
        <Avatar seed={seed} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span data-testid="roster-row-title" data-roster-title="" className="truncate text-sm font-medium text-[var(--text-primary)]">
              {view.title}
            </span>
            {showId && (
              <span data-roster-id="" className="shrink-0 font-mono text-[11px] text-[var(--text-tertiary)]">
                {view.bgId}
              </span>
            )}
            {view.questionRef && (
              <span data-testid="roster-question-ref" className="shrink-0 font-mono text-[11px] text-[var(--text-tertiary)]">
                {view.questionRef}
              </span>
            )}
            <span className="ml-auto shrink-0">
              <RosterPill view={view} />
            </span>
            <OpenControl sessionId={sessionId} view={view} />
          </div>
          {view.task && (
            <div data-testid="roster-row-task" className="truncate text-[var(--text-secondary)]" title={view.task}>
              {view.task}
            </div>
          )}
          {stats && (
            <div data-testid="roster-row-stats" className="mt-0.5 truncate text-[11px] tabular-nums text-[var(--text-tertiary)]">
              {stats}
            </div>
          )}
          {view.state === "running" && view.activity && (
            <div data-testid="roster-row-activity" className="mt-1 truncate text-[11px] text-[var(--text-secondary)]" title={view.activity}>
              {view.activity}
            </div>
          )}
          {view.question && (
            <div
              data-testid="roster-question"
              className="mt-2 flex gap-2 rounded-md border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-2.5 py-2 text-[var(--severity-warning-fg)]"
            >
              <Icon path={mdiAccountQuestionOutline} size={0.6} className="mt-px shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="font-medium">
                  {t("rowAsksParent", undefined, "Asks the parent")}
                  {view.question.id && (
                    <span data-testid="roster-question-id" className="font-mono font-normal opacity-80">
                      {" · "}
                      {view.question.id}
                    </span>
                  )}
                </div>
                {view.question.text && (
                  <div data-testid="roster-question-text" data-roster-question="" className="mt-0.5 whitespace-pre-wrap break-words text-[var(--text-primary)]">
                    {view.question.text}
                    {view.question.partial && ` ${t("rowPartial", undefined, "(partial)")}`}
                  </div>
                )}
              </div>
            </div>
          )}
          {view.outcome && <OutcomeBlock text={view.outcome.text} failed={view.outcome.failed} />}
        </div>
      </div>
    </div>
  );
}

/** One timeline / `messages` entry as the producer persists it. */
type TimelineEntryLike = Record<string, unknown>;

const entryLabel = (e: TimelineEntryLike): string =>
  typeof e.toolName === "string" && e.kind === "tool" ? e.toolName : typeof e.kind === "string" ? e.kind : "?";

function entryText(e: TimelineEntryLike): string {
  const s = (v: unknown): string => (typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(v));
  if (e.kind === "tool") return `${s(e.input)}${e.output !== undefined ? ` → ${s(e.output)}` : ""}`;
  return s(e.text);
}

const isErrorEntry = (e: TimelineEntryLike): boolean => e.kind === "error" || (e.kind === "tool" && e.isError === true);

/** Monospace entry list (`messages` pages, run timelines). Text nodes only. */
export function EntryList({ entries, from = 0, testId }: { entries: readonly unknown[]; from?: number; testId?: string }) {
  return (
    <ol data-testid={testId} className="mt-1 space-y-0.5 font-mono text-[11px]">
      {entries.map((raw, i) => {
        const e = raw && typeof raw === "object" ? (raw as TimelineEntryLike) : { kind: "?", text: String(raw) };
        const err = isErrorEntry(e);
        const text = entryText(e);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: entries are positional (index = entry number).
          <li key={i} data-testid="entry-line" data-error={err ? "true" : undefined} className="flex min-w-0 gap-2">
            <span className="w-8 shrink-0 text-right tabular-nums text-[var(--text-tertiary)]">{from + i}</span>
            <span
              className={`w-14 shrink-0 truncate ${
                err ? "text-[var(--severity-error-fg)]" : e.kind === "tool" ? "text-[var(--accent-text)]" : "text-[var(--text-tertiary)]"
              }`}
            >
              {entryLabel(e)}
            </span>
            <span title={text} className={`truncate ${err ? "text-[var(--severity-error-fg)]" : "text-[var(--text-secondary)]"}`}>
              {text}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
