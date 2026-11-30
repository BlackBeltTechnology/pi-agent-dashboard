# Tasks

## 1. Ref grammar and Locate problems

- [x] 1.1 `src/mock-site/refs.mjs` + `refs.d.mts`: `locate` / `locate-phone` frame segment, `Ref.frame` = `number | "locate" | "locate-phone"`, Locate side only `proposed`; audit numeric `frame` consumers (`headless.mjs`, `cli.mjs`, `Site.tsx`). Verify: tests 1.4-1.5 pass.
- [x] 1.2 New `src/mock-site/locate.mjs` `locateProblems(mock)` (`NO LOCATE`, `NO PHONE LOCATE`, `LOCATE WITHOUT SPOT`, `SPOT WITH UNLESS` for the Locate script only); `kit.tsx` re-exports it and types `Mock.locate` (`page`, `script`, `width?`, `height?`, `fixtures?`, `clockAt?`, `phone?`). Verify: tests 1.6-1.7 pass.
- [x] 1.3 `references/live-mock-site.md`: `locate` field, ref segments, problems. Verify: doc example type-checks with `tsc -p mockups`.
- [x] 1.4 Test: Locate refs parse — copy harness from `packages/mockup-loop/src/__tests__/mock-site-core.test.ts` (parseRef block). `#<id>/locate`, `#<id>/locate-phone/proposed`, `#<id>/locate/proposed/step-2`, `#<id>/3/proposed/2` · parseRef · frames `"locate"`, `"locate-phone"`, step 2, numeric 3 ring 2 (test-plan #E1)
- [x] 1.5 Test: invalid Locate refs — exemplar `packages/mockup-loop/src/__tests__/mock-site-core.test.ts`. `#<id>/locate/current`, `#<id>/locat`, `#<id>/0` · parseRef · the three named errors (test-plan #E2)
- [x] 1.6 Test: `locateProblems` decision table — exemplar `packages/mockup-loop/src/__tests__/mock-site-core.test.ts`. six mock shapes · locateProblems · `[NO LOCATE]`, `[]`, `[NO PHONE LOCATE]`, `[LOCATE WITHOUT SPOT]`, `[SPOT WITH UNLESS]`, `[]` (test-plan #E3)
- [x] 1.7 Test: `spot`+`unless` outside Locate not reported — exemplar as 1.6. frame script ending `spot` with `unless` · locateProblems · no `SPOT WITH UNLESS` (test-plan #E4)

## 2. `spot` script act

- [x] 2.1 `site/script.ts`: `spot` act (shared bounded wait, pointer move, spotlight element z `2147483640`, label `You are here: <say>`, `pointer-events: none`, follows target, removed on remount; not hidden by Highlights). Verify: tests 2.3-2.4 pass.
- [x] 2.2 `references/live-mock-site.md` § Scripts: `spot` in the `act` list. Verify: doc grep.
- [x] 2.3 Test: spot shows and step-back removes it — exemplar `packages/mockup-loop/site/__tests__/script-steps.test.ts`. script `[click a, spot b "question node"]` · run, then step back once · spotlight with label then none (test-plan #E11)
- [x] 2.4 Test: spot target missing — exemplar `packages/mockup-loop/site/__tests__/script-steps.test.ts`. `spot #missing` timeout 200 · run · `Step 2/2 "…" failed:` + selector, loop failed (test-plan #E12)

## 3. Ring line

- [x] 3.1 `kit.tsx` / `site.css`: `.mk-ring-line` child (inset -4px, 2px border by kind colour, radius 14px, z `2147482990`, `pointer-events: none`); remove `.mk-ring` outline rules; keep `.mk-no-rings .mk-ring { cursor: inherit }`; hide line under `.mk-no-rings`; `.mk-ring:focus-visible` no UA outline + 3px `--mk-accent` line (also under `.mk-no-rings`). Verify: tests 3.4-3.11 pass.
- [x] 3.2 Clamp: per-side inset clamped to clip ancestors' scroll-content boxes and the document content box; layout effect before first paint; recompute synchronously in ResizeObserver / MutationObserver callbacks; observers off with Highlights off. Verify: tests 3.4-3.7 pass.
- [x] 3.3 Rewrite outline assertions in `tests/e2e/mock-site/mock-site.spec.ts` (`:57-58`, `:77`, `:174`, `:371-384`) and `tests/e2e/live-preview/mock-site-opaque.spec.ts:45`; mockup-loop CHANGELOG entry. Verify: `npm run test:e2e:mock-site` green.
- [x] 3.4 Test: ring never moves layout — exemplar `tests/e2e/mock-site/mock-site.spec.ts`. ring lab S1/S2/S3 · Highlights on vs off · all element boxes equal; S2 scroll sizes equal (test-plan #F1)
- [x] 3.5 Test: line on top on all 4 sides — exemplar `tests/e2e/mock-site/mock-site.spec.ts`. ring lab · render · `elementFromPoint` at each side midpoint returns the line (test-plan #F2)
- [x] 3.6 Test: full-width part clamped — exemplar `tests/e2e/mock-site/mock-site.spec.ts`. S1 in 375 pane · render · line left >= 0, right <= 375, 4 sides drawn (test-plan #F3)
- [x] 3.7 Test: line follows scroll — exemplar `tests/e2e/mock-site/mock-player.spec.ts`. ringed card in scroll list · 5 wheel scrolls, per-frame samples · line encloses card or is cut with it (test-plan #F4)
- [x] 3.8 Test: line follows transform slide — exemplar `tests/e2e/mock-site/mock-player.spec.ts`. part sliding 300ms · per-frame samples · line encloses part (test-plan #F5)
- [x] 3.9 Test: keyboard focus emphasis — exemplar `tests/e2e/mock-site/mock-site.spec.ts`. ring · Tab, with Highlights on and off · 3px `--mk-accent` line, ring `outline-style: none` (test-plan #F6)
- [x] 3.10 Test: Highlights off hides lines — exemplar `tests/e2e/mock-site/mock-site.spec.ts` (Highlights block). rings · uncheck + reload · no line/badge/tip, cursor inherit, persisted (test-plan #F7)
- [x] 3.11 Test: line under sticky bar — exemplar `tests/e2e/mock-site/mock-site.spec.ts`. shell-pane ring under `.mk-bar` · scroll · `elementFromPoint` returns bar content (test-plan #F8)
- [x] 3.12 Test: perf loop duration — exemplar `packages/mockup-loop/src/mock-site/headless.mjs` run via `mock-check`. `2026-11-25-automation-inline-editor` before/after · `mock-check --loops 10` · mean loop duration within +5% (test-plan #P1)
- [x] 3.13 Test: perf first paint — exemplar `tests/e2e/mock-site/mock-site.spec.ts`. same page, 5 cold loads · paint entry median · within +5% of before (test-plan #P2)

## 4. Locate view

- [x] 4.1 `Site.tsx`: `LocateView` (outside the empty-search guard, before the overview), overview Locate cards, `PaneFrame` specs `<id>/locate[-phone]/proposed`; `PaneOnly` pseudo-frame (`phone` for `locate-phone`), body `mk-pane-locate` (zero canvas padding, caption overlays); fixed page size; iframe `max-width: none` with shell scale wrapper `k = min(1, column / width)`; `mkFind`/`mkFound` offsets x `k`; search keeps Locate-only matches; sidebar count unchanged. Verify: tests 4.4-4.10 pass.
- [x] 4.2 `Site.tsx`: Locate problems in the problem list, sidebar marker, title-row marker; section attrs `data-mk-locate-checked` / `data-mk-locate-problems`. Verify: test 4.11 passes.
- [x] 4.3 Reduced motion: one paused pane per Locate step at page size (scaled), last with spotlight. Verify: test 4.7 passes.
- [x] 4.4 Test: Locate pane scale — exemplar `tests/e2e/mock-site/mock-site.spec.ts`. Locate 1100x640, columns 1456/1100/900 · open `#<id>` · iframe width 1100, k 1/1/0.818, wrapper height 640k, no horizontal page scroll (test-plan #E8)
- [x] 4.5 Test: Locate order, refs, count — exemplar `tests/e2e/mock-site/mock-site.spec.ts`. Locate + 2 frames · open · DOM order locate,1,2; sidebar `2 frames`; first overview card `Locate` (test-plan #E9)
- [x] 4.6 Test: phone Locate pane — exemplar `tests/e2e/mock-site/mock-site.spec.ts`. phone Locate · open · `r-<id>/locate-phone`, iframe 375, `mk-pane-phone` (test-plan #E10)
- [x] 4.7 Test: reduced-motion Locate — exemplar `tests/e2e/mock-site/mock-player.spec.ts`. 4-step Locate, reduced motion · open · 4 step panes 1100 wide scaled, step 4 spotlight (test-plan #F9)
- [x] 4.8 Test: Locate walk plays — exemplar `tests/e2e/mock-site/mock-player.spec.ts`. Locate walk · one loop · captions 1/N..N/N, final spotlight, loop count +1 (test-plan #F10)
- [x] 4.9 Test: spotlight survives Highlights off — exemplar `tests/e2e/mock-site/mock-player.spec.ts`. final `spot` · uncheck Highlights · spotlight visible, ring lines hidden (test-plan #F11)
- [x] 4.10 Test: ring deep link into scaled Locate — exemplar `tests/e2e/mock-site/mock-site.spec.ts` (deep-link block). column 900 · open `#<id>/locate/proposed/<n>` · ring in viewport and highlighted (test-plan #F12)
- [x] 4.11 Test: Locate-only search hit — exemplar `tests/e2e/mock-site/mock-site.spec.ts` (search block). query matching a Locate caption only · type · mock listed, Locate pane rendered (test-plan #F13)
- [x] 4.12 Test: old mock shows NO LOCATE — exemplar `tests/e2e/mock-site/mock-site.spec.ts`. mock without Locate · open · problem list, sidebar entry, title row show `NO LOCATE`; frames render (test-plan #X5)

## 5. `mock-check <mock-id>`

- [x] 5.1 `headless.mjs` / `check.mjs`: bare-id path (wait for `data-mk-locate-checked`, id mismatch -> exit 2 `unknown mock <id>`; problems -> exit 1), run Locate (+ phone) and every scripted frame, per-pane summary with mean loop ms; usage `mock-check <mock-id | ref>`. Verify: tests 5.2-5.5 pass.
- [x] 5.2 Test: problems fail fast — exemplar `packages/mockup-loop/src/__tests__/mock-site-core.test.ts` (headless deps injection). page attr `NO LOCATE` · `mock-check <id>` · prints `NO LOCATE <id>`, exit 1, no pane run (test-plan #X1)
- [x] 5.3 Test: unknown id — exemplar as 5.2. site shows another id · `mock-check 2099-01-01-nope` · `unknown mock 2099-01-01-nope`, exit 2 (test-plan #X2)
- [x] 5.4 Test: frame script failure fails the id check — exemplar as 5.2. Locate ok, frame 2 fails 1/3 · `mock-check <id>` · per-pane lines with mean ms, exit 1 (test-plan #X3)
- [x] 5.5 Test: missing phone Locate — exemplar as 5.2. phone frame, no phone Locate · `mock-check <id>` · `NO PHONE LOCATE <id>`, exit 1 (test-plan #X4)

## 6. Skill, dashboard page and repo check

- [x] 6.1 `packages/mockup-loop/.pi/skills/frontend-mockup-loop/SKILL.md`: Locate rule for created/edited mocks (real shell, landing start, user steps, ends `spot`, phone Locate; new part -> proposed entry), pre-show `mock-check <id>`, first link `#<id>/locate` (first frame for untouched Locate-less mocks); no host names. Verify: test 6.7 passes.
- [x] 6.2 Spike: render real `ResizableSidebar` + session cards and `MobileShell` prop-driven with fixtures in a pane. Verify: throwaway pane renders them; outcome noted in design.md D7 (no stand-in; failure returns to planning).
- [x] 6.3 `mockups/_locate/dashboard-page.tsx` (desktop + phone shell; inputs `sessions`, `open`, `part`); alias `@locate` in `mockups/mock-site.config.ts`; `mockups/tsconfig.json` include `_*/**/*.tsx` + `paths` `@locate/*`; `mockups/AGENTS.md` header exception + row. Verify: tests 6.8-6.10 pass.
- [x] 6.4 `.pi/skills/frontend-mockup-loop-dashboard/SKILL.md` MOCKUP binding: Locate frames use `@locate`. Verify: skill text names the page.
- [x] 6.5 `scripts/check-mockups.mjs`: diff `AM` with source-file-only "modified", `_` helper skip (no `mock.tsx`, no `.html`), static `locate` / `phone` detection via `typescript` API, `NO LOCATE` / `NO PHONE LOCATE` / `LOCATE UNKNOWN` (supported shapes named). Verify: tests 6.11-6.14 pass.
- [x] 6.6 Add desktop + phone Locate frames to `openspec/changes/add-mock-locate-frame/mockups/2026-11-27-locate-frame-and-ring-layer/mock.tsx` on `@locate`. Verify: `mock-check 2026-11-27-locate-frame-and-ring-layer` exits 0.
- [x] 6.7 Test: skill text rule — exemplar `packages/mockup-loop/src/__tests__/extension.test.ts` (package text assertions). skill SKILL.md · grep · Locate rule, check line, first-link line present; no host names (test-plan #E13)
- [x] 6.8 Test: dashboard Locate desktop — exemplar `tests/e2e/mock-site/mock-player.spec.ts`. `@locate` page, 3 sessions, flow panel part · script clicks session 1 · 3 real sidebar entries; then `[data-testid="flow-dashboard"]` in view (test-plan #E14)
- [x] 6.9 Test: dashboard Locate phone — exemplar `tests/e2e/mock-site/mock-player.spec.ts`. phone Locate · click session row · `mobile-shell` `data-depth` 0 -> 1 (test-plan #E15)
- [x] 6.10 Test: helper dir not a mock — exemplar `packages/mockup-loop/src/__tests__/mock-site-core.test.ts` (discovery). `mockups/_locate/` present · discovery + `tsc -p mockups` · not listed, no invalid-id error, `@locate/*` resolves (test-plan #E16)
- [x] 6.11 Test: check-mockups Locate decision table — exemplar `scripts/__tests__/check-mockups.test.mjs`. six diff fixtures · `check-mockups --base` · `NO LOCATE`, `NO LOCATE`, nothing, nothing, nothing, `not a live mock: mockups/_board/` (test-plan #E5)
- [x] 6.12 Test: check-mockups static shapes — exemplar `scripts/__tests__/check-mockups.test.mjs`. five export shapes · static read · pass, pass, `LOCATE UNKNOWN`, `LOCATE UNKNOWN`, `NO LOCATE` (test-plan #E6)
- [x] 6.13 Test: check-mockups phone — exemplar `scripts/__tests__/check-mockups.test.mjs`. `phone: true` frame, no `locate.phone` · run · `NO PHONE LOCATE` (test-plan #E7)
- [x] 6.14 Test: check-mockups usage unchanged — exemplar `scripts/__tests__/check-mockups.test.mjs`. no `--base` · run · usage, exit 2 (test-plan #X6)

## 7. Manual verification and closeout

- [ ] 7.1 Manual: ring line legibility in dark, light and one palette on the 4 live mocks (test-plan: manual-only, #F14)
- [ ] 7.2 Manual: dashboard Locate walk reads as "how to get there" (test-plan: manual-only, #F15)
- [x] 7.3 `AGENTS.md` rows: `packages/mockup-loop/site/AGENTS.md`, `src/mock-site/AGENTS.md`, `scripts/AGENTS.md`, `mockups/AGENTS.md`. Verify: rows carry `See change: add-mock-locate-frame`.
- [x] 7.4 `npm run quality:changed` and full `npm test` green. Verify: command output. (Affected projects green: mockup-loop 187/187, check-mockups, mock-site e2e 90/90, live-preview mock-site specs 16/16. Unrelated, also red without this change: `z-layer-lint` baseline on client overlays; server/kb/mcp timing + replay tests under full-suite load.)
