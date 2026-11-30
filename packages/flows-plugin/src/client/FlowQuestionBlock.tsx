/**
 * Question block inside an asking agent card, styled like the card's
 * program-log block (`ui:log-block`): an inset panel with an uppercase header
 * (`QUESTION · <remaining>` + chevron), a body and a footer.
 *
 * - Collapsed: the question clamped to two lines (full text in `title`) and an
 *   options summary (inline when 1–4 of ≤ 16 chars, else `N options`, else
 *   `free answer`).
 * - Expanded: full text, numbered options and a Context section (collapsed by
 *   default) in a bounded scroll box. Context renders as React text nodes only.
 * - Footer: the note (`unread` / `sent` / `no confirmation`) and **Ask session**.
 *
 * Colours come from theme tokens (`--accent-purple-text`, `--tint-purple-*`,
 * `tint-action-purple`). See change: adopt-flow-parent-mailbox (D4, D5).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiCheck, mdiChevronDown, mdiChevronRight, mdiChevronUp, mdiHelpCircleOutline, mdiSend } from "@mdi/js";
import { Icon } from "@mdi/react";
import { createContext, type ReactNode, useContext, useState } from "react";
import { formatRemaining, optionsSummary } from "../flow-questions.js";
import type { FlowQuestionContext, FlowQuestionState } from "../types.js";
import { type AskView, useAskSession } from "./ask-session-store.js";

/** Ask session state + action shared by every block / header of one session. */
export interface AskSessionApi {
  view: (questionId: string) => AskView;
  ask: (questionIds: readonly string[]) => void;
  unsent: (questionIds: readonly string[]) => string[];
}

const AskSessionContext = createContext<AskSessionApi | null>(null);

/** Provide one Ask session store binding for `sessionId` to the subtree.
 *  `openIds`: every open question of the session's runs (prunes the rest). */
export function AskSessionProvider({
  sessionId,
  openIds,
  children,
}: {
  sessionId: string | undefined;
  openIds: readonly string[];
  children?: ReactNode;
}) {
  const api = useAskSession(sessionId, openIds);
  return <AskSessionContext.Provider value={api}>{children}</AskSessionContext.Provider>;
}

export function useAskSessionApi(): AskSessionApi | null {
  return useContext(AskSessionContext);
}

const asText = (v: unknown): string => {
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
};

interface ContextRows {
  values: Array<[string, string]>;
  files: Array<{ path: string; added?: number; removed?: number }>;
  upstream: Array<[string, string]>;
  fromAsker: string[];
}

/** Normalise a question's context block into text rows. */
function contextRows(ctx: FlowQuestionContext): ContextRows {
  const values = ctx.values && typeof ctx.values === "object" ? Object.entries(ctx.values).map(([k, v]) => [k, asText(v)] as [string, string]) : [];
  const files = Array.isArray(ctx.changes)
    ? ctx.changes.map((c) => ({
        path: typeof c?.path === "string" ? c.path : asText(c),
        ...(typeof c?.added === "number" ? { added: c.added } : {}),
        ...(typeof c?.removed === "number" ? { removed: c.removed } : {}),
      }))
    : [];
  let upstream: Array<[string, string]> = [];
  if (Array.isArray(ctx.upstream)) {
    upstream = ctx.upstream.map((u, i) => {
      const o = (u ?? {}) as Record<string, unknown>;
      const step = typeof o.stepId === "string" ? o.stepId : typeof o.step === "string" ? o.step : String(i + 1);
      return [step, asText(o.summary ?? u)];
    });
  } else if (ctx.upstream && typeof ctx.upstream === "object") {
    upstream = Object.entries(ctx.upstream).map(([k, v]) => [k, asText(v)]);
  }
  const fromAsker = [ctx.payload !== undefined ? asText(ctx.payload) : "", typeof ctx.text === "string" ? ctx.text : ""].filter(Boolean);
  return { values, files, upstream, fromAsker };
}

