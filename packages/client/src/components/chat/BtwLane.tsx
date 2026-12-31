/**
 * Side thread lane adapter for the composer dock (`/btw`, option A of the accepted mock).
 *
 * `useBtwLane` turns the session's side-thread slice (`SessionState.btw`) into a `DockLane`, or
 * `null` when there is nothing to show: a lane exists while the session has a thread (hand-offs
 * keep it) or while the user holds an EMPTY lane open (bare `/btw`, Re-sync). Header: exchange
 * count, "answering…" and a "Stop answer" that stops ONLY the side-thread turn (`btw_command
 * {op:"abort"}`, never the main abort). The dock's single live region announces just "side thread
 * answering" / "answer ready"; the transcript is not a live region.
 *
 * Body: copy marker, staleness + error/refusal notices, inline hand-off preview, the transcript
 * (the only scrolling region) and the thread's own composer (Ask / Stop answer), pinned under the
 * dock height cap. The main composer never gains an "aside" mode.
 *
 * See change: add-btw-side-thread (design D4–D8; specs composer-dock, btw-side-thread).
 */

import { useMediaQuery } from "@blackbelt-technology/pi-dashboard-client-utils/useMediaQuery";
import type {
  BtwHandoffDraft,
  BtwHandoffMode,
  BtwStateSnapshot,
  BtwTurn,
} from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import { mdiAlertCircleOutline, mdiChatQuestionOutline, mdiClose, mdiSendVariant, mdiStop, mdiSync } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { resolveReturn } from "../../lib/chat/enter-key.js";
import { useLineBreakInput } from "../../lib/chat/use-line-break-input.js";
import { t } from "../../lib/i18n/i18n.js";
import { formatRelativeTime } from "../../lib/util/format.js";
import { MarkdownContent } from "../preview/MarkdownContent.js";
import type { ToolContext } from "../tool-renderers/types.js";
import { type DockLane, dockLaneLabel } from "./composer-dock-model.js";
import type { BtwLaneInput } from "./useBtwSurface.js";

const BTN =
  "focus-ring inline-flex min-h-6 items-center gap-1 rounded px-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 max-md:min-h-11";
// Outlined + labelled so the thread composer never reads as the main composer's filled Send/Stop.
const THREAD_BTN =
  "focus-ring flex-none inline-flex items-center justify-center gap-1 min-h-[44px] rounded-lg border border-[var(--border-secondary)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 disabled:cursor-not-allowed";
const USER_BUBBLE =
  "bg-[var(--tint-blue-bg)] border border-[var(--tint-blue-border)] border-l-2 rounded-xl shadow-md px-4 py-2";
const ORANGE_NOTICE =
  "mx-1 flex items-start gap-2 rounded-lg border border-[var(--tint-orange-border)] bg-[var(--tint-orange-bg)] px-2.5 py-1.5 text-xs text-[var(--tint-orange-fg)]";
const RED_NOTICE =
  "flex items-start gap-2 rounded-lg border border-[var(--tint-red-border)] bg-[var(--tint-red-bg)] px-2.5 py-1.5 text-xs text-[var(--tint-red-fg)]";

// The lane body pins its chrome and scrolls only the transcript, so it may be taller than other
// lanes (bounded by the chat column minus the main composer; the compact sheet gets more).
/**
 * Pointer press on a Stop control keeps focus where it is. Moving focus out of the main
 * composer collapses its footer, which shifts the whole dock down between mousedown and
 * mouseup, so the click lands on the container and Stop never fires. Keyboard use is unchanged.
 * See change: add-btw-side-thread.
 */
const keepFocus = (e: { preventDefault(): void }): void => e.preventDefault();

const BODY_CLASS = "flex max-h-[min(32rem,60vh)] min-h-0 flex-col overflow-hidden pb-2 pr-2";
const COMPACT_BODY_CLASS = "flex max-h-[min(40rem,75vh)] min-h-0 flex-col overflow-hidden pb-2";

const exchangesLabel = (count: number) =>
  count === 1
    ? t("dock.btw.exchangesOne", { count }, "{count} exchange")
    : t("dock.btw.exchangesOther", { count }, "{count} exchanges");

// ---------------------------------------------------------------------------------------------
// Header status + live-region announcement
// ---------------------------------------------------------------------------------------------

/**
 * The dock live region text: "side thread answering" while a turn is in flight, "answer ready" once
 * it ends. Never streamed text. Nothing announced for a thread this tab merely replays.
 */
