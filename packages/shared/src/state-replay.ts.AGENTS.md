# state-replay.ts — index

Synthesizes dashboard `event_forward` messages from persisted pi session entries for post-reconnect chat… → see `state-replay.ts.AGENTS.md` New replay arms: `custom_message` (display!==false) synthesizes `message_end` role=custom; generic `custom` entries (not plugin-declared, checked AFTER the declared-type arm) synthesize `custom_entry` {customType,data,entryId}. See change: render-inline-reasoning-and-custom-entries. Orphan-close indexes `tool_execution_start` by `toolCallId` in a Map instead of `messages.find` per orphan — the old form measured O(orphans × messages) at 175 ms / 785 ms / 2.8 s for 5k / 10k / 20k, and this replay now also runs over bridge-controlled retained transcripts on the event loop. Output unchanged (`find` takes the first match; the Map is first-write-wins). See change: serve-retained-remote-transcripts.

Kind-marked `stats_update` (`usageKind`, `turnUsage`, NO `contextUsage`) for `usage` entries, compaction/branch-summary usage, tool-result usage, via `usage-totals.ts`. Invariant: tool results replay as `tool_execution_end`, never `message_end` (keeps register-time replay from re-counting). See change: count-non-message-usage.

toolResult `message.nestedCalls` copied onto the synthesized `tool_execution_end` (`data.nestedCalls`) — only replay trace of nested calls. See change: render-nested-tool-calls.

toolResult `message.durationMs` (finite, >= 0) copied onto the synthesized `tool_execution_end` (`data.durationMs`) so a reloaded row shows the recorded duration. See change: update-pi-core-1-1-adopt-apis.

See change: fix-replay-fabricates-orphan-end-for-live-calls — `replayEntriesAsEvents(sessionId, entries, knownContextWindow?, opts?: {liveTailOpen?})`. `liveTailOpen` skips orphan-close for open toolCalls of the LAST assistant message (live process still running them); earlier-message orphans still close with `healedBy:"session_ended"`. Callers: `extension/src/session-sync.ts` `replaySessionEntries` (live; passes opts), `server/src/session/session-load-worker.ts` (cold; no opts → byte-identical).

`opts.replayEntryTypes` (enabled plugins' manifest `replayEntryTypes`) replays matching `custom` entries `{seq,eventType,data}` seq-sorted as their protocol events (extra fields ignored; malformed skipped); `opts.hiddenEntryTypes` (disabled plugins) keeps them off every generic path without replaying; `opts.stats.pluginEntriesReplayed` counts. Core names no entry type. See change: update-flows-plugin (D3).

`dashboard.btw` core-reserved: never `custom_entry`/custom-message row, never a plugin replay record; `opts.btwEntries` (all session entries; default `entries`) folds into ONE `btw_state` event `{state: BtwStateSnapshot}` (staleness from branch) via exported `replayBtwSnapshot`. See change: add-btw-side-thread.
