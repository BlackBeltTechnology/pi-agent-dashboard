# Tasks

## 1. Settings window sized from the viewport

Blocked by: none

- [ ] 1.1 In `packages/client/src/components/overlay/RouteBackedOverlay.tsx` set the `frame="window"` panel size to `max-w-[min(1360px,max(85vw,1040px))] h-[88vh] max-h-[900px]` and update its JSDoc ("≤ 1040 × 760"); verify tasks 1.2 and 1.3 pass
- [ ] 1.2 Update WF1 in `packages/client/src/components/overlay/__tests__/RouteBackedOverlay.test.tsx` through the `RouteBackedOverlay` seam (harness exemplar: the same file's existing WF1 case): `RouteBackedOverlay` with `frame="window"` · render · panel class contains `max-w-[min(1360px,max(85vw,1040px))]`, `h-[88vh]`, `max-h-[900px]` and neither `max-w-[1040px]` nor `max-h-[760px]` (test-plan #E1); verify `npx vitest run packages/client/src/components/overlay/__tests__/RouteBackedOverlay.test.tsx` passes
- [ ] 1.3 Add a default-frame case in the same file through the `RouteBackedOverlay` seam (harness exemplar: `RouteBackedOverlay.test.tsx`): `RouteBackedOverlay` with the default frame · render · panel class contains none of `85vw`, `max-h-[900px]` (test-plan #E2); verify the vitest run passes
- [ ] 1.4 Author `tests/e2e/settings-window-size.spec.ts` window-size cases through the real-browser Settings overlay seam (harness exemplar: `tests/e2e/settings-shell.spec.ts` viewport setup + `gotoDashboard`): 1024 × 768 · open `/settings/chat` · window bounding box 992 × 676 (±1), centred (test-plan #E3); verify the case passes against the docker harness (`PW_E2E_USE_RUNNING=1 npm run test:e2e -- settings-window-size`)
- [ ] 1.5 In the same spec through the real-browser Settings overlay seam (harness exemplar: `tests/e2e/settings-shell.spec.ts`): 1100 × 800 · open `/settings/chat` · window 1040 × 704 (±1) — the floor binds (test-plan #E4); verify the case passes
- [ ] 1.6 In the same spec through the real-browser Settings overlay seam (harness exemplar: `tests/e2e/settings-shell.spec.ts`): 1440 × 900 · open `/settings/chat` · window 1224 × 792 (±1) (test-plan #E5); verify the case passes
- [ ] 1.7 In the same spec through the real-browser Settings overlay seam (harness exemplar: `tests/e2e/settings-shell.spec.ts`): 1920 × 1080 and 2560 × 1440 · open `/settings/chat` · window 1360 × 900 (±1), centred, at both (test-plan #E6); verify the case passes
- [ ] 1.8 In the same spec through the real-browser Settings overlay seam (harness exemplar: `tests/e2e/settings-shell.spec.ts` sidebar launch + Esc dismissal): 1920 × 1080 with a session open · open Settings from the sidebar · underlay visible, window left edge ≥ 280 px from the viewport edge, header shows "Esc to close", Esc returns to the session route (test-plan #F2); verify the case passes
- [ ] 1.9 Update the `RouteBackedOverlay.tsx` row in `packages/client/src/components/overlay/AGENTS.md` (window size rule, `See change: settings-window-viewport-size`); verify `grep -n "1040 × 760" packages/client/src/components/overlay/AGENTS.md` finds nothing

## 2. Wider page column; every page fits

Blocked by: 1

- [ ] 2.1 In `packages/client/src/components/settings/SettingsPanel.tsx` change the page column `max-w-[760px]` to `max-w-[880px]` and update the file's AGENTS row; verify tasks 2.2–2.4 pass
- [ ] 2.2 In `tests/e2e/settings-window-size.spec.ts` through the real-browser Settings overlay seam (harness exemplar: `tests/e2e/settings-shell.spec.ts`): 1920 × 1080 · open `/settings/chat` · the page content column inside `settings-content` measures 880 px wide (±1) (test-plan #E7); verify the case passes
- [ ] 2.3 In the same spec through the real-browser Settings overlay seam (harness exemplar: `tests/e2e/settings-shell.spec.ts` rail navigation): 1024 × 768, 1440 × 900 and 1920 × 1080 · click each of the 21 built-in rail entries (`nav-<page>`) and wait for `aria-current="page"` with no `settings-page-skeleton` · no element in the window extends past its right edge (+1 px) and the content pane `scrollWidth <= clientWidth` (test-plan #F1); verify the case passes
- [ ] 2.4 In the same spec through the real-browser Settings overlay seam (harness exemplar: `tests/e2e/settings-shell.spec.ts`): 390 × 844 · open `/settings` · phone grouped list renders and the document `scrollWidth <= clientWidth` (test-plan #F3); verify the case passes
- [ ] 2.5 Recapture the end-user docs Settings frames (`pnpm --filter ./packages/docs-site capture` with `CAPTURE_ONLY` set to the Settings targets) so `packages/docs-site/frames/manifest.json` crop rects match the new window; verify `node scripts/check-frames.mjs` (cwd `packages/docs-site`) passes
- [ ] 2.6 Manual check: proposal › ALWAYS follow the mock; every rail page at 1920 × 1080 in Base dark, Base light and one other palette vs mock `2026-12-09-settings-window-bigger` · reviewer compares side by side · [judgment: pages at 880 px look balanced, not stretched or sparse; window matches the accepted mock] (test-plan: manual-only)