function useBtwAnnounce(answering: boolean): string | undefined {
  const answeringText = t("dock.btw.announceAnswering", undefined, "side thread answering");
  const [announce, setAnnounce] = useState<{ answering: boolean; text?: string }>({
    answering,
    text: answering ? answeringText : undefined,
  });
  if (announce.answering !== answering) {
    setAnnounce({
      answering,
      text: answering ? answeringText : t("dock.btw.announceReady", undefined, "answer ready"),
    });
  }
  return announce.text;
}

// ---------------------------------------------------------------------------------------------
// Body parts
// ---------------------------------------------------------------------------------------------

function CopyMarker({ state }: { state: BtwStateSnapshot }) {
  const seed = state.thread?.seed;
  if (!seed) {
    return (
      <div data-testid="btw-copy-marker" className="px-1 pb-1 text-[11px] text-[var(--text-tertiary)]">
        {t(
          "dock.btw.copyEmpty",
          undefined,
          "Your first question copies the conversation so far. The main agent never sees this thread.",
        )}
      </div>
    );
  }
  const age = Date.parse(seed.at);
  const ago = Number.isFinite(age) ? formatRelativeTime(Math.max(0, Date.now() - age)) : "";
  return (
    <div data-testid="btw-copy-marker" className="px-1 pb-1 text-[11px] text-[var(--text-tertiary)]">
      {t(
        "dock.btw.copyMarker",
        { turn: seed.copiedUserTurns, ago },
        "Copied from turn {turn} · {ago} ago · not visible to the main agent",
      )}
      {seed.truncated && (
        <span data-testid="btw-copy-truncated">
          {" · "}
          {t("dock.btw.copyTruncated", undefined, "older context left out to fit the model window")}
        </span>
      )}
      {seed.mainTurnInProgress && (
        <span data-testid="btw-copy-in-progress">
          {" · "}
          {t("dock.btw.copyMainRunning", undefined, "the main turn was still running at copy time")}
        </span>
      )}
    </div>
  );
}

function StaleNotice({ state, onResync, onDismiss }: { state: BtwStateSnapshot; onResync: () => void; onDismiss: () => void }) {
  const staleness = state.staleness;
  if (!state.thread || !staleness) return null;
  let text: string;
  if ("otherBranch" in staleness) {
    text = t("dock.btw.staleBranch", undefined, "The copy is from another branch of the main session.");
  } else if (staleness.turnsSince > 0) {
    text =
      staleness.turnsSince === 1
        ? t("dock.btw.staleTurnsOne", { count: staleness.turnsSince }, "Main session moved on: {count} turn since the copy.")
        : t("dock.btw.staleTurnsOther", { count: staleness.turnsSince }, "Main session moved on: {count} turns since the copy.");
  } else {
    return null;
  }
  return (
    <div role="status" data-testid="btw-stale" className={ORANGE_NOTICE}>
      <Icon path={mdiSync} size={0.6} className="mt-0.5 flex-none" aria-hidden="true" />
      <span className="flex-1">{text}</span>
      <button type="button" data-testid="btw-resync" className={BTN} onClick={onResync}>
        {t("dock.btw.resync", undefined, "Re-sync")}
      </button>
      <button
        type="button"
        className={BTN}
        aria-label={t("dock.btw.dismiss", undefined, "Dismiss")}
        onClick={onDismiss}
      >
        <Icon path={mdiClose} size={0.55} aria-hidden="true" />
      </button>
    </div>
  );
}

