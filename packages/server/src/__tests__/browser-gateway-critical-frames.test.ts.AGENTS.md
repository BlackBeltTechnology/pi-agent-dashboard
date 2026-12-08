# __tests__/browser-gateway-critical-frames.test.ts — index

Bounded critical-frame delivery suite (E1–E6, X6, P1): pending-prompt replay exempt past MAX_WS_BUFFER under the 4-frame cap + 5 MB ceiling; transcript/notify still shed; split drop counters; real gateway + `DrainingFakeWs` with a control-run delta. See change: fix-pending-prompt-lost-on-replay.

Owner delivery policy keys (E35) now run against the FIXTURE plugin; the real subagents E35 moved to `packages/subagents-plugin/src/server/__tests__/core-critical-frames.test.ts`. See change: externalize-flows-and-subagents (task 5.2).
