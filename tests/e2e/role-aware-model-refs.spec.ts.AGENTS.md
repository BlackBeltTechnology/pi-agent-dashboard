# role-aware-model-refs.spec.ts — index

L3 role-aware model refs (add-role-aware-model-refs F1–F4, X14; default-model-follows-role F8). Custom role `e2e-follow` per test, cleaned up with its blackhole binding. A live session only supplies the model catalogue; role list + writes are session-less.

extract-roles-from-core (P8):
- X14 disables the roles plugin via `POST /api/plugins/roles/toggle` + `restartDashboard()` (toggle answers `restartRequired`; re-enabled + restarted in `finally`; A30 (b) same) — the Role tab keys on the browser alias registry, no longer on `GET /api/roles` 404.
- item 7: Default model `@e2e-follow` → Settings row shows role + model; new session runs the role's model; after reassigning, the next new session follows, the running one keeps its model (`connectBus` session `model`).
- #A30 (a) `fast` unassigned via `POST /api/plugins/roles/batch {set:{fast:""}}` (restored after) / (b) roles plugin disabled: faux `[[faux:subagent-explore-alias-fast]]` (Explore child `model:"@fast"`) → Agent row (burst group opened first, then the row) shows `Role "@fast" is not assigned in ~/.pi/agent/providers.json#roles.` / `No alias provider answered "@fast".`; next `[[faux:plain-text]]` prompt completes.
