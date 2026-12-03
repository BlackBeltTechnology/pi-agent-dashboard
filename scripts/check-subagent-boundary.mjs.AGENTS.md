# check-subagent-boundary.mjs — index

Tree-wide gate over `packages/{extension,server,shared,client,dashboard-plugin-runtime}/src`: D9 case-insensitive denylist (`subagent_*`, `subagents:`, `SubagentState*`, `.subagents`, ...). Exempt tests/`test-support`/`generated`/i18n. Allowlist `subagent-boundary-allowlist.json`; stale row warns. Prints `file:line`, exit 1. Run first by `npm test`; `npm run check:subagent-boundary`. See change: move-subagents-to-plugin.

Also flags case-sensitive tool-name comparisons/tables keyed `Agent`/`AgentControl` (`=== "Agent"`, `case "Agent":`, `{ Agent: … }`, quoted keys) via `TOOL_NAME_PATTERNS`, and `deferredSubagentFrames`. UI labels and catalog lists (`toolsRegistered: ["Agent"]`) pass. See change: externalize-flows-and-subagents (D2, task 4.3).

Sibling gate `check-flows-boundary.mjs` covers flows/subagents plugin ids and paths. See change: externalize-flows-and-subagents.