function TurnView({
  turn,
  last,
  onRetry,
  toolContext,
}: {
  turn: BtwTurn;
  last: boolean;
  onRetry: (question: string) => void;
  toolContext?: ToolContext;
}) {
  return (
    <div data-testid="btw-turn" data-turn-id={turn.turnId} className="flex flex-col gap-1.5">
      <div className="flex justify-end">
        <div className={`${USER_BUBBLE} max-w-[85%]`}>
          <MarkdownContent content={turn.question} context={toolContext} />
        </div>
      </div>
      {turn.status === "error" ? (
        <div role="alert" className={RED_NOTICE}>
          <Icon path={mdiAlertCircleOutline} size={0.6} className="mt-0.5 flex-none" aria-hidden="true" />
          <span className="flex-1">
            {turn.error
              ? t("dock.btw.errorWith", { error: turn.error }, "No answer: {error}")
              : t("dock.btw.error", undefined, "No answer: the request failed.")}
          </span>
          {last && (
            <button type="button" data-testid="btw-retry" className={BTN} onClick={() => onRetry(turn.question)}>
              {t("dock.btw.retry", undefined, "Retry")}
            </button>
          )}
        </div>
      ) : (
        <div className="max-w-[95%]">
          <MarkdownContent content={turn.answer} context={toolContext} />
          {turn.status === "stopped" && (
            <span className="text-[11px] text-[var(--text-tertiary)]">{t("dock.btw.stopped", undefined, "Stopped")}</span>
          )}
        </div>
      )}
      {(turn.sentToMain || turn.inputTokens !== undefined) && (
        <div className="flex flex-wrap gap-x-2 text-[11px] text-[var(--text-tertiary)]">
          {turn.inputTokens !== undefined && (
            <span data-testid="btw-input-tokens">
              {t("dock.btw.inputTokens", { count: turn.inputTokens }, "{count} input tokens")}
            </span>
          )}
          {turn.sentToMain && (
            <span data-testid="btw-sent-to-main">{t("dock.btw.sentToMain", undefined, "Sent to main")}</span>
          )}
        </div>
      )}
    </div>
  );
}

