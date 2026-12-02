# flow-reattach-after-restart.spec.ts — index

L3 spec (change: fix-flow-reattach-per-run-state, test-plan F5/F6). Needs PI_E2E_SEED=1. F5: live `e2e:ask` run (step waiting on its question, no assistant message so no persisted `flow-event` entries) → `POST /api/restart` → health with a new pid → reload → panel shows `ask` node `data-status="running"` again via the bridge `flow_run_snapshot`; one panel only. F6: assistant message first (entries persist), run `e2e:slow`, panel Abort → slot empty (Abort also dismisses by runId) → restart + reload → slot and chip flow stay empty.
