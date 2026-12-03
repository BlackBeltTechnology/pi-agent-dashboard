# plugin-lane-absent.spec.ts — index

L3 absent lane (`scripts/e2e-plugin-lane.sh absent`; skips elsewhere). F6: `[[faux:plugin-absent-transcript]]` (Agent/AgentControl/flow_run/flow_write + `flow-event` entries) settles — 0 error cards/console errors/4xx-5xx, no FLOWS subcard. F7: `flow-event` entries render via the generic card, hidden when their user group (seeded in `custom-event-groups.json`) is toggled off. See change: externalize-flows-and-subagents.
