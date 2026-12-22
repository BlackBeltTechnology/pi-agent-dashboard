# ws-message-tiers.ts — index

`WS_MESSAGE_TIERS`, `wsMessageTier` (unlisted ⇒ operate), `LIVE_PREVIEW_TIER`, `TERMINAL_TIER`. WS half of the tier model. See change: add-passkey-user-auth. `provision_response: "operate"`. See change: add-access-provisioning. `pipeline_trust_open`, `pipeline_trust_response` → `operate`. See change: dashboard-grant-pipeline-trust.

`remove_steering_entry`, `clear_steering_entries` → `control`. See change: bridge-owned-cancellable-steer.

Plugin frame types (e.g. `flows_open_ack` observe, browser relay/host frames) are NOT listed: plugins declare them via `ctx.registerWsMessageScope` → `registerPluginWsTier` (plugin overlay; core entries win; unlisted → `operate`). See changes: add-flow-open-tool, decouple-browser-plugin-protocol.

- `architect_prompt_response` removed (unlisted → fail-closed `operate`). See change: externalize-flows-and-subagents (D8).

- `request_roles` / `role_set` / `role_preset_*` / `role_remove` removed (unlisted → fail-closed). See change: extract-roles-from-core (P7, D6).

`visible_transcripts: "observe"` (changes only the sender's delivery). See change: reduce-live-stream-bandwidth.
