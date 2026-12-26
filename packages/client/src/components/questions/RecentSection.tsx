/**
 * "Recent" of the notification center: past toasts, newest first. Plain text only — an old action could
 * act on something that has changed. Four lines per record until "Show more".
 * Lazy: part of the panel chunk. See change: centralize-notification-center (D5).
 */
import { mdiAlertCircleOutline, mdiAlertOutline, mdiCheck, mdiInformationOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useLayoutEffect, useRef, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { type HistoryRecord, notificationHistory, type RecordVariant } from "../../lib/state/notification-history.js";
import { formatRelativeTime } from "../../lib/util/format.js";
import { CenterSection, touchHeight } from "./center-parts.js";

/** Must match the `line-clamp-4` class below. */
const CLAMP_LINES = 4;

const LOOK: Record<RecordVariant, { icon: string; key: string; en: string; className: string }> = {
  error: { icon: mdiAlertCircleOutline, key: "center.severity.error", en: "Error", className: "text-[var(--severity-error-fg)]" },
  warning: { icon: mdiAlertOutline, key: "center.severity.warning", en: "Warning", className: "text-[var(--severity-warning-fg)]" },
  success: { icon: mdiCheck, key: "center.severity.success", en: "Done", className: "text-[var(--severity-success-fg)]" },
  info: { icon: mdiInformationOutline, key: "center.severity.info", en: "Info", className: "text-[var(--severity-info-fg)]" },
};

const LINK = "focus-ring rounded px-1 text-[12px] text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text-primary)]";

const lineCount = (record: HistoryRecord) => [record.text, record.detail].filter((s) => s !== undefined).join("\n").split("\n").length;

function RecentEntry({ record, now, mobile }: { record: HistoryRecord; now: number; mobile: boolean }) {
  const body = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [wrapsOver, setWrapsOver] = useState(false);
  const look = LOOK[record.variant];
  const word = i18nT(look.key, undefined, look.en);

  // A long line wraps into more than four: only the layout knows.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again for another text
  useLayoutEffect(() => {
    const el = body.current;
    if (el && !expanded) setWrapsOver(el.scrollHeight > el.clientHeight + 1);
  }, [record.text, record.detail, expanded]);

  const long = wrapsOver || lineCount(record) > CLAMP_LINES;
  return (
    <li className="flex items-start gap-2 px-2 py-1 text-[12px]">
      <span role="img" aria-label={word} title={word} className={`mt-px shrink-0 ${look.className}`}>
        <Icon path={look.icon} size={0.6} />
      </span>
      <div className="min-w-0 flex-1">
        <div ref={body} data-testid="recent-text" className={`whitespace-pre-wrap break-words text-[var(--text-primary)] ${expanded ? "" : "line-clamp-4"}`}>
          {record.text}
          {record.detail && <span className="block text-[11px] text-[var(--text-secondary)]">{record.detail}</span>}
        </div>
        {long && (
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded((e) => !e)} className={`${LINK} ${touchHeight(mobile)} -ml-1`}>
            {expanded ? i18nT("center.showLess", undefined, "Show less") : i18nT("center.showMore", undefined, "Show more")}
          </button>
        )}
      </div>
      <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-secondary)]">
        {i18nT("questions.age", { time: formatRelativeTime(Math.max(0, now - record.at)) }, "{time} ago")}
      </span>
    </li>
  );
}

export function RecentSection({ records, now, mobile }: { records: readonly HistoryRecord[]; now: number; mobile: boolean }) {
  if (records.length === 0) return null;
  return (
    <CenterSection
      testId="recent-section"
      title={i18nT("center.recent", { count: records.length }, "Recent · {count}")}
      extra={
        <button type="button" data-testid="recent-clear" onClick={() => notificationHistory.clear()} className={`${LINK} ${touchHeight(mobile)}`}>
          {i18nT("center.clearAll", undefined, "Clear all")}
        </button>
      }
    >
      {records.map((record) => (
        <RecentEntry key={record.id} record={record} now={now} mobile={mobile} />
      ))}
    </CenterSection>
  );
}
