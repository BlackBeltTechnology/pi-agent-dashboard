# chassis-compact.test.ts — index

`session_before_compact` (E39): 1st throws, 2nd returns compaction, 3rd spy not called; two compacting consumers → only first called; `{cancel}` decides; all undefined/throwing → no result. Notification hooks (`agent_start`, `agent_end`, `agent_settled`, `session_compact`, `session_compact_failed`): every consumer called in order, results ignored, a throw does not stop the rest. Task 2.4. See change: context-manager-blackhole-fork.
