# browser-protocol.ts — index

Server↔Browser WebSocket message contracts. Exports `ServerToBrowserMessage` + `BrowserToServerMessage` unions, `Workspace`, `SpawnFailureCode`, follow-up-queue bridge-buffer messages, re-exports batch `ask_user` types from `protocol.ts`. `RoleRemoveBrowserMessage` (`role_remove`) added to `BrowserToServerMessage` — server gateway forwards it to the session bridge (change: add-custom-roles-ui). `SpawnSessionBrowserMessage.initialPrompt` = optional first prompt dispatched on session_register (no-hook Initialize pre-injects `/skill:project-init`). See change: project-init-skill-and-profiles. `SubagentResyncRequestBrowserMessage` removed. See change: move-subagents-to-plugin. `WorktreeInitSubscribe`/`Unsubscribe` messages carry optional `cwd` (stable per-checkout key) alongside optional `requestId`; new `ActiveWorktreeInit` type ({cwd,phase,startedAt,lastLine?,code?}) for `GET /active-inits`. `SetSessionTagsBrowserMessage` (`set_session_tags` `{sessionId,tags}`) added to `BrowserToServerMessage`. `RemoveTagGloballyBrowserMessage` (`remove_tag_globally` `{tag}`) added to `BrowserToServerMessage` — server fans the strip out to every carrying session (see change: sidebar-tag-collapse-and-delete). `PackageOperationCompleteMessage.action` union widened with `"reset"` (reset-to-npm composite op reuses `moveId` + `partialSuccess`). See changes: friendlier-worktree-init, add-session-tags, reset-override-to-npm. `PluginActionErrorMessage` (`plugin_action_error` `{pluginId,action?,error}`) added to `ServerToBrowserMessage` — gateway sends it to the sender when a `plugin_action` targets a pluginId with no registered handler. See change: fix-plugin-action-fanout-and-handlers. `MoveFolderToWorkspaceMessage` (`move_folder_to_workspace` `{path, toWorkspaceId: string | null, index?}`) added to `BrowserToServerMessage` — ONE nullable-target message for both directions; `toWorkspaceId: null` ejects the folder from all workspaces and pins it, `index` is the clamped insert position (omitted = append, ignored when the target is null). See change: drag-folders-across-workspaces. `BrowserNotifyMessage` (`notify`) added to `ServerToBrowserMessage`; re-exports `NotifyLevel`. See change: split-notify-from-prompt-request.

`SetFolderCollapsedMessage` (`set_folder_collapsed` `{path, collapsed}`) added to `BrowserToServerMessage` — explicit target state, never a toggle; field is `path`, matching the folder-addressed siblings. `CollapsedFoldersUpdatedMessage` (`collapsed_folders_updated` `{collapsedFolders: string[]}`) added to `ServerToBrowserMessage` — sent UNCONDITIONALLY in the connect burst (LEADS it, before `pinned_dirs_updated`/`workspaces_updated`, which each materialize folder groups) and on every real mutation. See change: persist-folder-collapse-server-side.

`SessionOrphanedMessage` (`session_orphaned` + `sessionId` + surviving `pid`) is emitted ALONGSIDE `session_removed`, never instead of it, when a session's process outlives SIGTERM → SIGKILL. The record is still released (retaining it wedges the session in the UI and stalls the E2E reap, which awaits `session_removed` per session), but a removal indistinguishable from a successful kill is what hid #452 for weeks. See change: fix-tmux-session-shutdown-leak.

Adds `SessionHistoryWindowMessage` (`history_window`) + `HistoryBackfillResultMessage` (`history_backfill_result`) to the server→browser union and `HistoryBackfillRequestMessage` (`history_backfill`) to the browser→server union. `history_window { headMaxSeq, tailMinSeq, gapCount, oldestGapSeq }` — sent once per subscriber before the first `event_replay`, FULL-STREAM paths only; `gapCount` is the gap events the store HOLDS, never the seq distance. `history_backfill { fromSeq, toSeq }` both inclusive. `history_backfill_result { events, servedFrom, servedTo, remainingGapCount, error? }` with `error` ∈ `not_subscribed | in_flight | out_of_range | stale_generation`; EXACTLY one result per request on every path, refusals included. All additive — an older client never sends `history_backfill` and ignores `history_window`. See change: lazy-load-session-history (D5, D6).

