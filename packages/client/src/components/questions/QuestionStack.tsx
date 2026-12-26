/**
 * QuestionStack — the notification center's control (a bell, always rendered),
 * its panel, and the answer dialog host.
 *
 * - Control: one bell with ONE number, open questions plus sessions "to review"
 *   (unread, settled); needs-you colour while a question waits, else unread. A
 *   dot marks unseen past toasts (error colour if one is an error), glyphs mark
 *   running worktree setup and a remembered sudo password. The accessible name
 *   is "Notifications" plus every non-zero part. The arrival ring (`arrive`)
 *   runs once for a new question or a LIVE unread arrival that is listed, and is
 *   suppressed under `prefers-reduced-motion`.
 * - Placement: header row 1, the collapsed rail (`rail`, glyphs below the bell)
 *   or beside "Open full dashboard" (`embed`). At most one is on screen.
 * - Panel (`QuestionPanel`): five sections in ONE scroll area; it stays open
 *   until the user closes it. Opening it marks every record as seen. Esc /
 *   outside click closes; focus returns to the control.
 * - `hideWaiting` (Focus mode shows its own waiting list): no number, no counts
 *   in the name, no ring, no first two sections. Arrivals are still tracked, so
 *   turning it off never rings for old entries.
 * - Activation routes by session visibility (`routeQuestion`): visible → select
 *   the session (`onOpenSession`) and bring the prompt into view; otherwise the
 *   `QuestionDialog` opens.
 * Theme tokens only. See changes: add-pending-question-stack,
 * add-review-rows-to-question-stack, centralize-notification-center.
 */
import { useMobile } from "@blackbelt-technology/pi-dashboard-client-utils/useMobile";
import type { QuestionRow } from "@blackbelt-technology/pi-dashboard-shared/question-types.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiBellOutline, mdiKeyVariant, mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import { lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAllInitRuns } from "../../lib/git/worktree-init-store.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { type QuestionStackStore, useQuestionStack } from "../../lib/questions/question-store.js";
import { type ReviewArrivalStore, useReviewArrivals } from "../../lib/questions/review-arrivals.js";
import { deriveReviewEntries, type ReviewEntry } from "../../lib/questions/review-entries.js";
import { routeQuestion } from "../../lib/questions/route-question.js";
import { notificationHistory, useNotificationHistory } from "../../lib/state/notification-history.js";
import { useSudoCredentialCache } from "../../lib/state/sudo-credential-bus.js";
import { HEADER_ICON_SIZE } from "../primitives/header-icon-button.js";
import type { ControlPlacement } from "./QuestionPanel.js";

/** Opened on demand only — kept off the entry chunk (mdi-chunk-size gz cap). */
const QuestionDialog = lazy(() => import("./QuestionDialog.js").then((m) => ({ default: m.QuestionDialog })));

/** Opened on demand only — the panel body (every section) stays off the entry chunk too. */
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
  placement?: ControlPlacement;
  /** Socket open; Forget is disabled without it. */
  connected?: boolean;
  /** Ask the server to forget the sudo password it keeps for a session. */
  onForgetSudo?: (sessionId: string) => void;
  /** The sidebar shows questions and reviews in its own list (Focus mode). */
  hideWaiting?: boolean;
}

const NO_RETRY: ReadonlySet<string> = new Set();
const NO_ROWS: readonly QuestionRow[] = [];
const NO_REVIEWS: readonly ReviewEntry[] = [];
const noop = () => {};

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
 * While `muted` arrivals are only noted: they do not ring now or later.
 */
function useArrivalPulse(
  rows: readonly QuestionRow[],
  loaded: boolean,
  entries: readonly ReviewEntry[],
  pending: ReadonlyMap<string, number>,
  muted: boolean,
): boolean {
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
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
    if (previous !== null && (newQuestion || newReview) && !mutedRef.current && !prefersReducedMotion()) setPulse((p) => p + 1);
  }, [rows, loaded, entries, pending]);

  useEffect(() => {
    if (pulse === 0) return;
    setArriving(true);
    const id = setTimeout(() => setArriving(false), ARRIVE_MS);
    return () => clearTimeout(id);
  }, [pulse]);

  return arriving;
}

/** What the bell shows and says. */
interface BellState {
  questions: number;
  reviews: number;
  setup: boolean;
  access: boolean;
  unseen: number;
  unseenError: boolean;
}

/** "Notifications" plus every non-zero part, e.g. "Notifications, 2 open questions, 5 to review". */
function bellName({ questions, reviews, setup, access, unseen }: BellState): string {
  const parts = [i18nT("questions.panel.label", undefined, "Notifications")];
  if (questions === 1) parts.push(i18nT("questions.pill.one", undefined, "1 open question"));
  else if (questions > 1) parts.push(i18nT("questions.pill.many", { count: questions }, "{count} open questions"));
  if (reviews > 0) parts.push(i18nT("questions.pill.review", { count: reviews }, "{count} to review"));
  if (setup) parts.push(i18nT("center.setupRunning", undefined, "setup running"));
  if (access) parts.push(i18nT("center.sudoCached", undefined, "sudo password cached"));
  if (unseen > 0) parts.push(i18nT("center.nNew", { count: unseen }, "{count} new"));
  return parts.join(", ");
}

