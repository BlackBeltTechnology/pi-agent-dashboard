# stop-outcome.ts — index

Honest-outcome helpers shared by engine live-stop + orphan pipeline (dependency-free). `reasonFor(StopOutcome)` → record reason text; `SPAWN_WINDOW_STOP_REASON`; `combineOutcomes(StopOutcome[])` → parent outcome (killed iff all killed, not-found iff all/none, else unconfirmed). See change: polish-automation-board.
