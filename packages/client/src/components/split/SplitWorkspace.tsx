/**
 * Content-area layout surface. Co-mounts the chat column and the editor pane and
 * arranges them per `mode`:
 *   - `closed` — chat fills the column; a right-edge EDITOR restore tab reopens `split`.
 *   - `split`  — chat | draggable `SplitDivider` | editor,
 *                horizontal on desktop / stacked on mobile.
 *   - `full`   — editor fills the column; the chat pane is **kept mounted but
 *                hidden** (so composer draft + scroll survive a `split→full→split`
 *                round-trip) and a leading-edge CHAT restore tab restores `split`.
 *
 * The header `Chat│Split│Editor` switch selects any mode; on desktop the divider
 * also carries a knob that collapses the editor. On desktop (`orientation "h"`) the chat pane wears an
 * always-visible CHAT caption and the collapsed panes restore via in-flow
 * rotated tabs (push, never overlay — kills the narrow-pane overlap bug). The
 * stacked mobile split (`orientation "v"`) keeps its existing edge-grabber peek.
 *
 * The chat + editor wrappers carry stable `key`s so a mode change never remounts
 * `ChatView` (the `full` invariant) — only the divider/tabs mount and unmount.
 *
 * See change: redesign-split-layout-controls (was: editor-layout-modes).
 */

import { mdiChevronRight, mdiViewSplitVertical } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useCallback, useRef } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import type { SplitMode, SplitOrientation } from "../../lib/layout/split-state.js";
import { type AxisRect, ratioFromPointer } from "../../lib/layout/useSplitRatio.js";
import { PopoverBoundaryProvider } from "../../lib/state/PopoverBoundaryContext.js";
import { RestoreTab } from "./RestoreTab.js";
import { SeamCollapseButton } from "./SeamCollapseButton.js";
import { SplitDivider } from "./SplitDivider.js";

interface SplitWorkspaceProps {
  mode: SplitMode;
  /** Chat pane fraction of the split (0..1); editor gets the remainder. */
  ratio: number;
  orientation: SplitOrientation;
  onRatioChange: (ratio: number) => void;
  /** Set the layout mode (header switch, divider knob, restore tabs). */
  onModeChange: (mode: SplitMode) => void;
  chat: React.ReactNode;
  editor: React.ReactNode;
  /**
   * Tablet replace-chat mode (auto-canvas Decision 1): on the tablet tier the
   * editor takes the full width and the chat pane is NOT mounted (no
   * side-by-side, no divider). Desktop keeps side-by-side.
   */
  replaceChat?: boolean;
}

