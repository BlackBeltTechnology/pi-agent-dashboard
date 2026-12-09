# chassis-hooks.test.ts — index

Static hook allowlist (E52): recorded kernel `pi.on` events equal `CHASSIS_HOOKS` (one each); the set is the six kernel hooks plus the nine B4 compaction/context hooks (`turn_end`, `agent_before_settle`, `context`, `session_before_compact`, `agent_start`, `agent_end`, `agent_settled`, `session_compact`, `session_compact_failed`); no `skipIf`. Task 5.5b. See change: context-manager-kernel. Task 2.9: settlement-hook exclusion dropped. See change: context-manager-blackhole-fork.
