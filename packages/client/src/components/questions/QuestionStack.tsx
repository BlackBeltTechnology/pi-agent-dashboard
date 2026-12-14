/**
 * QuestionStack — the notification pill (sidebar header row 1, after the YOLO
 * slot) + dropdown panel + the answer dialog host.
 *
 * - Pill: one control, up to two segments — open questions (purple) and
 *   sessions "to review" (unread, settled; `--status-unread`). Shown while
 *   either count is > 0; the accessible name states both non-zero counts;
 *   opens the panel (`aria-expanded` / `aria-controls`). The arrival ring
 *   (`arrive`) runs once for a new question or a LIVE unread arrival that is
 *   listed, and is suppressed under `prefers-reduced-motion`.
 * - Panel: "Needs you" then "To review", each newest-first, newest 5 +
 *   "+N more", both inside ONE scroll area ≤ 60vh (inside the 80vh sheet on
 *   mobile). Desktop: anchored under header row 1 at the sidebar width. Mobile
 *   tier: bottom sheet. Esc / outside click closes; focus returns to the pill.
 *   Review rows open the session (which clears `unread`); no dismiss control.
 * - Activation routes by session visibility (`routeQuestion`): visible → select
 *   the session (`onOpenSession`) and bring the prompt into view; otherwise the
 *   `QuestionDialog` opens.
 * Theme tokens only. See changes: add-pending-question-stack,
 * add-review-rows-to-question-stack.
 */
import { useMobile } from "@blackbelt-technology/pi-dashboard-client-utils/useMobile";
import type { QuestionRow } from "@blackbelt-technology/pi-dashboard-shared/question-types.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiCommentQuestion, mdiRadioboxMarked } from "@mdi/js";
import { Icon } from "@mdi/react";
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { type QuestionStackStore, useQuestionStack } from "../../lib/questions/question-store.js";
import { type ReviewArrivalStore, useReviewArrivals } from "../../lib/questions/review-arrivals.js";
import { deriveReviewEntries, type ReviewEntry } from "../../lib/questions/review-entries.js";
import { routeQuestion } from "../../lib/questions/route-question.js";

/** Opened on demand only — kept off the entry chunk (mdi-chunk-size gz cap). */
const QuestionDialog = lazy(() => import("./QuestionDialog.js").then((m) => ({ default: m.QuestionDialog })));

/** Opened on demand only — the panel body (both sections) stays off the entry chunk too. */
const QuestionPanel = lazy(() => import("./QuestionPanel.js").then((m) => ({ default: m.QuestionPanel })));

const ARRIVE_MS = 600;

export interface QuestionStackProps {
  /** Board sessions (visibility decides the route). */
  sessions: readonly DashboardSession[];
  /** Select the session, reveal it through filters / collapsed folders, open its chat. */
  onOpenSession: (sessionId: string) => void;
  /** Test seam; defaults to the app-wide store fed by `questions_update`. */
  store?: QuestionStackStore;
  /** Sessions in provider-retry backoff: shown as working on their card, so never "to review". */
  retrySessionIds?: ReadonlySet<string>;
  /** Test seam; defaults to the app-wide store fed by live `session_updated` unread edges. */
  arrivals?: ReviewArrivalStore;
}

const NO_RETRY: ReadonlySet<string> = new Set();

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** A question id appeared that the previous (loaded) frame did not hold. */
function hasNewQuestion(previous: { ids: Set<string>; loaded: boolean } | null, rows: readonly QuestionRow[], loaded: boolean): boolean {
  if (!loaded || previous === null || !previous.loaded) return false;
  return rows.some((r) => !previous.ids.has(r.id));
}

/**
 * Mark every LISTED entry whose pending `(id, unreadAt)` this mount has not rung
 * yet, and forget ids that left `pending`. True when at least one is new.
 */
