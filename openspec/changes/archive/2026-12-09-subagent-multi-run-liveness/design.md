# Design

## D1 Run boundary = `slotGrantedAt`

The producer sets `slotGrantedAt = Date.now()` each time a run gets its spawn slot (`agent.ts` `parkIdle`, after the grant). Every frame of that run carries it in `details`. The value strictly increases from run to run, because a run waits for its slot. It is also already kept in the deferred end copy (`DEFER_DETAIL_SCALARS`).

- A larger `slotGrantedAt` marks a new run.
- An equal `slotGrantedAt` marks the same run, for example a late progress tick.
- A smaller `slotGrantedAt` marks an earlier run.

This is a timestamp proxy for the run number. If the producer adds `run` to `details` (pi-dashboard-subagents#5), the comparison can switch to `run` without any other change.

## D2 Client

- `started`: revive a terminal row when D1 says new run. Clear `result`, `durationMs` and `resultTruncated`, and reset `startedAt`.
- `onSubagentTerminal`: ignore a real end from an earlier run when the row is live. A heal is unaffected, because heals already never regress a real terminal.
- The terminal path records `lastFrameAt` with the end's time. Without it, a snapshot taken before the end could revive the row (found by test).

## D3 Server ordering

The server's events have no `slotGrantedAt` order guarantee, but stored order is stream order. "Open" therefore means that the latest lifecycle frame (`created`/`started` vs `completed`/`failed`) is not terminal.

- **Heal:** a session end fails an agent whose next run is open, which is the same outcome as for any other open run.
- **Carry:**
  - A gap `started` after the gap's last end opens the agent, even when the agent was terminal in the head.
  - Only the latest gap end is carried.
  - A head `started` after a head end clears "terminal before tail".
- **Pin:** `resident()` is newest-first, so the first lifecycle frame per id decides.

**Review fix (CodeRabbit, PR #1296):** a start after an end reopens the agent only when its `slotGrantedAt` is later than every earlier frame's (`startsLaterRun` in `session-end-heal.ts`, reused by the carry). A late duplicate start of the finished run does not reopen it. A producer without `slotGrantedAt` keeps the old "terminal is final" behaviour.

**Review round 2:** the client never rewinds a row to an earlier slot, because after a reload the carried restart can arrive before the head's older run. The carry keeps the latest same-run progress frame after a restart. The pin reuses `findOpenSubagents`.

## D4 Reverse ghost

A registry snapshot that lists a terminal background row as `running` revives that row, but only when the snapshot is not older than the row's `lastFrameAt`. Foreground rows are never revived, because the registry lists background runs only. The revive stamps `lastFrameAt = takenAt`, so an older idle snapshot cannot end the row. It also applies the snapshot's question, and sets a display start `runStartedAt = takenAt`, because the lost run's real start is unknown. `slotGrantedAt` stays for ordering, and the next real start clears `runStartedAt`.

## Risks

- **Wall clock:** `slotGrantedAt` and `takenAt` are both pi-host `Date.now()` values from the same process, so they are comparable.
- **Unequal frames:** a producer older than `slotGrantedAt` (< 0.6.0) sends no value. Then D1 never fires and the old behaviour, terminal is final, stays.
