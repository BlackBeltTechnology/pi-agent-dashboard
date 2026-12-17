/**
 * Code-split surfaced rows of the collapsed composer dock: they only mount while a surface is active,
 * so they stay off the cold-landing entry chunk (cap: `mdi-chunk-size.test.ts`). Tests map this to the
 * eager component (`test-support/eager-lazy-dialogs.ts`).
 * See change: move-canvas-server-chip-to-dock-lane.
 */
import { lazy } from "react";

export const LazyDockSurfacedRows = lazy(() => import("./DockSurfacedRows.js").then((m) => ({ default: m.DockSurfacedRows })));
