# bridge-context.ts — index

Shared mutable bridge state + pure predicates. Exports `BridgeContext`, `DASHBOARD_NATIVE_COMMANDS`, `filterHiddenCommands`, `isExtensionSlashCommand`, `isHeadlessRpcSession`, `extractFirstMessage`, `extractFirstAssistantReply` (first assistant text, ≤2000 chars, for the auto-name transcript window; see change: add-auto-session-naming), `extractLatestTurnWindow` (ADVANCING auto-name window: most recent user entry carrying non-empty text, skipping tool-result-only entries, paired with that turn's assistant reply; slice bounds preserved exactly at user 200 / assistant 2000 — only WHICH turn is sent changes; see change: fix-auto-naming-reasoning-model), `getCurrentModelString`. `filterHiddenCommands` also maps pi's `sourceInfo.path` onto the declared `CommandInfo.path` (tolerating absence, never overwriting an existing `path`) — it is the one chokepoint all five `commands_list` senders pass through, so the server's retained list always carries joinable skill paths. See change: fix-skill-discovery-parity. Stops 14+ closure vars passing to every extracted fn. `hasDispatchCommand` (feature-detect of the never-shipped `pi.dispatchCommand`) is DELETED by change `retire-slash-dispatch-via-expand-prompt-templates`; `isHeadlessRpcSession` STAYS (live caller: `bridge.ts` session registration `isHeadless:`).

`lastGitPrNumber` → `lastGitPrJson` (serialized PR tuple); `prStatus?: PrStatusScheduler` (stable ref across snapshots). See change: redesign-composer-session-strip.

`BridgeContext.gitTracker?: GitTracker` (stable ref across `syncBc()`). See change: optimize-polling-hot-paths.

`btw` and every `btw:` command name (any registrant) are dashboard-native: filtered by `filterHiddenCommands` and rejected by `isExtensionSlashCommand` via `isBtwCommandName`. `BridgeContext.btwCapabilities?` feeds `session_register.capabilities`. See change: add-btw-side-thread.

`BridgeContext.onEntriesReplayed?(entries)` — called by `replaySessionEntries` with the branch entries it just sent; `bridge.ts` wires it to `UsageDrain.noteCompactionsReplayed` so replayed compaction ids join the announced set. See change: context-manager-blackhole-fork.
