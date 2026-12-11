# Design

## Context

See proposal.md (Why). Today:

- `CommandInput.handleKeyDown` (`packages/client/src/components/chat/CommandInput.tsx`) sends on `key === "Enter" && !shiftKey`, with no `isComposing` / `keyCode 229` guard and no device check. Dropdown pick on Enter/Tab runs earlier in the same handler.
- `BtwLane.onKeyDown` sends on `Enter && !shiftKey && !isComposing`.
- The action cluster renders Stop (inside the `stop-split` `Stop options` group) whenever `isWorking && canStop`, so there is no Send while working.
- The touch precedent is `ChatView`: `useMediaQuery("(pointer: coarse)")` for primary-pointer rules, with `useMobile()` kept for layout only.

Live mocks (paths relative to this change dir): `mockups/2026-12-10-enter-key-phone/` (phone) and `mockups/2026-12-10-enter-key-desktop/` (desktop: the one change + unchanged behaviour), sharing `mockups/_composer/chat.tsx` (UI facts in `mockups/ui-plan.md`).

## Goals / Non-Goals

**Goals:** one fixed Return rule shared by both composers (desktop sends, touch inserts a newline), deterministic on Android keyboards.

**Non-Goals:** a user setting to change the rule (the user chose the fixed rule); reworking the other composers (`InputComposer`, `QueuePanel` edit, dialogs); any server or protocol change.

## Decisions

### D1. One pure Return resolver, shared by both composers
A pure `resolveReturn({ key, shift, alt, mod, composing, touch, listOpen }) → "send" | "followUp" | "newline" | "pick" | "ignore"` in `packages/client/src/lib/chat/enter-key.ts`, used by `CommandInput` and `BtwLane`. The keydown path and the `beforeinput` path both call it, so the mode matrix lives in one place and is testable without the DOM.

### D2. Device from the primary pointer: `(pointer: coarse)`, no setting
Same rule as ChatView: the primary pointer, never the viewport width; a narrow desktop window keeps Return-sends. `useMediaQuery("(pointer: coarse)")` is read directly in both composers, so no new hook is needed. There is no setting: the user chose the fixed rule over a per-device switch.

### D3. Line-break inputs are caught through native `beforeinput`
React's `onBeforeInput` is the legacy `textInput` shim with no `inputType` (react-dom 19 registers it from `compositionend` / `keypress` / `textInput` / `paste`, `node_modules/react-dom/cjs/react-dom-client.development.js:27428`), so a native `beforeinput` listener goes on the textarea, attached in an effect. jsdom dispatches `InputEvent('beforeinput', { inputType })`, so the path is testable.

**Keydown owns every identified Return; `beforeinput` only handles the unidentified one.** A `beforeinput` event carries no Shift state, and a non-prevented Enter (Shift+Enter anywhere, every Return on touch) still fires a line-break `beforeinput`. To avoid acting twice, **every** keydown overwrites a ref: `unidentified` when `key === "Unidentified"` or `keyCode === 229` (229 wins over `key === "Enter"`), `identified` for any other `key === "Enter"` (any modifiers, whatever it decided), `none` for any other key. Every native `input` event and every `beforeinput` clears it to `none`, so a stale value never outlives the gesture that set it (a CJK 229 keydown is cleared by its own composition `input`). The `beforeinput` listener ignores the event while `isComposing` is true (the browser keeps its default), and otherwise acts when the ref is `unidentified`. With ref `none` (a line break with no keydown at all, for example dictation saying "new line") it acts only to `pick` while the list is open; it never sends, so desktop dictation keeps inserting a newline. For a line-break input (`inputType` `insertLineBreak` / `insertParagraph`, or `insertText` whose data is `"\n"`) it calls `resolveReturn` with no modifiers:
- `pick` → `preventDefault` and select the item;
- `send` (desktop) → `preventDefault` and send;
- `newline` (touch) → allow.

An `identified` Shift+Enter therefore never reaches the send/pick branch through `beforeinput`.

