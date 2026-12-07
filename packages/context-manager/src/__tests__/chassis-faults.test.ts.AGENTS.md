# chassis-faults.test.ts — index

Fault isolation (X1): throwing `tool_result`/`tool_call`/`turn_start` consumers (sync and async) skipped, fail-open (nothing blocked, results = healthy consumers'), one `[context-manager]` warning per faulty consumer per session, a later consumer still blocks, fresh session warns again. Task 5.2. See change: context-manager-kernel.
