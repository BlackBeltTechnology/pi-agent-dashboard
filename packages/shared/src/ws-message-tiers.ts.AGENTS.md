# ws-message-tiers.ts — index

`WS_MESSAGE_TIERS`, `wsMessageTier` (unlisted ⇒ operate), `LIVE_PREVIEW_TIER`, `TERMINAL_TIER`. WS half of the tier model. See change: add-passkey-user-auth. `provision_response: "operate"`. See change: add-access-provisioning. `pipeline_trust_open`, `pipeline_trust_response` → `operate`. See change: dashboard-grant-pipeline-trust.

`remove_steering_entry`, `clear_steering_entries` → `control`. See change: bridge-owned-cancellable-steer.

`flows_open_ack: "observe"` (flows-plugin pin ack; read-only viewers counted). See change: add-flow-open-tool.

- `architect_prompt_response` removed (unlisted → fail-closed `operate`). See change: externalize-flows-and-subagents (D8).