Access-grant prompt protocol. Adds `AccessPlaneId` = `"filesystem" | "cwd" | "network" | "cors" | "preview-egress"` (deferred plane, per-project preview egress origins; See change: improve-canvas-html-and-url-ux) — CLOSED union, so a typo'd plane is a type error not a silently-unmatched string; `cwd` = unknown-working-directory plane. Server→browser gains `GrantChannelMessage` (`grant_channel` `{capability}`), `GrantRequestMessage` (`grant_request` `{promptId, plane, subject, expiresAt, copy}`), `GrantDismissMessage` (`grant_dismiss` `{promptId, plane, subject, reason: "settled" | "expired"}`). Browser→server gains `GrantResponseBrowserMessage` (`grant_response` `{promptId, plane, subject, verdict}`). `grant_channel` carries NO plane/subject BY DESIGN — it is the per-connection socket-bound nonce, not a subject prompt. `GrantPromptCopy` = `HeldGrantPromptCopy | DeferredGrantPromptCopy`, discriminated on `mode` (held = request suspended; deferred = verdict applies to a later retry). `GrantVerdict` = `allow-once | allow-always | deny`; `DeferredGrantVerdict` DELIBERATELY omits `allow-once` — unrepresentable at the type level, not hidden by the UI (spec: `access-grant-dialog`). All additive: an older client ignores every new frame. Tests: `__tests__/access-grant-protocol.test.ts` (union membership per frame + the deferred-`allow-once` negative, `@ts-expect-error`). See change: add-access-grant-dialog (tasks 2.1, 2.2).

`GrantRequestMessage` gains optional `ttlMs` (ms remaining when sent; clients re-base `expiresAt` on their own clock, skew-safe; additive, back-compatible). See change: add-access-grant-dialog (review 9.5).

## session-list-group-by

- Browser→server: `SetFolderGroupByMessage` (`set_folder_group_by {path, mode: GroupByMode|null}`, null = use default), `SetDefaultGroupByMessage` (`set_default_group_by {mode}`), `SetLaneCollapsedMessage` (`set_lane_collapsed {path, lane, collapsed}`). Explicit target state, never toggles.
- Server→browser: `GroupByPrefsUpdatedMessage` (`group_by_prefs_updated {defaultGroupBy, folderGroupBy, collapsedLanes}`) — aggregate snapshot, connect burst + every real mutation.
- Types imported from `session-group-by.ts`. bus-client `generated/verbs.ts` regenerated; mcp `tools.denylist.ts` marks the three verbs UI-only. See change: session-list-group-by.
Card sections: `SetCardSectionVisibilityMessage` (`set_card_section_visibility {path?, section, visible: boolean|null}` — path absent = global, null = inherit), `ResetFolderCardSectionsMessage` (`reset_folder_card_sections {path}`), `CardSectionsUpdatedMessage` (`card_sections_updated {cardSections}` full snapshot). See change: configurable-session-card-sections.
Server→browser: `PairPendingChangedMessage` (`pair_pending_changed`, NO fields) — content-free pending-pairing hint; operator browsers refetch `GET /api/pair/pending`. See change: add-pairing-approval-dialog.

`BrowserNotifyMessage` gains optional `ts` (emit time, epoch ms). See change: collapse-and-order-notify-rows.

## electron-runtime-overlay-updates

`RuntimeUpdateMessage` = `runtime_update_progress` (version, phase fetch/install/verify/materialize/done/error, message) \| `runtime_update_staged` \| `runtime_update_failed`. See change: electron-runtime-overlay-updates.

Fork-named `legacyPiInstalls?` bootstrap field removed (no producer/consumer). See change: drop-mariozechner-pi-fork.

- Adds `YoloSurfaceId = AccessPlaneId | "agent-path"` (AccessPlaneId stays closed). See change: yolo-covers-agent-path-gate.

## add-focus-mode-and-card-block-toggles

- Browser→server: `set_focus_mode {enabled}`, `set_focus_profile {profile: FocusProfile | null}` (null resets to built-in), `set_folder_expanded {path, expanded}`. Explicit target state, never toggles.
- Server→browser: `collapsed_folders_updated` carries optional `expandedFolders: string[]` beside `collapsedFolders` — additive, so an older client ignores the accordion half.
- See change: add-focus-mode-and-card-block-toggles.

See change: add-browser-editor-pane-tab — `EditorTabOpenMessage {type:"editor_tab_open", sessionId, path}` in `ServerToBrowserMessage`; `BrowserRelayInputMessage` is a union on `kind` (mouse/key/scroll/bringToFront/resize; `resize` requires numeric `width`/`height`); `BrowserRelayTabStatus.agentEmulation?`.

## cleanup-post-r3-spec-drift

Deleted dead bootstrap state-snapshot, `bootstrap_status_update` and `bootstrap_ticket_complete` message types and their `ServerToBrowserMessage` union members. No producer/consumer; wire unchanged. Guarded by `removed-symbols-stay-gone.test.ts`. See change: cleanup-post-r3-spec-drift.

