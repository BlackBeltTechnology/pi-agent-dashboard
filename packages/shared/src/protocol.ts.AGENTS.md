# protocol.ts — index

Extension↔Server WebSocket protocol. `ExtensionToServerMessage` + `ServerToExtensionMessage` unions. → see `protocol.ts.AGENTS.md` `EventForwardMessage.replay?: true`; `SessionRegisterMessage.leafEntryId?` + `liveTailOpen?`. See change: fix-large-session-resume-replay.

`certValidation?: "enforced"` on `SessionRegisterMessage` + `VaultSyncRequestMessage`; `VaultSnapshotMessage.trustDetail?`. See change: prove-vault-bridge-tls.

`PreferencesUpdateExtensionMessage`: `autoNameSessions?` and `claudeSubscriptionCompat?` both optional; senders send the full snapshot, bridge applies each only when boolean. See change: retire-anthropic-messages-bridge.

`FlowsListMessage` + `RequestFlowsRefreshMessage` removed; `BrowserFlowsListMessage` removed from `browser-protocol.ts`. See change: flows-dock-chip-and-panel-actions.

`SessionRegisterMessage.pidNamespace?: PidNamespace` — pi process's pid-namespace report; server sanitises before use. See change: scope-pids-to-namespace.

See change: add-spawn-model-choice. `SpawnNewSessionMessage` gains `model?` / `thinkingLevel?` (bridge inheritance).

`QueueUpdateToServerMessage.steering: (SteerEntryView|string)[]` (BREAKING wire; legacy strings one release). `RemoveSteeringEntryToExtensionMessage`, `ClearSteeringEntriesToExtensionMessage` in `ServerToExtensionMessage`. See change: bridge-owned-cancellable-steer.

- `ArchitectPromptResponseExtensionMessage` removed. See change: externalize-flows-and-subagents (D8).

- `SessionRegisterMessage.capabilities?: SessionCapabilities` (`{btw?:1}`); `BtwCommandFields`, `BtwCommandToExtensionMessage` (ServerToExtension), `BtwStateMessage` / `BtwDeltaMessage` (ExtensionToServer; reused server→browser). See change: add-btw-side-thread.

`CanvasServerDeclareMessage` (`canvas_server_declare`, bridge → server, in `ExtensionToServerMessage`) and `CanvasServerDeclareResultMessage` (`canvas_server_declare_result {requestId, ok}`, server → bridge, in `ServerToExtensionMessage`): serve-tool announcement of a loopback server for the confirm chip. See change: enable-remote-preview-origins-by-default.

`BridgeDiagnosticEvent` gains `"frame_oversize"`: bridge shortened/withheld an over-cap frame; `detail` = `type=… eventType=… count=… bytes=… stage=… sent=… cap=…`. Server logs via generic `[bridge-transport]` line. See change: bound-bridge-event-payloads.

P7: `RoleSet`/`RolePresetLoad`/`RolePresetSave`/`RolePresetDelete`/`RoleRemove` `ExtensionMessage` + `RequestRolesMessage` deleted (server→bridge role verbs gone). See change: extract-roles-from-core (P7, D6).

**`session_heartbeat` reload liveness (fix-reload-during-run):** optional `settling`, `backgroundWork: BackgroundWorkEntry[]` (`{kind,count,label?}`), `sampledAt` (bridge clock). Probe channels `BACKGROUND_WORK_PROBE` = `dashboard:background-work` (responders push into `{entries}`), `BACKGROUND_WORK_CHANGED` = `dashboard:background-work-changed`. Watchdog ignores them. See change: fix-reload-during-run.
