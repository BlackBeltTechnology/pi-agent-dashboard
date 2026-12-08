/**
 * Session cards page model: plain names, one-line help and the five page groups for every card
 * section id (design A4, mock 2026-12-01-settings-session-cards). The card itself keeps its own
 * labels (`card-section-meta.ts`); only this page uses the plain names. Unknown ids (add-on rows)
 * fall back to the meta label/description.
 * See change: redesign-settings-ux-and-onboarding (task 12.2).
 */
import type { CardSectionMeta } from "../../../lib/session/card-section-meta.js";

export type CardPageGroup = "rows" | "plugin" | "lines" | "folder" | "effects";

export const CARD_GROUP_ORDER: readonly CardPageGroup[] = ["rows", "plugin", "lines", "folder", "effects"];

export const CARD_GROUP_TITLES: Record<CardPageGroup, { title: string; lead: string }> = {
  rows: { title: "Card rows", lead: "The blocks inside every session card." },
  plugin: { title: "Plugin rows", lead: "Added by installed add-ons. A row only appears here while its add-on is installed." },
  lines: { title: "Lines", lead: "Single lines and buttons on the card." },
  folder: { title: "Folder card", lead: "The card that groups a folder's sessions." },
  effects: { title: "Effects", lead: "Animation. Applies to every folder." },
};

const PLAIN: Record<string, { label: string; desc: string; was: string }> = {
  openspec: { label: "OpenSpec change", was: "OPENSPEC", desc: "The attached change, its artifact chips and workflow actions. Hiding this does not turn OpenSpec off." },
  git: { label: "Git status", was: "GIT", desc: "Branch, pull request, worktree pill, and uncommitted / ahead / behind counts." },
  process: { label: "Running processes", was: "PROCESS", desc: "Running shell commands and background processes. When hidden, a background process still shows a warning chip." },
  kb: { label: "Knowledge base row", was: "KB", desc: "Knowledge-base status (worktree sessions only)." },
  status: { label: "Goal and automation badges", was: "STATUS", desc: "Badges from the Goal and Automations add-ons." },
  flows: { label: "Flows", was: "FLOWS", desc: "Flow launcher and the active flow." },
  memory: { label: "Memory", was: "MEMORY", desc: "The memory add-on's row." },
  "openspec-badge": { label: "OpenSpec phase line", was: "OpenSpec phase line", desc: "Phase, change name and task progress (and the attached-change chip on phones)." },
  tags: { label: "Tags", was: "Tags strip", desc: "Your tags under the session name." },
  spawn: { label: "New session / New worktree buttons", was: "+Session / +Worktree buttons", desc: "Quick buttons to start a session or a worktree." },
  "folder-git": { label: "Git row", was: "Git row", desc: "Branch and changed-files state on the folder card (the group-by chip stays)." },
  "folder-banner": { label: "Setup banner", was: "Setup banner", desc: "Setup, init and re-trust banner. When hidden, a small warning chip still shows if the folder needs action." },
  "folder-openspec": { label: "OpenSpec pill", was: "OpenSpec pill", desc: "OpenSpec status pill on the folder card." },
  "folder-create": { label: "Create buttons", was: "Create buttons", desc: "The Create and Sessions dividers, with the new-session and new-worktree buttons." },
  "folder-ended": { label: "Ended sessions row", was: "Ended sessions row", desc: "The “Show 4 ended” expander." },
  "fx-status-animation": { label: "Animated status colours", was: "Animated status gradients", desc: "Running, unread and needs-input cards sweep. Off keeps a still tint in the same colour." },
  "fx-selected-glow": { label: "Glow on the selected card", was: "Selected-card glow", desc: "A turning glow ring on the selected card. Off keeps the plain selected border." },
};

export function cardRowText(m: CardSectionMeta): { label: string; desc: string; was?: string } {
  const p = PLAIN[m.id];
  return p ?? { label: m.label(), desc: m.description() };
}

export function cardPageGroup(m: CardSectionMeta): CardPageGroup {
  if (m.group === "builtin") return "rows";
  if (m.group === "directory") return "folder";
  return m.group;
}
