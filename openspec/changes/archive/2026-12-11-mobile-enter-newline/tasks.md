# Tasks

Test tasks are folded from `test-plan.md`. Each one names its seam (design.md "Seams under test"), a harness exemplar to copy glue from, the scenario Triple, and its manifest row.

## 1. Return resolver

Blocked by: none

- [x] 1.1 Write `packages/client/src/lib/chat/__tests__/enter-key.test.ts` first (seam: `resolveReturn`; exemplar `packages/client/src/lib/chat/__tests__/composer-liveness.test.ts`). Triple: every reachable `{key:"Enter", touch, shift, alt, mod, composing, listOpen}` combination · call `resolveReturn` · fine+plain → `send`, coarse+plain → `newline`, Shift → `newline`, Alt on fine → `followUp`, Cmd/Ctrl → `send`, composing/229 → `ignore`, listOpen (plain or Cmd/Ctrl) → `pick`, listOpen+Shift → `newline` (test-plan #E1). Verify it fails.
- [x] 1.2 Implement `resolveReturn` in `packages/client/src/lib/chat/enter-key.ts` (design D1) and verify 1.1 passes.
- [x] 1.3 Add the `enter-key.ts` row to `packages/client/src/lib/chat/AGENTS.md` (create the directory `AGENTS.md` if absent) and verify `dox lint` reports no missing row.

## 2. Main composer follows the device rule

Blocked by: 1

- [x] 2.1 Add a `matchMedia("(pointer: coarse)")` mock helper for the client RTL suites (seam: `CommandInput`; jsdom has no `matchMedia`, `useMediaQuery` falls back to `false`). Verify an existing `CommandInput.test.tsx` case still passes with the mock set to fine.
- [x] 2.2 In `packages/client/src/components/__tests__/CommandInput.test.tsx` (seam: `CommandInput`; exemplar: the same file's Enter cases), add: coarse pointer, draft `Run the client tests` · `keyDown Enter` · default not prevented and `onSend` not called (test-plan #E2). Verify it fails.
- [x] 2.3 Same file (seam: `CommandInput`): fine pointer, Steer chip, draft `hi` · `keyDown Enter` · `onSend("hi", undefined, "steer")` once, existing Enter cases green (test-plan #E3).
- [x] 2.4 Same file (seam: `CommandInput`): Queue chip, draft `hi`, once fine (`Enter`) and once coarse (`Ctrl+Enter`) · keydown · `onSend("hi", undefined, "followUp")` in both (test-plan #E4). Verify the coarse case fails.
- [x] 2.5 Same file (seam: `CommandInput`): coarse, Steer chip, draft `hi` · `keyDown Enter` with `ctrlKey`, then with `metaKey` · `onSend("hi", undefined, "steer")` once per gesture (test-plan #E5).
- [x] 2.6 Same file (seam: `CommandInput`): fine and coarse, (a) draft `hi`, (b) draft `/re` with the list open · `keyDown Enter shiftKey` followed by a native `beforeinput insertLineBreak` · `onSend` not called; in (b) no item picked (test-plan #E6). Verify it fails.
- [x] 2.7 Same file (seam: `CommandInput`): coarse, draft `/rel`, list highlights `/reload` · `keyDown Enter` · draft `/reload `, no newline, no send (test-plan #E7).
- [x] 2.8 Same file (seam: `CommandInput`): coarse, draft `/rel`, list open · `keyDown Enter ctrlKey` · draft `/reload `, `onSend` not called (test-plan #E8).
- [x] 2.9 In `packages/client/src/components/__tests__/CommandInput.btw.test.tsx` (seam: `CommandInput`; exemplar: the same file), run the existing complete-side-thread-command cases (`/btw` + Enter with the list open) under both pointers · `keyDown Enter` · same outcome as today's `sendsBtwCommand` path on both (test-plan #E9).
- [x] 2.10 In `CommandInput.test.tsx` (seam: `CommandInput`): focused composer, once coarse, once fine · render + focus · coarse: `composer-footer` shows `newline` + the Send glyph with `send`, no `⇧⏎`, textarea `enterkeyhint="enter"`; fine: `⏎ send · ⇧⏎ newline`, `enterkeyhint="send"` (test-plan #E10). Verify it fails.
- [x] 2.11 Same file (seam: `CommandInput`): coarse, draft `@pack`, `@file` list open · `keyDown key:"Unidentified" keyCode:229`, then native `beforeinput` `insertLineBreak` (repeat with `insertParagraph`, `insertText "\n"`) · default prevented, file inserted, no newline (test-plan #F1). Verify it fails.
- [x] 2.12 Same file (seam: `CommandInput`): fine, draft `hi`, list closed · `keyDown keyCode:229` then `beforeinput insertLineBreak` (not composing) · default prevented, `onSend("hi", …, "steer")` once (test-plan #F2).
- [x] 2.13 Same file (seam: `CommandInput`): fine and coarse, draft `ni` · `keyDown Enter isComposing:true` (and `keyCode:229`), then `beforeinput insertLineBreak isComposing:true` · no send, no pick, `beforeinput` not prevented (test-plan #F3).
- [x] 2.14 Same file (seam: `CommandInput`): fine, draft `hi` · `keyDown Enter` (sends) then a stray `beforeinput insertLineBreak` · `onSend` called exactly once (test-plan #F4).
- [x] 2.15 Same file (seam: `CommandInput`): fine, list closed, then list open on `/rel` · native `input`, then `beforeinput insertText "\n"` with no keydown · closed: not prevented, no send; open: `/reload ` picked (test-plan #F5).
- [x] 2.16 Same file (seam: `CommandInput`): `window.matchMedia` undefined · `keyDown Enter` with draft `hi` · `onSend` called (fine-pointer default) (test-plan #X1).
- [x] 2.17 Route `handleKeyDown`'s Enter branches through `resolveReturn` (D2: `useMediaQuery("(pointer: coarse)")`) and add the native `beforeinput` listener with the keydown ref (design D3). Verify 2.2–2.9 and 2.11–2.16 pass and the existing `CommandInput*.test.tsx` suites stay green.
- [x] 2.18 Swap the footer hint and set `enterKeyHint` from the device (design D5). Verify 2.10 passes.
- [x] 2.19 Write `tests/e2e/composer-enter-key.spec.ts` (seam: `CommandInput` in the built client; exemplar `tests/e2e/session-actions-menu.spec.ts` for the `hasTouch` context and `tests/e2e/optimistic-prompt.spec.ts` for sending): context `hasTouch:true, isMobile:true`, idle session · type `line one`, `Enter`, type `line two`, tap Send · after Enter the value is `line one\nline two` and no message is added; after Send exactly one user message `line one\nline two` (test-plan #F6).
- [x] 2.20 Same spec file (seam: `CommandInput` in the built client): desktop context, viewport 400 px wide, idle session · type `hello`, `Enter` · one user message `hello`, textarea empty (test-plan #F7).
- [x] 2.21 Update the `CommandInput.tsx` row in `packages/client/src/components/chat/CommandInput.tsx.AGENTS.md` (device rule, `beforeinput`, `See change: mobile-enter-newline`) and add a row for `tests/e2e/composer-enter-key.spec.ts`. Verify the rows are FRESH in `kb_search`.

## 3. Send beside Stop while working (every device)

Blocked by: 1

- [x] 3.1 In `packages/client/src/components/__tests__/CommandInput.test.tsx` (seam: `CommandInput`; exemplar: the same file's action-button cases): `sessionStatus="streaming"` with `onAbort`; drafts empty / `hi` / image-only with and without `allowImageOnlySend`; fine and coarse · render · `send-while-working` present iff the draft is sendable, on both pointers, as the next sibling after the stop affordance; `send-button` testid unchanged (test-plan #E12). Verify it fails.
- [x] 3.2 Same file (seam: `CommandInput`): streaming, draft `Also add the AGENTS.md row`, Steer chip, then Queue chip · click `send-while-working` · `onSend(text, undefined, "steer")` (Queue: `"followUp"`), draft cleared, Stop still rendered; on fine, `keyDown Enter` with the button visible also sends `"steer"` (test-plan #E13).
- [x] 3.3 Same file (seam: `CommandInput`): streaming, draft `hi`, (a) with `onForceKill`, (b) without · click Stop once · `send-while-working` disappears in both; never renders with an empty draft (test-plan #E14).
- [x] 3.4 Same file (seam: `CommandInput`): streaming with no `onAbort`, draft `hi`; and the `pendingIdle` state · render · exactly one Send control (`send-button`), no `send-while-working` (test-plan #E15).
- [x] 3.5 Render the mid-turn Send in the action cluster (design D4: the gate incl. `abortRequested`, shipped Send classes plus `ml-1.5`, aria-label "Send (steer)" / "Send (queue)"). Verify 3.1–3.4 pass and the `chat-view` action-button tests stay green.
- [x] 3.6 In `tests/e2e/composer-enter-key.spec.ts` (seam: `CommandInput` in the built client; exemplar `tests/e2e/steer-cancel.spec.ts` for a streaming session): draft `Then run quality:changed`, once desktop and once `hasTouch:true, isMobile:true` · click/tap `send-while-working` · a steering bubble with the text appears, the composer empties, Stop stays visible (test-plan #F8).

## 4. Side-thread composer follows the device rule

Blocked by: 1

- [x] 4.1 Extend `packages/client/src/components/chat/__tests__/ComposerDock.btw.test.tsx` (seam: `BtwLane` via `ComposerDock`; exemplar: the same file): coarse, question `why?` · `keyDown Enter`, then `keyDown Enter ctrlKey` · first: no ask; second: one ask with `why?`; on fine, plain Enter asks; side-thread `enterkeyhint` is `enter` on coarse, `send` on fine (test-plan #E11). Verify the new cases fail.
- [x] 4.2 Route `BtwLane.onKeyDown` through `resolveReturn` with the same pointer query, add the same `beforeinput` handling and `enterKeyHint` (design D7). Verify 4.1 and both `ComposerDock.btw*.test.tsx` suites pass.
- [x] 4.3 Update the `BtwLane.tsx` row in `packages/client/src/components/chat/AGENTS.md` (or its sidecar). Verify `dox lint` is clean for it.

## 5. Integration check

Blocked by: 2, 3, 4

- [x] 5.1 Run `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log` and `npm run quality:changed`. Verify there are no failures and no new Biome findings. Done 2026-12-10 on the integrated tree: 17 failures in 15 files, all reproduced identically on clean `origin/develop` (locale pm/PM, TLS/LAN/socket, hermes upstream, kb/mock-site timing, develop's stale goldens `golden-this-repo`/`explore-mockup-adoption-wiring`/`openspec-poller-parity`, `theme-token-guard` on `ErrorBoundary.tsx`); none touch this change. No new Biome findings on touched files; `tsc7`, `lint:e2e` clean; team-app tsc and z-layer-lint failures are on files untouched here.
- [x] 5.2 Run `mock-check 2026-12-10-enter-key-phone` and `mock-check 2026-12-10-enter-key-desktop` against the mock site and verify both exit 0.
- [x] 5.3 Run `tests/e2e/composer-enter-key.spec.ts` against the docker harness (`npm run test:e2e -- composer-enter-key`, port from `.pi-test-harness.json`) and verify it passes. Harness image build needs `NODE_OPTIONS=--max-old-space-size=4096` on the `docker/Dockerfile` build RUN (client `vite build` OOMed at the ~2 GB default heap); build-only, approved for this change.
- [x] 5.4 Real-device pass in an isolated env (never :8000) on Android Gboard / Samsung and iOS Safari: Return mid-word and after a space → newline; `/rel` + Return picks `/reload`; Send beside Stop steers mid-turn; `/btw` Return → newline; Ctrl/Cmd+Enter with a hardware keyboard sends; desktop browser Return still sends (test-plan: manual-only, #F9). Deferred: post-merge verification (ship-change defer rule), not yet run.
- [x] 5.5 Visual check on a phone at 375 px while working with a draft: Stop and Send read as two distinct filled buttons with the extra gap, nothing clipped, the model chip truncates first (test-plan: manual-only, #F10). Deferred: post-merge verification (ship-change defer rule), not yet run.
