# CollapsedToolGroup.tsx — index

Renders collapsed group of repeated tool calls. Exports `CollapsedToolGroup`. Expanded view iterates `group.rendered` — `toolResult`→`ToolCallStep`; `thinking`/non-empty `assistant`→inline text (`data-testid=collapsed-group-narration`); empty/separator skipped. Count badge = `group.messages` (toolResult-only). See change: collapse-tool-calls-across-narration. → see `CollapsedToolGroup.tsx.AGENTS.md`

`useSlotRegistryOrNull` + `useSlotClaimsVersion`; registry feeds `getSummary` and `toolCallPrefKey` claim category. See change: externalize-flows-and-subagents.
- Visibility via `isToolCallKindVisible`. See change: externalize-flows-and-subagents (phase 7).
- Resolves prefs with `toolContext.sessionId`, so View overrides reach nested ×N groups. Never opened by Keep last / Open last. See change: keep-last-tool-call-open.
