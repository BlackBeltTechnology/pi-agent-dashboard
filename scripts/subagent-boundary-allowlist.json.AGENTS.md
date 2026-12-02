# subagent-boundary-allowlist.json — index

`{file, pattern, reason}` rows forgiving a hit line for `check-subagent-boundary.mjs`. Cross-plugin registries only (shipped `custom-event-groups.ts`, route-tier table). See change: move-subagents-to-plugin.

Removed stale `tool-summary.ts` row (core no longer holds the `Agent` summary). See change: externalize-flows-and-subagents.

Removed `custom-event-groups.ts` `\^subagents:` row (the subagents/diagnostics groups are declared in the subagents manifest `eventGroups`). See change: externalize-flows-and-subagents.
