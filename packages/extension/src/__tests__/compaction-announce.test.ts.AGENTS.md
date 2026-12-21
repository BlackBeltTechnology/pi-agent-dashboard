# __tests__/compaction-announce.test.ts — index

#E43–#E49: real forwarders + shutdown + `UsageDrain` + replay; synthesized `session_compact` before `turn_start` / `agent_settled` (and follow-up send) / `session_unregister`; announced-id dedupe (real event, peek+drain, reconnect replay, `/tree`); bridge.ts wiring pins. See change: context-manager-blackhole-fork.
