/**
 * One-line human summaries for tool calls (`$ <cmd>`, `Read <path>`, …).
 *
 * Single source of truth shared by `ToolCallStep`, `CollapsedToolGroup`, and
 * `ToolBurstGroup` (the live-command chip). Previously duplicated: a rich map
 * in `ToolCallStep` and a bare `bash/read/edit/write` map in
 * `CollapsedToolGroup`, so `grep`/`git`/`glob`/`kb_search` degraded to a bare
 * tool name in the collapsed surfaces. DRY, one map. See change:
 * group-tool-call-bursts.
 */

import { resolveToolCallPref } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import {
  mdiAccountQuestionOutline,
  mdiCodeBraces,
  mdiConsoleLine,
  mdiDatabaseSearchOutline,
  mdiFileDocumentOutline,
  mdiFilePlusOutline,
  mdiFolderSearchOutline,
  mdiFormatListBulleted,
  mdiMagnify,
  mdiPencil,
  mdiSourceBranch,
  mdiWeb,
  mdiWrenchOutline,
} from "@mdi/js";
import { t } from "../i18n/i18n.js";

export const toolSummaries: Record<string, (args?: Record<string, unknown>) => string> = {
  read: (args) => `Read ${args?.path ?? t("common.file", undefined, "file")}`,
  bash: (args) => `$ ${String(args?.command ?? "")}`,
  edit: (args) => `Edit ${args?.path ?? t("common.file", undefined, "file")}`,
  write: (args) => `Write ${args?.path ?? t("common.file", undefined, "file")}`,
  grep: (args) => `Grep ${args?.pattern ?? ""}`,
  glob: (args) => `Glob ${args?.pattern ?? args?.glob ?? ""}`.trim(),
  find: (args) => `Find ${args?.glob ?? ""}`,
  ls: (args) => `ls ${args?.path ?? "."}`,
  git: (args) => `git ${String(args?.command ?? args?.args ?? "")}`.trim(),
  kb_search: (args) => `kb_search ${String(args?.query ?? "")}`.trim(),
  ask_user: (args) => `${String(args?.title ?? "ask_user")}`,
  ctx_execute: (args) => `ctx_execute ${String(args?.language ?? "")}`.trim(),
  ctx_execute_file: (args) => `ctx_execute_file ${String(args?.path ?? "")}`.trim(),
  ctx_batch_execute: (args) =>
    `ctx_batch_execute ${Array.isArray(args?.commands) ? `${args.commands.length} cmds` : ""}`.trim(),
  ctx_search: (args) =>
    `ctx_search ${Array.isArray(args?.queries) ? `${args.queries.length} queries` : ""}`.trim(),
  ctx_index: (args) => `ctx_index ${String(args?.source ?? args?.path ?? "")}`.trim(),
  ctx_fetch_and_index: (args) => `ctx_fetch_and_index ${String(args?.url ?? args?.source ?? "")}`.trim(),
  ctx_insight: () => `ctx_insight`,
};

/**
 * Structural view of the slot registry (no plugin-runtime import: core stays
 * usable with every plugin absent). `getClaims("tool-renderer")` is already
 * filtered by the enabled-plugin set.
 */
export interface ToolClaimSource {
  getClaims(slotId: "tool-renderer"): ReadonlyArray<ToolPresentationClaim>;
  /** Plugin-declared tool-call categories (manifest `toolCallCategories`), for their default visibility. */
  getToolCallCategories?(): ReadonlyArray<{ id: string; default: boolean }>;
}

/** The presentation fields of a `tool-renderer` claim. */
export interface ToolPresentationClaim {
  pluginId: string;
  toolName?: string;
  summary?(args: Record<string, unknown> | undefined): string;
  icon?: string;
  displayCategory?: string;
}