`QuestionsUpdateMessage` (`questions_update`, rows only, from `question-types.ts`) added to `ServerToBrowserMessage`. See change: add-pending-question-stack.

Server→browser: `ServicesChangedMessage` (`services_changed`, type only) — content-free managed-services hint; browsers refetch `GET /api/services`. See change: add-services-settings-ui.
`piTrust?` on `pin_directory`/`add_folder_to_workspace`/`grant_response`; server→browser `pi_trust_mirror_error`. See change: mirror-dashboard-trust-to-pi.

Server→browser `ArchiveSessionErrorMessage` (`archive_session_error {sessionId, error}`): reply to the requester when `archive_session` is rejected. See change: fix-orphaned-ended-session-archive.

- `terminal_limit_reached {scope,limit,cwd,inline}` + `folder_refused {path,reason}` server→browser, requesting socket only. See change: harden-server-capability-bounds.

- Provisioning frames (change: add-access-provisioning): server→browser `ProvisionRequestMessage {requestId, projectRoot, lines[{lineId,path,why,classification,projectRoot?}], remote[], expiresAt, ttlMs?}` + `ProvisionDismissMessage {requestId, reason settled|expired|dismissed}`; browser→server `ProvisionResponseMessage {requestId, lines[{lineId, verdict approve|reject, piTrust?}]}` (omitted line = reject). Unioned; `provision_response` operate tier, capability-gated server-side (D3).
Server→browser: `TerminalErrorMessage` (`terminal_error {code: cwd_not_admitted|cwd_admission_unavailable|session_not_found, cwd, inline, message}`) — cwd/session refusal for `create_terminal`/`open_inline_terminal`, requesting socket only, no PTY spawned. See change: harden-git-terminal-plugin-boundaries.

`HistoryBackfillResultMessage.openToolCallIds?: string[]` — served top-level starts still open at serve time (no stored end / non-synthetic `agent_start` / `agent_end` / assistant `message_start` after start). Optional, additive; absent = none; absent on refusals + `movedTo` sessions. See change: fix-backfill-elides-live-tools (D1).

See change: add-spawn-model-choice. `SpawnResultBrowserMessage.choiceWarning?` — set on success when a model / role / thinking choice was dropped.

`RemoveSteeringEntryFromBrowserMessage{sessionId,id}`, `ClearSteeringEntriesFromBrowserMessage{sessionId}` in `BrowserToServerMessage`. `QueueUpdateToBrowserMessage.steering: (SteerEntryView|string)[]`. See change: bridge-owned-cancellable-steer.

`GrantRequestMessage.action?:"read"|"write"` (write = text-doc write denial; display only, grant mode is server-held). See change: fix-file-link-editor-routing.

`PluginEventCarryMessage{type:"plugin_event_carry",sessionId,pluginId,events:{seq,event}[]}` in `ServerToBrowserMessage`. Gap events one plugin carries across a windowed replay; sent after `history_window`, before first `event_replay`. Class `transcript` (default). Client applies only via that plugin's slice + finalizer. See change: move-subagents-to-plugin.
- `SessionsSnapshotMessage.pluginActionHandlers?`; `PluginActionHandlersMessage` (`plugin_action_handlers`, `pluginIds`) in `ServerToBrowserMessage`. See change: externalize-flows-and-subagents (phase 7).

- `ArchitectPromptResponseBrowserMessage` removed from `BrowserToServerMessage`. See change: externalize-flows-and-subagents (D8).

- `BtwCommandBrowserMessage` (BrowserToServer `btw_command`), `BtwStateBrowserMessage` / `BtwDeltaBrowserMessage` (ServerToBrowser, aliases of protocol.ts shapes). See change: add-btw-side-thread.

Directory-index row (moved here from `AGENTS.md`): Server↔Browser WebSocket message contracts: `ServerToBrowserMessage`/`BrowserToServerMessage` unions + payload types.

- Pipeline-trust frames (change: dashboard-grant-pipeline-trust): browser→server `PipelineTrustOpenMessage {cwd, clientRequestId}`, `PipelineTrustResponseMessage {id, decision approve|deny, phrase}`; server→browser `PipelineTrustRequestMessage` (= `PipelineTrustRequestPayload {id, projectRoot, mainRoot, commandsHash, lines[], createdAt, expiresAt, nativeOnly}`), `PipelineTrustStateMessage {id, state: PipelineTrustTerminalState}`, `PipelineTrustReplyMessage {clientRequestId?, id?, ok, code?: PipelineTrustCode}`. Types `PipelineTrustState`, `PipelineTrustTerminalState`, `PipelineTrustCode`. Server-derived fields only.
