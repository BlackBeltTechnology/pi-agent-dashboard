# custom-event-groups.ts — index

Browser-safe types + shipped defaults for custom chat row groups. Exports `CustomEventGroup`, `ClientCustomEventGroup`, `SHIPPED_CUSTOM_EVENT_GROUPS`, `RESERVED_OTHER_GROUP_ID`, `defaultCustomEventGroupPrefs`. No node imports (client bundle purity). See change: add-custom-event-group-filters.

`SHIPPED_CUSTOM_EVENT_GROUPS` = core groups only (memory, search, goals); `subagents`/`flows`/`diagnostics` removed — plugins declare them via manifest `eventGroups`. Adds `MAX_PLUGIN_EVENT_GROUP_PATTERN_LENGTH` = 256. See change: externalize-flows-and-subagents.