/** First enabled `tool-renderer` claim for `toolName` that supplies `field`. */
function claimFor<K extends "summary" | "icon" | "displayCategory">(
  registry: ToolClaimSource | null | undefined,
  toolName: string,
  field: K,
): (ToolPresentationClaim & Required<Pick<ToolPresentationClaim, K>>) | undefined {
  if (!registry) return undefined;
  return registry.getClaims("tool-renderer").find((c) => c.toolName === toolName && c[field] !== undefined) as
    | (ToolPresentationClaim & Required<Pick<ToolPresentationClaim, K>>)
    | undefined;
}

const warnedSummaries = new Set<string>();

/** Test seam: forget which claim summaries already warned. */
export function __resetClaimSummaryWarningsForTests(): void {
  warnedSummaries.clear();
}

/**
 * Collapsed-row summary. Resolution: core table → enabled claim `summary` → generic
 * (the bare tool name). A throwing claim summary falls back to generic with one warning
 * per plugin+tool. See change: externalize-flows-and-subagents (D3).
 */
export function getSummary(toolName: string, args?: Record<string, unknown>, registry?: ToolClaimSource | null): string {
  const fn = toolSummaries[toolName];
  if (fn) return fn(args);
  const claim = claimFor(registry, toolName, "summary");
  if (claim) {
    try {
      return claim.summary(args);
    } catch (err) {
      const key = `${claim.pluginId}:${toolName}`;
      if (!warnedSummaries.has(key)) {
        warnedSummaries.add(key);
        console.warn(`[tool-renderer] summary threw for plugin "${claim.pluginId}" toolName "${toolName}"; using generic summary`, err);
      }
    }
  }
  return toolName;
}

/** The enabled claim's `displayCategory` for a tool, if any (feeds `toolCallPrefKey`). */
export function getClaimDisplayCategory(toolName: string, registry?: ToolClaimSource | null): ToolPresentationClaim["displayCategory"] {
  return claimFor(registry, toolName, "displayCategory")?.displayCategory;
}

/**
 * Whether the tool-call category `key` (from `toolCallPrefKey`) is shown: the stored
 * `toolCalls.<key>`, else the default its declaring plugin gave it, else visible.
 * See change: externalize-flows-and-subagents (C3).
 */
export function isToolCallKindVisible(
  toolCalls: Readonly<Record<string, boolean | undefined>>,
  key: string,
  registry?: ToolClaimSource | null,
): boolean {
  const defaults: Record<string, boolean> = {};
  for (const c of registry?.getToolCallCategories?.() ?? []) defaults[c.id] = c.default;
  return resolveToolCallPref(toolCalls, key, defaults);
}

/**
 * `toolName → mdi icon path` for the per-kind breakdown chips + single-member
 * header glyph. Unknown kinds fall back to a generic wrench. Keys mirror the
 * `toolSummaries` map above (same tool-name space); a plugin tool's icon comes from its
 * enabled claim. See changes: enhance-tool-call-grouping, externalize-flows-and-subagents.
 */
export const toolIcons: Record<string, string> = {
  read: mdiFileDocumentOutline,
  bash: mdiConsoleLine,
  edit: mdiPencil,
  write: mdiFilePlusOutline,
  grep: mdiMagnify,
  glob: mdiFolderSearchOutline,
  find: mdiFolderSearchOutline,
  ls: mdiFolderSearchOutline,
  git: mdiSourceBranch,
  kb_search: mdiDatabaseSearchOutline,
  ask_user: mdiAccountQuestionOutline,
  ctx_execute: mdiCodeBraces,
  ctx_execute_file: mdiCodeBraces,
  ctx_batch_execute: mdiCodeBraces,
  ctx_search: mdiDatabaseSearchOutline,
  ctx_index: mdiDatabaseSearchOutline,
  ctx_fetch_and_index: mdiWeb,
  ctx_insight: mdiFormatListBulleted,
};

/** mdi icon path for a tool kind; generic wrench for unknown kinds. */
export function getToolIcon(toolName: string, registry?: ToolClaimSource | null): string {
  return toolIcons[toolName] ?? claimFor(registry, toolName, "icon")?.icon ?? mdiWrenchOutline;
}
