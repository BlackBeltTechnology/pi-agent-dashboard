/**
 * Editable spreadsheet tab — the `.csv` Preview/Edit toggle (D4): Preview is the
 * `SpreadsheetPreview` grid, Edit is the raw CSV text (shared `EditablePreviewTab`).
 *
 * Only `.csv` reaches this tab today (the sole `editable` spreadsheet); binary
 * `.xlsx`/`.xls` render the read-only grid directly.
 *
 * See change: open-view-command-in-editor-pane (D4).
 */
import { SpreadsheetPreview } from "../preview/SpreadsheetPreview.js";
import { EditablePreviewTab } from "./EditablePreviewTab.js";
import type { ViewerProps } from "./types.js";

export default function EditableSpreadsheetTab({ cwd, path }: ViewerProps) {
  return (
    <EditablePreviewTab
      cwd={cwd}
      path={path}
      testIdPrefix="csv"
      preview={
        // chunk marker: this testid literal is asserted unique + off the landing graph by mdi-chunk-size.test.ts (LAZY_SUBSYSTEMS) — keep.
        <div data-testid="editable-spreadsheet-preview" className="h-full">
          <SpreadsheetPreview target={{ kind: "file", cwd, path }} />
        </div>
      }
    />
  );
}
