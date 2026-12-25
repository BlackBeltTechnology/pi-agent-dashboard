# Tasks

Order inside each group: do the test tasks first and see them fail, then the build tasks.

## 1. Jump path

- [x] 1.1 Implement `jumpToPrompt` in `ChatView.tsx`, move `scrollToTurn` onto it, reset `ascendingRef` in `scrollToTool` (D3); existing ChatView tests stay green
- [x] 1.2 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: session with 12 prompts and a change summary above prompt 3, prompt 3 not mounted; trigger: jump to prompt 3; observable: top of the prompt 3 bubble is 0 to 24px below the scroller top. Copy the setup from `tests/e2e/scroll-to-top.spec.ts` (test-plan #F6)
- [x] 1.3 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: reply streaming, 3 short last prompts; trigger: press previous twice, let the reply grow by 500px; observable: third prompt from the end is current; `scrollTop` unchanged within 2px; scroll-to-bottom button visible. Copy the setup from `tests/e2e/scroll-to-top.spec.ts` (test-plan #F7)
- [x] 1.4 Test in `packages/client/src/components/chat/__tests__/ChatView.prompt-jump.test.tsx`: input: scroll-to-top still running (`ascendingRef` set); trigger: `scrollToTurn(5)` then a size change; observable: no later scroll to offset 0; final target is turn 5. Copy the setup from `packages/client/src/components/__tests__/ChatView.scroll-race.test.tsx` (test-plan #F8)
- [x] 1.5 Test in `packages/client/src/components/chat/__tests__/ChatView.prompt-jump.test.tsx`: input: jump in progress at frame 3; trigger: session switch; wheel; scroll key; pointer-down on the scroller (one case each); observable: no scroll write after the event. Copy the setup from `packages/client/src/components/__tests__/ChatView.scroll-race.test.tsx` (test-plan #F9)
- [x] 1.6 Test in `packages/client/src/components/chat/__tests__/ChatView.prompt-jump.test.tsx`: input: target row never reports a stable size; trigger: jump to it; observable: loop ends after 20 frames; no further writes. Copy the setup from `packages/client/src/components/__tests__/ChatView.scroll-race.test.tsx` (test-plan #X2)

## 2. Rail data

- [x] 2.1 Implement `packages/client/src/lib/chat/prompt-rail.ts`: items by position with a stable result, preview text, mark grouping, pointer to prompt, current prompt rules (D1, D2, D4)
- [x] 2.2 Test in `packages/client/src/lib/chat/__tests__/prompt-rail.test.ts`: input: rows: 12 user rows mixed with replies, reasoning and tool rows; trigger: derive entries; observable: 12 prompt entries in row order; no entry for other rows. Copy the setup from `packages/client/src/lib/chat/__tests__/history-gap-trigger.test.ts` (test-plan #E1)
- [x] 2.3 Test in `packages/client/src/lib/chat/__tests__/prompt-rail.test.ts`: input: user row with no `turnIndex`, plus a second user row in the same turn; trigger: derive entries; observable: 2 entries. Copy the setup from `packages/client/src/lib/chat/__tests__/history-gap-trigger.test.ts` (test-plan #E2)
- [x] 2.4 Test in `packages/client/src/lib/chat/__tests__/prompt-rail.test.ts`: input: 2 user rows with the same id `msg-0` and different timestamps; trigger: derive entries; observable: 2 entries with different keys. Copy the setup from `packages/client/src/lib/chat/__tests__/history-gap-trigger.test.ts` (test-plan #E3)
- [x] 2.5 Test in `packages/client/src/lib/chat/__tests__/prompt-rail.test.ts`: input: track 395px high, 5px minimum spacing; 80 entries, then 81; trigger: group marks; observable: 80 marks for 80 entries; 80 marks for 81 entries, each entry mapped to one mark. Copy the setup from `packages/client/src/lib/chat/__tests__/history-gap-trigger.test.ts` (test-plan #E4)
- [x] 2.6 Test in `packages/client/src/lib/chat/__tests__/prompt-rail.test.ts`: input: 12 entries, track 0 to 110px; trigger: pointer at -5, 0, 54, 110 and 200px; observable: entry index 0, 0, 5, 11, 11. Copy the setup from `packages/client/src/lib/chat/__tests__/history-gap-trigger.test.ts` (test-plan #E5)
- [x] 2.7 Test in `packages/client/src/lib/chat/__tests__/prompt-rail.test.ts`: input: skill prompt with args; image-only prompt; prompt with no reply; turn followed by a `compact-*` row; trigger: build preview; observable: skill name and args without the body; image label; no reply line; the real reply, not `Session compacted`. Copy the setup from `packages/client/src/lib/chat/__tests__/history-gap-trigger.test.ts` (test-plan #E6)
- [x] 2.8 Test in `packages/client/src/lib/chat/__tests__/prompt-rail.test.ts`: input: prompt A, reply, gap row, reply X, prompt B; gap once loadable and once `twoSidedTerminus`; trigger: build preview of A; observable: never contains X; a gap entry exists only in the loadable case. Copy the setup from `packages/client/src/lib/chat/__tests__/history-gap-trigger.test.ts` (test-plan #E7)
- [x] 2.9 Test in `packages/client/src/lib/chat/__tests__/prompt-rail.test.ts`: input: 3 prompts; positions: inside a long reply of prompt 2, before the first prompt, at the end, between a gap and the next prompt, at the end with a gap after the last prompt; trigger: resolve current prompt; observable: prompt 2; none; prompt 3; none; none. Copy the setup from `packages/client/src/lib/chat/__tests__/history-gap-trigger.test.ts` (test-plan #E8)
- [x] 2.10 Test in `packages/client/src/lib/chat/__tests__/prompt-rail.test.ts`: input: prompt 2 chosen, jump ended 40px from the viewport top; trigger: prompt 2 at 42px, then 43px, with the end of the chat in view; observable: current is prompt 2, then the last prompt. Copy the setup from `packages/client/src/lib/chat/__tests__/history-gap-trigger.test.ts` (test-plan #E9)

## 3. PromptRail component

- [x] 3.1 Build `packages/client/src/components/chat/PromptRail.tsx` from the accepted mock with theme tokens only: marks, preview, previous / next, break, listbox semantics, `refresh()` handle (D4, D7, D8)
- [x] 3.2 Add i18n strings in the source catalog and the maintained locales
- [x] 3.3 Test in `packages/client/src/components/chat/__tests__/PromptRail.test.tsx`: input: 12 prompts, current is prompt 4; trigger: focus by keyboard, Down, End, Home, Enter; observable: preview opens on focus; active option 4, 5, 12, 1; jump called once with prompt 1. Copy the setup from `packages/client/src/components/__tests__/ChatView.scroll-race.test.tsx` (test-plan #F1)
- [x] 3.4 Test in `packages/client/src/components/chat/__tests__/PromptRail.test.tsx`: input: 12 prompts; trigger: click event dispatched on the 3rd `role=option` with clientY 0; observable: jump called with prompt 3. Copy the setup from `packages/client/src/components/__tests__/ChatView.scroll-race.test.tsx` (test-plan #F2)
- [x] 3.5 Test in `packages/client/src/components/chat/__tests__/PromptRail.test.tsx`: input: 12 prompts and one gap; trigger: query roles; observable: one tab stop for the listbox with 13 options, each with an accessible name and no text content; at most one `aria-selected`. Copy the setup from `packages/client/src/components/__tests__/ChatView.scroll-race.test.tsx` (test-plan #F3)
- [x] 3.6 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: session with 12 prompts, pointer on the marks; trigger: move onto the preview, wait 500ms, then leave both; observable: preview still open after 500ms; closed after leaving. Copy the setup from `tests/e2e/scroll-to-top.spec.ts` (test-plan #F4)
- [x] 3.7 Test in `packages/client/src/components/chat/__tests__/PromptRail.test.tsx`: input: open hover preview, focus in an empty composer; then the same with a dialog open; trigger: Escape; observable: preview closes; with a dialog, the dialog closes first and the next Escape closes the preview. Copy the setup from `packages/client/src/components/__tests__/ChatView.scroll-race.test.tsx` (test-plan #F5)
- [x] 3.8 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: `prefers-reduced-motion: reduce`; trigger: hover a mark; observable: computed `transition-duration` of the marks is 0s. Copy the setup from `tests/e2e/scroll-to-top.spec.ts` (test-plan #F17)
- [x] 3.9 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: Base dark and Base light; trigger: read computed colours and boxes; observable: marks at least 3:1 against the chat background; previous / next at least 24x24px; current mark longer than its neighbours. Copy the setup from `tests/e2e/scroll-to-top.spec.ts` (test-plan #F18)
- [x] 3.10 Test in `packages/client/src/components/chat/__tests__/PromptRail.test.tsx`: input: 120 prompts, position unchanged; trigger: 200 streamed chunks cause 0 renders of the marks; observable: 200 chunks. Copy the setup from `packages/client/src/components/__tests__/ChatView.scroll-race.test.tsx` (test-plan #P2)

## 4. ChatView integration

- [x] 4.1 Add the `promptRail` prop, visibility rules, gutter, wheel forwarding and post-commit refresh; set the prop in `App.tsx` (D5, D6)
- [x] 4.2 Place the break from the gap row and route it to the gap row (D7)
- [x] 4.3 Test in `packages/client/src/components/chat/__tests__/ChatView.prompt-rail.test.tsx`: input: `promptRail` set, desktop, 2 prompts, pane 480x240; then width 479; height 239; 1 prompt; mobile; prop absent; trigger: render; observable: rail and gutter only in the first case; otherwise no rail and unchanged padding. Copy the setup from `packages/client/src/components/__tests__/ChatView.scroll-race.test.tsx` (test-plan #E10)
- [x] 4.4 Test in `packages/client/src/components/chat/__tests__/ChatView.prompt-rail.test.tsx`: input: pane 490px wide; trigger: 2nd prompt arrives and the gutter appears; observable: rail stays shown over 10 observer callbacks (no toggling). Copy the setup from `packages/client/src/components/__tests__/ChatView.scroll-race.test.tsx` (test-plan #E11)
- [x] 4.5 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: end-only window, load requested, then prompt 4 chosen before the response; trigger: older messages arrive; observable: prompt 4 keeps its viewport position within 2px after 20 frames. Copy the setup from `tests/e2e/history-backfill-gap.spec.ts` (test-plan #F10)
- [x] 4.6 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: end-only window; trigger: jump to the first loaded prompt, wait 2s; observable: 0 history requests sent. Copy the setup from `tests/e2e/history-backfill-gap.spec.ts` (test-plan #F11)
- [x] 4.7 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: default window with a gap in the middle; trigger: activate the break; observable: `history-gap-load` is in the viewport; 0 history requests sent. Copy the setup from `tests/e2e/history-backfill-gap.spec.ts` (test-plan #F12)
- [x] 4.8 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: same session; trigger: load through the transcript's control until exhausted; observable: new marks appear next to the break in chat order; no break when nothing more can load. Copy the setup from `tests/e2e/history-backfill-gap.spec.ts` (test-plan #F13)
- [x] 4.9 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: 12 prompts; trigger: choose prompt 2, then scroll-to-bottom; separately, drag the scrollbar; observable: last prompt current; the choice is released. Copy the setup from `tests/e2e/scroll-to-top.spec.ts` (test-plan #F14)
- [x] 4.10 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: 12 prompts, rail shown; trigger: select all, copy; observable: clipboard contains prompt 1 text exactly once. Copy the setup from `tests/e2e/scroll-to-top.spec.ts` (test-plan #F15)
- [x] 4.11 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: pointer over the rail, chat scrolled to the middle; trigger: wheel by 300px; observable: transcript `scrollTop` changes by 300px within 2px. Copy the setup from `tests/e2e/scroll-to-top.spec.ts` (test-plan #F16)
- [x] 4.12 Test in `packages/client/src/components/chat/__tests__/ChatView.prompt-jump.test.tsx`: input: 40 rows, scripted scroll from end to start; trigger: scroll with the rail off, then on; observable: transcript renders with the rail on <= renders with the rail off, while the rail follows the scroll (test-plan #P1)
- [x] 4.13 Test in `tests/e2e/chat-prompt-rail.spec.ts`: input: history load answers with an error; trigger: activate the break after the failure; observable: `history-gap-retry` is in the viewport and still works. Copy the setup from `tests/e2e/history-backfill-gap.spec.ts` (test-plan #X1)

## 5. Verification

- [x] 5.1 Re-run the existing scroll-to-top, chat virtualization, chat motion and history backfill e2e specs

## 6. User documentation

- [x] 6.1 Update `packages/docs-site/src/content/docs/chat/live-chat.mdx` with the prompt rail
- [x] 6.2 Confirm that no recorded docs screen shows the rail (all fixture sessions have one prompt), and add `chat-prompt-rail` to the `live-chat` feature specs once the spec is archived
- [x] 6.3 Add the feature bullet to `docs/user-features.md` (delegate to DocScribe), map it in `user-features-map.json`, and update the `site/index.html` feature list if it lists chat navigation (Docs: catalog)
- [x] 6.4 Run the docs-site build, `check-frames` and `check-inventory`

## 7. Finish

- [x] 7.1 Update the `AGENTS.md` rows for the new and changed files
- [x] 7.2 Run `npm run quality:changed`, the full test suite and `review-code`
- [x] 7.3 Manual check: rail in dark, light and one other palette; a person compares it with the accepted mock (test-plan: manual-only) (test-plan #F19)
