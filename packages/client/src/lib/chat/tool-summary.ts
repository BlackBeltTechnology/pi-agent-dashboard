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
  mdiRobotOutline,
  mdiSourceBranch,
  mdiWeb,
  mdiWrenchOutline,
} from "@mdi/js";
import { t } from "../i18n/i18n.js";

const AGENT_CONTROL_VERBS: Record<string, string> = {
  wait: "Wait",
  cancel: "Cancel",
  reply: "Reply",
  steer: "Steer",
  list: "List",
  messages: "Messages",
};

/**
 * `AgentControl` one-liner: `<Verb> <target>[ · <qualifier>]`. Target is the child id, the
 * id list, "all", "every live child" (wait without ids) or "<n> replies"; qualifier is
 * "until <until>" for wait and "follow-up" / "steer now" for steer. Unknown actions show
 * their raw name. Reads defensively: args may be partial while the call streams.
 * See change: add-agent-control-renderer (design D8).
 */
function agentControlTarget(action: string, args: Record<string, unknown>): string {
  const ids = args.ids;
  if (ids === "all") return "all";
  const idList = Array.isArray(ids) ? ids.filter((i): i is string => typeof i === "string") : [];
  if (idList.length > 0) return idList.join(", ");
  if (typeof args.id === "string") return args.id;
  if (Array.isArray(args.replies)) return args.replies.length === 1 ? "1 reply" : `${args.replies.length} replies`;
  return action === "wait" ? "every live child" : "";
}

function agentControlQualifier(action: string, args: Record<string, unknown>): string {
  if (action === "wait") return `until ${typeof args.until === "string" ? args.until : "any"}`;
  if (action !== "steer") return "";
  if (args.mode === "followUp") return "follow-up";
  return args.mode === "steer" ? "steer now" : "";
}

function agentControlSummary(args: Record<string, unknown> = {}): string {
  const action = typeof args.action === "string" ? args.action : "";
  if (!action) return "AgentControl";
  const verb = AGENT_CONTROL_VERBS[action];
  if (!verb) return action;
  const qualifier = agentControlQualifier(action, args);
  return [verb, agentControlTarget(action, args)].filter(Boolean).join(" ") + (qualifier ? ` · ${qualifier}` : "");
}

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
  AgentControl: agentControlSummary,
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
}

/** The presentation fields of a `tool-renderer` claim. */
export interface ToolPresentationClaim {
  pluginId: string;
  toolName?: string;
  summary?(args: Record<string, unknown> | undefined): string;
  icon?: string;
  displayCategory?: "read" | "bash" | "edit" | "agent" | "generic";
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
  AgentControl: mdiRobotOutline,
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