export function SplitWorkspace({
  mode,
  ratio,
  orientation,
  onRatioChange,
  onModeChange,
  chat,
  editor,
  replaceChat = false,
}: SplitWorkspaceProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Clipping boundary for popovers rendered in the chat pane (ChatViewMenu,
  // ModelSelector, ThinkingLevelSelector, composer menus). Provided via context
  // so those popovers flip/clamp against this offset `overflow-hidden` pane
  // rather than the viewport. See change: fix-popover-container-clip.
  const chatPaneRef = useRef<HTMLDivElement>(null);
  const editorPaneRef = useRef<HTMLDivElement>(null);

  const ratioAt = useCallback(
    (clientPos: number): number | null => {
      const el = containerRef.current;
      if (!el) return null;
      const box = el.getBoundingClientRect();
      const rect: AxisRect =
        orientation === "h" ? { start: box.left, size: box.width } : { start: box.top, size: box.height };
      return ratioFromPointer(orientation, clientPos, rect);
    },
    [orientation],
  );
  // Drag preview writes flex-grow straight to the DOM (no React render, no
  // storage write per frame); the single commit happens on release.
  // See change: fix-split-divider-drag (D5).
  const previewRatio = useCallback(
    (clientPos: number) => {
      const r = ratioAt(clientPos);
      if (r === null) return;
      if (chatPaneRef.current) chatPaneRef.current.style.flexGrow = String(r);
      if (editorPaneRef.current) editorPaneRef.current.style.flexGrow = String(1 - r);
    },
    [ratioAt],
  );
  const commitRatio = useCallback(
    (clientPos: number | null) => {
      if (clientPos === null) return;
      const r = ratioAt(clientPos);
      if (r !== null) onRatioChange(r);
    },
    [ratioAt, onRatioChange],
  );

  const isClosed = mode === "closed";
  const isSplit = mode === "split";
  const isFull = mode === "full";
  const isDesktop = orientation === "h";

  if (replaceChat && !isClosed) {
    // Tablet: the canvas replaces chat — full-width editor, chat pane omitted.
    return (
      <div
        data-testid="split-editor-pane"
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        {editor}
      </div>
    );
  }

  const dir = isDesktop ? "flex-row" : "flex-col";

  return (
    <div ref={containerRef} className={`relative flex min-h-0 min-w-0 flex-1 ${dir}`}>
      {/* Desktop: leading-edge CHAT restore tab (in-flow, pushes content). */}
      {isDesktop && isFull && (
        <RestoreTab
          key="chat-peek"
          side="left"
          label={i18nT("layout.chat", undefined, "Chat")}
          chevron="›"
          onClick={() => onModeChange("split")}
          title={i18nT("layout.openChatPeek", undefined, "Show chat")}
          data-testid="chat-peek"
        />
      )}

      {/* Chat pane — always mounted; hidden (not unmounted) in `full` so the
          composer draft + scroll position survive a split→full→split trip. */}
      <div
        key="chat"
        ref={chatPaneRef}
        data-testid="split-chat-pane"
        className={`flex min-h-0 min-w-0 flex-col overflow-hidden ${isFull ? "hidden" : ""}`}
        style={isSplit ? { flexGrow: ratio, flexShrink: 1, flexBasis: 0 } : isClosed ? { flex: "1 1 0" } : undefined}
      >
        <PopoverBoundaryProvider value={chatPaneRef}>{chat}</PopoverBoundaryProvider>
      </div>

      {/* Divider — `split` only. Desktop adds the editor collapse knob. */}
      {isSplit && (
        <SplitDivider
          key="divider"
          orientation={orientation}
          onResize={previewRatio}
          onResizeEnd={commitRatio}
          data-testid="split-divider"
          title={i18nT("common.dragToResize", undefined, "Drag to resize")}
          knob={
            isDesktop && (
              <SeamCollapseButton
                icon={mdiChevronRight}
                onClick={() => onModeChange("closed")}
                title={i18nT("layout.foldEditor", undefined, "Collapse editor")}
                data-testid="editor-collapse"
              />
            )
          }
        />
      )}

      {/* Editor pane — mounted in `split` and `full`, unmounted in `closed`.
          Its EDITOR caption lives inside EditorPane's own header row. */}
      {!isClosed && (
        <div
          key="editor"
          ref={editorPaneRef}
          data-testid="split-editor-pane"
          className="flex min-h-0 min-w-0 flex-col overflow-hidden"
          style={isSplit ? { flexGrow: 1 - ratio, flexShrink: 1, flexBasis: 0 } : { flex: "1 1 0" }}
        >
          <PopoverBoundaryProvider value={editorPaneRef}>{editor}</PopoverBoundaryProvider>
        </div>
      )}

      {/* Desktop: trailing-edge EDITOR restore tab (in-flow, pushes content). */}
      {isDesktop && isClosed && (
        <RestoreTab
          key="editor-peek"
          side="right"
          label={i18nT("layout.editor", undefined, "Editor")}
          chevron="‹"
          onClick={() => onModeChange("split")}
          title={i18nT("layout.openEditorPeek", undefined, "Open editor")}
          data-testid="editor-peek"
        />
      )}

      {/* Mobile (stacked `v`): keep the existing absolute edge-grabber peeks. */}
      {!isDesktop && isClosed && (
        <button
          key="editor-peek"
          type="button"
          onClick={() => onModeChange("split")}
          data-testid="editor-peek"
          title={i18nT("layout.openEditorPeek", undefined, "Open editor")}
          aria-label={i18nT("layout.openEditorPeek", undefined, "Open editor")}
          className="absolute right-0 top-1/2 -translate-y-1/2 z-10 flex items-center rounded-l border border-r-0 border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-0.5 py-2 text-[var(--text-tertiary)] hover:text-blue-400 hover:bg-blue-500/10"
        >
          <Icon path={mdiViewSplitVertical} size={0.55} />
        </button>
      )}
      {!isDesktop && isFull && (
        <button
          key="chat-peek"
          type="button"
          onClick={() => onModeChange("split")}
          data-testid="chat-peek"
          title={i18nT("layout.openChatPeek", undefined, "Show chat")}
          aria-label={i18nT("layout.openChatPeek", undefined, "Show chat")}
          className="absolute left-0 top-1/2 -translate-y-1/2 z-10 flex items-center rounded-r border border-l-0 border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-0.5 py-2 text-[var(--text-tertiary)] hover:text-blue-400 hover:bg-blue-500/10"
        >
          <Icon path={mdiChevronRight} size={0.7} />
        </button>
      )}
    </div>
  );
}
