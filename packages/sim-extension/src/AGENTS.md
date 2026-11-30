# DOX — packages/sim-extension/src

| File | Purpose |
|------|---------|
| `cli.ts` | `pi-sim` CLI: `observe [--redo]`, `view [--scope] [--query] [id]`, `drafts`, `link <d> --problem --rationale --predict…`, `dismiss <d>`, `mark <a> <i> <result>`; `--cwd`. `main(argv, out)` exported for tests. Errors → stderr `pi-sim: …`, exit 1. See change: add-self-improvement-memory. |
| `extension.ts` | pi extension. Registers `sim` (`record`/`view`) `defaultActive:false`, no promptSnippet. `tool_result` → `classifyHarnessEdit` → activate (`setActiveTools`+one `sim-active` appendEntry) + unlinked draft + one `sim-context` steer per scope key per epoch (`deliverAs:"steer", triggerTurn:true`, details `{scopeKey}`). State derived from session: delivered = `sim-context` in `buildContextEntries()` + in-process pending (cleared at `agent_end`); active = `sim-active` on `getBranch()`; webSeen = web-tool call on branch → `trust:"web-derived"`. Recompute on `session_start`/`session_tree`/`session_compact`/`agent_end`. `PI_SIM_TRACE=<file>` opt-in JSONL lifecycle trace. Exports `deliveredKeys`, `branchActive`, `isWebTool`, `branchWebSeen`. See change: add-self-improvement-memory. |
