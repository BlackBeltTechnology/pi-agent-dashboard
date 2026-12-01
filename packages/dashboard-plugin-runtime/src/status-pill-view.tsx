/**
 * Table-driven status pill without any string table: the caller passes the label, the
 * status-table entry supplies glyph and pill state. Renders `SettingsStatusPill
 * icon={null}` because the table's own glyph is the shape (status is never colour
 * alone); `pulse` animates the glyph and stops under `prefers-reduced-motion`.
 * See change: add-agent-control-renderer (design D2).
 */
import type { ReactElement } from "react";
import { SettingsStatusPill, type SettingsStatusTone } from "./settings-fields.js";
import type { PillState, StatusGlyphEntry } from "./status-pill.js";

const TONE: Record<PillState, SettingsStatusTone> = {
  running: "info",
  success: "success",
  error: "error",
  info: "info",
  warn: "warning",
  muted: "neutral",
};

export interface StatusPillViewProps {
  entry: StatusGlyphEntry;
  label: string;
  /** Raw status enum, exposed as `data-status`. */
  status: string;
  testId?: string;
  pulse?: boolean;
}

export function StatusPillView({ entry, label, status, testId, pulse }: StatusPillViewProps): ReactElement {
  return (
    <SettingsStatusPill tone={TONE[entry.pill]} icon={null} status={status} testId={testId}>
      <span aria-hidden="true" className={pulse ? "animate-pulse motion-reduce:animate-none" : undefined}>
        {entry.glyph}
      </span>
      {label}
    </SettingsStatusPill>
  );
}
