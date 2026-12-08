// Shared PROPOSED Settings shell (helper module, NOT a mock: `_`-prefixed dir, no mock.tsx).
// The redesigned Settings chrome every page mock of change redesign-settings-ux-and-onboarding
// composes: header with breadcrumb, rail (search, Get started, 5 groups + Add-on
// settings), a fixed 760 px content column with a page header, and the Save bar. Phone: a grouped
// list -> page drill-down. Built only from ui-contract.md recipes (settings rail, settings field
// kit via @rt, SettingsStatusPill) and theme tokens: no raw colours.
// Import in a mock as `@locate/settings-next.tsx`. See change: redesign-settings-ux-and-onboarding (ui-plan.md §2, §4).
import { SettingsStatusPill } from "@rt/settings-fields.tsx";
import { settingsSearch } from "./settings-index.ts";
import {
  mdiAccountKey, mdiArrowLeft, mdiBookOpenPageVariant, mdiCardTextOutline, mdiCheckCircle, mdiChevronDown, mdiChevronRight,
  mdiClipboardText, mdiCodeBraces, mdiCog, mdiCubeOutline, mdiDevices, mdiFileDocumentEditOutline, mdiFolderLockOpen,
  mdiFolderOutline, mdiKey, mdiMagnify, mdiMessageTextOutline, mdiPackageVariant, mdiPalette, mdiPuzzle, mdiRestart,
  mdiRobotOutline, mdiServer, mdiServerNetwork, mdiShieldCheck, mdiShieldKey, mdiSwapHorizontal, mdiTune, mdiViewDashboard,
  mdiWeb, mdiWrench,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import { mdiAlertCircle, mdiCheck, mdiClose, mdiDotsVertical, mdiEarth, mdiHelpCircleOutline } from "@mdi/js";
import { createContext, type ReactNode, type RefObject, useContext, useEffect, useId, useRef, useState } from "react";

/** Field id a search pick asked to highlight (a `Row` whose `testId` matches rings + scrolls). */
export const FlashCtx = createContext<string | null>(null);

// ---------------------------------------------------------------------------------------------
// Rail data (ui-plan.md §2). Ids are the proposed page ids; old ids alias to these.
// ---------------------------------------------------------------------------------------------
export interface NextItem { id: string; label: string; icon: string; folder?: boolean; status?: { tone: "warning" | "info" | "neutral" | "error"; label: string; /** Read by screen readers; the pill itself shows only the icon + count. */ sr?: string } }
export interface NextGroup { id: string; label: string; items: NextItem[] }

export const NEXT_GROUPS: NextGroup[] = [
  // Order = importance (user): Models, Extend (add-ons), Workspace, then the rest.
  { id: "models", label: "Models", items: [
    { id: "providers", label: "Providers", icon: mdiKey },
    { id: "default-model", label: "Default model & roles", icon: mdiRobotOutline },
    { id: "model-proxy", label: "Model proxy", icon: mdiSwapHorizontal },
  ] },
  { id: "extend", label: "Extend", items: [
    { id: "add-ons", label: "Add-ons", icon: mdiPackageVariant, folder: true, status: { tone: "warning", label: "6", sr: "6 add-ons need attention" } },
    { id: "library", label: "Library", icon: mdiBookOpenPageVariant, folder: true },
    { id: "services", label: "Services", icon: mdiCubeOutline },
    { id: "openspec", label: "OpenSpec", icon: mdiClipboardText },
  ] },
  { id: "general", label: "Workspace", items: [
    { id: "appearance", label: "Appearance", icon: mdiPalette },
    { id: "chat", label: "Chat", icon: mdiMessageTextOutline },
    { id: "session-cards", label: "Session cards", icon: mdiCardTextOutline, folder: true },
    { id: "sessions", label: "Sessions", icon: mdiViewDashboard },
    { id: "agent-instructions", label: "Agent instructions", icon: mdiFileDocumentEditOutline, folder: true },
  ] },
  { id: "security", label: "Security & access", items: [
    { id: "security-overview", label: "Overview", icon: mdiShieldCheck },
    { id: "remote-access", label: "Remote access", icon: mdiWeb },
    { id: "devices", label: "Devices", icon: mdiDevices },
    { id: "folder-access", label: "Folder access", icon: mdiFolderLockOpen, folder: true },
    { id: "secrets", label: "Secrets", icon: mdiShieldKey },
  ] },
  { id: "system", label: "System", items: [
    { id: "pi", label: "pi", icon: mdiTune },
    { id: "server", label: "Server", icon: mdiServer },
    { id: "other-dashboards", label: "Other dashboards", icon: mdiServerNetwork },
    { id: "developer", label: "Developer", icon: mdiWrench },
  ] },
];

/** Plugin settings pages (the 20 with UI today), A-Z, renamed where the old name said nothing. */
export const ADDON_PAGES: NextItem[] = [
  { id: "p-apple", label: "Apple Tools", icon: mdiPuzzle },
  { id: "p-automations", label: "Automations", icon: mdiPuzzle },
  { id: "p-blackhole", label: "Blackhole memory", icon: mdiPuzzle, status: { tone: "neutral", label: "Needs setup" } },
  { id: "p-browser", label: "Browser relay", icon: mdiPuzzle },
  { id: "p-context-mode", label: "Context mode", icon: mdiPuzzle, status: { tone: "neutral", label: "Needs setup" } },
  { id: "p-cost", label: "Cost", icon: mdiPuzzle },
  { id: "p-decision", label: "Decision models", icon: mdiPuzzle },
  { id: "p-discord", label: "Discord bridge", icon: mdiPuzzle },
  { id: "p-flows", label: "Flows", icon: mdiPuzzle },
  { id: "p-goal", label: "Goal", icon: mdiPuzzle, status: { tone: "neutral", label: "Needs setup" } },
  { id: "p-gmail", label: "Gmail", icon: mdiPuzzle },
  { id: "p-google", label: "Google accounts", icon: mdiAccountKey },
  { id: "p-grammar", label: "Grammar & spelling", icon: mdiPuzzle },
  { id: "p-hermes", label: "Hermes memory", icon: mdiPuzzle, status: { tone: "neutral", label: "Needs setup" } },
  { id: "p-kb", label: "Knowledge base", icon: mdiPuzzle },
  { id: "p-mcp", label: "MCP servers", icon: mdiPuzzle },
  { id: "p-obs", label: "OBS Studio", icon: mdiPuzzle },
  { id: "p-quota", label: "Provider quota", icon: mdiPuzzle },
  { id: "p-memory", label: "Self-improvement memory", icon: mdiPuzzle, status: { tone: "neutral", label: "Needs setup" } },
  { id: "p-subagents", label: "Subagent inspector", icon: mdiPuzzle },
];

export function findItem(id: string): { group: string; item: NextItem } | null {
  for (const g of NEXT_GROUPS) for (const it of g.items) if (it.id === id) return { group: g.label, item: it };
  const p = ADDON_PAGES.find((x) => x.id === id);
  return p ? { group: "Add-on settings", item: p } : null;
}

// ---------------------------------------------------------------------------------------------
// Rail recipe (ui-contract.md "settings rail", verbatim classes from SettingsPanel.tsx).
// ---------------------------------------------------------------------------------------------
const RAIL_ITEM = "relative min-h-[36px] max-sm:min-h-[44px] whitespace-nowrap transition-colors cursor-pointer";
const RAIL_BAR =
  "before:absolute before:content-[''] before:rounded-full before:bg-[var(--accent-primary)] before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px]";
const RAIL_ACTIVE = `bg-[var(--bg-tertiary)] text-[var(--text-primary)] font-semibold ${RAIL_BAR}`;
const RAIL_IDLE = "text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]";
const GROUP_LABEL = "px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]";
export const BTN = "focus-ring inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-md text-[13px] font-semibold border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";
export const BTN_PRIMARY = "focus-ring inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-md text-[13px] font-semibold bg-[var(--accent-solid)] text-white disabled:bg-[var(--bg-tertiary)] disabled:text-[var(--text-secondary)]";

function RailButton({ item, active, dirty, onClick, title }: { item: NextItem; active: boolean; dirty?: boolean; onClick: () => void; title?: string }) {
  return (
    <button type="button" title={title} data-testid={`next-rail-${item.id}`} aria-current={active ? "page" : undefined} onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-md text-sm ${RAIL_ITEM} ${active ? RAIL_ACTIVE : RAIL_IDLE}`}>
      <Icon path={item.icon} size={0.65} className="shrink-0" aria-hidden />
      <span className="truncate">{item.label}</span>
      <span className="flex-1" />
      {dirty && <span aria-label="Unsaved changes" className="h-2 w-2 rounded-full bg-[var(--severity-warning-fg)]" />}
      {item.status && <SettingsStatusPill tone={item.status.tone}>{item.status.label}{item.status.sr && <span className="sr-only"> ({item.status.sr})</span>}</SettingsStatusPill>}
    </button>
  );
}

/** "Global | <folder>" scope switch (P9). */
export function ScopeSwitch({ folder, scope, onScope }: { folder: string; scope: "global" | "folder"; onScope: (s: "global" | "folder") => void }) {
  const seg = (on: boolean) => `focus-ring flex-1 min-h-[32px] inline-flex items-center justify-center gap-1 rounded px-2 text-[12px] font-semibold ${on ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`;
  return (
    <div role="radiogroup" aria-label="Settings scope" data-testid="next-scope" className="flex gap-0.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] p-0.5">
      <button type="button" role="radio" aria-checked={scope === "global"} data-testid="next-scope-global" className={seg(scope === "global")} onClick={() => onScope("global")}>Global</button>
      <button type="button" role="radio" aria-checked={scope === "folder"} data-testid="next-scope-folder" className={seg(scope === "folder")} onClick={() => onScope("folder")}>
        <Icon path={mdiFolderOutline} size={0.5} aria-hidden /><span className="truncate max-w-[90px]">{folder}</span>
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Folder scope versions (mock settings-folder-scope; the user picks one):
//   "switch"     old segmented Global | <folder> (folder taken silently from the session)
//   "picker"     A: explicit "Applies to" picker, current session's folder listed first and labelled
//   "overrides"  B: Settings is global only; rows show "Differs in N folders"; folder page opened from the folder
//   "rail-group" C: the session's folder pinned at the top of the rail with its own pages
// ---------------------------------------------------------------------------------------------
export interface FolderInfo { id: string; name: string; path: string; current?: boolean; setHere: Record<string, number> }
export const FOLDERS: FolderInfo[] = [
  { id: "dash", name: "pi-agent-dashboard", path: "~/Projects/Pi-Packages/pi-agent-dashboard", current: true, setHere: { "session-cards": 2, "add-ons": 1 } },
  { id: "long", name: "kestrel-logistics-customer-portal-frontend-2026-migration", path: "~/Work/clients/kestrel-logistics/kestrel-logistics-customer-portal-frontend-2026-migration", setHere: { "agent-instructions": 1 } },
  { id: "kb", name: "pi-kb-indexer", path: "~/Projects/Pi-Packages/pi-kb-indexer", setHere: {} },
  { id: "dot", name: "dotfiles", path: "~/dotfiles", setHere: {} },
];
export type ScopeUi = "switch" | "picker" | "overrides" | "rail-group";
export const folderTotal = (f: FolderInfo) => Object.values(f.setHere).reduce((a, b) => a + b, 0);
/** What page bodies read to render Inherited / Set in this folder. */
export const ScopeCtx = createContext<{ scope: "global" | "folder"; folder: FolderInfo; ui: ScopeUi; openFolder?: (f: FolderInfo | null) => void }>({ scope: "global", folder: FOLDERS[0], ui: "overrides" });

/** Keep both ends of a long name: "kestrel-logistics-c…2026-migration" (the end is what tells folders apart). */
export function midEllipsis(s: string, max = 28): string {
  if (s.length <= max) return s;
  const head = Math.ceil((max - 1) * 0.55);
  return `${s.slice(0, head)}…${s.slice(s.length - (max - 1 - head))}`;
}
/** The folder that holds this one ("Pi-Packages"; "~" at home): what tells same-named folders apart. */
export function parentName(p: string): string { const parts = p.split("/"); return parts.length <= 2 ? "~" : midEllipsis(parts[parts.length - 2], 18); }
/** The ONE short form of a folder name, used wherever space is narrow (rail, menus, chips). */
export const shortName = (n: string) => midEllipsis(n, 20);
/** Where a folder lives, without repeating its name: "~/Work/clients/kestrel-logistics". */
export const parentPath = (p: string) => p.split("/").slice(0, -1).join("/") || "~";
/** Fold the middle of a path: ~/Work/…/name. */
export function shortPath(p: string, max = 26): string {
  const parts = p.split("/");
  return parts.length <= 3 ? p : `${parts[0]}/${parts[1]}/…/${midEllipsis(parts[parts.length - 1], max)}`;
}

const MENU = "absolute left-0 right-0 top-full z-30 mt-1 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1 shadow-lg";
const SUB_LABEL = "px-2 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]";

/** Folder rows: name (both ends kept) + folded path, full path on hover; current session's folder first. */
function FolderOptions({ selected, onPick, all = true }: { selected: string | null; onPick: (f: FolderInfo | null) => void; all?: boolean }) {
  const [q, setQ] = useState("");
  const hit = (f: FolderInfo) => !q || `${f.name} ${f.path}`.toLowerCase().includes(q.toLowerCase());
  const opt = (f: FolderInfo) => (
    <button key={f.id} type="button" role="option" aria-selected={selected === f.id} data-testid={`next-scope-opt-${f.id}`} title={f.path} onClick={() => onPick(f)}
      className="focus-ring w-full flex items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-[var(--bg-hover)]">
      <Icon path={selected === f.id ? mdiCheck : mdiFolderOutline} size={0.6} aria-hidden className="mt-0.5 shrink-0 text-[var(--text-secondary)]" />
      <span className="min-w-0 flex-1">
        <span className="block overflow-hidden whitespace-nowrap text-[13px] font-semibold text-[var(--text-primary)]">{shortName(f.name)}</span>
        <span className="block overflow-hidden whitespace-nowrap font-mono text-[11px] text-[var(--text-secondary)]">in {parentName(f.path)}</span>
      </span>
      {folderTotal(f) > 0 && <span className="mt-0.5 shrink-0 text-[11px] text-[var(--text-secondary)]">{folderTotal(f)} set</span>}
    </button>
  );
  const cur = FOLDERS.filter((f) => f.current && hit(f)), rest = FOLDERS.filter((f) => !f.current && hit(f));
  return (
    <div role="listbox" aria-label="Settings apply to">
      {all && (
        <button type="button" role="option" aria-selected={selected === null} data-testid="next-scope-opt-all" onClick={() => onPick(null)}
          className="focus-ring w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
          <Icon path={selected === null ? mdiCheck : mdiEarth} size={0.6} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />Global
        </button>
      )}
      <input aria-label="Find a folder" placeholder="Find a folder" value={q} onChange={(e) => setQ(e.target.value)} data-testid="next-scope-find"
        className={`${CONTROL} mx-1 my-1 w-[calc(100%-8px)]`} />
      {cur.length > 0 && <><div className={SUB_LABEL}>Current session</div>{cur.map(opt)}</>}
      {rest.length > 0 && <><div className={SUB_LABEL}>Other folders</div>{rest.map(opt)}</>}
    </div>
  );
}

function usePopover(initial = false): [boolean, (v: boolean) => void, RefObject<HTMLDivElement | null>] {
  const [open, setOpen] = useState(initial);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", out); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  return [open, setOpen, ref];
}

/** A: explicit "Applies to" picker. Defaults to Global; never switches by itself. */
export function ScopePicker({ scope, folder, onPick, menuOpen }: { scope: "global" | "folder"; folder: FolderInfo; onPick: (f: FolderInfo | null) => void; menuOpen?: boolean }) {
  const [open, setOpen, ref] = usePopover(menuOpen);
  const inFolder = scope === "folder";
  return (
    <div ref={ref} className="relative" data-testid="next-scope-picker">
      <div className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Applies to</div>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} data-testid="next-scope-button" title={inFolder ? folder.path : undefined} onClick={() => setOpen(!open)}
        className={`focus-ring w-full flex items-center gap-2 min-h-[36px] rounded-md border bg-[var(--bg-tertiary)] px-2.5 text-left text-[13px] font-semibold text-[var(--text-primary)] ${inFolder ? "border-[var(--accent-primary)]" : "border-[var(--border-secondary)]"}`}>
        <Icon path={inFolder ? mdiFolderOutline : mdiEarth} size={0.6} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
        <span className="min-w-0 flex-1 whitespace-nowrap">{inFolder ? shortName(folder.name) : "Global"}</span>
        <Icon path={mdiChevronDown} size={0.6} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
      </button>
      {open && <div className={MENU} data-testid="next-scope-menu"><FolderOptions selected={inFolder ? folder.id : null} onPick={(f) => { onPick(f); setOpen(false); }} /></div>}
    </div>
  );
}

/** A + C: what you are editing, always on top of the content while a folder is chosen. */
export function FolderBanner({ folder, onExit }: { folder: FolderInfo; onExit: () => void }) {
  return (
    <div data-testid="next-folder-banner" className="mb-4 flex items-center gap-3 rounded-lg border border-[var(--accent-primary)] bg-[var(--bg-secondary)] px-3 py-2">
      <Icon path={mdiFolderOutline} size={0.75} aria-hidden className="shrink-0 text-[var(--accent-primary)]" />
      <div className="min-w-0 flex-1" title={folder.path}>
        <div className="flex items-center gap-1 text-[13px] font-semibold text-[var(--text-primary)]">
          <span className="min-w-0 truncate">Only for {folder.name}</span>
          <HelpTip label="Folder settings">Values set here apply to this folder only. Everything marked Inherited follows Global.</HelpTip>
        </div>
        <div className="truncate font-mono text-[11px] text-[var(--text-secondary)]">in {parentPath(folder.path)}</div>
      </div>
      <button type="button" className={BTN} data-testid="next-folder-exit" onClick={onExit}><Icon path={mdiEarth} size={0.55} aria-hidden />Global</button>
    </div>
  );
}

/** C: the session's folder pinned at the top of the rail, with its own pages; "Other folder" picks another. */
export function FolderRailGroup({ folder, scope, page, onOpen, onFolder }: { folder: FolderInfo; scope: "global" | "folder"; page: string; onOpen: (id: string) => void; onFolder: (f: FolderInfo) => void }) {
  const [open, setOpen, ref] = usePopover();
  const items = NEXT_GROUPS.flatMap((g) => g.items.filter((i) => i.folder));
  return (
    <div data-testid="next-folder-group" className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1">
      <div className="flex items-start gap-2 px-2 pt-1.5 pb-1" title={folder.path}>
        <Icon path={mdiFolderOutline} size={0.65} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent-primary)]" />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-[var(--text-primary)] whitespace-nowrap">{shortName(folder.name)}</div>
          <div className="text-[11px] text-[var(--text-secondary)]">{folder.current ? "Folder of this session" : `in ${parentName(folder.path)}`}</div>
        </div>
      </div>
      {items.map((it) => {
        const n = folder.setHere[it.id];
        return <RailButton key={it.id} title={n ? `${n} set in this folder` : undefined} item={{ ...it, id: `folder-${it.id}`, status: n ? { tone: "info", label: String(n) } : undefined }} active={scope === "folder" && page === it.id} onClick={() => onOpen(it.id)} />;
      })}
      <div ref={ref} className="relative">
        <button type="button" data-testid="next-folder-other" aria-expanded={open} onClick={() => setOpen(!open)}
          className="focus-ring w-full flex items-center gap-2 rounded-md px-3 py-1.5 text-left text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
          <Icon path={mdiSwapHorizontal} size={0.55} aria-hidden />Other folder…
        </button>
        {open && <div className={MENU}><FolderOptions all={false} selected={folder.id} onPick={(f) => { if (f) onFolder(f); setOpen(false); }} /></div>}
      </div>
    </div>
  );
}

/** B: a global row that some folders override. Opens a list of those folders and their values. */
export function OverrideChip({ entries }: { entries: { folder: FolderInfo; value: string }[] }) {
  const [open, setOpen, ref] = usePopover();
  return (
    <div ref={ref} className="relative inline-flex">
      <button type="button" data-testid="next-override-chip" aria-expanded={open} onClick={() => setOpen(!open)}
        className="focus-ring inline-flex items-center gap-1 rounded-full border border-[var(--border-secondary)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
        <Icon path={mdiFolderOutline} size={0.45} aria-hidden />Differs in {entries.length} {entries.length === 1 ? "folder" : "folders"}
      </button>
      {open && (
        <div data-testid="next-override-list" className="absolute left-0 top-full z-30 mt-1 w-72 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1 shadow-lg">
          {entries.map(({ folder, value }) => (
            <div key={folder.id} title={folder.path} className="flex items-center gap-2 rounded-md px-2 py-1.5">
              <Icon path={mdiFolderOutline} size={0.55} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
              <span className="min-w-0 flex-1 whitespace-nowrap text-[13px] text-[var(--text-primary)]">{shortName(folder.name)}</span>
              <span className="text-[12px] text-[var(--text-secondary)]">{value}</span>
              <button type="button" className="focus-ring rounded px-1 text-[12px] font-semibold text-[var(--accent-primary)]">Open</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Rail search (ui-plan.md §2, design notes of the never-shipped `settings-search` mockup):
// a REAL input at the top of the rail (combobox). Typing replaces the page list with grouped
// results IN THE RAIL; the open page stays open; Enter/click navigates and flashes the field;
// Esc clears and the page list comes back. No separate search screen.
// ---------------------------------------------------------------------------------------------

/** One search hit. `field` = id of the field to flash on the target page (optional). */
export interface SearchHit { id: string; page: string; label: string; crumb: string; keyName?: string; scope?: "global" | "folder"; why?: string; field?: string; changed?: boolean }

/** Page-name-only index (kept for mocks that want it). The default is the full `settingsSearch` index. */
export function pageHits(query: string, scope: "global" | "folder"): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const out: SearchHit[] = [];
  for (const g of NEXT_GROUPS) for (const it of g.items) {
    if (scope === "folder" && !it.folder) continue;
    if (it.label.toLowerCase().includes(q) || g.label.toLowerCase().includes(q)) out.push({ id: `page-${it.id}`, page: it.id, label: it.label, crumb: g.label });
  }
  if (scope === "global") for (const it of ADDON_PAGES) if (it.label.toLowerCase().includes(q)) out.push({ id: `page-${it.id}`, page: it.id, label: it.label, crumb: "Add-on settings" });
  return out;
}

function Mark({ text, query }: { text: string; query: string }) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return <>{text}</>;
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return <>{text.split(re).map((p, i) => (terms.includes(p.toLowerCase()) ? <mark key={i} className="bg-transparent font-bold text-[var(--text-primary)] underline decoration-[var(--accent-primary)] underline-offset-2">{p}</mark> : <span key={i}>{p}</span>))}</>;
}

export interface RailSearchProps {
  scope: "global" | "folder";
  /** Search function; defaults to `pageHits` (pages only). */
  searchIndex?: (query: string, scope: "global" | "folder") => SearchHit[];
  onPick: (hit: SearchHit) => void;
  /** Seed query (scripts and still states). */
  initialQuery?: string;
  /** Reports whether a query is active (the rail hides its page list then). */
  onActive?: (active: boolean) => void;
}

/** The rail's search box + its in-rail results list. */
export function RailSearch({ scope, searchIndex = settingsSearch, onPick, initialQuery = "", onActive }: RailSearchProps) {
  const [query, setQuery] = useState(initialQuery);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const hits = query.trim() ? searchIndex(query, scope) : [];
  useEffect(() => { onActive?.(query.trim() !== ""); }, [query, onActive]);
  // "/" and Cmd/Ctrl+K focus the box from anywhere in the pane (not while typing elsewhere).
  useEffect(() => {
    const doc = input.current?.ownerDocument;
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement)?.tagName ?? "");
      if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); input.current?.focus(); }
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  }, []);
  const pick = (h: SearchHit) => { onPick(h); setQuery(""); setActive(0); input.current?.blur(); };
  const groups = [...new Set(hits.map((h) => h.crumb.split(" › ").slice(0, 2).join(" › ")))];
  return (
    <>
      <div role="search" className="relative">
        <Icon path={mdiMagnify} size={0.65} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
        <input ref={input} data-testid="next-search" type="search" role="combobox" aria-label="Search settings" aria-expanded={hits.length > 0} aria-controls={listId}
          aria-autocomplete="list" aria-activedescendant={hits.length ? `${listId}-${active}` : undefined} autoComplete="off" spellCheck={false}
          value={query} placeholder="Search settings" onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter" && hits[active]) { e.preventDefault(); pick(hits[active]); }
            else if (e.key === "Escape") { e.preventDefault(); setQuery(""); setActive(0); }
          }}
          className="focus-ring w-full min-h-[36px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] pl-8 pr-8 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] [&::-webkit-search-cancel-button]:hidden" />
        {query ? (
          <button type="button" aria-label="Clear search" onClick={() => { setQuery(""); input.current?.focus(); }} data-testid="next-search-clear"
            className="focus-ring absolute right-1.5 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            <Icon path={mdiClose} size={0.55} aria-hidden />
          </button>
        ) : (
          <kbd aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-[var(--border-secondary)] px-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">/</kbd>
        )}
      </div>
      {query.trim() !== "" && (
        <div data-testid="next-search-results" className="flex min-h-0 flex-col">
          <div aria-live="polite" className="px-2 pb-1 text-[12px] text-[var(--text-secondary)]">{hits.length ? `${hits.length} result${hits.length === 1 ? "" : "s"}` : `No settings match “${query.trim()}”`}</div>
          <div role="listbox" id={listId} aria-label="Matching settings" className="flex flex-col gap-0.5">
            {groups.map((grp) => (
              <div key={grp} role="group" aria-label={grp}>
                <div className={GROUP_LABEL}>{grp}</div>
                {hits.map((h, i) => (h.crumb.split(" › ").slice(0, 2).join(" › ") !== grp ? null : (
                  <div key={h.id} id={`${listId}-${i}`} role="option" aria-selected={i === active} data-testid={`search-hit-${h.id}`}
                    onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(h)}
                    className={`relative cursor-pointer rounded-md px-3 py-1.5 min-h-[36px] max-sm:min-h-[44px] ${i === active ? RAIL_ACTIVE : RAIL_IDLE}`}>
                    <div className="flex items-center gap-1.5 text-[13px]">
                      <span className="min-w-0 truncate"><Mark text={h.label} query={query} /></span>
                      {h.changed && <span aria-label="Changed" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--severity-warning-fg)]" />}
                    </div>
                    {(h.crumb.split(" › ").length > 2 || h.keyName || h.why) && (
                      <div className="line-clamp-2 whitespace-normal break-words text-[11px] font-normal text-[var(--text-secondary)]">
                        {h.crumb.split(" › ").slice(2).join(" › ")}
                        {h.why && <span> · {h.why}</span>}
                        {h.keyName && <code className="ml-1 break-all font-mono"><Mark text={h.keyName} query={query} /></code>}
                      </div>
                    )}
                  </div>
                )))}
              </div>
            ))}
          </div>
          {hits.length === 0 && (
            <div data-testid="next-search-empty" className="px-2 pt-1 text-[12px] text-[var(--text-secondary)]">
              Try a shorter word or a setting name such as <code className="font-mono">port</code>.
              <div className="mt-2 flex flex-wrap gap-1">
                {["tunnel", "theme", "heap"].map((s) => (
                  <button key={s} type="button" onClick={() => { setQuery(s); input.current?.focus(); }} className="focus-ring rounded-full border border-[var(--border-secondary)] px-2 py-0.5 text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">{s}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export interface NextRailProps {
  page: string; onNavigate: (id: string) => void; scope?: "global" | "folder"; onScope?: (s: "global" | "folder") => void;
  folder?: string; dirty?: string[]; setup?: { done: number; total: number } | null; addonsOpen?: boolean;
  /** Rail search index (default: page labels). */
  searchIndex?: RailSearchProps["searchIndex"];
  /** Called on a picked hit (default: navigate to its page). */
  onSearchPick?: (hit: SearchHit) => void;
  searchQuery?: string;
  /** Folder scope version (see FOLDERS block). Default "overrides"; only the "current" frames of folder-scope pass "switch". */
  scopeUi?: ScopeUi;
  /** Static review: open the Applies to menu on first render. */
  scopeMenuOpen?: boolean;
  folderInfo?: FolderInfo;
  /** A/C: pick a folder (null = Global). */
  onFolder?: (f: FolderInfo | null) => void;
  /** Live status pills on rail items, e.g. { "default-model": { tone: "warning", label: "Not set" } }. */
  railStatus?: Record<string, NonNullable<NextItem["status"]>>;
  /** Folder-scoped add-on pages, listed under "Add-on settings" in folder scope only (default none).
   *  See change: redesign-kb-folder-page-and-stale-resolver. */
  folderAddons?: NextItem[];
}

export function NextRail({ page, onNavigate, scope = "global", onScope, folder = "pi-agent-dashboard", dirty = [], setup = { done: 1, total: 3 }, addonsOpen = false, searchIndex, onSearchPick, searchQuery, scopeUi = "overrides", folderInfo = FOLDERS[0], onFolder, railStatus = {}, scopeMenuOpen, folderAddons = [] }: NextRailProps) {
  const [open, setOpen] = useState(addonsOpen || ADDON_PAGES.some((p) => p.id === page));
  const [searching, setSearching] = useState(!!searchQuery);
  const group = scopeUi === "rail-group";
  // C keeps every global page in the rail; the folder's pages live in their own pinned group.
  const inFolder = scope === "folder" && !group;
  return (
    <nav data-testid="next-rail" aria-label="Settings" className="shrink-0 w-60 flex flex-col gap-2 overflow-y-auto border-r border-[var(--border-primary)] p-2">
      {scopeUi === "switch" && <ScopeSwitch folder={folder} scope={scope} onScope={(s) => onScope?.(s)} />}
      {scopeUi === "picker" && <ScopePicker scope={scope} folder={folderInfo} onPick={(f) => onFolder?.(f)} menuOpen={scopeMenuOpen} />}
      <RailSearch scope={scope} searchIndex={searchIndex} initialQuery={searchQuery} onActive={setSearching}
        onPick={(h) => (onSearchPick ? onSearchPick(h) : onNavigate(h.page))} />
      {searching ? null : <>
      {group && <FolderRailGroup folder={folderInfo} scope={scope} page={page} onOpen={(id) => { onFolder?.(folderInfo); onNavigate(id); }} onFolder={(f) => onFolder?.(f)} />}
      {group && <div className="flex items-center gap-1.5 px-3 pt-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]"><Icon path={mdiEarth} size={0.5} aria-hidden />Global</div>}
      {setup && setup.done < setup.total && !inFolder && (
        <button type="button" data-testid="next-rail-setup" onClick={() => onNavigate("setup")}
          className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-md text-sm ${RAIL_ITEM} ${page === "setup" ? RAIL_ACTIVE : RAIL_IDLE}`}>
          <Icon path={mdiCheckCircle} size={0.65} aria-hidden className="text-[var(--severity-info-fg)]" />
          <span>Get started</span><span className="flex-1" />
          <SettingsStatusPill tone="info">{`${setup.done} of ${setup.total}`}</SettingsStatusPill>
        </button>
      )}
      <div className="flex flex-col gap-0.5">
        {NEXT_GROUPS.map((g) => {
          const items = inFolder ? g.items.filter((i) => i.folder) : g.items;
          if (items.length === 0) return null;
          return (
            <div key={g.id} data-testid={`next-group-${g.id}`}>
              <div className={GROUP_LABEL}>{g.label}</div>
              {items.map((it) => <RailButton key={it.id} item={railStatus[it.id] ? { ...it, status: railStatus[it.id] } : it} active={page === it.id && !(group && scope === "folder")} dirty={dirty.includes(it.id)} onClick={() => { if (group && scope === "folder") onFolder?.(null); onNavigate(it.id); }} />)}
            </div>
          );
        })}
        {inFolder && folderAddons.length > 0 && (
          <div data-testid="next-group-folder-addons">
            <div className={GROUP_LABEL}>Add-on settings</div>
            {folderAddons.map((it) => <RailButton key={it.id} item={railStatus[it.id] ? { ...it, status: railStatus[it.id] } : it} active={page === it.id} dirty={dirty.includes(it.id)} onClick={() => onNavigate(it.id)} />)}
          </div>
        )}
        {!inFolder && (
          <div data-testid="next-group-addon-settings">
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="next-addons-toggle"
              className={`focus-ring w-full flex items-center gap-1 ${GROUP_LABEL} hover:text-[var(--text-primary)]`}>
              <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.5} aria-hidden />
              <span>Add-on settings</span><span className="flex-1" /><span className="normal-case tracking-normal font-semibold">{ADDON_PAGES.length}</span>
            </button>
            {open && ADDON_PAGES.map((it) => <RailButton key={it.id} item={it} active={page === it.id} onClick={() => onNavigate(it.id)} />)}
          </div>
        )}
      </div>
      </>}
    </nav>
  );
}

