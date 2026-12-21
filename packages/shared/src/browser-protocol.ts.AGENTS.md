

New server→browser frames `PackageQueueStateMessage` (`package_queue_state {running, queued[]}`, every queue change), `PackageQueueDrainedMessage` (`package_queue_drained {reloaded, deferred, failed}`), `PackageReloadSettledMessage` (`package_reload_settled {sessionId, outcome}`); job type `PackageQueueJob`. `PackageOperationCompleteMessage` drops `sessionsReloaded`, gains `cancelled?` + `code?`. `pi_core_update_complete` unchanged. See change: rework-addons-browse-tab (4.1).
`RunJobAction`, `FailedJob`, `RunSummary`, `ReloadOffer`; `PackageQueueStateMessage` + `run`/`reloadOffer`; `PackageQueueDrainedMessage` + `respawned`. See change: addons-queue-strip-and-result-banners.

P7: role WS verbs deleted (`RoleSet`/`RolePresetLoad`/`RolePresetSave`/`RolePresetDelete`/`RoleRemove`/`RequestRoles` `BrowserMessage` + union members); no `roles_list` row (plugin frame). See change: extract-roles-from-core (P7, D6).
