/**
 * `EditorPane` behind a lazy boundary (like `LazySettingsPanel`): `EditorPane.tsx` plus the viewer
 * registry it reaches is its own chunk, fetched the first time a pane mounts — never on the cold
 * landing. This module must NOT statically import `EditorPane.js` (type-only is fine). Loading →
 * pane-shaped skeleton; chunk failure → retry card (fresh `React.lazy` on Retry).
 * See change: lazy-load-route-views-and-previews.
 */
import { createLazyBoundary, PaneSkeleton } from "../primitives/LazyBoundary.js";

export const LazyEditorPane = createLazyBoundary<object>(
  () => import("./EditorPane.js").then((m) => ({ default: m.EditorPane })),
  { fallback: <PaneSkeleton /> },
);
