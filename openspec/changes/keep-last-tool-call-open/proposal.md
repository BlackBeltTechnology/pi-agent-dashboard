## Why

A tool group folds the moment its last call finishes, so the result the user was watching disappears while the turn is still running. Reasoning blocks already have a "keep open" preference; tool calls have none. The View menu that would hold it is one unsorted list of long labels, and its tool-group and tool-type toggles do not reach tool groups at all, because the group components read only the global preferences.

## What Changes

- New preference `keepLastToolGroupOpen` (default `false`): the newest tool group of the running turn stays open until the next tool call group starts or the turn ends.
- New preference `openLastToolCall` (default `false`): in any open tool group, the newest finished call shows its output.
- Both are settable globally (Settings › Workspace › Chat) and per session (View menu). With both off, a session without View overrides behaves exactly as today.
- "Keep last" and the existing "Start tool groups folded" contradict each other, so both surfaces show ONE three-way choice: Auto / Keep last / Folded. Stored `toolGroupDefaultCollapsed` values keep their meaning.
- The View menu is regrouped: seven headings, short labels, an even three-column grid, a `?` with explanations on every heading, and a picker instead of the notifications dropdown.
- Fix: tool groups and nested `×N` groups honour the session's View overrides (today they read only the global preferences). A session whose stored override did nothing inside groups starts to follow it.
- Fix: the shared `?` help opens on the FIRST tap on touch screens (today focus opens it and the click of the same tap closes it), and Escape closes only the help, not the menu around it.
- Mockup: mockups/2026-12-29-tool-calls-stay-open (in this change)

Non-goals: changing the 8-member limit or the phone rule for automatic opening; opening `×N` rows automatically (three or more identical calls still merge into a folded `×N` row, also when they were the held group); a picker for notifications on the Settings page; any change to reasoning blocks.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-view`: when a tool group folds, which call shows its output, and the session scope of tool-group preferences.
- `chat-display-preferences`: two new fields, and the View menu's structure, labels, help and pickers.
- `settings-panel`: the tool-group choice and the last-output switch on the Chat page; first-tap behaviour of the `?` help.

## Impact

- `packages/shared/src/display-prefs.ts` (schema, presets), `packages/server/src/persistence/preferences-store.ts` (backfill, merge).
- `packages/client/src/components/chat/`: `ChatView.tsx`, `ToolBurstGroup.tsx`, `ToolCallStep.tsx`, `CollapsedToolGroup.tsx`, `ChatViewMenu.tsx`; `packages/client/src/lib/chat/event-reducer.ts` (run marker).
- `packages/client/src/components/settings/`: `DisplayPrefsSection.tsx`, `kit/HelpTip.tsx`, `kit/Segmented.tsx`, `search/settings-index-data.ts`; i18n catalogs (en source, hu, zh-CN).
- Tests that look up View menu rows by their old label change their lookup (unit and `tests/e2e`).
- No protocol message is added; the two fields travel in the existing display-preference messages. An older client does not act on them; its View menu counts them as changes and its Reset clears them.
- Docs: packages/docs-site/src/content/docs/chat/live-chat.mdx
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/settings-dashboard.mdx
- Docs: screens
- Docs: catalog

## Discipline Skills

- `doubt-driven-review`: the new stored preference fields, before they stand.
- `stable-tests`: new tests cover turn edges and touch input.
- `systematic-debugging`: the two existing bugs get a failing test before the fix.
- `review-code`: before commit.
