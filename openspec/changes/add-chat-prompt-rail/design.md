# Design

Paths without a directory are in `packages/client/src/components/chat/`.

## Context

- `ChatView` is virtualized (TanStack Virtual) over `displayRows`; only rows near the viewport are in the DOM (`ChatView.tsx:1549`).
- `scrollToTurn` leaves auto-follow and calls `virtualizer.scrollToIndex` (`ChatView.tsx:2171`). It has three gaps:
  - A user row can hold the previous turn's change summary above the bubble (`ChatView.tsx:2332`), so aligning the row does not align the prompt.
  - The programmatic-scroll stamp lasts 120ms (`packages/client/src/lib/chat/history-gap.ts:222`), but TanStack may keep correcting the position for longer.
  - It does not clear `ascendingRef`, so a running scroll-to-top can override the jump (`ChatView.tsx:1602`).
- `turnIndex` is written only when a turn's usage arrives, and only on the latest user message (`packages/client/src/lib/chat/event-reducer.ts:2890`).
- Message ids can repeat after older history is loaded: ids are `msg-<position>` and each loaded slice starts from an empty state (`packages/client/src/lib/chat/event-reducer.ts:2202`, `packages/client/src/hooks/useMessageHandler.ts:1284`).
- `displayRows` gets a new identity on every streamed chunk (`ChatView.tsx:1212`). The streaming reply itself is rendered outside `displayRows`.
- By default a long session loads its start and its end, with the gap in the middle (`packages/shared/src/memory-limits.ts:114`). End-only loading is opt-in.
- The load path holds the reading position only when the gap divider is mounted (`ChatView.tsx:673`).
- The desktop transcript has 16px padding, so there is no free gutter (`ChatView.tsx:2271`).
- `ChatView` is also embedded by plugins (`packages/client/src/lib/plugins/chat-view-primitive.tsx`).

## Goals / Non-Goals

**Goals:** reach any loaded prompt in one action; no extra transcript renders while scrolling; auto-follow, selection and history loading keep their current rules.

**Non-Goals:** see the proposal.

## Decisions

### D1. Rail entries come from `displayRows`, by position
A pure `derivePromptRailItems(displayRows)` returns, in order, one entry per visible user row and one for the history gap if it can still load. An entry has a kind, a key, a row index and a short label. `key` is id plus timestamp, because ids can repeat.

Labels are cached by key, so message text is read once per prompt. When keys and indexes are unchanged the previous array is returned. `PromptRail` gets only this array and stable callbacks; `displayRows` reaches it through a ref when a preview opens. A streamed chunk therefore does not re-render the rail.

A turn runs from its prompt to the next prompt or gap row. A gap row that can no longer load has no entry but still ends the turn (`historyGapTerminus`, `packages/client/src/lib/chat/history-gap.ts:129`). Replies after a gap and before the next prompt belong to no loaded prompt.

A prompt gets its mark when it becomes a transcript row. A just-sent prompt or held steer still waiting for the agent is shown outside `displayRows` and has no mark yet.

