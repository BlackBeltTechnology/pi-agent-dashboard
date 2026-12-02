# flows-run-finalizes-on-forwarded-completion.test.ts — index

Moved from `automation-plugin/src/__tests__/` (same assertions): event-dispatched `flows.run` finalization through the REAL automation `registerPlugin` + the real flows action contribution, plus E51 (`FLOW_RUN_CHANNELS` declares `flow_complete`). Imports automation server modules by relative path (allowlisted flows→automation test edge). See change: externalize-flows-and-subagents (D7, task 5.3).
