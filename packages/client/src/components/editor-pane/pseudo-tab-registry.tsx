/**
 * Pseudo-tab viewer registry — half (b) of the D3 registry split.
 *
 * Maps the four explicitly-opened `PseudoTabViewer` kinds to their components.
 * These are never returned by `fileKind()`; a tab reaches them only via an
 * explicit open under a virtual path (`diff:<rel>`, `term:<id>`, `url:<url>`,
 * `live:<url>`), so they carry no meaningful file size and skip the
 * `CappedViewer` size gate entirely.
 *
 * This half owns the `DiffViewer` import — which is exactly why it must be
 * imported ONLY by `EditorPane` (the pane's composition root, which nothing in
 * the cycle imports). `CappedViewer` importing this file would re-form
 * `CappedViewer -> DiffViewer -> DiffPanel -> DiffFilePreview -> CappedViewer`.
 *
 * D4 (change: add-lazy-terminal-diff-bootstrap): the `DiffViewer` value is a
 * `React.lazy` wrapper, so the rich diff-viewer chunk is not in the cold graph.
 * The cycle boundary is unchanged — this module still owns the (now dynamic)
 * import. No local `Suspense` — `EditorPane.tsx` already wraps the pseudo-tab
 * body in one with a "Loading viewer…" fallback.
 *
 * A `source:<abs>` tab (read-only source of a real file, rich-chat-links D10) is deliberately NOT a registry
 * kind: it is a `monaco` tab under a virtual path, resolved by `EditorPane` via the `viewer-kinds` helpers.
 *
 * See change: cleanup-import-cycles (D3).
 */

import type { ComponentType } from "react";
import { lazyWithRetry } from "../primitives/LazyBoundary.js";
import type { ViewerProps } from "./types.js";
import UrlViewer from "./UrlViewer.js";
import type { RegistryPseudoTabViewer } from "./viewer-kinds.js";

const DiffViewer = lazyWithRetry(() => import("./DiffViewer.js"));
// The live preview viewer (capability lifecycle, address bar, egress banner, picker) is off the cold landing.
// See change: improve-canvas-html-and-url-ux.
const LiveServerViewer = lazyWithRetry(() => import("./LiveServerViewer.js"));

/**
 * `terminal` viewer placeholder. A `term:<id>` tab's real xterm mount lives in
 * the keep-alive `TerminalPaneLayer` (single mount per id — see change:
 * terminals-in-tabbed-panes), so the registry entry renders nothing.
 */
const TerminalPlaceholder = (_p: ViewerProps) => null;

// `plugin` is not a key: plugin tabs render via `PluginTabHost` (change:
// add-browser-editor-pane-tab).
export const pseudoTabRegistry: Record<RegistryPseudoTabViewer, ComponentType<ViewerProps>> = {
  "live-server": LiveServerViewer,
  // Opened explicitly under a virtual `url:<url>` path (never from `fileKind()`),
  // for `canvas()` url/youtube declares. See change: auto-canvas (S35).
  url: UrlViewer,
  diff: DiffViewer,
  // See TerminalPlaceholder above — real mount is the keep-alive layer.
  terminal: TerminalPlaceholder,
};
