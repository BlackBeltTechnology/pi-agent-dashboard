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
import { useEscapeDismiss } from "@blackbelt-technology/pi-dashboard-client-utils/escape-stack";
import { useFocusTrap } from "@blackbelt-technology/pi-dashboard-client-utils/useFocusTrap";
import { useMobile } from "@blackbelt-technology/pi-dashboard-client-utils/useMobile";
import type { QuestionOrigin, QuestionRow } from "@blackbelt-technology/pi-dashboard-shared/question-types.js";
import { QUESTION_PREVIEW_MAX } from "@blackbelt-technology/pi-dashboard-shared/question-types.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import {
  mdiArrowRight,
  mdiCloseCircle,
  mdiCommentQuestion,
  mdiCommentQuestionOutline,
  mdiForumOutline,
  mdiLoading,
  mdiRadioboxMarked,
  mdiShieldAlertOutline,
  mdiViewDashboardOutline,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { type QuestionStackStore, useQuestionStack } from "../../lib/questions/question-store.js";
import { type ReviewArrivalStore, useReviewArrivals } from "../../lib/questions/review-arrivals.js";
import { deriveReviewEntries, type ReviewEntry, type ReviewReason } from "../../lib/questions/review-entries.js";
import { decideQuestionRoute, routeQuestion } from "../../lib/questions/route-question.js";
import { useNow } from "../../lib/time/use-now.js";
import { formatRelativeTime } from "../../lib/util/format.js";

/** Opened on demand only — kept off the entry chunk (mdi-chunk-size gz cap). */
const QuestionDialog = lazy(() => import("./QuestionDialog.js").then((m) => ({ default: m.QuestionDialog })));

const VISIBLE_ROWS = 5;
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
    if ((newQuestion || newReview) && !prefersReducedMotion()) setPulse((p) => p + 1);
  }, [rows, loaded, entries, pending]);

  useEffect(() => {
    if (pulse === 0) return;
    setArriving(true);
    const id = setTimeout(() => setArriving(false), ARRIVE_MS);
    return () => clearTimeout(id);
  }, [pulse]);

  return arriving;
}

const ORIGIN: Record<QuestionOrigin, { icon: string; key: string; en: string }> = {
  file: { icon: mdiShieldAlertOutline, key: "questions.origin.file", en: "File access" },
  "chat-gateway": { icon: mdiForumOutline, key: "questions.origin.chatGateway", en: "Chat gateway" },
  "widget-bar": { icon: mdiViewDashboardOutline, key: "questions.origin.widgetBar", en: "Flow slot" },
};

