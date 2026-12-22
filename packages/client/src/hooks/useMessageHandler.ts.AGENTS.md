# useMessageHandler.ts — index

New `case "view_messages_update"`: replaces `viewMessagesMap.get(sessionId)` with `msg.viewMessages.slice()`. → see `useMessageHandler.ts.AGENTS.md` `history_backfill_result` branch set (fix-history-backfill-holey-store D4/D6): `msg.error` FIRST (refusals carry `remainingGapCount: 0` and must never be misread as exhaustion), then the `!gap.dividerPlaced` no-op; events splice BEFORE the exhaustion breaks (the final response delivers its last ≤N events together with `remainingGapCount === 0`); `exhausted = msg.remainingGapCount === 0` ONLY — an empty slice with a positive count (fully-superseded compaction, sparse hole) is a CONTINUED walk, never a dead end. Exhaustion: head-free → `atFloor` floor terminus; two-sided holey → dedicated `twoSidedTerminus` flag (not-retained, never removed); two-sided contiguous → divider spliced out. `unservable` is RETIRED — no success path sets it. A response whose divider was never placed (`!gap.dividerPlaced`) is skipped entirely, so a no-op splice cannot advance the bookkeeping and desync gap state from `messages[]`. `createHistoryGapState` carries the announced `windowShape` through. See change: add-tail-only-replay-window (D5, D6). See change: fix-history-backfill-holey-store (D4, D6).

Both reset arms (`event_replay` full-sweep + `session_state_reset`) carry unanswered interactive requests AND their `ui-<requestId>` rows via module-level `withCarriedInteractiveRequests(rebuilt, prev)` over `carryInteractiveRequests` — merged AFTER the replay fold, rows at the tail. See change: fix-pending-prompt-lost-on-replay (D8).

`case "collapsed_folders_updated"` sets `collapsedFolders` from `msg.collapsedFolders` (full snapshot, replace not merge), beside `pinned_dirs_updated`/`workspaces_updated`. See change: persist-folder-collapse-server-side.

`case "card_sections_updated"` → optional `setCardSections?.(msg.cardSections)` (replace, not merge). See change: configurable-session-card-sections.

Optional deps `markHistoryLoadFailed`, `clearHistoryLoadFailed`. `markHistoryLoadFailed` = `onTimeout` of the single `loadingHistory` re-arm (never the `replayInFlight` one); `dataUnavailable` captures `wasLoading` (timer present) BEFORE the clears, then marks failed. Non-empty / terminal `event_replay` clears failed. See change: show-session-history-load-state.

`case "notify"` passes `msg.ts` to `addNotify`. `history_backfill_result` splice wraps the spliced list in `reseatTimedNotifies` so a backfilled row older than a ts-placed notify ends above it (D5). See change: collapse-and-order-notify-rows.

See change: add-browser-editor-pane-tab — `editor_tab_open` → `editor-tab-open` DOM event; `prompt_request` copies `metadata.plugin` into interactive request `params._pluginMeta`.

`session_added` correlation honors `PendingSpawnEntry.focus === false`: Tier 1 skips `navigate`; Tiers 2/2.5 collect `kind:spawn` entries matching on `pathKey(entry.cwd)` (never `placeholderCwd`), withhold `navigate` only when ≥1 match and all no-focus (mixed → focus). Tier 2 consumes a match only when a no-focus entry is involved (default Tier 2 unchanged). Reconciled/hidden branches untouched. See change: openspec-board-spawn-no-focus.

See change: add-pending-question-stack — `case "questions_update"` → `setQuestions(msg.questions)` (`lib/questions/question-store.ts`): full replacement, never merge.

`case "archive_session_error"` → `showToast(msg.error, "error")`; no state change. `session_archived` from a fileless eviction carries the unchanged folder count and is handled by the existing delete-card path. See change: fix-orphaned-ended-session-archive.

`file_changed` stamps a unique monotonic generation (module-level counter) per candidate. See change: gate-changed-on-disk-by-content.

`case "plugins_changed"` re-emits a `plugins-changed` DOM CustomEvent (detail = message), like `plugin-config-update`. See change: decouple-plugins-from-core (5.11, 5.18).
- `terminal_limit_reached` → notice store; `terminal_added` clears that cwd's notices; `folder_refused` → error toast. See change: harden-server-capability-bounds.

Handles `preview_exposure_changed` → `notifyExposureChanged(epoch)`. See change: improve-canvas-html-and-url-ux.

New setter `setLookupOnlyIds`: `sessions_page_result` removes the ids it delivers, `sessions_snapshot` clears the set (lookup-merged rows are excluded from the held-ended count until then). See change: add-session-ui-deep-links-for-agents.
- `terminal_error` → notice store (`kind:"error"`, server `message`); no terminal state; clears `pendingTerminalCwdRef` when cwd matches (`terminal_limit_reached` now does too). Newer terminal notice replaces older. See change: harden-git-terminal-plugin-boundaries.

- `history_backfill_result` splice passes `new Set(msg.openToolCallIds ?? [])` to `finalizeBackfillSegment`; each kept-running reported-open row missing from `current.toolCalls` gets `seedRunningToolCall(..., current.assistantInferenceSeq, <segment start ts>)` — the ONE exception to the touch-only-`messages[]` (D10) rule; `maxSeqMapRef`/publish/persister still untouched. See change: fix-backfill-elides-live-tools (D2).

`flows_list` case removed (flow list plugin-owned). See change: flows-dock-chip-and-panel-actions.

See change: add-spawn-model-choice. `spawn_result` success + `choiceWarning` → `showToast(choiceWarning, "warning")`; never marks the spawn failed.

Optional `setPathKeyPlatform` dep. `sessions_snapshot` calls it with `msg.pathKeyPlatform` UNCONDITIONALLY (undefined included) — older server clears a stale platform. See change: fix-archive-fold-key-and-filter-chips.

`plugin_event_carry` case: stashes frame in `carryStashRef`, applies via `applyCarry` → `reduceCarriedEvent` (named plugin's slice + finalizer only). No chat rows, no `maxSeq`, no gap bookkeeping, no persister/`publishSessionEvents`. First `event_replay` with `shouldReset` re-applies stashed carry after fold (reset wipes plugin state); `session_state_reset` clears stash. See change: move-subagents-to-plugin.

`session_state_reset` on a view with rows keeps them (gap divider + answered interactive rows dropped) and seeds `SessionState.rebuild`; `event_replay` batches fold into `rebuild` until `isLast`, then `mergeRebuiltTranscript(shown, rebuilt)` (entry identity, not `seq`). Empty view resets as before. Root cause of the shrunken/empty transcript after a respawn: the reset replaced the view with an empty state before the replay refilled it (server delivered every entry — repro in `event-wiring-push.test.ts`). See change: fix-reload-during-run.

`case "event"` passes `msg.coalescedFrom` to `replayPersister.record`. See change: reduce-live-stream-bandwidth.

Plugin event mirror is per-frame: `flushLiveEvents` calls `publishSessionEvents` once per drained session (outside the state updater); `case "event"` no longer publishes. Non-`event` messages drain first, so order vs reset/replay/`plugin_event` holds. `visibilitychange` to hidden flushes a pending frame. See change: reduce-client-per-event-cost (D2).
