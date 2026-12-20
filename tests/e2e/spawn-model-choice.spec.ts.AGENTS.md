# spawn-model-choice.spec.ts — index

L3 spawn model/thinking/role choice (add-spawn-model-choice F3, F4): `@fast` picks reach `spawn_session` verbatim and the session runs `faux/faux-1`.

extract-roles-from-core #C11: roles plugin disabled (`POST /api/plugins/roles/toggle` + `restartDashboard()` per flip, re-enabled + `defaultModel` restored in `finally`) → no `model-tab-role` in the folder spawn or composer picker; literal default `anthropic/claude-haiku-4-5` spawns as is; `@planning` default → `spawn_result.choiceWarning` contains `No alias provider answered "@planning".`, session model ≠ `faux/faux-1`.
