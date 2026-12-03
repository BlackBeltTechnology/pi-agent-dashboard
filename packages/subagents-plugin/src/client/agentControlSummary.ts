/**
 * Collapsed-row summary of the `AgentControl` tool, named by the manifest's `AgentControl`
 * tool-renderer claim as `summary` (core ships no `AgentControl` presentation).
 * See changes: add-agent-control-renderer (D8), externalize-flows-and-subagents (D2).
 */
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

export function agentControlSummary(args: Record<string, unknown> = {}): string {
  const action = typeof args.action === "string" ? args.action : "";
  if (!action) return "AgentControl";
  const verb = AGENT_CONTROL_VERBS[action];
  if (!verb) return action;
  const qualifier = agentControlQualifier(action, args);
  return [verb, agentControlTarget(action, args)].filter(Boolean).join(" ") + (qualifier ? ` · ${qualifier}` : "");
}
