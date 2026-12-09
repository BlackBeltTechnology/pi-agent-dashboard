/**
 * Settings ▸ Sessions ▸ Session list ▸ "Group sessions by" Row (ui-plan §8).
 * 3-segment `role="radiogroup"` (None / Status / Location); ←/→ move the
 * value. Instant-apply over WS (`set_default_group_by`) — server-owned and
 * shared across browsers, so it bypasses the Save-bar draft on purpose.
 * See change: session-list-group-by.
 */
import { GROUP_BY_MODES, type GroupByMode } from "@blackbelt-technology/pi-dashboard-shared/session-group-by.js";
import type React from "react";
import { useId, useRef } from "react";
import { t } from "../../lib/i18n/i18n.js";
import { groupByModeLabel } from "../session/GroupByChip.js";
import { Row } from "./kit/index.js";

export function DefaultGroupingField({
  value,
  onChange,
  disabled,
}: {
  value: GroupByMode;
  onChange: (mode: GroupByMode) => void;
  disabled?: boolean;
}) {
  const labelId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: React.KeyboardEvent, idx: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const n = GROUP_BY_MODES.length;
    const next = (idx + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
    onChange(GROUP_BY_MODES[next]);
    refs.current[next]?.focus();
  }

  return (
    <Row
      label={t("settings.groupSessionsBy", undefined, "Group sessions by")}
      testId="group-by"
      keyName="defaultGroupBy"
      help={t("settings.defaultGroupingHint", undefined, "The starting grouping on every device. You can still change it from the list; a folder can set its own in Folder settings.")}
    >
      <div data-testid="settings-default-grouping" className="contents">
        <span id={labelId} className="sr-only">{t("settings.groupSessionsBy", undefined, "Group sessions by")}</span>
        <div
          role="radiogroup"
          aria-labelledby={labelId}
          className="inline-flex gap-0.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] p-0.5"
        >
          {GROUP_BY_MODES.map((mode, idx) => {
            const checked = mode === value;
            return (
              <button
                key={mode}
                ref={(el) => {
                  refs.current[idx] = el;
                }}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                disabled={disabled}
                onClick={() => onChange(mode)}
                onKeyDown={(e) => onKeyDown(e, idx)}
                data-testid={`settings-default-grouping-${mode}`}
                className={`focus-ring min-h-[28px] rounded px-2.5 text-[12px] font-semibold disabled:cursor-not-allowed ${
                  checked ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {mode === "location" ? t("settings.groupByFolder", undefined, "Folder") : groupByModeLabel(mode)}
              </button>
            );
          })}
        </div>
      </div>
    </Row>
  );
}
