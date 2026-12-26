/**
 * Resizable session-list rail. The resize handle is an always-visible
 * dotted-grip seam matching the split divider (one shared seam language), with
 * a vertically-centered collapse knob floating on it. When collapsed the rail
 * restores via a vertical `SESSIONS` tab using the same rotated-tab idiom as the
 * chat/editor pane peeks. Desktop-only surface: the caller mounts it under
 * `hidden md:flex`, so below the mobile breakpoint the hamburger overlay governs
 * and neither the seam nor the tab renders.
 *
 * See changes: redesign-split-layout-controls, centralize-notification-center (railControl).
 */

import { mdiChevronLeft } from "@mdi/js";
import { type ReactNode, useRef } from "react";
import { useResizeDrag } from "../../hooks/useResizeDrag.js";
import { clampWidth, type SidebarState } from "../../hooks/useSidebarState.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { RestoreTab } from "../split/RestoreTab.js";
import { SeamCollapseButton } from "../split/SeamCollapseButton.js";
import { SeamGrip } from "../split/SeamGrip.js";

interface Props {
  sidebar: SidebarState;
  children: ReactNode;
  /** Shown on top of the collapsed rail (the notification control). */
  railControl?: ReactNode;
}

export function ResizableSidebar({ sidebar, children, railControl }: Props) {
  const { width, collapsed, setWidth, toggleCollapse } = sidebar;
  const sidebarRef = useRef<HTMLDivElement>(null);

  // Drag-to-resize: direct `style.width` preview per frame, `setWidth` once on
  // release (collapse knob stops propagation so a knob press never starts a
  // drag). See change: fix-split-divider-drag (D6).
  const drag = useResizeDrag({
    axis: "x",
    cursor: "col-resize",
    onPreview: (clientX) => {
      if (sidebarRef.current) sidebarRef.current.style.width = `${clampWidth(clientX)}px`;
    },
    onEnd: (clientX) => {
      if (clientX !== null) setWidth(clampWidth(Math.min(clientX, window.innerWidth / 2)));
    },
  });

  // Collapsed → vertical SESSIONS restore tab (same idiom as the pane peeks).
  // `railControl` lies OVER the top of the tab, so the tab's label stays centred.
  if (collapsed) {
    return (
      <div className="relative flex shrink-0">
        <RestoreTab
          side="left"
          label={i18nT("common.sessions", undefined, "Sessions")}
          chevron="›"
          onClick={toggleCollapse}
          title={i18nT("common.expandSidebar", undefined, "Expand sidebar")}
          data-testid="sidebar-expand"
        />
        {railControl && <div className="absolute inset-x-0 top-0 flex justify-center">{railControl}</div>}
      </div>
    );
  }

  // Expanded sidebar with an always-visible dotted-grip resize seam.
  // `maxWidth` keeps half the window for content; the saved width is untouched,
  // so it applies again when the window grows.
  return (
    <div ref={sidebarRef} className="flex flex-shrink-0 relative" style={{ width, maxWidth: "50vw" }}>
      <div className="flex-1 overflow-hidden flex flex-col">{children}</div>
      {/* Resize seam — visible dotted grip + centered collapse knob. */}
      <div
        onPointerDown={drag.onPointerDown}
        onMouseDown={drag.onMouseDown}
        style={{ touchAction: "none" }}
        data-testid="drag-handle"
        className="relative flex w-2.5 shrink-0 cursor-col-resize items-center justify-center bg-[var(--border-primary)] transition-colors hover:bg-blue-500/30 active:bg-blue-500/50"
      >
        <SeamGrip dots={3} data-testid="rail-seam-grip" />
        <SeamCollapseButton
          icon={mdiChevronLeft}
          onClick={toggleCollapse}
          title={i18nT("common.collapseSidebar", undefined, "Collapse sidebar")}
          data-testid="sidebar-collapse"
        />
      </div>
    </div>
  );
}