function InFlightView({
  inFlight,
  toolContext,
}: {
  inFlight: NonNullable<BtwStateSnapshot["inFlight"]>;
  toolContext?: ToolContext;
}) {
  if (inFlight.kind === "summary") {
    return (
      <div data-testid="btw-summarizing" className="text-xs text-[var(--text-secondary)]">
        {t("dock.btw.summarizing", undefined, "Writing summary…")}
      </div>
    );
  }
  return (
    <div data-testid="btw-inflight" className="flex flex-col gap-1.5">
      <div className="flex justify-end">
        <div className={`${USER_BUBBLE} max-w-[85%]`}>
          <MarkdownContent content={inFlight.question} context={toolContext} />
        </div>
      </div>
      <div className="max-w-[95%]">
        <MarkdownContent content={inFlight.partial} context={toolContext} />
        <span
          className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-[var(--text-secondary)] align-middle motion-reduce:animate-none"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

function Transcript({
  state,
  onRetry,
  toolContext,
}: {
  state: BtwStateSnapshot;
  onRetry: (question: string) => void;
  toolContext?: ToolContext;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const turns = state.thread?.turns ?? [];
  // Stick to the bottom while the user has not scrolled up.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  });
  // Formulas, code and diagrams render late and grow a finished answer without a render here.
  useEffect(() => {
    const el = ref.current;
    const content = contentRef.current;
    if (!el || !content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);
  return (
    // Not a live region: the dock's live region announces "answer ready" once.
    <div
      ref={ref}
      role="region"
      tabIndex={0}
      aria-label={t("dock.btw.transcriptLabel", undefined, "Side thread transcript")}
      data-testid="btw-transcript"
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
      className="min-h-0 flex-1 overflow-y-auto px-1 py-1"
    >
      <div ref={contentRef} className="flex flex-col gap-3">
        {turns.map((turn, i) => (
          <TurnView key={turn.turnId} turn={turn} last={i === turns.length - 1} onRetry={onRetry} toolContext={toolContext} />
        ))}
        {state.inFlight && <InFlightView inFlight={state.inFlight} toolContext={toolContext} />}
        {!state.inFlight && state.interrupted && (
          <div data-testid="btw-interrupted" role="alert" className={RED_NOTICE}>
            <Icon path={mdiAlertCircleOutline} size={0.6} className="mt-0.5 flex-none" aria-hidden="true" />
            <span className="flex-1">
              {t("dock.btw.interrupted", undefined, "Interrupted: the connection to the session was lost.")}
              {state.interrupted.partial ? ` ${state.interrupted.partial}` : ""}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function HandoffPreview({
  draft,
  changed,
  disabled,
  onMode,
  onCancel,
  onSend,
}: {
  draft: BtwHandoffDraft;
  /** The thread changed since the draft: the draft is not sendable, prepare again. */
  changed: boolean;
  disabled: boolean;
  onMode: (mode: BtwHandoffMode) => void;
  onCancel: () => void;
  onSend: () => void;
}) {
  return (
    <section
      aria-label={t("dock.btw.handoffAria", undefined, "Send side thread to the main session")}
      data-testid="btw-handoff"
      className="mx-1 flex-none rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 text-sm"
    >
      <h3 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">
        {t("dock.btw.handoffTitle", undefined, "Send to main session")}
      </h3>
      <fieldset className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-primary)]" disabled={disabled}>
        <legend className="sr-only">{t("dock.btw.handoffWhat", undefined, "What to send")}</legend>
        <label className="inline-flex items-center gap-1.5">
          <input
            type="radio"
            name="btw-handoff-mode"
            checked={draft.mode === "summarize"}
            onChange={() => onMode("summarize")}
          />
          {t("dock.btw.handoffSummary", undefined, "Summary")}
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input
            type="radio"
            name="btw-handoff-mode"
            checked={draft.mode === "inject"}
            onChange={() => onMode("inject")}
          />
          {t("dock.btw.handoffExchanges", undefined, "Exchanges since last hand-off")}
        </label>
      </fieldset>
      <div
        data-testid="btw-handoff-text"
        className="mb-2 max-h-28 overflow-y-auto rounded-lg bg-[var(--bg-tertiary)] p-2 text-xs text-[var(--text-secondary)] whitespace-pre-wrap"
      >
        {draft.text}
      </div>
      <p data-testid="btw-handoff-delivery" className="mb-1 text-xs text-[var(--text-tertiary)]">
        {draft.delivery === "queued"
          ? t("dock.btw.handoffQueued", undefined, "Queued: the main agent is busy or has queued follow-ups, so it gets this after them.")
          : t("dock.btw.handoffSent", undefined, "Sent now: this starts a main-agent turn.")}
      </p>
      <p className="mb-3 text-xs text-[var(--text-tertiary)]">
        {t("dock.btw.handoffStays", undefined, "The side thread stays after sending.")}
      </p>
      {changed && (
        <p role="alert" data-testid="btw-handoff-changed" className="mb-2 text-xs text-[var(--tint-orange-fg)]">
          {t("dock.btw.threadChanged", undefined, "Thread changed, review again.")}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" data-testid="btw-handoff-cancel" onClick={onCancel} className={BTN}>
          {t("dock.btw.handoffCancel", undefined, "Cancel")}
        </button>
        <button
          type="button"
          data-testid="btw-handoff-send"
          disabled={disabled || changed}
          onClick={onSend}
          className="focus-ring inline-flex min-h-8 items-center rounded-lg bg-[var(--text-primary)] px-3 text-xs font-semibold text-[var(--bg-primary)] hover:opacity-90 disabled:opacity-50 max-md:min-h-11"
        >
          {t("dock.btw.handoffSend", undefined, "Send to main")}
        </button>
      </div>
    </section>
  );
}

function ThreadComposer({
  text,
  onText,
  disabled,
  stoppable,
  onAsk,
  onStop,
  focusRequested,
  onFocusHandled,
  onFocusMain,
}: {
  text: string;
  onText: (next: string) => void;
  /** A call is in flight (an answer or a summary draft): Ask is unavailable. */
  disabled: boolean;
  /** The in-flight call can be stopped (shows Stop answer instead of Ask). */
  stoppable: boolean;
  onAsk: (text: string) => void;
  onStop: () => void;
  focusRequested: boolean;
  onFocusHandled: () => void;
  onFocusMain: () => void;
}) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!focusRequested) return;
    inputRef.current?.focus();
    onFocusHandled();
  }, [focusRequested, onFocusHandled]);
  const ask = () => {
    const question = text.trim();
    if (!question || disabled) return;
    onAsk(question);
    onText("");
  };
  // Same Return rule as the main composer: desktop Return asks, touch Return inserts a newline,
  // Cmd/Ctrl+Return asks everywhere; a 229 line break is handled via native `beforeinput`.
  // See change: mobile-enter-newline (D1–D3, D7).
  const touch = useMediaQuery("(pointer: coarse)");
  const noteKey = useLineBreakInput(inputRef, (source, shift) => {
    if (source !== "unidentified" || touch || shift) return false;
    ask();
    return true;
  });
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const imeKey = noteKey(e);
    if (e.altKey && (e.code === "Slash" || e.key === "/")) {
      e.preventDefault();
      onFocusMain();
      return;
    }
    if (e.key !== "Enter") return;
    const action = resolveReturn({ shift: e.shiftKey, alt: e.altKey, mod: e.ctrlKey || e.metaKey, composing: imeKey || e.nativeEvent.isComposing, touch, listOpen: false });
    if (action === "send" || action === "followUp") {
      e.preventDefault();
      ask();
    }
  };
  return (
    <div className="flex-none px-1 pt-1">
      <div
        data-testid="btw-composer"
        className="@container flex items-end gap-2 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2.5 pt-2 pb-1.5"
      >
        <textarea
          ref={inputRef}
          aria-label={t("dock.btw.composerLabel", undefined, "Ask in the side thread")}
          data-testid="btw-input"
          rows={1}
          value={text}
          disabled={disabled}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={onKeyDown}
          enterKeyHint={touch ? "enter" : "send"}
          placeholder={
            disabled
              ? t("dock.btw.composerAnswering", undefined, "Answering…")
              : t("dock.btw.composerLabel", undefined, "Ask in the side thread")
          }
          className="block min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)] disabled:opacity-60"
        />
        {stoppable ? (
          <button
            type="button"
            data-testid="btw-stop"
            aria-label={t("dock.btw.stopAnswerLabel", undefined, "Stop side-thread answer")}
            title={t("dock.btw.stopAnswerTitle", undefined, "Stops only the side thread")}
            onMouseDown={keepFocus}
            onClick={onStop}
            className={THREAD_BTN}
          >
            <Icon path={mdiStop} size={0.6} aria-hidden="true" />
            {t("dock.btw.stopAnswer", undefined, "Stop answer")}
          </button>
        ) : (
          <button
            type="button"
            data-testid="btw-send"
            aria-label={t("dock.btw.ask", undefined, "Ask")}
            disabled={text.trim() === ""}
            onClick={ask}
            className={THREAD_BTN}
          >
            <Icon path={mdiSendVariant} size={0.6} aria-hidden="true" />
            {t("dock.btw.ask", undefined, "Ask")}
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Lane body
// ---------------------------------------------------------------------------------------------

interface BodyProps {
  input: BtwLaneInput;
  state: BtwStateSnapshot;
  composerText: string;
  onComposerText: (next: string) => void;
  /** The preview to show (a live draft, or the last draft after a "thread changed" refusal). */
  previewDraft: BtwHandoffDraft | null;
  threadChanged: boolean;
  onCancelPreview: () => void;
  noticeVisible: boolean;
  onDismissNotice: () => void;
  staleVisible: boolean;
  onDismissStale: () => void;
}

function BtwLaneBody({
  input,
  state,
  composerText,
  onComposerText,
  previewDraft,
  threadChanged,
  onCancelPreview,
  noticeVisible,
  onDismissNotice,
  staleVisible,
  onDismissStale,
}: BodyProps) {
  const { onCommand } = input;
  const answering = state.inFlight !== null;
  const busy = answering || state.busy;
  const turns = state.thread?.turns ?? [];
  const notice = state.notice;
  return (
    <div
      data-testid="btw-thread"
      className="flex min-h-0 flex-1 flex-col gap-2"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.stopPropagation();
          input.onCloseLane();
        }
      }}
    >
      {turns.length > 0 && (
        <div className="flex flex-none items-center justify-end gap-1 px-1">
          <button
            type="button"
            data-testid="btw-handoff-open"
            disabled={busy}
            onClick={() => onCommand({ op: "handoff_prepare", mode: "inject" })}
            className={BTN}
          >
            {t("dock.btw.sendToMain", undefined, "Send to main…")}
          </button>
          <button
            type="button"
            data-testid="btw-clear"
            onClick={() => {
              input.onRelease();
              onCommand({ op: "clear" });
              input.onFocusMain();
            }}
            className={BTN}
          >
            {t("dock.btw.clear", undefined, "Clear")}
          </button>
        </div>
      )}
      <CopyMarker state={state} />
      {staleVisible && (
        <StaleNotice
          state={state}
          onResync={() => {
            input.onHold();
            onCommand({ op: "new" });
          }}
          onDismiss={onDismissStale}
        />
      )}
      {noticeVisible && notice && (
        <div role="status" data-testid="btw-notice" data-notice-code={notice.code} className={ORANGE_NOTICE}>
          <span className="flex-1">{notice.message}</span>
          <button
            type="button"
            className={BTN}
            aria-label={t("dock.btw.dismiss", undefined, "Dismiss")}
            onClick={onDismissNotice}
          >
            <Icon path={mdiClose} size={0.55} aria-hidden="true" />
          </button>
        </div>
      )}
      {previewDraft && (
        <HandoffPreview
          draft={previewDraft}
          changed={threadChanged}
          disabled={busy}
          onMode={(mode) => onCommand({ op: "handoff_prepare", mode })}
          onCancel={onCancelPreview}
          onSend={() => onCommand({ op: "handoff_confirm", handoffId: previewDraft.handoffId })}
        />
      )}
      <Transcript
        state={state}
        onRetry={(question) => onCommand({ op: "ask", text: question })}
        toolContext={input.toolContext}
      />
      <ThreadComposer
        text={composerText}
        onText={onComposerText}
        disabled={busy}
        stoppable={answering}
        onAsk={(text) => onCommand({ op: "ask", text })}
        onStop={() => onCommand({ op: "abort" })}
        focusRequested={input.sideFocusRequested}
        onFocusHandled={input.onSideFocusHandled}
        onFocusMain={input.onFocusMain}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Lane hook
// ---------------------------------------------------------------------------------------------

function laneMeta(hasThread: boolean, answering: boolean, exchanges: string): string {
  if (!hasThread) return t("dock.btw.metaEmpty", undefined, "no questions yet");
  if (answering) return t("dock.btw.metaAnswering", { exchanges }, "{exchanges} · answering…");
  return exchanges;
}

/** The Side thread `DockLane`, or `null` while the session has no thread and no held-open empty lane. */
export function useBtwLane(input: BtwLaneInput | undefined): DockLane | null {
  const state = input?.state;
  const [composer, setComposer] = useState<{ sessionId: string | undefined; text: string }>({
    sessionId: input?.sessionId,
    text: "",
  });
  if (composer.sessionId !== input?.sessionId) setComposer({ sessionId: input?.sessionId, text: "" });
  const [dismissed, setDismissed] = useState<{ handoff?: string; notice?: number; stale?: string }>({});
  const lastDraft = useRef<BtwHandoffDraft | null>(null);
  if (state?.draft) lastDraft.current = state.draft;
  else if (state?.notice?.code !== "thread_changed") lastDraft.current = null;

  const answering = !!state?.inFlight;
  const announce = useBtwAnnounce(answering);
  if (!input || !state) return null;
  const thread = state.thread;
  if (!thread && !input.heldOpen) return null;

  const count = thread?.turns.length ?? 0;
  const exchanges = exchangesLabel(count);
  const staleKey = state.staleness ? JSON.stringify(state.staleness) : undefined;
  const threadChanged = state.notice?.code === "thread_changed";
  const previewDraft = state.draft ?? (threadChanged ? lastDraft.current : null);
  const previewVisible = !!previewDraft && previewDraft.handoffId !== dismissed.handoff;
  const label = dockLaneLabel("btw");

  const meta = laneMeta(!!thread, answering, exchanges);

  return {
    key: "btw",
    label,
    icon: <Icon path={mdiChatQuestionOutline} size={0.7} />,
    title: label,
    meta,
    summary: count,
    summaryText: t("dock.btw.summaryText", { exchanges }, "Side thread, {exchanges}"),
    expandable: true,
    announce,
    testId: "composer-btw-container",
    bodyClassName: BODY_CLASS,
    compactBodyClassName: COMPACT_BODY_CLASS,
    actions: answering ? (
      <button
        type="button"
        data-testid="btw-lane-stop"
        aria-label={t("dock.btw.stopAnswerLabel", undefined, "Stop side-thread answer")}
        title={t("dock.btw.stopAnswerTitle", undefined, "Stops only the side thread")}
        onMouseDown={keepFocus}
        onClick={() => input.onCommand({ op: "abort" })}
        className={BTN}
      >
        <Icon path={mdiStop} size={0.55} aria-hidden="true" />
        {t("dock.btw.stopAnswer", undefined, "Stop answer")}
      </button>
    ) : undefined,
    renderBody: () => (
      <BtwLaneBody
        input={input}
        state={state}
        composerText={composer.text}
        onComposerText={(text) => setComposer({ sessionId: input.sessionId, text })}
        previewDraft={previewVisible ? previewDraft : null}
        threadChanged={threadChanged}
        onCancelPreview={() => previewDraft && setDismissed((d) => ({ ...d, handoff: previewDraft.handoffId }))}
        noticeVisible={!!state.notice && state.notice.id !== dismissed.notice && !(threadChanged && previewVisible)}
        onDismissNotice={() => state.notice && setDismissed((d) => ({ ...d, notice: state.notice?.id }))}
        staleVisible={staleKey !== undefined && staleKey !== dismissed.stale}
        onDismissStale={() => setDismissed((d) => ({ ...d, stale: staleKey }))}
      />
    ),
  };
}
