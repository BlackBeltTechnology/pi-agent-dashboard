# Proposal

## Why

On a phone, pressing Return in the chat composer sometimes sends the prompt and sometimes inserts a newline. `CommandInput`'s keydown handler always sends on an unmodified `Enter`. Android keyboards (Gboard, Samsung) report Return as `key="Unidentified"` / `keyCode 229` while a word is being composed, and the handler misses that event, so the browser inserts a newline instead. Whether Return sends or breaks the line depends on whether the keyboard happened to be mid-word. Writing multi-line prompts on a phone is unreliable.

Making Return a newline on touch exposes a second gap. While the agent works, the action button turns into Stop, so Return is the only way to steer or queue mid-turn: a phone loses it, and on desktop it has no visible or clickable form.

## What Changes

- On a touch device (primary pointer `coarse`), an unmodified Return in the chat composer inserts a newline. Sending is done with the Send button. Cmd/Ctrl+Enter still sends, for a hardware keyboard.
- On desktop (primary pointer `fine`), Return keeps sending exactly as today. The rule is fixed by device; there is no setting.
- While the `/command` or `@file` list is open, Return still picks the highlighted item, also when the keyboard reports Return as code 229 (caught through the textarea's `beforeinput` `insertLineBreak` / `insertParagraph`).
- On desktop, Return during IME composition (`isComposing`, `keyCode 229`) never sends or picks. This fixes CJK input.
- On every device, while the agent works and the draft has text or an image, a **Send** button renders next to the `[after turn | Stop]` group, as a visible and clickable backup to Return. It steers or queues per the Steer/Queue chip, the same as the idle Send button. Both buttons stay filled, separated by an extra gap.
- The focus-revealed footer hint follows the active rule (on touch: `⏎ newline`, Send button to send; on desktop: unchanged `⏎ send · ⇧⏎ newline`). The textarea's `enterKeyHint` matches, so the soft keyboard labels its Return key correctly.
- The `/btw` side-thread composer (`BtwLane`) follows the same Return rule.
- Mockup: mockups/2026-12-10-enter-key-phone (in this change): phone changes
- Mockup: mockups/2026-12-10-enter-key-desktop (in this change): the one desktop change + unchanged desktop behaviour
- Desktop behaviour is otherwise unchanged: Enter sends (steer, or queue per the chip), Alt+Enter = followUp, Shift+Enter = newline.

## Non-goals

- No change to text boxes that already submit with Cmd/Ctrl+Enter only (`InputComposer` ask_user answers, `QueuePanel` inline edit, dialogs) or single-line inputs (`OtherOption`).
- No change to how the mid-turn Send delivers: it follows the existing Steer/Queue chip; no "always steer" mode.
- No "Enter sends message" setting: the user chose a fixed rule (desktop sends, touch inserts a newline) over a per-device switch.

## Discipline Skills

None apply: client-only input handling. No auth, untrusted input, secrets, latency budget, new endpoint or irreversible step.

## Capabilities

### New Capabilities
- `composer-enter-key`: what Return does in the chat composers (main + side thread) by input device: newline vs send, IME/composition guard, dropdown pick through `beforeinput`, Cmd/Ctrl+Enter, footer hint and `enterKeyHint`.

### Modified Capabilities
- `chat-view`: "One morphing send/stop action button" — on every device, while working with a sendable draft, a Send affordance renders right after the stop affordance. "Delivery mode is a visible Steer/Queue control" and "Footer hint line revealed on focus" — scoped by device (touch: Return = newline, Send / Cmd/Ctrl+Enter send).
- `mid-turn-prompt-queue`: "Command input handles Alt+Enter distinct from Enter" and "Client sends steer by default, followUp on modifier key" — an unmodified Enter keeps sending on desktop; on a touch device it inserts a newline.

## Impact

- `packages/client/src/components/chat/CommandInput.tsx`: `handleKeyDown`, a new native `beforeinput` listener, action cluster (Send beside Stop while working), footer hint, `enterKeyHint`.
- `packages/client/src/components/chat/BtwLane.tsx`: `onKeyDown` uses the shared rule; `beforeinput` handling; `enterKeyHint`.
- New shared helper for the Return decision (used by both composers). The pointer is read with the existing `useMediaQuery("(pointer: coarse)")`; no new hook.
- Tests: `CommandInput.test.tsx`, `CommandInput.btw.test.tsx`, `ComposerDock.btw*.test.tsx`, a new helper unit test.
- No server, protocol or bridge change.
