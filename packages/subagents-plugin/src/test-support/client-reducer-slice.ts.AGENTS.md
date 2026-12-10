# client-reducer-slice.ts — index

Moved from `packages/client/src/test-support/subagents-reducer-slice.ts`. Registers the REAL subagents `sessionEventReducer` slice + `toolRowFinalizers` (side effect on import) for the plugin's own core-reducer suites; exports `registerSubagentsReducerSlice`, `disableSubagentsPlugin`, `subagentsOf`, `SUBAGENT_STOPPED_SENTINEL_BODY`, `toolRowFinalizers`, type `AgentFinalizerState`. Imports the client reducer owner list by relative path (plugin → core). See change: externalize-flows-and-subagents (task 5.2).

Also registers `customEntryProjectors` (`subagents:run` projector) for the plugin. See change: externalize-flows-and-subagents.
