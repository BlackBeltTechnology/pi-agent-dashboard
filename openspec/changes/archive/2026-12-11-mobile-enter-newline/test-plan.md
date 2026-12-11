# Test Plan — mobile-enter-newline

Stage: design   Generated: 2026-12-10

No clarifications: every Triple below is filled from the specs and design.md (hard gate passed with no gaps).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | composer-enter-key "Return mode follows the input device" (D1) | decision-table | L1 | automated | `resolveReturn` inputs `{key:"Enter", touch, shift, alt, mod, composing, listOpen}` over every reachable combination | call `resolveReturn` | fine+plain → `send`; coarse+plain → `newline`; Shift (either) → `newline`; Alt on fine → `followUp`; Cmd/Ctrl (either) → `send`; composing or 229 → `ignore`; listOpen (plain or Cmd/Ctrl, either device) → `pick`; listOpen+Shift → `newline` |
| E2 | composer-enter-key "Return mode…" / mid-turn "Unmodified Enter inserts a newline on a touch device" | decision-table | L1 | automated | `CommandInput` with `matchMedia("(pointer: coarse)")` → true, draft `Run the client tests` | `keyDown Enter` | default not prevented (newline path), `onSend` not called |
| E3 | mid-turn "Enter sends steer" / chat-view "Steer selected routes Enter to steer" | decision-table | L1 | automated | `CommandInput`, pointer fine, Steer chip, draft `hi` | `keyDown Enter` | `onSend("hi", undefined, "steer")` called once; existing `CommandInput.test.tsx` Enter cases stay green |
| E4 | chat-view "Queue selected routes Enter to follow-up" (fine) and "Queue selected routes the touch Send to follow-up" | decision-table | L1 | automated | `CommandInput`, Queue chip, draft `hi`; once fine, once coarse | fine: `keyDown Enter`; coarse: `keyDown Enter` with `ctrlKey` | `onSend("hi", undefined, "followUp")` in both |
| E5 | composer-enter-key "Ctrl+Enter sends on a touch device" | decision-table | L1 | automated | coarse pointer, Steer chip, draft `hi` | `keyDown Enter` with `ctrlKey` (and separately `metaKey`) | `onSend("hi", undefined, "steer")` once per gesture |
| E6 | composer-enter-key "Shift+Enter never sends" / "Shift+Enter with the list open" | decision-table | L1 | automated | fine and coarse; (a) draft `hi`; (b) draft `/re` with the command list open | `keyDown Enter shiftKey`, then a native `beforeinput` `insertLineBreak` | `onSend` not called; in (b) draft still starts `/re` (no item picked) |
| E7 | composer-enter-key "Return picks the open autocomplete item" ("Touch device picks a command on Return") | decision-table | L1 | automated | coarse pointer, draft `/rel`, list highlights `/reload` | `keyDown Enter` | draft becomes `/reload `, no newline, `onSend` not called |
| E8 | composer-enter-key "Cmd/Ctrl+Enter always sends" (list-open clause, D6) | decision-table | L1 | automated | coarse pointer, draft `/rel`, list open | `keyDown Enter ctrlKey` | draft becomes `/reload `, `onSend` not called |
| E9 | composer-enter-key "Return picks … side-thread command exception" (existing) | decision-table | L1 | automated | coarse pointer, draft `/btw` (complete side-thread command) with the list open | `keyDown Enter`; `keyDown Ctrl+Enter` | no completion on either pointer; fine Return sends (today's `sendsBtwCommand` path); coarse Return inserts a newline, no send; coarse Ctrl/Cmd+Enter sends (`CommandInput.btw.test.tsx` E9) |
| E10 | composer-enter-key "Composer tells the user what Return does" ("Touch hint" / "Desktop hint unchanged") + chat-view footer | decision-table | L1 | automated | `CommandInput` focused, once coarse, once fine | render + focus | coarse: `composer-footer` text contains `newline` and `send` with the Send glyph, not `⇧⏎`, textarea `enterkeyhint="enter"`; fine: footer contains `⏎ send · ⇧⏎ newline`, `enterkeyhint="send"` |
| E11 | composer-enter-key "Side-thread composer follows the same rule" | decision-table | L1 | automated | `ComposerDock` with the `/btw` lane open, coarse pointer, question `why?` | `keyDown Enter` in the side-thread textarea; then `keyDown Enter ctrlKey` | first: no ask fired, newline path; second: ask fired once with `why?`; on fine, plain Enter asks (existing cases green); side-thread textarea `enterkeyhint` is `enter` on coarse, `send` on fine |
| E12 | chat-view "One morphing…" mid-turn Send gate (D4) | decision-table | L1 | automated | `CommandInput sessionStatus="streaming"` with `onAbort`; vary: draft empty / `hi` / image-only with and without `allowImageOnlySend`; pointer fine / coarse | render | `send-while-working` present iff draft sendable (text, or image with `allowImageOnlySend`); present on both pointers; rendered as the next sibling after the stop affordance; `send-button` testid unchanged |
| E13 | chat-view "Touch device can steer while working" / "Desktop shows the same Send and keeps Return" | decision-table | L1 | automated | streaming, draft `Also add the AGENTS.md row`, Steer chip; then Queue chip | click `send-while-working` | `onSend(text, undefined, "steer")` (Queue: `"followUp"`), draft cleared, Stop still rendered with its abort handler; on fine, `keyDown Enter` with the button visible also calls `onSend(…, "steer")` |
| E14 | chat-view "No extra Send without a draft" / "No extra Send once Stop escalates" | state-transition | L1 | automated | streaming, draft `hi`; (a) with `onForceKill`; (b) without `onForceKill` | click Stop once | `send-while-working` disappears in both (a: `stopState` aborting; b: `abortRequested`); with an empty draft it never renders |
| E15 | chat-view mid-turn Send — non-stop branches (D4) | decision-table | L1 | automated | streaming with no `onAbort` (`!canStop`), draft `hi`; and the `pendingIdle` state with `onCancelPending` | render | no Stop: exactly one Send control (`send-button`), no `send-while-working`; pendingIdle: the Cancel control (`stop-button`), no `send-while-working` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | composer-enter-key "Line-break input with the list open" (D3, 229 path) | state-transition | L1 | automated | coarse pointer, draft `@pack`, `@file` list open | `keyDown` with `key:"Unidentified", keyCode:229`, then native `beforeinput` `inputType:"insertLineBreak"` (repeat with `insertParagraph` and `insertText` data `"\n"`) | `beforeinput` default prevented, highlighted file inserted, no newline |
| F2 | composer-enter-key D3 desktop 229 send path | state-transition | L1 | automated | fine pointer, draft `hi`, list closed | `keyDown keyCode:229`, then `beforeinput insertLineBreak` (not composing) | default prevented, `onSend("hi", …, "steer")` once |
| F3 | composer-enter-key "Return during text composition never sends" ("CJK candidate confirmation on desktop", "Android keyboard mid-word") | state-transition | L1 | automated | fine and coarse, draft `ni` | `keyDown Enter` with `isComposing:true` (and `keyCode:229`); then `beforeinput insertLineBreak` with `isComposing:true` | `onSend` not called, no pick, `beforeinput` not prevented |
| F4 | composer-enter-key D3 no-double-handling (identified Enter) | state-transition | L1 | automated | fine pointer, draft `hi` | `keyDown Enter` (sends), then a stray `beforeinput insertLineBreak` | `onSend` called exactly once |
| F5 | composer-enter-key D3 keydown-less line break (dictation) | state-transition | L1 | automated | fine pointer, draft `hi`, list closed; then list open on `/rel` | native `input` clears the ref, then `beforeinput insertText "\n"` with no keydown | list closed: not prevented, `onSend` not called; list open: `/reload ` picked |
| F6 | composer-enter-key "Return mode follows the input device" in a real browser (coarse pointer) | state-transition | L3 | automated | Playwright context `hasTouch:true, isMobile:true` (pointer coarse), idle session, composer focused | type `line one`, press `Enter`, type `line two`, tap the Send button | after Enter the textarea value is `line one\nline two` and no user message is added; after tapping Send exactly one user message `line one\nline two` appears in the transcript |
| F7 | composer-enter-key "Desktop: Return sends as today" + "Narrow desktop window still sends" in a real browser | state-transition | L3 | automated | default desktop context (pointer fine), viewport width 400 px, idle session | type `hello`, press `Enter` | one user message `hello` appears; textarea is empty |
| F8 | chat-view mid-turn Send in a real browser (both pointers) | state-convergence | L3 | automated | streaming session (harness as in `steer-cancel.spec.ts`), draft `Then run quality:changed`; once desktop, once `hasTouch:true, isMobile:true` | click / tap `send-while-working` | pending steer bubble with the text appears (labelled steering), composer empties, Stop still visible; on desktop the steer also arrives via `Enter` |
| F9 | composer-enter-key on real soft keyboards (Android Gboard / Samsung, iOS Safari) | real-device | — | manual-only | phone on an isolated dashboard (never :8000), session idle then working | Return mid-word and after a space; `/rel` + Return; Send beside Stop mid-turn; `/btw` Return; Ctrl/Cmd+Enter with a hardware keyboard | [judgment: real IME event order (229 / composition) is not reproducible in jsdom or Playwright — newline vs send vs pick checked by hand] |
| F10 | chat-view mid-turn Send visual separation + 375 px fit | visual/subjective | — | manual-only | phone at 375 px, working session with a draft | look at the toolbar | [judgment: Stop and Send read as two distinct filled buttons with the extra gap; nothing clipped, model chip truncates first] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | D2 device detection fallback | fault-injection (abort) | L1 | automated | `window.matchMedia` undefined (jsdom default) | render `CommandInput`, `keyDown Enter` with draft `hi` | treated as fine pointer: `onSend` called (desktop behaviour is the safe default) |

### Performance

None: client-only key handling with no latency budget in the spec.

---

## Coverage summary

- Requirements covered: 11/11 delta requirements (composer-enter-key 6, chat-view 3, mid-turn-prompt-queue 2), plus the design D1–D7 seams
- Scenarios by class: edge 15 · perf 0 · frontend 10 · error 1
- Scenarios by level: L1 21 · L2 0 · L3 3 · manual 2
- Scenarios by disposition: automated 24 · manual-only 2

## New infra needed

- A `matchMedia("(pointer: coarse)")` mock helper for the client RTL suites (jsdom has no `matchMedia`; `useMediaQuery` falls back to `false`). Not a new level, a test helper.
