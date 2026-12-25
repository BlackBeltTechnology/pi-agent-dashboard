# 60-agent-teams-core.sh — index

L2 (add-agent-teams-core, test-plan S76/S85/S87): real faux `pi --mode rpc` lead + dashboard-spawned teammate (fixture staged as a global extension for the run); server restart mid-team re-binds, lead `--continue` resume re-activates (a fresh id does not), teammate `/new` ends the old member and releases its task; observed through `GET /api/plugins/agent-teams/teams[/:id]` + `/api/sessions`. SKIPs (exit 0) without pi or the plugin routes. Registered in `run-all.sh`.
