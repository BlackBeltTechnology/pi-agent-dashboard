/**
 * Lazy boundaries for the editor-pane viewers that are only reached through the viewer registry
 * (`EditableSpreadsheetTab`, `MermaidViewer`) — own async chunks, off the cold landing. Both are
 * default exports. This module must NOT statically import them (type-only is fine).
 * See change: lazy-load-route-views-and-previews.
 */
import { createLazyBoundary, PaneSkeleton } from "../primitives/LazyBoundary.js";
import type { ViewerProps } from "./types.js";

const fallback = <PaneSkeleton />;

export const EditableSpreadsheetTab = createLazyBoundary<ViewerProps>(() => import("./EditableSpreadsheetTab.js"), { fallback });
export const MermaidViewer = createLazyBoundary<ViewerProps>(() => import("./MermaidViewer.js"), { fallback });
