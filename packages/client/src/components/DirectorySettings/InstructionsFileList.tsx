/**
 * The Agent instructions file list: instruction files only, a scope badge on every row, a dot while a
 * file has unsaved changes. In Folder settings the folder's own files
 * sit under "In this folder" and the Global files under "Also applies". Selection is a button per row
 * (the page turns it into a `?file=` history push). See change: redesign-settings-ux-and-onboarding (12.4, 16.4).
 */
import { SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiFileDocumentOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import type { InstructionScope } from "./instruction-files.js";

export interface InstructionEntry {
  scope: InstructionScope;
  /** Path relative to the scope root (`AGENTS.md`, `packages/server/AGENTS.md`). */
  relPath: string;
  /** Absolute path on disk, as `md-candidates` returns it. */
  path: string;
}

export const entryKey = (e: Pick<InstructionEntry, "scope" | "relPath">) => `${e.scope}|${e.relPath}`;
const slug = (p: string) => p.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();
const baseName = (p: string) => p.split("/").pop() ?? p;
const dirName = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

function ScopeBadge({ scope }: { scope: InstructionScope }) {
  return scope === "global"
    ? <SettingsStatusPill tone="neutral">{i18nT("instructions.badgeGlobal", undefined, "Global")}</SettingsStatusPill>
    : <SettingsStatusPill tone="info">{i18nT("instructions.badgeFolder", undefined, "This folder")}</SettingsStatusPill>;
}

const GROUP_LABEL = "px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]";

export function InstructionsFileList({ entries, scope, activeKey, dirtyKeys, onPick }: {
  entries: InstructionEntry[];
  scope: InstructionScope;
  activeKey: string | null;
  dirtyKeys: Set<string>;
  onPick: (e: InstructionEntry) => void;
}) {
  const own = entries.filter((e) => e.scope === scope);
  const inherited = entries.filter((e) => e.scope !== scope);

  const row = (e: InstructionEntry) => {
    const k = entryKey(e);
    const on = k === activeKey;
    const where = dirName(e.relPath) || (e.scope === "folder" ? i18nT("instructions.folderRoot", undefined, "folder root") : "~/.pi/agent");
    return (
      <li key={k} data-testid={e.scope === scope && e.relPath === "AGENTS.md" ? "agents-md" : undefined}>
        <button
          type="button"
          data-testid={`ai-file-${e.scope}-${slug(e.relPath)}`}
          aria-current={on ? "true" : undefined}
          onClick={() => onPick(e)}
          className={`focus-ring flex min-h-[44px] w-full items-start gap-2 rounded-md px-2 py-1.5 text-left md:min-h-0 ${on ? "bg-[var(--bg-tertiary)]" : "hover:bg-[var(--bg-hover)]"}`}
        >
          <Icon path={mdiFileDocumentOutline} size={0.65} aria-hidden className="mt-0.5 shrink-0 text-[var(--text-secondary)]" />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">{baseName(e.relPath)}</span>
              {dirtyKeys.has(k) && <span aria-label={i18nT("common.unsavedChanges", undefined, "Unsaved changes")} data-testid="ai-file-dirty" className="h-2 w-2 shrink-0 rounded-full bg-[var(--severity-warning-fg)]" />}
            </span>
            <span className="block truncate font-mono text-[11px] text-[var(--text-secondary)]">{where}</span>
            <span className="mt-1 inline-flex"><ScopeBadge scope={e.scope} /></span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div data-testid="ai-list" className="w-full shrink-0 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1 md:w-[220px]">
      {scope === "folder" && <div className={GROUP_LABEL}>{i18nT("instructions.inThisFolder", undefined, "In this folder")}</div>}
      {own.length === 0
        ? <p className="px-2 py-2 text-[12px] text-[var(--text-secondary)]">{i18nT("instructions.noFiles", undefined, "No instruction files")}</p>
        : <ul className="flex flex-col gap-0.5">{own.map(row)}</ul>}
      {inherited.length > 0 && (
        <>
          <div className={GROUP_LABEL}>{i18nT("instructions.alsoApplies", undefined, "Also applies")}</div>
          <ul className="flex flex-col gap-0.5">{inherited.map(row)}</ul>
        </>
      )}
    </div>
  );
}
