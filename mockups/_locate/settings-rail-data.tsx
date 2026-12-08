// Shared settings RAIL DATA (helper module, NOT a mock): page groups, add-on pages, lookup and the
// search-hit shape. Split out of `settings-next.tsx` so `settings-index.ts` imports no cycle.
// See change: redesign-settings-ux-and-onboarding.
import { mdiAccountKey, mdiBookOpenPageVariant, mdiCardTextOutline, mdiClipboardText, mdiCubeOutline, mdiDevices, mdiFileDocumentEditOutline, mdiFolderLockOpen, mdiKey, mdiMessageTextOutline, mdiPackageVariant, mdiPalette, mdiPuzzle, mdiRobotOutline, mdiServer, mdiServerNetwork, mdiShieldCheck, mdiShieldKey, mdiSwapHorizontal, mdiTune, mdiViewDashboard, mdiWeb, mdiWrench } from "@mdi/js";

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
    { id: "add-ons", label: "Add-ons", icon: mdiPackageVariant, folder: true, status: { tone: "warning", label: "6 need attention", sr: "6 add-ons need attention" } },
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

export interface SearchHit { id: string; page: string; label: string; crumb: string; keyName?: string; scope?: "global" | "folder"; why?: string; field?: string; changed?: boolean }