### D4. Mid-turn Send is a second button after `Stop options`, on every device
The user chose it as a visible, clickable backup to Return everywhere, not only on touch. Both buttons stay filled (user choice); only the extra gap separates them. It renders when the existing branch shows Stop in its first state and the draft is sendable: `isWorking && canStop && !pendingIdle && stopState === "idle" && !abortRequested && (text.trim() || (images.length && allowImageOnlySend))` (stop branch and `stop-split` at `packages/client/src/components/chat/CommandInput.tsx:964-1039`; `allowImageOnlySend` gate at `:696`, `:1016`). `stopState` alone misses an abort when no `onForceKill` is passed (Stop then never enters `aborting`, `:1000`; `packages/team-app/src/agent/ChatPane.tsx` mounts it that way), so a local `abortRequested` flag, set on the first Stop click and reset when `isWorking` turns false, also hides it. It is anchored after the stop affordance, not after the `Stop options` group, because that group is absent when stop-after-turn was requested or `onStopAfterTurn` is missing (`:1033-1036`, pill branch `:1063-1074`). With `!canStop` the existing branch already shows the normal `send-button` (`:988`, `:1012-1024`; `packages/client/src/lib/plugins/chat-view-primitive.tsx:73-80` mounts that case), so no second Send appears. It reuses the Send button's classes, glyph and `handleSend(deliveryMode === "queue" ? "followUp" : "steer")`, with `ml-1.5` extra separation from Stop and the accessible name "Send (steer)" / "Send (queue)". `data-testid="send-while-working"`. The single `send-button` testid and its states stay unchanged.

### D5. Hint and keyboard label follow the device
On touch the footer's two Return entries (`⏎ send · ⇧⏎ newline`) are replaced by `⏎ newline · ➤ send`; `⇧⏎` is dropped there because Return already inserts a newline. `enterKeyHint` is `"send"` on desktop and `"enter"` on touch.

### D6. Cmd/Ctrl+Enter sends on every device
On desktop it is redundant but harmless. It is the hardware-keyboard path on touch. It delivers per the Steer/Queue chip like Enter. With the autocomplete list open it picks, as today (`CommandInput.tsx:784` ignores Ctrl/Meta). Alt+Enter keeps its current meaning in each composer (follow-up in `CommandInput`, a plain ask in `BtwLane`, `BtwLane.tsx:417`).

### D7. `BtwLane` gets the same `enterKeyHint`
The side-thread textarea (`BtwLane.tsx:427-442`) has no hint line; it only gets `enterKeyHint` from the device, like the main composer.

## Seams under test

- `resolveReturn` (new; the pure decision table is the cheapest place to cover the whole matrix). Catches every mode × modifier × composing × list-open outcome. Misses the DOM default actions and real keyboards.
- `CommandInput` rendered with RTL (existing `components/__tests__/CommandInput.test.tsx`). A `matchMedia("(pointer: coarse)")` mock is new: jsdom has no `window.matchMedia`, and `packages/client-utils/src/useMediaQuery.ts:8-10` falls back to `false`, so unmocked tests exercise desktop only. Catches the wiring: Enter → newline or send, Ctrl+Enter, the dropdown pick, a synthetic `beforeinput` `insertLineBreak` (pick / send / allow) preceded by an unidentified keydown, a Shift+Enter keydown followed by `beforeinput` (never sends or picks), `send-while-working` visibility and delivery on both pointers, the footer hint and `enterKeyHint`. Misses real soft-keyboard event order.
- `BtwLane` through the existing `ComposerDock.btw*.test.tsx`. Catches that the side-thread composer follows the device rule and sets `enterKeyHint`. Misses nothing extra.
- The live mock scripts (`mock-check`) and one real-device pass on Android Gboard and iOS Safari. These catch what jsdom cannot, the 229 path in particular.

## Risks / Trade-offs

- [iPad with a keyboard reports a coarse pointer, so Return inserts a newline] → Cmd/Ctrl+Enter sends. Accepted by the user: no setting.
- [Some Android keyboard emits neither an Enter keydown nor `insertLineBreak` (for example, a raw `insertText "\n"`)] → D3 treats `insertText` whose data is `"\n"` like `insertLineBreak`; the real-device check covers it.
- [An IME sends the Return line break while `isComposing` is still true] → D3 then does not pick, and a newline may land with the list open. Unverified device behaviour; the real-device pass checks `/rel` + Return mid-word.
- [Two filled 44px buttons side by side, Stop and Send, invite a mis-tap that aborts the agent] → extra `ml-1.5` gap, different glyph and accessible name. The user chose this over an outlined Stop.
- [The phone toolbar gets 30px wider while working] → the model chip already truncates first (chat-view folding rules); the mock at 375px fits.

## Migration Plan

None. Client-only, nothing stored. Rollback = revert.