function markNewReviewArrivals(rung: Map<string, number>, entries: readonly ReviewEntry[], pending: ReadonlyMap<string, number>): boolean {
  for (const id of rung.keys()) if (!pending.has(id)) rung.delete(id);
  let fresh = false;
  for (const e of entries) {
    const at = pending.get(e.sessionId);
    if (at === undefined || rung.get(e.sessionId) === at) continue;
    rung.set(e.sessionId, at);
    fresh = true;
  }
  return fresh;
}

/**
 * True for `ARRIVE_MS` after a pulse: a question id that was not open before, or
 * a LISTED review entry whose pending `(id, unreadAt)` this mount has not rung.
 * The detection effect only bumps a counter; the timer effect depends on that
 * counter alone, so an unrelated re-render (App passes a fresh `sessions` array
 * every render) never clears the timer and never leaves `arrive` stuck.
 */
function useArrivalPulse(
  rows: readonly QuestionRow[],
  loaded: boolean,
  entries: readonly ReviewEntry[],
  pending: ReadonlyMap<string, number>,
): boolean {
  const seen = useRef<{ ids: Set<string>; loaded: boolean } | null>(null);
  const rung = useRef(new Map<string, number>());
  const [pulse, setPulse] = useState(0);
  const [arriving, setArriving] = useState(false);

  useEffect(() => {
    const previous = seen.current;
    seen.current = { ids: new Set(rows.map((r) => r.id)), loaded };
    // The first frame (even a non-empty one) is the baseline, not an arrival.
    const newQuestion = hasNewQuestion(previous, rows, loaded);
    const newReview = markNewReviewArrivals(rung.current, entries, pending);
    // The mount baseline marks what is already listed but never rings: a remount
    // (sidebar expand, mobile overlay) must not replay old arrivals.
    if (previous !== null && (newQuestion || newReview) && !prefersReducedMotion()) setPulse((p) => p + 1);
  }, [rows, loaded, entries, pending]);

  useEffect(() => {
    if (pulse === 0) return;
    setArriving(true);
    const id = setTimeout(() => setArriving(false), ARRIVE_MS);
    return () => clearTimeout(id);
  }, [pulse]);

  return arriving;
}

/** Accessible name stating both non-zero counts, e.g. "2 open questions, 5 to review". */
function pillName(questionCount: number, reviewCount: number): string {
  const parts: string[] = [];
  if (questionCount === 1) parts.push(i18nT("questions.pill.one", undefined, "1 open question"));
  else if (questionCount > 1) parts.push(i18nT("questions.pill.many", { count: questionCount }, "{count} open questions"));
  if (reviewCount > 0) parts.push(i18nT("questions.pill.review", { count: reviewCount }, "{count} to review"));
  return parts.join(", ");
}

/** One control, up to two segments (a zero segment is omitted). */
function SplitPill({
  pillRef,
  name,
  open,
  panelId,
  mobile,
  arriving,
  questionCount,
  reviewCount,
  onToggle,
}: {
  pillRef: React.RefObject<HTMLButtonElement | null>;
  name: string;
  open: boolean;
  panelId: string;
  mobile: boolean;
  arriving: boolean;
  questionCount: number;
  reviewCount: number;
  onToggle: () => void;
}) {
  return (
    <button
      ref={pillRef}
      type="button"
      data-testid="question-pill"
      aria-label={name}
      aria-expanded={open}
      aria-controls={panelId}
      aria-haspopup="true"
      onClick={onToggle}
      className={`question-pill inline-flex items-stretch overflow-hidden rounded border border-[var(--border-secondary)] text-[10px] leading-none tabular-nums focus-ring ${
        mobile ? "min-h-[44px] min-w-[44px]" : "min-h-6 min-w-6"
      }${arriving ? " arrive" : ""}`}
    >
      {questionCount > 0 && (
        <span
          data-testid="pill-questions"
          className="inline-flex flex-1 items-center justify-center gap-0.5 bg-[var(--tint-purple-bg)] px-1.5 text-[var(--tint-purple-fg)]"
        >
          <Icon path={mdiCommentQuestion} size={0.5} className="text-[var(--status-needs-you)]" />
          {questionCount}
        </span>
      )}
      {questionCount > 0 && reviewCount > 0 && <span aria-hidden="true" className="w-px bg-[var(--border-secondary)]" />}
      {reviewCount > 0 && (
        <span
          data-testid="pill-review"
          className="inline-flex flex-1 items-center justify-center gap-0.5 px-1.5 text-[var(--text-primary)]"
          style={{ backgroundColor: "color-mix(in srgb, var(--status-unread) 10%, var(--bg-tertiary))" }}
        >
          <Icon path={mdiRadioboxMarked} size={0.5} className="text-[var(--status-unread)]" />
          {reviewCount}
        </span>
      )}
    </button>
  );
}

