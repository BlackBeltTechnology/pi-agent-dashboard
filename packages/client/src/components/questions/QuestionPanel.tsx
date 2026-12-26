/**
 * QuestionPanel — the dropdown / bottom-sheet body of the notification center:
 * "Needs you" (open questions), "To review" (unread, settled sessions), "In
 * progress" (worktree setup), "Active access" (remembered sudo passwords) and
 * "Recent" (past toasts), all inside ONE scroll area (≤ 60vh; inside the 80vh
 * sheet on mobile). An empty section does not render; with none left the panel
 * stays open and says so. When the focused control leaves with its entry, the
 * panel itself takes the focus.
 * Lazy chunk: only mounted while the panel is open, so it stays off the entry
 * chunk (mdi-chunk-size gz cap). Behaviour contract: see `QuestionStack.tsx`.
 * See changes: add-pending-question-stack, add-review-rows-to-question-stack,
 * centralize-notification-center.
 */
import { useEscapeDismiss } from "@blackbelt-technology/pi-dashboard-client-utils/escape-stack";
import { useFocusTrap } from "@blackbelt-technology/pi-dashboard-client-utils/useFocusTrap";
import type { QuestionOrigin, QuestionRow } from "@blackbelt-technology/pi-dashboard-shared/question-types.js";
import { QUESTION_PREVIEW_MAX } from "@blackbelt-technology/pi-dashboard-shared/question-types.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import {
  mdiArrowRight,
  mdiCloseCircle,
  mdiCommentQuestionOutline,
  mdiForumOutline,
  mdiLoading,
  mdiRadioboxMarked,
  mdiShieldAlertOutline,
  mdiViewDashboardOutline,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAllInitRuns } from "../../lib/git/worktree-init-store.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import type { ReviewEntry, ReviewReason } from "../../lib/questions/review-entries.js";
import { decideQuestionRoute } from "../../lib/questions/route-question.js";
import { getSessionDisplayName } from "../../lib/session/session-display-name.js";
import { useNotificationHistory } from "../../lib/state/notification-history.js";
import { useSudoCredentialCache } from "../../lib/state/sudo-credential-bus.js";
import { useNow } from "../../lib/time/use-now.js";
import { formatRelativeTime } from "../../lib/util/format.js";
import { ActiveAccessSection } from "./ActiveAccessSection.js";
import { sectionHeading } from "./center-parts.js";
import { InProgressSection } from "./InProgressSection.js";
import { RecentSection } from "./RecentSection.js";

const VISIBLE_ROWS = 5;

const CORE_ORIGINS: Record<"file" | "widget-bar", { icon: string; key: string; en: string }> = {
  file: { icon: mdiShieldAlertOutline, key: "questions.origin.file", en: "File access" },
  "widget-bar": { icon: mdiViewDashboardOutline, key: "questions.origin.widgetBar", en: "Flow slot" },
};

function originBadgeMeta(origin: QuestionOrigin): { icon: string; key: string; en: string } {
  if (origin === "file") return CORE_ORIGINS.file;
  if (origin === "widget-bar") return CORE_ORIGINS["widget-bar"];
  const camel = origin.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  const words = origin.replace(/-/g, " ");
  const en = words.length > 0 ? words[0]!.toUpperCase() + words.slice(1) : origin;
  return { icon: mdiForumOutline, key: `questions.origin.${camel}`, en };
}