const COUNT_TONE = {
  "needs-you": "border-[var(--status-needs-you)] bg-[color-mix(in_srgb,var(--status-needs-you)_18%,var(--bg-secondary))] text-[var(--tint-purple-fg)]",
  unread: "border-[var(--status-unread)] bg-[var(--bg-tertiary)] text-[var(--text-primary)]",
};

function boxClass(placement: ControlPlacement, mobile: boolean): string {
  if (mobile) return "min-h-[44px] min-w-[44px]";
  return placement === "rail" ? "w-[34px] flex-col py-1.5" : "h-7 min-w-7";
}

function Bell({
  pillRef,
  state,
  open,
  panelId,
  mobile,
  placement,
  arriving,
  onToggle,
}: {
  pillRef: React.RefObject<HTMLButtonElement | null>;
  state: BellState;
  open: boolean;
  panelId: string;
  mobile: boolean;
  placement: ControlPlacement;
  arriving: boolean;
  onToggle: () => void;
}) {
  const count = state.questions + state.reviews;
  const tone = state.questions > 0 ? "needs-you" : "unread";
  const name = bellName(state);
  return (
    <button
      ref={pillRef}
      type="button"
      data-testid="question-pill"
      data-placement={placement}
      aria-label={name}
      title={name}
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      aria-haspopup="true"
      onClick={onToggle}
      className={`question-pill focus-ring inline-flex shrink-0 items-center justify-center gap-1 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] aria-expanded:bg-[var(--bg-hover)] aria-expanded:text-[var(--text-primary)] ${boxClass(placement, mobile)}${arriving ? " arrive" : ""}`}
    >
      <span className="relative inline-flex size-7 shrink-0 items-center justify-center">
        <Icon path={mdiBellOutline} size={HEADER_ICON_SIZE} />
        {count > 0 && (
          <span
            data-testid="pill-count"
            data-tone={tone}
            className={`absolute right-0 top-0 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border px-0.5 text-[10px] font-semibold leading-none tabular-nums ${COUNT_TONE[tone]}`}
          >
            {count}
          </span>
        )}
        {state.unseen > 0 && (
          <span
            data-testid="bell-dot"
            data-tone={state.unseenError ? "error" : "info"}
            className={`absolute right-0.5 size-2 rounded-full border border-[var(--bg-secondary)] ${state.unseenError ? "bg-[var(--status-error)]" : "bg-[var(--accent)]"} ${count > 0 ? "bottom-0.5" : "top-0.5"}`}
          />
        )}
      </span>
      {state.setup && (
        <span data-testid="bell-setup" className="inline-flex">
          <Icon path={mdiLoading} size={0.55} className="animate-spin motion-reduce:animate-none" />
        </span>
      )}
      {state.access && (
        <span data-testid="bell-key" className="inline-flex text-[var(--severity-warning-fg)]">
          <Icon path={mdiKeyVariant} size={0.55} />
        </span>
      )}
    </button>
  );
}

export function QuestionStack({
  sessions,
  onOpenSession,
  store,
  retrySessionIds = NO_RETRY,
  arrivals,
  placement = "header",
  connected = true,
  onForgetSudo = noop,
  hideWaiting = false,
}: QuestionStackProps) {
  const { rows, loaded } = useQuestionStack(store);
  const pending = useReviewArrivals(arrivals);
  const history = useNotificationHistory();
  const runs = useAllInitRuns();
  const cache = useSudoCredentialCache();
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
  const arriving = useArrivalPulse(rows, loaded, reviews, pending, hideWaiting);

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

  // Open: every listed record is seen, also one that arrives or is read from storage meanwhile.
  useLayoutEffect(() => {
    if (open && history.records.length > 0) notificationHistory.markSeen();
  }, [open, history]);

  const waitingRows = hideWaiting ? NO_ROWS : rows;
  const waitingReviews = hideWaiting ? NO_REVIEWS : reviews;
  const state: BellState = {
    questions: waitingRows.length,
    reviews: waitingReviews.length,
    setup: runs.some((r) => r.phase === "running"),
    access: Object.keys(cache).length > 0,
    unseen: open ? 0 : history.unseen,
    unseenError: history.unseenError,
  };

  return (
    <>
      <Bell
        pillRef={pillRef}
        state={state}
        open={open}
        panelId={panelId}
        mobile={mobile}
        placement={placement}
        arriving={arriving && !hideWaiting}
        onToggle={() => setOpen((o) => !o)}
      />
      {open && (
        <Suspense fallback={null}>
          <QuestionPanel
            rows={waitingRows}
            reviews={waitingReviews}
            sessionById={sessionById}
            placement={placement}
            anchor={(placement === "header" && pillRef.current?.closest<HTMLElement>('[data-testid="header-app-bar"]')) || pillRef.current}
            mobile={mobile}
            connected={connected}
            onForgetSudo={onForgetSudo}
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
