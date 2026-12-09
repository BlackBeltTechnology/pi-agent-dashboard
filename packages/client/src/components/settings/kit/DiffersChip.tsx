import { mdiFolderOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useId, useRef, useState } from "react";
import { buildFolderSettingsUrl } from "../../../lib/nav/route-builders.js";

export interface DiffersEntry {
  /** Folder path (`cwd`): the Open link goes to its Folder settings page. */
  cwd: string;
  /** Folder display name. */
  name: string;
  /** This folder's value, in words ("Off"). */
  value: string;
}

/**
 * "Differs in <n> folder(s)" chip of a Global row that some folders set differently. Activating it
 * lists each folder by name with its value and an Open action that opens that folder's Folder
 * settings on `page` (`/folder/:cwd/settings/<page>`). Renders nothing without overrides.
 * See change: redesign-settings-ux-and-onboarding (task 8.5; the per-folder data comes from the page).
 */
export function DiffersChip({ entries, page, onOpen }: { entries: DiffersEntry[]; page: string; onOpen: (url: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const listId = useId();
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", out);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  if (entries.length === 0) return null;
  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        data-testid="settings-differs-chip"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen(!open)}
        className="focus-ring inline-flex items-center gap-1 rounded-full border border-[var(--border-secondary)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
      >
        <Icon path={mdiFolderOutline} size={0.45} aria-hidden />
        Differs in {entries.length} {entries.length === 1 ? "folder" : "folders"}
      </button>
      {open && (
        <ul id={listId} data-testid="settings-differs-list" className="absolute left-0 top-full z-30 mt-1 w-72 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1 shadow-lg">
          {entries.map((e) => (
            <li key={e.cwd} title={e.cwd} className="flex items-center gap-2 rounded-md px-2 py-1.5">
              <Icon path={mdiFolderOutline} size={0.55} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
              <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--text-primary)]">{e.name}</span>
              <span className="text-[12px] text-[var(--text-secondary)]">{e.value}</span>
              <button
                type="button"
                aria-label={`Open Folder settings for ${e.name}`}
                onClick={() => onOpen(buildFolderSettingsUrl(e.cwd, page))}
                className="focus-ring rounded px-1 text-[12px] font-semibold text-[var(--accent-primary)]"
              >
                Open
              </button>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