function OriginBadge({ origin }: { origin: QuestionOrigin }) {
  const o = originBadgeMeta(origin);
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

/** `header`: row 1 of the sidebar. `rail`: the collapsed sidebar. `embed`: beside "Open full dashboard". */
export type ControlPlacement = "header" | "rail" | "embed";

const MIN_WIDTH = 320;
const GAP = 8;

/** Desktop dropdown: under the anchor (beside it for the rail), at least 320 px wide and inside the window. */
function dropdownStyle(anchor: HTMLElement | null, placement: ControlPlacement): CSSProperties | undefined {
  const rect = anchor?.getBoundingClientRect();
  if (!rect || rect.width === 0) return undefined;
  const width = Math.min(placement === "header" ? Math.max(rect.width, MIN_WIDTH) : MIN_WIDTH, window.innerWidth);
  const left = placement === "rail" ? rect.right + GAP : rect.left;
  const top = placement === "rail" ? rect.top : rect.bottom;
  return { left: Math.max(0, Math.min(left, window.innerWidth - width - GAP)), top, width, maxHeight: `calc(100vh - ${Math.round(top) + GAP}px)` };
}

export interface PanelProps {
  rows: readonly QuestionRow[];
  reviews: readonly ReviewEntry[];
  sessionById: ReadonlyMap<string, DashboardSession>;
  /** Where the control is: decides on which side of `anchor` the dropdown opens. */
  placement: ControlPlacement;
  anchor: HTMLElement | null;
  mobile: boolean;
  /** Socket open: without it Forget is disabled. */
  connected: boolean;
  onForgetSudo: (sessionId: string) => void;
  panelId: string;
  onActivate: (row: QuestionRow) => void;
  onOpenReview: (sessionId: string) => void;
  onClose: () => void;
  pillRef: React.RefObject<HTMLButtonElement | null>;
}

export function QuestionPanel({ rows, reviews, sessionById, placement, anchor, mobile, connected, onForgetSudo, panelId, onActivate, onOpenReview, onClose, pillRef }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [reviewsExpanded, setReviewsExpanded] = useState(false);
  const now = useNow(true);
  const runs = useAllInitRuns();
  const cache = useSudoCredentialCache();
  const { records } = useNotificationHistory();
  const nothing = rows.length + reviews.length + runs.length + Object.keys(cache).length + records.length === 0;
  const sessionName = (id: string) => {
    const session = sessionById.get(id);
    return session ? getSessionDisplayName(session) : id;
  };

  useFocusTrap(ref, true);
  useEscapeDismiss(true, onClose);

  // Clear all, Dismiss, or an entry that left took the focused control with it: stay in the panel.
  const focused = useRef<Element | null>(null);
  useEffect(() => {
    if (document.activeElement === document.body && focused.current?.isConnected === false) ref.current?.focus({ preventScroll: true });
  });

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

  const desktopStyle = dropdownStyle(anchor, placement);

  const panel = (
    <div
      ref={ref}
      id={panelId}
      role="region"
      tabIndex={-1}
      onFocus={(e) => {
        focused.current = e.target;
      }}
      aria-label={i18nT("questions.panel.label", undefined, "Notifications")}
      data-testid="question-panel"
      data-variant={mobile ? "sheet" : "dropdown"}
      style={mobile ? { maxHeight: "80vh" } : desktopStyle}
      className={
        mobile
          ? "fixed inset-x-0 bottom-0 z-popover flex flex-col rounded-t-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-xl focus:outline-none"
          : `fixed z-popover flex flex-col rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-xl focus:outline-none ${desktopStyle ? "" : "left-0 top-10 w-80"}`
      }
    >
      {mobile && <div aria-hidden="true" className="mx-auto mt-2 h-1 w-10 rounded bg-[var(--border-secondary)]" />}
      {/* One scroll area for every section: ≤ 60vh on desktop, inside the 80vh sheet on mobile. */}
      <div
        data-testid="question-scroll"
        style={mobile ? undefined : { maxHeight: "60vh" }}
        className="min-h-0 overflow-y-auto"
      >
        {nothing && <p className="px-3 py-4 text-[12px] text-[var(--text-secondary)]">{i18nT("center.empty", undefined, "Nothing new")}</p>}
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
        <InProgressSection runs={runs} now={now} mobile={mobile} />
        <ActiveAccessSection cache={cache} sessionName={sessionName} connected={connected} mobile={mobile} onForget={onForgetSudo} />
        <RecentSection records={records} now={now} mobile={mobile} />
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