function ContextSection({ ctx }: { ctx: FlowQuestionContext }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const rows = contextRows(ctx);
  return (
    <div data-testid="flow-question-context" className="mt-1 rounded border border-[var(--border-subtle)]">
      <button
        type="button"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="focus-ring w-full flex items-center gap-1 px-1 py-0.5 text-[11px] text-[var(--text-secondary)]"
      >
        <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.45} />
        <span>{t("questionContext", undefined, "Context")}</span>
        <span data-testid="flow-question-context-summary" className="text-[var(--text-tertiary)]">
          {t(
            "contextSummary",
            { values: rows.values.length, files: rows.files.length, upstream: rows.upstream.length },
            `${rows.values.length} values · ${rows.files.length} files · ${rows.upstream.length} upstream`,
          )}
        </span>
      </button>
      {open && (
        <div className="px-2 pb-1.5 flex flex-col gap-1 text-[11px] leading-[14px]">
          {rows.values.length > 0 && <div className="text-[var(--text-tertiary)]">{t("contextRunValues", undefined, "Run context")}</div>}
          {rows.values.map(([k, v]) => (
            <div key={k} className="font-mono break-words">
              <span className="text-[var(--text-secondary)]">{k}</span> = <span className="text-[var(--text-primary)]">{v}</span>
            </div>
          ))}
          {rows.files.length > 0 && (
            <div className="text-[var(--text-tertiary)] mt-0.5">{t("contextChangedFiles", undefined, "Changed files")}</div>
          )}
          {rows.files.map((f, i) => (
            <div key={`${f.path}:${i}`} data-testid="flow-question-context-file" className="font-mono flex gap-2 min-w-0">
              <span className="truncate text-[var(--text-secondary)]" title={f.path}>
                {f.path}
              </span>
              {f.added !== undefined && <span className="text-[var(--severity-success-fg)] shrink-0">+{f.added}</span>}
              {f.removed !== undefined && <span className="text-[var(--severity-error-fg)] shrink-0">-{f.removed}</span>}
            </div>
          ))}
          {rows.upstream.length > 0 && <div className="text-[var(--text-tertiary)] mt-0.5">{t("contextUpstream", undefined, "Upstream")}</div>}
          {rows.upstream.map(([s, text]) => (
            <div key={s} className="break-words">
              <span className="font-mono text-[var(--text-secondary)]">{s}</span>: {text}
            </div>
          ))}
          {rows.fromAsker.length > 0 && (
            <div className="text-[var(--text-tertiary)] mt-0.5">{t("contextFromAsker", undefined, "From the asker")}</div>
          )}
          {rows.fromAsker.map((text, i) => (
            <div key={i} className="whitespace-pre-wrap break-words">
              {text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** **Ask session** / **Sent** button. `size="line"` for headers and the badge. */
export function AskSessionButton({
  view,
  onAsk,
  size = "card",
  testId,
}: {
  view: AskView | null;
  onAsk: () => void;
  size?: "card" | "line";
  testId?: string;
}) {
  const t = useT();
  const pad = size === "card" ? "min-h-6 px-2 py-0.5 text-[11px]" : "px-1.5 py-0.5 text-[11px]";
  if (view?.sent) {
    return (
      <button
        type="button"
        disabled
        data-testid={testId}
        className={`${pad} rounded inline-flex items-center gap-1 border border-[var(--tint-purple-border)] text-[var(--accent-purple-text)] flex-shrink-0`}
        title={t("askSessionSentTitle", undefined, "pi-flows posted this question into the session")}
      >
        <Icon path={mdiCheck} size={0.5} /> {t("askSessionSent", undefined, "Sent")}
      </button>
    );
  }
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={!view || view.disabled}
      onClick={(e) => {
        e.stopPropagation();
        onAsk();
      }}
      className={`${pad} focus-ring rounded inline-flex items-center gap-1 border tint-action-purple font-medium flex-shrink-0 disabled:opacity-50 disabled:cursor-not-allowed`}
      title={t("askSessionTitle", undefined, "Send this question to the session's model (follow-up prompt)")}
    >
      <Icon path={mdiSend} size={0.5} /> {t("askSession", undefined, "Ask session")}
    </button>
  );
}

type Translate = ReturnType<typeof useT>;

/** Footer note of one question. */
function noteText(view: AskView | null, t: Translate): string {
  if (view?.note === "sent") return t("askNoteSent", undefined, "sent");
  if (view?.note === "no-confirmation") return t("askNoteNoConfirmation", undefined, "no confirmation");
  return t("askNoteUnread", undefined, "unread");
}

/** Expanded body: full text, numbered options, the Context section. */
function FullQuestion({ q }: { q: FlowQuestionState }) {
  const t = useT();
  const options = q.options ?? [];
  return (
    <div data-testid="flow-question-full" className="max-h-32 overflow-auto flex flex-col gap-1">
      <div className="whitespace-pre-wrap break-words text-[var(--text-primary)]">{q.question}</div>
      {options.length > 0 ? (
        <ol className="list-decimal pl-4">
          {options.map((o, i) => (
            <li key={`${i}:${o}`} className="break-words">
              {o}
            </li>
          ))}
        </ol>
      ) : (
        <div className="text-[var(--text-tertiary)]">{t("freeAnswer", undefined, "free answer")}</div>
      )}
      {q.context && <ContextSection ctx={q.context} />}
    </div>
  );
}

/** Collapsed body: two-line clamp + options summary. */
function ClampedQuestion({ q }: { q: FlowQuestionState }) {
  const t = useT();
  const options = q.options ?? [];
  return (
    <>
      <div data-testid="flow-question-text" className="line-clamp-2 break-words text-[var(--text-primary)]" title={q.question}>
        {q.question}
      </div>
      <div
        data-testid="flow-question-options"
        className={`truncate text-[var(--text-tertiary)] ${options.length > 0 ? "font-mono" : ""}`}
        title={options.length > 0 ? options.join("\n") : undefined}
      >
        {optionsSummary(options, t)}
      </div>
    </>
  );
}

export function FlowQuestionBlock({ q, now }: { q: FlowQuestionState; now: number }) {
  const t = useT();
  const api = useAskSessionApi();
  const [expanded, setExpanded] = useState(false);
  const view = api ? api.view(q.id) : null;
  const remaining = typeof q.expiresAt === "number" ? formatRemaining(q.expiresAt, now, t) : null;
  return (
    <div
      data-testid="flow-card-question"
      data-question={q.id}
      className="mt-2 border border-[var(--tint-purple-border)] rounded-lg bg-[var(--bg-tertiary)] overflow-hidden"
    >
      <button
        type="button"
        aria-expanded={expanded}
        data-testid="flow-question-toggle"
        title={expanded ? t("hideFullQuestion", undefined, "Hide full question") : t("showFullQuestion", undefined, "Show full question")}
        onClick={(e) => {
          e.stopPropagation();
          setExpanded((v) => !v);
        }}
        className="focus-ring w-full flex items-center gap-1.5 px-2 py-1 border-b border-[var(--border-primary)] text-[11px] font-bold uppercase tracking-wide text-[var(--accent-purple-text)]"
      >
        <Icon path={mdiHelpCircleOutline} size={0.45} />
        <span>{t("questionHeader", undefined, "QUESTION")}</span>
        {remaining && (
          <span data-testid="flow-question-remaining" className="font-normal normal-case tracking-normal text-[var(--text-tertiary)]">
            · {remaining}
          </span>
        )}
        <span className="flex-1" />
        <Icon path={expanded ? mdiChevronUp : mdiChevronDown} size={0.6} className="text-[var(--text-tertiary)]" />
      </button>
      <div className="px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
        {expanded ? <FullQuestion q={q} /> : <ClampedQuestion q={q} />}
      </div>
      <div className="flex items-center gap-2 px-2 py-1 border-t border-[var(--border-primary)]">
        <span data-testid="flow-question-note" className="flex-1 min-w-0 truncate text-[11px] text-[var(--text-tertiary)]">
          {noteText(view, t)}
        </span>
        <AskSessionButton view={view} onAsk={() => api?.ask([q.id])} testId="flow-question-ask" />
      </div>
    </div>
  );
}