// ---------------------------------------------------------------------------------------------
// Save bar (ui-plan.md §4): hidden when clean; dirty / saved / restart states; tokens only.
// ---------------------------------------------------------------------------------------------
export type SaveState = { kind: "clean" } | { kind: "dirty"; count: number; invalid?: string; saveLabel?: string } | { kind: "saving" } | { kind: "saved" } | { kind: "restart" } | { kind: "error"; reason: string };

export function SaveBar({ state, onSave, onDiscard }: { state: SaveState; onSave?: () => void; onDiscard?: () => void }) {
  if (state.kind === "clean") return null;
  return (
    <div data-testid="next-save-bar" role="region" aria-label="Unsaved changes"
      className="shrink-0 flex items-center gap-3 px-4 py-2.5 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)]">
      {state.kind === "dirty" && (
        <>
          <span className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]">
            <span aria-hidden className="h-2 w-2 rounded-full bg-[var(--severity-warning-fg)]" />
            {state.count} unsaved {state.count === 1 ? "change" : "changes"}
          </span>
          {state.invalid && <span className="text-[12px] text-[var(--severity-error-fg)]">{state.invalid}</span>}
          <span className="flex-1" />
          <button type="button" className={BTN} onClick={onDiscard} data-testid="next-discard">Discard</button>
          <button type="button" className={`${BTN_PRIMARY} disabled:opacity-40`} disabled={!!state.invalid || !!state.saveLabel} onClick={onSave} data-testid="next-save">{state.saveLabel ?? "Save"}</button>
        </>
      )}
      {state.kind === "saving" && (
        <span role="status" data-testid="next-saving" className="flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
          <span aria-hidden className="size-3 rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent-primary)] motion-safe:animate-spin" /> Saving…
        </span>
      )}
      {state.kind === "saved" && (
        <span role="status" className="flex items-center gap-1.5 text-[13px] text-[var(--severity-success-fg)]">
          <Icon path={mdiCheckCircle} size={0.6} aria-hidden /> Saved
        </span>
      )}
      {state.kind === "error" && (
        <>
          <span role="alert" data-testid="next-save-error" className="flex items-center gap-1.5 text-[13px] text-[var(--severity-error-fg)]">
            <Icon path={mdiAlertCircle} size={0.6} aria-hidden /> Couldn't save. {state.reason}
          </span>
          <span className="flex-1" />
          <button type="button" className={BTN} onClick={onDiscard} data-testid="next-discard">Discard</button>
          <button type="button" className={BTN_PRIMARY} onClick={onSave} data-testid="next-retry">Retry</button>
        </>
      )}
      {state.kind === "restart" && (
        <>
          <span role="status" className="flex items-center gap-1.5 text-[13px] text-[var(--text-primary)]">
            <Icon path={mdiCheckCircle} size={0.6} aria-hidden className="text-[var(--severity-success-fg)]" /> Saved. Restart the server to apply port changes.
          </span>
          <span className="flex-1" />
          <button type="button" className={BTN} data-testid="next-restart"><Icon path={mdiRestart} size={0.55} aria-hidden />Restart now</button>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Page parts
// ---------------------------------------------------------------------------------------------
/** Page title + one plain sentence (every page has one: audit "Expected but missing" #12). */
export function PageHeader({ title, description, actions, scopeNote }: { title: string; description: ReactNode; actions?: ReactNode; scopeNote?: ReactNode }) {
  return (
    <header className="flex items-start gap-3 pb-4" data-testid="next-page-header">
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">{title}</h2>
        <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{description}</p>
        {scopeNote && <div className="mt-2">{scopeNote}</div>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

/**
 * A page section: title (+ HelpTip carrying the old lead sentence) + a bordered card whose
 * children are separated by dividers (STYLE LOCK S3). `actions` sit right of the title.
 */
export function Section({ title, lead, help, actions, children, testId, flush }: { title: string; lead?: ReactNode; help?: ReactNode; actions?: ReactNode; children: ReactNode; testId?: string; flush?: boolean }) {
  const tip = help ?? lead;
  return (
    <section className="mb-6" data-testid={testId}>
      <div className="mb-2 flex min-h-[24px] items-center gap-1.5">
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">{title}</h3>
        {tip && <HelpTip label={title}>{tip}</HelpTip>}
        <span className="flex-1" />
        {actions}
      </div>
      <div className={`flex flex-col divide-y divide-[var(--border-secondary)] rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] ${flush ? "" : "px-3"} [&>*]:py-2.5`}>{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// STYLE LOCK parts (ui-plan.md §10). Help text lives in a HelpTip, not under every row.
// ---------------------------------------------------------------------------------------------

/**
 * "?" button + tooltip (WCAG 1.4.13: opens on hover AND keyboard focus AND tap, stays while the
 * pointer is over it, Esc dismisses). Body = the explanation; `keyName` / `def` add a mono
 * "Setting" line and the default, so config keys never sit in the row itself (P6).
 */
export function HelpTip({ label, children, keyName, def, align = "left" }: { label: string; children?: ReactNode; keyName?: string; def?: ReactNode; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => { if (timer.current) clearTimeout(timer.current); setOpen(true); };
  const hide = () => { timer.current = setTimeout(() => setOpen(false), 120); };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <span className="relative inline-flex" onMouseEnter={show} onMouseLeave={hide}>
      <button type="button" aria-label={`About ${label}`} aria-describedby={open ? id : undefined} aria-expanded={open}
        data-testid="next-help" onFocus={show} onBlur={hide} onClick={() => setOpen(!open)}
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
        className="focus-ring inline-flex size-5 items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] aria-expanded:text-[var(--text-primary)]">
        <Icon path={mdiHelpCircleOutline} size={0.58} aria-hidden />
      </button>
      {open && (
        <span role="tooltip" id={id} data-testid="next-help-tip"
          className={`absolute top-full z-40 mt-1 w-[280px] rounded-md border border-[var(--border-primary)] bg-[var(--bg-tertiary)] p-2.5 text-left text-[12px] font-normal normal-case tracking-normal leading-snug text-[var(--text-primary)] shadow-lg ${align === "right" ? "right-0" : "left-0"}`}>
          {children && <span className="block">{children}</span>}
          {(keyName || def != null) && (
            <span className="mt-1.5 flex flex-col gap-0.5 border-t border-[var(--border-secondary)] pt-1.5 text-[11px] text-[var(--text-secondary)]">
              {keyName && <span>Setting <code className="font-mono text-[var(--text-primary)]">{keyName}</code></span>}
              {def != null && <span>Default <span className="text-[var(--text-primary)]">{def}</span></span>}
            </span>
          )}
        </span>
      )}
    </span>
  );
}

export type NoteTone = "warning" | "error" | "info" | "success" | "muted";
const NOTE_TONE: Record<NoteTone, string> = {
  warning: "text-[var(--severity-warning-fg)]", error: "text-[var(--severity-error-fg)]", info: "text-[var(--severity-info-fg)]",
  success: "text-[var(--severity-success-fg)]", muted: "text-[var(--text-secondary)]",
};

/**
 * One settings row (STYLE LOCK S1): label 13px semibold + HelpTip + optional status pill on the
 * left, control on the right, min 44 px. `note` = ONE short line for a consequence or a live
 * state (never a description). `stacked` puts the control under the label (text, lists).
 */
export function Row({ label, help, keyName, def, status, note, noteTone = "muted", children, stacked, indent, disabled, testId }: {
  label: ReactNode; help?: ReactNode; keyName?: string; def?: ReactNode; status?: ReactNode; note?: ReactNode; noteTone?: NoteTone;
  children?: ReactNode; stacked?: boolean; indent?: boolean; disabled?: boolean; testId?: string;
}) {
  const tipLabel = typeof label === "string" ? label : "this setting";
  const flash = useContext(FlashCtx);
  const lit = !!testId && flash === testId;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (lit) ref.current?.scrollIntoView({ block: "center" }); }, [lit]);
  // The label never gets squeezed: it keeps >= 160 px; a control that does not fit beside it
  // (a wide select on a phone) wraps onto its own line instead. Switches stay inline.
  const head = (
    <div className="min-w-[160px] flex-1">
      <div className="flex min-h-[24px] flex-wrap items-center gap-x-1.5 gap-y-1">
        <span className="text-[13px] font-semibold text-[var(--text-primary)]">{label}</span>
        {(help || keyName) && <HelpTip label={tipLabel} keyName={keyName} def={def}>{help}</HelpTip>}
        {status}
      </div>
      {note && <div className={`mt-0.5 text-[12px] ${NOTE_TONE[noteTone]}`}>{note}</div>}
    </div>
  );
  return (
    <div ref={ref} data-testid={testId} data-flash={lit ? "true" : undefined}
      className={`${indent ? "ml-4 border-l-2 border-[var(--border-secondary)] pl-3" : ""} ${disabled ? "opacity-60" : ""} ${lit ? "rounded-md outline outline-2 outline-offset-2 outline-[var(--accent-primary)] motion-safe:animate-pulse" : ""}`}>
      {stacked ? (
        <div className="flex flex-col gap-2">{head}{children}</div>
      ) : (
        <div className="flex min-h-[32px] flex-wrap items-center gap-x-3 gap-y-2">{head}<div className="ml-auto flex max-w-full shrink-0 items-center gap-2">{children}</div></div>
      )}
    </div>
  );
}

/** Switch, identical to the kit's ToggleField control. */
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange?: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange?.(!checked)}
      className={`focus-ring relative h-[22px] w-10 shrink-0 rounded-full border transition-colors disabled:cursor-not-allowed ${checked ? "border-[var(--accent-solid)] bg-[var(--accent-solid)]" : "border-[var(--border-strong)] bg-[var(--bg-tertiary)]"}`}>
      <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full transition-transform ${checked ? "translate-x-[18px] bg-white" : "translate-x-0 bg-[var(--text-secondary)]"}`} />
    </button>
  );
}

export const CONTROL = "focus-ring min-h-[32px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[13px] text-[var(--text-primary)] aria-[invalid=true]:border-[var(--severity-error-border)]";

export function Select({ value, options, onChange, label, width = "w-56" }: { value: string; options: (string | { value: string; label: string })[]; onChange?: (v: string) => void; label: string; width?: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange?.(e.target.value)} className={`${CONTROL} ${width}`}>
      {options.map((o) => typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/** Number with the unit INSIDE the box (no separate unit chip). */
export function NumberInput({ value, unit, onChange, label, invalid }: { value: number | string; unit?: string; onChange?: (v: string) => void; label: string; invalid?: boolean }) {
  return (
    <span className={`${CONTROL} inline-flex w-32 items-center gap-1 px-0`}>
      <input aria-label={label} aria-invalid={invalid || undefined} inputMode="numeric" value={value} onChange={(e) => onChange?.(e.target.value)}
        className="min-w-0 flex-1 bg-transparent px-2 text-right outline-none" />
      {unit && <span className="pr-2 text-[12px] text-[var(--text-secondary)]">{unit}</span>}
    </span>
  );
}

export function TextInput({ value, onChange, label, placeholder, mono, width = "w-full" }: { value: string; onChange?: (v: string) => void; label: string; placeholder?: string; mono?: boolean; width?: string }) {
  return <input aria-label={label} value={value} placeholder={placeholder} onChange={(e) => onChange?.(e.target.value)} className={`${CONTROL} ${width} ${mono ? "font-mono" : ""}`} />;
}

/** Segmented choice (radiogroup), one recipe for every 2-4 option pick. */
export function Segmented({ value, options, onChange, label }: { value: string; options: { value: string; label: string }[]; onChange?: (v: string) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-0.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange?.(o.value)}
          className={`focus-ring min-h-[28px] rounded px-2.5 text-[12px] font-semibold ${value === o.value ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export interface MenuAction { label: string; danger?: boolean; onSelect?: () => void }

/** Overflow menu (⋮): secondary and destructive actions live here, never as row buttons (S5). */
export function OverflowMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex">
      <button type="button" aria-label={`More actions for ${label}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="next-menu"
        className="focus-ring inline-flex size-8 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
        <Icon path={mdiDotsVertical} size={0.7} aria-hidden />
      </button>
      {open && (
        <span role="menu" className="absolute right-0 top-full z-40 mt-1 flex min-w-[160px] flex-col rounded-md border border-[var(--border-primary)] bg-[var(--bg-tertiary)] py-1 shadow-lg">
          {actions.map((a) => (
            <button key={a.label} type="button" role="menuitem" onClick={() => { setOpen(false); a.onSelect?.(); }}
              className={`min-h-[32px] px-3 text-left text-[13px] hover:bg-[var(--bg-hover)] ${a.danger ? "text-[var(--severity-error-fg)]" : "text-[var(--text-primary)]"}`}>{a.label}</button>
          ))}
        </span>
      )}
    </span>
  );
}

/**
 * Entity row (provider, device, add-on, server, skill) (S4/S5): icon, title + ONE meta line,
 * ONE status pill (omitted when a switch already shows the state), one primary action, then ⋮.
 */
export function ItemRow({ icon, title, meta, status, action, toggle, menu, help, testId }: {
  icon?: string; title: ReactNode; meta?: ReactNode; status?: ReactNode; action?: ReactNode; toggle?: ReactNode; menu?: MenuAction[]; help?: ReactNode; testId?: string;
}) {
  const label = typeof title === "string" ? title : "item";
  return (
    <div data-testid={testId} className="flex min-h-[44px] items-center gap-3">
      {icon && <Icon path={icon} size={0.75} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</span>
          {help && <HelpTip label={label}>{help}</HelpTip>}
          {status}
        </div>
        {meta && <div className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">{meta}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">{action}{toggle}{menu && menu.length > 0 && <OverflowMenu label={label} actions={menu} />}</div>
    </div>
  );
}

/**
 * Choice card (presets, providers, setup) (S6): title + ONE summary line; the "what changes"
 * list shows only on the selected card, in plain words (config keys go in a HelpTip).
 */
export function OptionCard({ selected, icon, title, summary, badge, details, onSelect, testId }: {
  selected: boolean; icon?: string; title: string; summary: ReactNode; badge?: ReactNode; details?: ReactNode; onSelect?: () => void; testId?: string;
}) {
  return (
    <button type="button" role="radio" aria-checked={selected} onClick={onSelect} data-testid={testId}
      className={`focus-ring w-full rounded-lg border p-3 text-left transition-colors ${selected ? "border-[var(--accent-primary)] bg-[var(--bg-tertiary)]" : "border-[var(--border-secondary)] bg-[var(--bg-secondary)] hover:border-[var(--border-primary)]"}`}>
      <div className="flex items-center gap-2">
        <span aria-hidden className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full border ${selected ? "border-[var(--accent-primary)]" : "border-[var(--border-strong)]"}`}>
          {selected && <span className="size-2 rounded-full bg-[var(--accent-primary)]" />}
        </span>
        {icon && <Icon path={icon} size={0.7} aria-hidden className="text-[var(--text-secondary)]" />}
        <span className="text-[14px] font-semibold text-[var(--text-primary)]">{title}</span>
        {badge}
      </div>
      <div className="mt-0.5 pl-6 text-[12px] text-[var(--text-secondary)]">{summary}</div>
      {selected && details && <div className="mt-2 pl-6 text-[12px] text-[var(--text-primary)]">{details}</div>}
    </button>
  );
}

/** ONE copy source for the trust presets (Overview, setup flow, search) - fixes copy drift D7. */
export const TRUST_PRESETS = [
  { id: "local", title: "Only this computer", summary: "Nobody else can open the dashboard.", changes: ["Listens on this computer only", "No sign-in needed"] },
  { id: "lan", title: "This computer and my phone", summary: "Devices on your Wi-Fi, each paired once with a code.", changes: ["Listens on all network cards", "Each device pairs once with a code", "Other networks stay blocked"] },
  { id: "anywhere", title: "From anywhere", summary: "A private link through a tunnel. Sign-in required.", changes: ["Starts a tunnel (zrok)", "Sign-in is required", "The tunnel address is allowed, nothing else"] },
] as const;

/** "Advanced" disclosure inside a page (P4), disclosure-section recipe. Collapsed by default. */
export function Advanced({ children, count, open: initial = false, label = "Advanced" }: { children: ReactNode; count?: number; open?: boolean; label?: string }) {
  const [open, setOpen] = useState(initial);
  return (
    <section className="mb-5 rounded-lg border border-[var(--border-secondary)]" data-testid="next-advanced">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="focus-ring w-full flex items-center gap-2 min-h-[44px] sm:min-h-[36px] rounded-lg px-3 text-[13px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
        <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden className="text-[var(--text-secondary)]" />
        {label}{count != null && <span className="font-normal text-[var(--text-secondary)]">{count} settings</span>}
      </button>
      {open && <div className="flex flex-col gap-3 border-t border-[var(--border-secondary)] p-3">{children}</div>}
    </section>
  );
}

/** Folder-scope value origin chip (P9). */
export function Origin({ kind }: { kind: "inherited" | "set-here" }) {
  return kind === "inherited"
    ? <SettingsStatusPill tone="neutral">Inherited</SettingsStatusPill>
    : <SettingsStatusPill tone="info">Set in this folder</SettingsStatusPill>;
}

// ---------------------------------------------------------------------------------------------
// The whole overlay
// ---------------------------------------------------------------------------------------------
export interface NextSettingsProps {
  /** Page shown at start. */
  page: string;
  /** Page bodies by id; a page without a body shows a neutral placeholder line. */
  pages?: Record<string, ReactNode>;
  /** Single body for `page` (shorthand when the mock reviews one page). */
  children?: ReactNode;
  saveBar?: SaveState;
  scope?: "global" | "folder";
  folder?: string;
  dirty?: string[];
  setup?: { done: number; total: number } | null;
  /** Rendered over the content (dialogs). */
  overlay?: ReactNode;
  /** Rail search index (default: page labels) and a seed query for still states. */
  searchIndex?: RailSearchProps["searchIndex"];
  searchQuery?: string;
  /** Folder scope version and the folder in scope (default the session's folder). */
  scopeUi?: ScopeUi;
  /** Static review: open the Applies to menu on first render. */
  scopeMenuOpen?: boolean;
  folderId?: string;
  railStatus?: NextRailProps["railStatus"];
  folderAddons?: NextRailProps["folderAddons"];
}

export function NextSettings({ page: initial, pages = {}, children, saveBar = { kind: "clean" }, scope: initialScope = "global", folder, dirty, setup, overlay, searchIndex, searchQuery, scopeUi = "overrides", folderId, railStatus, scopeMenuOpen, folderAddons }: NextSettingsProps) {
  const [page, setPage] = useState(initial);
  const [scope, setScope] = useState<"global" | "folder">(initialScope);
  const [fi, setFi] = useState<FolderInfo>(FOLDERS.find((f) => f.id === folderId) ?? FOLDERS[0]);
  const pickFolder = (f: FolderInfo | null) => {
    if (!f) { setScope("global"); return; }
    setFi(f); setScope("folder");
    if (!findItem(page)?.item.folder) setPage("session-cards");
  };
  // B: the folder's own Settings, opened from the folder (the folder ⚙ menu, first item: Folder settings), never from a switch.
  const folderPage = scopeUi === "overrides" && scope === "folder";
  const banner = scope === "folder" && (scopeUi === "picker" || scopeUi === "rail-group");
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 3500); return () => clearTimeout(t); }, [flash]);
  const found = findItem(page);
  const body = page === initial && children ? children : pages[page] ?? (
    <p className="text-[13px] text-[var(--text-secondary)]" data-testid="next-placeholder">This page is reviewed in its own mock.</p>
  );
  return (
    <div className="flex h-full flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid="next-settings">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--border-primary)] shrink-0" data-testid="next-header">
        <button type="button" title="Back" aria-label="Back" className="focus-ring rounded p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
          <Icon path={mdiArrowLeft} size={0.8} aria-hidden />
        </button>
        <h1 className="text-lg font-bold">{folderPage ? "Folder settings" : "Settings"}</h1>
        {folderPage && (
          <span title={fi.path} data-testid="next-folder-title" className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-[var(--border-secondary)] px-2 py-0.5 text-[13px] font-semibold">
            <Icon path={mdiFolderOutline} size={0.55} aria-hidden className="text-[var(--accent-primary)]" /><span className="min-w-0 truncate">{fi.name}</span>
            <span className="shrink-0 font-mono text-[11px] font-normal text-[var(--text-secondary)]">in {parentPath(fi.path)}</span>
          </span>
        )}
        {found && !folderPage && (
          <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[13px] text-[var(--text-secondary)]">
            <span aria-hidden>›</span>{found.group}
            <span aria-hidden>›</span><span className="text-[var(--text-primary)] font-semibold">{found.item.label}</span>
          </nav>
        )}
      </div>
      <div className="flex min-h-0 flex-1">
        <NextRail page={page} onNavigate={setPage} scope={scope} onScope={setScope} folder={folder} dirty={dirty} setup={setup} scopeUi={folderPage ? "overrides" : scopeUi} folderInfo={fi} onFolder={pickFolder} railStatus={railStatus} scopeMenuOpen={scopeMenuOpen} folderAddons={folderAddons}
          searchIndex={searchIndex} searchQuery={searchQuery} onSearchPick={(h) => { setPage(h.page); setFlash(h.field ?? null); }} />
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto" data-testid="next-content">
            <ScopeCtx.Provider value={{ scope, folder: fi, ui: scopeUi, openFolder: pickFolder }}><FlashCtx.Provider value={flash}><div className="w-full max-w-[760px] px-8 py-5">
              {banner && <FolderBanner folder={fi} onExit={() => setScope("global")} />}{body}
            </div></FlashCtx.Provider></ScopeCtx.Provider>
          </div>
          <SaveBar state={saveBar} />
          {overlay}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Phone (P10): grouped list -> page with back arrow.
// ---------------------------------------------------------------------------------------------
export function NextPhone({ page: initial = null, pages = {}, saveBar = { kind: "clean" }, setup = { done: 1, total: 3 }, searchIndex, searchQuery }: { page?: string | null; pages?: Record<string, ReactNode>; saveBar?: SaveState; setup?: { done: number; total: number } | null; searchIndex?: RailSearchProps["searchIndex"]; searchQuery?: string }) {
  const [page, setPage] = useState<string | null>(initial);
  const [searching, setSearching] = useState(!!searchQuery);
  const [flash, setFlash] = useState<string | null>(null);
  const found = page ? findItem(page) : null;
  if (page && found) {
    return (
      <div className="flex h-full w-screen max-w-full flex-col overflow-x-hidden bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid="next-phone-page">
        <div className="flex items-center gap-2 px-2 py-2 border-b border-[var(--border-primary)]">
          <button type="button" aria-label="Back to Settings" data-testid="next-phone-back" onClick={() => setPage(null)} className="focus-ring inline-flex size-11 items-center justify-center rounded-md text-[var(--text-secondary)]">
            <Icon path={mdiArrowLeft} size={0.8} aria-hidden />
          </button>
          <div className="min-w-0"><div className="text-[11px] font-semibold uppercase text-[var(--text-secondary)]">{found.group}</div><div className="truncate text-base font-semibold">{found.item.label}</div></div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4"><FlashCtx.Provider value={flash}>{pages[page] ?? <p className="text-[13px] text-[var(--text-secondary)]">This page is reviewed in its own mock.</p>}</FlashCtx.Provider></div>
        <SaveBar state={saveBar} />
      </div>
    );
  }
  const row = (it: NextItem) => (
    <li key={it.id}>
      <button type="button" data-testid={`next-phone-${it.id}`} onClick={() => setPage(it.id)} className="focus-ring w-full flex items-center gap-3 min-h-[48px] px-3 text-left text-[15px] hover:bg-[var(--bg-hover)]">
        <Icon path={it.icon} size={0.75} aria-hidden className="text-[var(--text-secondary)]" />
        <span className="flex-1">{it.label}</span>
        {it.status && <SettingsStatusPill tone={it.status.tone}>{it.status.label}</SettingsStatusPill>}
        <Icon path={mdiChevronRight} size={0.7} aria-hidden className="text-[var(--text-secondary)]" />
      </button>
    </li>
  );
  return (
    <div className="flex h-full w-screen max-w-full flex-col overflow-x-hidden bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid="next-phone-list">
      <div className="px-4 pt-3 pb-2"><h1 className="text-xl font-bold">Settings</h1></div>
      <div className="flex flex-col gap-2 px-4 pb-2">
        <RailSearch scope="global" searchIndex={searchIndex} initialQuery={searchQuery} onActive={setSearching} onPick={(h) => { setPage(h.page); setFlash(h.field ?? null); }} />
      </div>
      <div className={`min-h-0 flex-1 overflow-y-auto pb-4 ${searching ? "hidden" : ""}`}>
        {setup && setup.done < setup.total && (
          <ul className="mx-4 mb-3 overflow-hidden rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]">
            {row({ id: "setup", label: "Get started", icon: mdiCheckCircle, status: { tone: "info", label: `${setup.done} of ${setup.total}` } })}
          </ul>
        )}
        {NEXT_GROUPS.map((g) => (
          <div key={g.id} className="mb-3">
            <div className="px-4 pb-1 text-[12px] font-semibold uppercase text-[var(--text-secondary)]">{g.label}</div>
            <ul className="mx-4 divide-y divide-[var(--border-secondary)] overflow-hidden rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]">{g.items.map(row)}</ul>
          </div>
        ))}
        <div className="mb-3">
          <div className="px-4 pb-1 text-[12px] font-semibold uppercase text-[var(--text-secondary)]">Add-on settings</div>
          <ul className="mx-4 divide-y divide-[var(--border-secondary)] overflow-hidden rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]">{ADDON_PAGES.slice(0, 5).map(row)}
            <li><button type="button" className="focus-ring w-full min-h-[48px] px-3 text-left text-[14px] text-[var(--text-secondary)]">Show all {ADDON_PAGES.length}</button></li>
          </ul>
        </div>
      </div>
    </div>
  );
}

/** Icon re-exports so page mocks don't repeat imports for common glyphs. */
export const ICONS = { mdiCog, mdiCodeBraces, mdiRestart };
