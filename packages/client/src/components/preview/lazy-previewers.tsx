/**
 * Lazy boundaries for the specialized rich previewers (AsciiDoc / Docx / Eml / Pptx / Spreadsheet /
 * Diagram) — the single definition shared by `viewer-registry.tsx`, `FilePreviewOverlay.tsx` and
 * `PreviewCard.tsx`, so every eager import site is gone and each previewer is its own async chunk
 * (never on the cold landing). Each previewer gets its own pane-shaped skeleton + retry card.
 * This module must NOT statically import the previewer modules (type-only is fine).
 * See change: lazy-load-route-views-and-previews.
 */
import type { ComponentProps, ComponentType } from "react";
import { createLazyBoundary, PaneSkeleton } from "../primitives/LazyBoundary.js";

const fallback = <PaneSkeleton />;

export const AsciiDocPreview: ComponentType<ComponentProps<typeof import("./AsciiDocPreview.js").AsciiDocPreview>> = createLazyBoundary<ComponentProps<typeof import("./AsciiDocPreview.js").AsciiDocPreview>>(
  () => import("./AsciiDocPreview.js").then((m) => ({ default: m.AsciiDocPreview })),
  { fallback },
);
export const DiagramPreview: ComponentType<ComponentProps<typeof import("./DiagramPreview.js").DiagramPreview>> = createLazyBoundary<ComponentProps<typeof import("./DiagramPreview.js").DiagramPreview>>(
  () => import("./DiagramPreview.js").then((m) => ({ default: m.DiagramPreview })),
  { fallback },
);
export const DocxPreview: ComponentType<ComponentProps<typeof import("./DocxPreview.js").DocxPreview>> = createLazyBoundary<ComponentProps<typeof import("./DocxPreview.js").DocxPreview>>(
  () => import("./DocxPreview.js").then((m) => ({ default: m.DocxPreview })),
  { fallback },
);
export const EmlPreview: ComponentType<ComponentProps<typeof import("./EmlPreview.js").EmlPreview>> = createLazyBoundary<ComponentProps<typeof import("./EmlPreview.js").EmlPreview>>(
  () => import("./EmlPreview.js").then((m) => ({ default: m.EmlPreview })),
  { fallback },
);
export const PptxPreview: ComponentType<ComponentProps<typeof import("./PptxPreview.js").PptxPreview>> = createLazyBoundary<ComponentProps<typeof import("./PptxPreview.js").PptxPreview>>(
  () => import("./PptxPreview.js").then((m) => ({ default: m.PptxPreview })),
  { fallback },
);
export const SpreadsheetPreview: ComponentType<ComponentProps<typeof import("./SpreadsheetPreview.js").SpreadsheetPreview>> = createLazyBoundary<ComponentProps<typeof import("./SpreadsheetPreview.js").SpreadsheetPreview>>(
  () => import("./SpreadsheetPreview.js").then((m) => ({ default: m.SpreadsheetPreview })),
  { fallback },
);
