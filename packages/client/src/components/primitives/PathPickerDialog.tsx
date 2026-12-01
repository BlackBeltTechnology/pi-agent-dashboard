import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import type { UiPathPickerDialogProps } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { normalizePath } from "@blackbelt-technology/pi-dashboard-shared/platform/paths.js";
import { useState } from "react";
import { browseDirectory } from "../../lib/api/browse-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { inferPlatform } from "../../lib/session/session-grouping.js";
import { PathPicker } from "./PathPicker.js";

/**
 * Host implementation of the `ui:path-picker` plugin primitive: `Dialog` +
 * single-select `PathPicker` (same composition as `PinDirectoryDialog`).
 * PathPicker also confirms a TYPED path, so the choice is verified to be a
 * directory via the guarded `/api/browse` before `onSelect` fires.
 * See change: improve-kb-settings-sources-and-search.
 */
export function PathPickerDialog({ open, initialPath, title, mode, accept, onSelect, onCancel }: UiPathPickerDialogProps) {
  const fileMode = mode === "file";
  const [error, setError] = useState<string | null>(null);
  if (!open) return null;

  const confirm = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const path = normalizePath(trimmed, inferPlatform([trimmed]));
    if (fileMode) {
      // Verify by listing the parent with files=1 and committing the matched entry's own path
      // (a typed directory, a missing name, or a name hidden by the listing is refused).
      const sep = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
      const parent = sep <= 0 ? path.slice(0, sep + 1) || "/" : path.slice(0, sep);
      const name = path.slice(sep + 1);
      try {
        const listing = await browseDirectory(parent, { files: true, hidden: name.startsWith(".") || undefined });
        const hit = name ? listing.entries.find((e) => e.isFile === true && e.name === name) : undefined;
        if (!hit) throw new Error("not a file");
        setError(null);
        onSelect(hit.path);
      } catch {
        setError(i18nT("pathPicker.notFile", undefined, "Not a file. Choose an existing file."));
      }
      return;
    }
    try {
      await browseDirectory(path); // rejects for a file / missing path
    } catch {
      setError(i18nT("pathPicker.notDirectory", undefined, "Not a directory. Choose an existing folder."));
      return;
    }
    setError(null);
    onSelect(path);
  };

  return (
    <Dialog open onClose={onCancel} title={title ?? i18nT("pathPicker.title", undefined, fileMode ? "Choose file" : "Choose folder")} size="lg" testId="path-picker-dialog">
      <PathPicker initialPath={initialPath} mode={mode} accept={accept} onSelect={(p) => void confirm(p)} onCancel={onCancel} rows={8} />
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-500" data-testid="path-picker-error">
          {error}
        </p>
      )}
    </Dialog>
  );
}
