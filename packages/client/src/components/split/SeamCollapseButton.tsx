/**
 * Collapse knob centered on a vertical resize seam. Shared by the session-list
 * seam and the chat/editor divider so both collapse the same way. The parent
 * seam must be positioned (`relative`). Stops the press from reaching the seam,
 * so clicking the knob never starts a resize.
 */

import { Icon } from "@mdi/react";

interface SeamCollapseButtonProps {
  /** Chevron path; points toward the pane that collapses. */
  icon: string;
  /** Tooltip and accessible name. */
  title: string;
  onClick: () => void;
  "data-testid"?: string;
}

export function SeamCollapseButton({ icon, title, onClick, "data-testid": testId }: SeamCollapseButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className="absolute left-1/2 top-1/2 z-30 flex h-[22px] w-[18px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-tertiary)] shadow-md transition-colors cursor-pointer hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
      title={title}
      aria-label={title}
      data-testid={testId}
    >
      <Icon path={icon} size={0.55} />
    </button>
  );
}
