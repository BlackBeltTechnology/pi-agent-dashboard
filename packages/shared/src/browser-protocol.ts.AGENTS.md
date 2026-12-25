

New server→browser frames `PackageQueueStateMessage` (`package_queue_state {running, queued[]}`, every queue change), `PackageQueueDrainedMessage` (`package_queue_drained {reloaded, deferred, failed}`), `PackageReloadSettledMessage` (`package_reload_settled {sessionId, outcome}`); job type `PackageQueueJob`. `PackageOperationCompleteMessage` drops `sessionsReloaded`, gains `cancelled?` + `code?`. `pi_core_update_complete` unchanged. See change: rework-addons-browse-tab (4.1).
`RunJobAction`, `FailedJob`, `RunSummary`, `ReloadOffer`; `PackageQueueStateMessage` + `run`/`reloadOffer`; `PackageQueueDrainedMessage` + `respawned`. See change: addons-queue-strip-and-result-banners.

P7: role WS verbs deleted (`RoleSet`/`RolePresetLoad`/`RolePresetSave`/`RolePresetDelete`/`RoleRemove`/`RequestRoles` `BrowserMessage` + union members); no `roles_list` row (plugin frame). See change: extract-roles-from-core (P7, D6).

`VisibleTranscriptsBrowserMessage` (`visible_transcripts`, `sessionIds: string[]`; full on-screen set, opts the connection in to reduced live delivery, no reply). `EventMessage.coalescedFrom?`: lowest `seq` omitted on purpose before this frame; a `seq` jump without it is loss. See change: reduce-live-stream-bandwidth.

`WorktreeInitConfirmMessage` / `WorktreeInitConfirmResultMessage` / `WorktreeInitConfirmCode`: setup-script approval, answered on the asking socket. See change: worktree-init-confirm-over-ws.
