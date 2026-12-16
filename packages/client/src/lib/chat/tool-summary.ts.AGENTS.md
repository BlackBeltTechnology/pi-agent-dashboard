# tool-summary.ts — index

One-line tool-call summaries (`$ <cmd>`, `Read <path>`, `Grep …`, `git …`, `ctx_* …`). Exports `toolSummaries` map + `getSummary(toolName,args)`. Also `toolIcons` map + `getToolIcon(toolName)` → mdi icon path per kind (generic `mdiWrenchOutline` fallback), used by `ToolBurstGroup` single-member glyph + multi breakdown chips. `AgentControl` one-liner (`agentControlSummary`): `<Verb> <target>[ · <qualifier>]`. Target: `id` | `ids` joined | `all` (`ids:"all"`) | `every live child` (wait, no ids) | `<n> replies` (`replies[]`). Qualifier: `until <until|any>` (wait), `follow-up` / `steer now` (steer). Unknown action → raw action name. Reads defensive (partial args). `toolIcons.AgentControl` = `mdiRobotOutline` (as `Agent`). See change: add-agent-control-renderer (D8).

Single source shared by `ToolCallStep`/`CollapsedToolGroup`/`ToolBurstGroup`. DRY. See changes: group-tool-call-bursts, enhance-tool-call-grouping.

Resolution core table → enabled `tool-renderer` claim → generic (bare tool name). `getSummary(tool,args,registry?)`, `getToolIcon(tool,registry?)`, `getClaimDisplayCategory(tool,registry?)` take structural `ToolClaimSource` (no plugin import). Core holds no `Agent` summary/icon. Throwing claim summary → generic + one `console.warn` per plugin+tool (`__resetClaimSummaryWarningsForTests`). See change: externalize-flows-and-subagents.

No `AgentControl` summary/icon in core: `toolSummaries`/`toolIcons` drop it; the subagents plugin `AgentControl` claim supplies both. See change: externalize-flows-and-subagents (D2).
- `isToolCallKindVisible(toolCalls,key,registry)`; `ToolClaimSource.getToolCallCategories?`; claim `displayCategory` is an open string. See change: externalize-flows-and-subagents (phase 7).

No `kb_search` summary/icon in core: the kb plugin's summary-only `tool-renderer` claim (`kbSearchSummary` + icon) supplies both. See change: decouple-kb-plugin-core-hooks.
