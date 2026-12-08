# hidden-kb-tools.contract.test.ts — index

Cutover premise (E41), real `AgentSession`: a tool whose `prepareLoadout` hides `kb_search`/`kb_get`/`kb_neighbors`/`kb_guard_pause`; requests' `declared`, `<tools>` and `<rules>` hold none, persisted system message declares all four, tools stay active/callable with results equal a reference session, `kb_guard_pause` `tool_call`/`tool_result` `isError:false`, guard silent turns 1–2, fires turn 3 (pi model turns; no hidden prompt in production). Task 9.9d. See change: context-manager-kernel.
