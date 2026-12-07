# subagent-windowed-replay-carry.spec.ts

L3 #F4. Fake bridge sends head-sized filler (HEAD_CAP 200 +20), then subagent_created/started/entry (pluginId "subagents") so they land in the GAP not the head, then maxReplayEvents+300 filler. Cold open asserts dock row type+task, no `unknown`, history_window + plugin_event_carry frames, detail view lists entries 0..5. Skips if window off. See change: move-subagents-to-plugin. Row located by `background-dock-row`; seeds display prefs (no first-launch modal). See change: dock-background-roster-rows.
