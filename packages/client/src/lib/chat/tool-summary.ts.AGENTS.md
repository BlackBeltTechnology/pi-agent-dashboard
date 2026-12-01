# tool-summary.ts — index

One-line tool-call summaries (`$ <cmd>`, `Read <path>`, `Grep …`, `git …`, `kb_search …`, `ctx_* …`). Exports `toolSummaries` map + `getSummary(toolName,args)`. Also `toolIcons` map + `getToolIcon(toolName)` → mdi icon path per kind (generic `mdiWrenchOutline` fallback), used by `ToolBurstGroup` single-member glyph + multi breakdown chips. `AgentControl` one-liner (`agentControlSummary`): `<Verb> <target>[ · <qualifier>]`. Target: `id` | `ids` joined | `all` (`ids:"all"`) | `every live child` (wait, no ids) | `<n> replies` (`replies[]`). Qualifier: `until <until|any>` (wait), `follow-up` / `steer now` (steer). Unknown action → raw action name. Reads defensive (partial args). `toolIcons.AgentControl` = `mdiRobotOutline` (as `Agent`). See change: add-agent-control-renderer (D8).

Single source shared by `ToolCallStep`/`CollapsedToolGroup`/`ToolBurstGroup`. DRY. See changes: group-tool-call-bursts, enhance-tool-call-grouping.