*Rejected: `turnIndex`.* It misses running and steered prompts. Codex has an open bug of this kind (openai/codex#61077).

### D2. Preview text
- Skill prompt: skill name and arguments, never the expanded body. Image-only prompt: a translated label. At most 2 lines.
- Reply: the last finished assistant row in the turn, at most 3 lines. Compaction rows are skipped. Streaming text is not shown.
- Gap entry: says that messages are not loaded here and that clicking goes to the load control.
- Text is capped in length before Markdown is stripped.

### D3. One jump path that lands on the prompt
`jumpToPrompt(key)` replaces the body of `scrollToTurn` and serves the rail.

1. It cancels every other relocation: a running glide, the history anchor loop (`ChatView.tsx:1655`), an earlier jump, and the descent and ascent latches. The jump and the anchor loop share one `relocationRef`, so only one runs at a time.
2. On each animation frame it looks up the row index by key, takes that row's `start` from `virtualizer.measurementsCache`, adds the bubble's offset inside the row once mounted, limits the result to the scrollable range, and passes it to `virtualizer.scrollToOffset`. That call also replaces any pending `scrollToIndex` target inside TanStack. The programmatic stamp is renewed each frame.
3. It ends when the row is mounted and the target has been stable for 3 frames, or after 20 frames. It is cancelled by wheel, touch, pointer-down on the scroller, a scroll key, another relocation, a session change or unmount. User input clears the stamp at once. Any other end renews it one last time, so the scroll event of the final write, which arrives later, is still covered.
4. A history splice does not cancel a jump, because the row is found by key. If a splice lands while the jumped-to prompt still holds its place (D4 rule 1), `jumpToPrompt` runs again for it and the anchor loop is skipped. Without this, an anchor captured before the jump would pull the view back.

While a prompt holds its place, scroll events do not count as the user reaching the top or the bottom. They can come from re-measuring rows, and must not load history or re-arm follow.

A jump always releases auto-follow, except a jump to the last prompt that ends within 50px of the bottom. Otherwise stepping back through short recent turns during streaming would be pulled down again. `chat-scroll-lock` resumes follow when the *user* scrolls to the bottom, so this fits. While follow is released, the scroll-to-bottom button is re-evaluated after each commit, because a growing reply moves the bottom without a scroll event.

`scrollToTool` keeps `scrollToIndex` with centre alignment, and also cancels the relocation and the ascent latch. The gap entry uses `jumpToPrompt` with no bubble offset.

### D4. The rail owns its position state
`PromptRail` is memoized and holds the current prompt, visible range and preview. It re-reads the position, at most once per frame, on scroll and when `ChatView` calls its `refresh()` handle from an effect that runs after every commit. State is set only when a value changes. "At end" uses the real scroll height, because the live tail is outside the virtualizer. Collapsing the change table in the live tail does not commit `ChatView`; the rail catches up at the next scroll or commit.

Current prompt, in order:
1. the prompt last jumped to, while its distance from the viewport top stays within 2px of where the jump ended. `jumpToPrompt` reports start and end to the rail, so token-bar jumps count too;
2. the last prompt, when the end of the chat is in view and no gap follows that prompt;
3. the prompt whose turn covers the top of the viewport, or none when that part belongs to no loaded prompt.

Rule 1 compares the prompt's place on screen, not `scrollTop`. Re-measuring rows above does not release it; any real movement does.

Previous and next step over the gap. With no current prompt they go to the nearest prompt above or below the viewport top.

### D5. Gutter and visibility
The scroll container's left padding grows from 16px to 44px and the rail is an absolutely positioned sibling. Both show only when all hold: `promptRail` prop set, not the mobile shell, pane at least 480px wide and 240px high, at least 2 marks. Size is measured on the outer wrapper, not the padded scroller, so the gutter cannot toggle itself. The wrapper is remounted on every session switch, so its observer is re-attached per session, like the existing one (`ChatView.tsx:1521`).

Showing or hiding the rail reflows the text, like any pane resize. A following view stays at the bottom. A reader scrolled up can see a small shift; accepted.

A wheel over the rail is forwarded to the scroll container, through a native non-passive listener that converts line and page deltas, and cancels a running descent as a wheel over the text does. Touch-dragging on the 28px rail does not scroll the chat; accepted.

### D6. Opt-in prop
`promptRail?: boolean`, set only by `App.tsx`, like `transcriptLinks`. The change to `scrollToTurn` reaches embeds only if they call it.

### D7. A break where messages are missing
The gap is an entry on the rail at its true place: above the first mark for end-only sessions, between two marks by default. It is drawn as a dashed line that differs in shape from a mark. Choosing it jumps to the gap row, where `HistoryGapDivider` keeps its count, loading, error and not-ready states. When `historyGapTerminus(historyGap)` is set, nothing more can be loaded and there is no entry.

*Rejected: loading from the rail.* Holding the reading position without a mounted divider means changing the anchor code. The user chose the jump on 2026-12-24.

### D8. Control semantics
- The track is one tab stop: `role="listbox"` with `aria-activedescendant`. Every entry, the gap included, is a `role="option"` element, so order, count and position come from the DOM. Options are named with `aria-label` and hold no text, so Select All and copy do not pick up prompt labels (`chat-selection-preservation`). A click sent to an option by assistive technology chooses that option; only pointer clicks on the track use the pointer position. `aria-selected` marks the current prompt; none is selected when there is no current prompt.
- On keyboard focus the active option is the current prompt, else the nearest below the viewport top, else the first, and its preview opens. Up, Down, Home and End move it and reopen a closed preview, Enter chooses it. Escape closes the preview and keeps the active option. `aria-describedby` points at the preview's reply only while it is open.
- Marks are too small to be targets. The pointer maps to the nearest entry; when many share a few pixels, the keyboard and the 24px previous / next buttons reach each one. Those two buttons are siblings of the listbox, before and after it.
- The preview uses `LayerPortal` with the `z-popover` layer, as `overlay-layering` requires, so the pane cannot clip it. It is placed beside the track and kept inside the window.
- WCAG 1.4.13: the preview stays open while the pointer is on it, with a 150ms grace period for the move. Escape closes it through the shared escape stack (`packages/client-utils/src/escape-stack.ts`), wherever the focus is. An open dialog or a field that uses Escape itself goes first; the next press closes the preview.
- Focus outlines are drawn inside the controls, because the pane clips.
- Current and on-screen marks differ by length as well as colour. Marks use `--text-tertiary` or stronger (at least 3:1). Preview text uses `--text-secondary` or stronger (at least 4.5:1).
- Transitions are off under reduced motion.

### D9. Ideas from T3 Code, not its component
T3 Code is MIT licensed, but its component depends on its own list, UI and translation libraries. We add no dependency. If a helper is copied verbatim, its MIT notice goes with it.

## Risks / Trade-offs

- **`jumpToPrompt` changes the token bars' jump** → it fixes the landing position. Covered by unit and e2e tests, and by the `token-stats-bar` delta.
- **A new scroll writer next to delicate code** → it is bounded, exclusive with the other relocations and stops on user input. The existing scroll, motion and history specs are re-run.
- **Repeating ids can also confuse the virtualizer's size cache** → existing defect, out of scope, reported separately. D3 converges on live measurements.
- **Very long chats put one hidden option per prompt in the DOM** → the list changes only when a prompt is added. Measured with 120 prompts; revisit if a real session exceeds 1,000.

## Migration Plan

Client build only. Rollback of the rail: remove `promptRail` in `App.tsx`. The jump fix is a separate commit and can be reverted alone.