export function QuestionStack({ sessions, onOpenSession, store, retrySessionIds = NO_RETRY, arrivals }: QuestionStackProps) {
  const { rows, loaded } = useQuestionStack(store);
  const pending = useReviewArrivals(arrivals);
  const mobile = useMobile();
  const panelId = useId();
  const pillRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [dialogRow, setDialogRow] = useState<QuestionRow | null>(null);

  const sessionById = useMemo(() => new Map(sessions.map((s) => [s.id, s])), [sessions]);
  const questionSessionIds = useMemo(() => new Set(rows.map((r) => r.sessionId)), [rows]);
  const reviews = useMemo(
    () => deriveReviewEntries(sessions, { questionSessionIds, retrySessionIds }),
    [sessions, questionSessionIds, retrySessionIds],
  );
  const arriving = useArrivalPulse(rows, loaded, reviews, pending);

  // Keep the dialog's row current; `undefined` means it left the stack.
  const liveDialogRow = dialogRow ? rows.find((r) => r.id === dialogRow.id) : undefined;

  const closePanel = useCallback(() => {
    setOpen(false);
    pillRef.current?.focus();
  }, []);

  const closeDialog = useCallback(() => {
    setDialogRow(null);
    pillRef.current?.focus();
  }, []);

  const activate = useCallback(
    (row: QuestionRow) => {
      setOpen(false);
      routeQuestion(row, {
        session: sessionById.get(row.sessionId),
        openSession: onOpenSession,
        openDialog: setDialogRow,
      });
    },
    [sessionById, onOpenSession],
  );

  // Opening the session sends `session_view`, which clears `unread` everywhere.
  const openReview = useCallback(
    (sessionId: string) => {
      setOpen(false);
      onOpenSession(sessionId);
    },
    [onOpenSession],
  );

  const questionCount = rows.length;
  const reviewCount = reviews.length;
  const count = questionCount + reviewCount;

  // The panel never outlives its last entry (either section keeps it open).
  useEffect(() => {
    if (count === 0) setOpen(false);
  }, [count]);

  if (count === 0 && !dialogRow) return null;

  const name = pillName(questionCount, reviewCount);

  return (
    <>
      {count > 0 && (
        <SplitPill
          pillRef={pillRef}
          name={name}
          open={open}
          panelId={panelId}
          mobile={mobile}
          arriving={arriving}
          questionCount={questionCount}
          reviewCount={reviewCount}
          onToggle={() => setOpen((o) => !o)}
        />
      )}
      {open && count > 0 && (
        <Suspense fallback={null}>
        <QuestionPanel
          rows={rows}
          reviews={reviews}
          sessionById={sessionById}
          anchor={pillRef.current?.closest<HTMLElement>('[data-testid="header-app-bar"]') ?? null}
          mobile={mobile}
          panelId={panelId}
          onActivate={activate}
          onOpenReview={openReview}
          onClose={closePanel}
          pillRef={pillRef}
        />
        </Suspense>
      )}
      {dialogRow && (
        <Suspense fallback={null}>
        <QuestionDialog
          row={liveDialogRow ?? dialogRow}
          gone={liveDialogRow === undefined}
          onClose={closeDialog}
          onOpenSession={(id) => {
            setDialogRow(null);
            onOpenSession(id);
          }}
        />
        </Suspense>
      )}
    </>
  );
}