function OriginBadge({ origin }: { origin: QuestionOrigin }) {
  const o = ORIGIN[origin];
  const tone =
    origin === "file"
      ? "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]"
      : "border-[var(--border-secondary)] bg-[var(--bg-surface)] text-[var(--text-secondary)]";
  return (
    <span data-testid="question-origin" data-origin={origin} className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[10px] leading-none ${tone}`}>
      <Icon path={o.icon} size={0.45} />
      {i18nT(o.key, undefined, o.en)}
    </span>
  );
}

function QuestionRowItem({
  row,
  visible,
  now,
  mobile,
  onActivate,
}: {
  row: QuestionRow;
  visible: boolean;
  now: number;
  mobile: boolean;
  onActivate: (row: QuestionRow) => void;
}) {
  const preview = row.preview.length > QUESTION_PREVIEW_MAX ? `${row.preview.slice(0, QUESTION_PREVIEW_MAX - 1)}…` : row.preview;
  return (
    <li>
      <button
        type="button"
        data-testid={`question-row-${row.id}`}
        onClick={() => onActivate(row)}
        className={`flex w-full flex-col gap-0.5 rounded px-2 py-1.5 text-left bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] focus-ring ${mobile ? "min-h-[44px]" : ""}`}
      >
        <span className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--text-primary)]">
            {row.sessionLabel}
            {row.changeName && (
              <span className="ml-1.5 rounded bg-[var(--bg-surface)] px-1 py-0.5 text-[10px] font-normal text-[var(--text-secondary)]">{row.changeName}</span>
            )}
          </span>
          <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-secondary)]">
            {i18nT("questions.age", { time: formatRelativeTime(now - row.askedAt) }, "{time} ago")}
          </span>
        </span>
        <span data-testid="question-preview" className="line-clamp-2 text-[12px] text-[var(--text-secondary)]">
          {preview}
        </span>
        <span className="mt-0.5 flex items-center gap-2 text-[11px]">
          {row.origin && <OriginBadge origin={row.origin} />}
          {row.briefStatus === "pending" && (
            <span className="inline-flex items-center gap-0.5 text-[var(--text-secondary)]">
              <Icon path={mdiLoading} size={0.45} className="animate-spin motion-reduce:animate-none" />
              {i18nT("questions.summarizing", undefined, "Summarizing…")}
            </span>
          )}
          <span className="ml-auto inline-flex items-center gap-0.5 text-[var(--text-secondary)]">
            {visible ? i18nT("questions.route.go", undefined, "Go to session") : i18nT("questions.route.answer", undefined, "Answer here")}
            <Icon path={visible ? mdiArrowRight : mdiCommentQuestionOutline} size={0.5} />
          </span>
        </span>
      </button>
    </li>
  );
}

const REVIEW_REASON: Record<ReviewReason, { key: string; en: string }> = {
  turn_end: { key: "questions.review.turnEnd", en: "Turn finished" },
  crash: { key: "questions.review.crash", en: "Crashed" },
  input: { key: "questions.review.input", en: "Prompt closed" },
};

function ReviewRowItem({ entry, now, mobile, onOpen }: { entry: ReviewEntry; now: number; mobile: boolean; onOpen: (sessionId: string) => void }) {
  const crash = entry.reason === "crash";
  const reason = REVIEW_REASON[entry.reason];
  return (
    <li>
      <button
        type="button"
        data-testid={`review-row-${entry.sessionId}`}
        onClick={() => onOpen(entry.sessionId)}
        className={`flex w-full flex-col gap-0.5 rounded px-2 py-1.5 text-left bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] focus-ring ${mobile ? "min-h-[44px]" : ""}`}
      >
        <span className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--text-primary)]">
            {entry.label}
            {entry.changeName && (
              <span className="ml-1.5 rounded bg-[var(--bg-surface)] px-1 py-0.5 text-[10px] font-normal text-[var(--text-secondary)]">{entry.changeName}</span>
            )}
          </span>
          {entry.at !== undefined && (
            // Clamped at 0: server / client clock skew must never read as a negative age.
            <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-secondary)]">
              {i18nT("questions.age", { time: formatRelativeTime(Math.max(0, now - entry.at)) }, "{time} ago")}
            </span>
          )}
        </span>
        <span className="mt-0.5 flex items-center gap-2 text-[11px]">
          <span
            data-testid="review-reason"
            className={`inline-flex items-center gap-0.5 ${crash ? "text-[var(--severity-error-fg)]" : "text-[var(--text-secondary)]"}`}
          >
            <Icon path={crash ? mdiCloseCircle : mdiRadioboxMarked} size={0.45} className={crash ? "text-[var(--status-error)]" : "text-[var(--status-unread)]"} />
            {i18nT(reason.key, undefined, reason.en)}
          </span>
          <span className="ml-auto inline-flex items-center gap-0.5 text-[var(--text-secondary)]">
            {i18nT("questions.route.go", undefined, "Go to session")}
            <Icon path={mdiArrowRight} size={0.5} />
          </span>
        </span>
      </button>
    </li>
  );
}

const sectionHeading = "px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-[var(--text-tertiary)]";

function MoreButton({ testId, count, mobile, onClick }: { testId: string; count: number; mobile: boolean; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        data-testid={testId}
        onClick={onClick}
        className={`w-full rounded px-2 py-1.5 text-left text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-ring ${mobile ? "min-h-[44px]" : ""}`}
      >
        {i18nT("questions.more", { count }, "+{count} more")}
      </button>
    </li>
  );
}

interface SectionProps {
  headingId: string;
  now: number;
  mobile: boolean;
  expanded: boolean;
  onExpand: () => void;
}

/** "Needs you": open questions, newest 5 + "+N more". */
function QuestionSection({
  rows,
  sessionById,
  headingId,
  now,
  mobile,
  expanded,
  onExpand,
  onActivate,
}: SectionProps & {
  rows: readonly QuestionRow[];
  sessionById: ReadonlyMap<string, DashboardSession>;
  onActivate: (row: QuestionRow) => void;
}) {
  if (rows.length === 0) return null;
  const shown = expanded ? rows : rows.slice(0, VISIBLE_ROWS);
  const more = rows.length - VISIBLE_ROWS;
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className={sectionHeading}>
        {i18nT("questions.panel.heading", { count: rows.length }, "Needs you · {count}")}
      </h2>
      <ul data-testid="question-list" className="flex flex-col gap-1 px-2 pb-2">
        {shown.map((row) => (
          <QuestionRowItem
            key={row.id}
            row={row}
            visible={decideQuestionRoute(row, sessionById.get(row.sessionId)) !== "dialog"}
            now={now}
            mobile={mobile}
            onActivate={onActivate}
          />
        ))}
        {!expanded && more > 0 && <MoreButton testId="question-more" count={more} mobile={mobile} onClick={onExpand} />}
      </ul>
    </section>
  );
}

/** "To review": unread, settled sessions, newest 5 + "+N more". */
function ReviewSection({
  reviews,
  headingId,
  now,
  mobile,
  expanded,
  onExpand,
  onOpen,
}: SectionProps & { reviews: readonly ReviewEntry[]; onOpen: (sessionId: string) => void }) {
  if (reviews.length === 0) return null;
  const shown = expanded ? reviews : reviews.slice(0, VISIBLE_ROWS);
  const more = reviews.length - VISIBLE_ROWS;
  return (
    <section data-testid="review-section" aria-labelledby={headingId}>
      <h2 id={headingId} className={sectionHeading}>
        {i18nT("questions.review.heading", { count: reviews.length }, "To review · {count}")}
      </h2>
      <ul data-testid="review-list" className="flex flex-col gap-1 px-2 pb-2">
        {shown.map((entry) => (
          <ReviewRowItem key={entry.sessionId} entry={entry} now={now} mobile={mobile} onOpen={onOpen} />
        ))}
        {!expanded && more > 0 && <MoreButton testId="review-more" count={more} mobile={mobile} onClick={onExpand} />}
      </ul>
    </section>
  );
}

interface PanelProps {
  rows: readonly QuestionRow[];
  reviews: readonly ReviewEntry[];
  sessionById: ReadonlyMap<string, DashboardSession>;
  anchor: HTMLElement | null;
  mobile: boolean;
  panelId: string;
  onActivate: (row: QuestionRow) => void;
  onOpenReview: (sessionId: string) => void;
  onClose: () => void;
  pillRef: React.RefObject<HTMLButtonElement | null>;
}

function QuestionPanel({ rows, reviews, sessionById, anchor, mobile, panelId, onActivate, onOpenReview, onClose, pillRef }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [reviewsExpanded, setReviewsExpanded] = useState(false);
  const now = useNow(true);

  useFocusTrap(ref, true);
  useEscapeDismiss(true, onClose);

  // Outside click closes (the pill toggles itself).
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target) || pillRef.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [onClose, pillRef]);

  const rect = anchor?.getBoundingClientRect();
  const desktopStyle = rect && rect.width > 0 ? { left: rect.left, top: rect.bottom, width: rect.width } : undefined;

  const panel = (
    <div
      ref={ref}
      id={panelId}
      role="region"
      aria-label={i18nT("questions.panel.label", undefined, "Notifications")}
      data-testid="question-panel"
      data-variant={mobile ? "sheet" : "dropdown"}
      style={mobile ? { maxHeight: "80vh" } : desktopStyle}
      className={
        mobile
          ? "fixed inset-x-0 bottom-0 z-popover flex flex-col rounded-t-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-xl"
          : `fixed z-popover flex flex-col rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-xl ${desktopStyle ? "" : "left-0 top-10 w-80"}`
      }
    >
      {mobile && <div aria-hidden="true" className="mx-auto mt-2 h-1 w-10 rounded bg-[var(--border-secondary)]" />}
      {/* One scroll area for both sections: ≤ 60vh on desktop, inside the 80vh sheet on mobile. */}
      <div
        data-testid="question-scroll"
        style={mobile ? undefined : { maxHeight: "60vh" }}
        className={mobile ? "min-h-0 overflow-y-auto" : "overflow-y-auto"}
      >
        <QuestionSection
          rows={rows}
          sessionById={sessionById}
          headingId={`${panelId}-needs`}
          now={now}
          mobile={mobile}
          expanded={expanded}
          onExpand={() => setExpanded(true)}
          onActivate={onActivate}
        />
        <ReviewSection
          reviews={reviews}
          headingId={`${panelId}-review`}
          now={now}
          mobile={mobile}
          expanded={reviewsExpanded}
          onExpand={() => setReviewsExpanded(true)}
          onOpen={onOpenReview}
        />
      </div>
    </div>
  );

  return createPortal(
    mobile ? (
      <>
        <div aria-hidden="true" className="fixed inset-0 z-overlay bg-[var(--bg-overlay)]" onClick={onClose} data-testid="question-sheet-scrim" />
        {panel}
      </>
    ) : (
      panel
    ),
    document.body,
  );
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
