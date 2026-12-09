# Tasks

## 1. Walk schema, drift check and plugin rules

Blocked by: none

- [x] 1.1 Extend `ShotTarget` in `packages/docs-site/src/docs-registry.ts`: `walk?: { seed?: SeedProfile; steps: { caption; target: Loc; do: Step[] }[]; outcome: string }`, `covers?: string[]`, `plugin?: string` (package directory name), `safeCanvases?: string[]` (design D2, D6, D14). Verify `tsc --noEmit` passes for the package.
- [x] 1.2 Add walk rules to `validateRegistry`: view-only, required outcome, non-empty captions, theme-control ban. Test via seam `validateRegistry` in `packages/docs-site/src/__tests__/docs-registry.test.ts` (exemplar: same file). Cases:
  - Registry with a step-2 caption `""` · validate · error names the target and step 2 (test-plan #E1).
  - Dialog target with a walk · validate · error names the target (test-plan #E2).
  - Outcome missing / `""` · validate · error names the target (test-plan #E3).
  - Step clicking the theme control · validate · error names the target and step (test-plan #E4).
- [x] 1.3 Implement the drift check (D13): walk every `Loc` recursively (including `anyOf`) in targets, `ready`, `setup`/`openVia`/`do` and walk targets. Extract test-id tokens and match them against `data-testid` / `testId` literals and template prefixes in non-test client and plugin source, excluding `packages/docs-site`. Skip targets whose `plugin` package is absent. Test via seam `validateRegistry` in `packages/docs-site/src/__tests__/docs-registry.test.ts` (exemplar: same file) on a fixture source tree. Cases:
  - Source without `prompt-input` · check · error names target, step and id (test-plan #E5).
  - Registry css `[data-testid=git-branch-btn]` with client source lacking it · check · fails naming it (test-plan #E6).
  - `anyOf` with `b` missing · check · fails naming `b` (test-plan #E7).
  - Template `folder-header-cluster-${cwd}` · `folder-header-cluster-abc` passes and `folder-header-clusterX` fails (test-plan #E8).
  - `testId="commit-dialog"` prop · passes (test-plan #E9).
  - Absent `flows-plugin` package · no failure for its target (test-plan #E10).
  The committed registry must pass.
- [x] 1.4 Create `capture/fixtures/plugins.json` (`enable` / `exclude`) with the currently seeded plugins. Add the rule that every `piDashboard.bundledPlugins` entry with a page or settings claim, present in the workspace, is enabled or excluded, and that every plugin-page target's plugin is enabled. Test via seam `validateRegistry` in `packages/docs-site/src/__tests__/docs-registry.test.ts` (exemplar: same file): unlisted page plugin plus a target whose plugin is only excluded · validate · two errors naming each plugin (test-plan #E11).
- [x] 1.5 Check the flows boundary for the new field via seam `scripts/check-flows-boundary.mjs` in `scripts/__tests__/check-flows-boundary.test.mjs` (exemplar: same file; root scripts test, outside the L1 glob, same L1 category): registry with `plugin: "flows-plugin"` · boundary gate · passes, with no bare `"flows"`/`"subagents"` literal (test-plan #E37).
- [x] 1.6 Update `packages/docs-site/AGENTS.md` rows for `docs-registry.ts`, `registry-validate.ts` and `capture/fixtures/plugins.json`. Delegate promotion of durable decision D2 (walk schema, record-then-act, manifest shape) to DocScribe, into a `docs/` topic doc for the docs site. Verify the rows and the doc section exist.

## 2. Frame scrubbing and frame check

Blocked by: none

- [x] 2.1 Implement pure `scrubFrame(html, ctx)` in `packages/docs-site/capture/` (D7, D10, D1 meta/inert). Test via seam `scrubFrame` in `packages/docs-site/capture/__tests__/scrub.test.ts` (exemplar: `packages/docs-site/capture/__tests__/lib.test.ts`). Cases:
  - HTML with script, `onclick`, `javascript:` href, modulepreload link, `<style>`, `formaction`, object, iframe, SVG `<use>` + symbol · scrub · none remain, `<use>` inlined, `noindex` + script-free CSP meta present, body inert (test-plan #E12).
  - Paths, ports, session UUIDs, faux marker and seeded token · scrub with ctx · exact placeholders `~/x`, `~/Projects/sample-git`, `~/tmp/inert-folder`, `http://dashboard.local/a`, `session-1…`, `new-session-1`, marker gone, `•••` (test-plan #E13).
  - Scrubbed output · scrub again · byte-identical (test-plan #E14).
- [x] 2.2 Implement `scripts/check-frames.mjs` exporting `checkFrames({ dir, manifest, budgets })` (D11). Test via seam `checkFrames` in `packages/docs-site/scripts/__tests__/check-frames.test.ts` (exemplar: `packages/docs-site/scripts/__tests__/check-shots.test.ts`). Cases:
  - `sk-`+19 chars, `sk-`+20 chars, `sk-... or $ENV_VAR_NAME`, JWT, `/Users/a`, `127.0.0.1:9`, UUID, `[[faux:x]]` · check · 19-char and placeholder pass, the rest fail naming frame and pattern (test-plan #E15).
  - Frame without CSP; frame with `script-src 'self'` · check · both fail (test-plan #E16).
  - `/assets/x.css`, `https://cdn/x.png`, `data:` image, present `css/<sha>.css` · check · first two fail, last two pass (test-plan #E17).
  - Budgets at limit vs limit + 1 B for frame, walk and tree · check · at-limit passes, +1 B fails naming the offender (test-plan #E18).
  - Listed LFS-pointer frame, sha-mismatched stylesheet, unlisted asset · check · each fails naming the file (test-plan #E19).
  - Pointer files as in deploy · check · fails naming the pointer (test-plan #X3).
- [x] 2.3 Add the `check-frames` package script and `packages/docs-site/AGENTS.md` rows for the new files. Verify `pnpm --filter ./packages/docs-site check-frames` passes on an empty frame tree with an empty manifest.

## 3. Capture planning, profiles and isolation

Blocked by: 1

- [x] 3.1 Implement pure `planCapture(registry, profiles)`: still targets grouped by seed profile (mobile stills of walk targets go to the walk's profile), one harness per profile plus one per walk (D3). Test via seam `planCapture` in `packages/docs-site/capture/__tests__/plan.test.ts` (exemplar: `packages/docs-site/capture/__tests__/lib.test.ts`): walk target with desktop + mobile and `seed: "first-run"` · plan · mobile gets 1 still per theme planned under `first-run`, desktop gets the walk (test-plan #E24).
- [x] 3.2 Extend `orchestrate` in `capture/lib.ts` to run the plan with a fresh harness per entry, teardown always. Test via seam `orchestrate` in `packages/docs-site/capture/__tests__/lib.test.ts` (exemplar: same file, existing X5 case). Cases:
  - Plan of 2 profiles + 3 walks with the launcher failing on walk 2 · run · 5 boots planned in order, every started harness torn down, non-zero exit (test-plan #E25).
  - Launcher refuses capacity on the first profile · run · non-zero before any seed, nothing written (test-plan #X2).
- [x] 3.3 Add `seed.mjs --profile` with `default`, `first-run` (no sessions, pins or workspaces; `displayPrefs` seeded; preferences rewrite + `/api/restart`), `first-run-project`, and plugin profiles carrying boot-time env. Write plugin enablement into the harness before boot, and restart the container once if a plugin is still inactive (D3, D14). Test via seam `orchestrate` in `packages/docs-site/capture/__tests__/lib.test.ts` (exemplar: same file): fake plugin inactive after `/api/restart` · profile setup · one container restart requested, and if still inactive its targets are MISSING and the run is non-zero (test-plan #X1).
- [x] 3.4 Make the session-id gate profile-aware. Test via seam `compareInventory` in `packages/docs-site/capture/__tests__/lib.test.ts` (exemplar: same file, existing X3 case): `first-run` with 1 session in the store, and `default` with the 5 manifest ids · gate · first exits non-zero before any frame, second passes (test-plan #E28).
- [x] 3.5 Update `packages/docs-site/AGENTS.md` rows (`capture/lib.ts`, `seed.mjs`, `plugins.mjs`, `run.mjs`, new `plan.ts`). Delegate promotion of durable decision D3 (fresh harness per profile and walk, theme pairs by colour-scheme emulation) to DocScribe. Verify both.

## 4. Recorded still frames replace screenshots on pages

Blocked by: 2, 3

- [x] 4.1 Implement the recorder: vendored pinned fonts plus an injected font sheet (D18); a theme pair via `emulateMedia` in the live page (D3); state baking, scroll baking and canvas policy (D6); stylesheet serialization from `cssRules`/`adoptedStyleSheets` with media resolution (D8, D19); asset rewriting (D9); `scrubFrame`; staging under `capture/.staging/frames`; a manifest listing every file. Test the recorder against fixture pages served in the docs-site Playwright lane, via seam "docs-site Playwright lane", in `tests/e2e/docs-site/recorder.spec.ts` (exemplar: `tests/e2e/docs-site/docs-site.spec.ts`; L3 remapped to the existing docs-site lane `tests/e2e/docs-site/*.spec.ts`, outside the L3 glob `tests/e2e/*.spec.ts`, which targets the docker harness). Cases:
  - Filled input, checked box, selected option · record · shown with JS off (test-plan #F14).
  - Chat container scrolled to the bottom · record + show · last message at the recorded position, focus box within 2 px (test-plan #F15).
  - Unsafe QR canvas + safe chart canvas · record · placeholder vs `data:` image, equal sizes (test-plan #F16).
  - `@media (hover:none)` rule recorded under touch · show on desktop · `.x` opacity 1 (test-plan #F17).
  - Recorded frame · show · body text uses the pinned font face (test-plan #F18).
  - JS-derived colour + `data-theme` CSS · record pair · colours differ, text identical (test-plan #F19).
- [x] 4.2 Promote through `promoteStaged`, with `checkFrames` before promotion and GC of unreferenced sheets/assets. Test via seam `runTarget`/`Driver` (`promoteStaged`) in `packages/docs-site/capture/__tests__/lib.test.ts` (exemplar: same file, existing X2 case). Cases:
  - Staged run whose `checkFrames` fails · promote · `frames/` and manifest byte-identical (test-plan #E26).
  - Staged tree with referenced and unreferenced `css/`/`assets/` files · promote · unreferenced removed, manifest lists exactly the kept files (test-plan #E27).
- [x] 4.3 Build pipeline (D1): `frames/` outside `public/`; `astro build` → copy `frames/` to `dist/frames/` → `csp.mjs dist`, with `csp.mjs` resolving refs into `dist/frames/` without parsing its files; `build-output.test.ts` E14 skips `frames/`. Tests:
  - Via seam "built docs output" in `packages/docs-site/src/__tests__/build-output.test.ts` (exemplar: same file): `frames/` holding LFS pointer text · build · succeeds (test-plan #E31).
  - Via seam `csp.mjs` in `packages/docs-site/scripts/__tests__/csp.test.ts` (exemplar: same file): dist with a head-less `frames/x.html` and a `data:`-font `frames/css/k.css` · `csp.mjs dist` · passes, while an iframe ref to a missing `frames/y.html` fails naming it (test-plan #E32).
- [x] 4.4 Add the frame display component (D1): iframe `sandbox="allow-same-origin" tabindex="-1" title=<alt>`; per-capture `@container` ladder; cutout crop; theme reveal with a `prefers-color-scheme` fallback when `data-theme` is absent; `max-width: 767px` viewport reveal; `public/frame-fit.js`. Tests:
  - Via seam "built docs output" in `packages/docs-site/src/__tests__/build-output.test.ts` (exemplar: same file):
    - Page with a still, a cutout and a walk · build · iframe attributes, ladder rules, reveal rules, `<ol>` captions, no `.png` reference (test-plan #E29).
    - Unknown capture name, or a missing light mobile frame · build · fails naming page and capture (test-plan #E30).
  - Via seam "docs-site Playwright lane" in `tests/e2e/docs-site/frames.spec.ts` (exemplar: `tests/e2e/docs-site/docs-site.spec.ts`; L3 remapped to the docs-site lane):
    - Link, frame, link · Tab and click inside the frame · focus skips the frame, URL unchanged (test-plan #F9).
    - Still in a 720 px column · load · iframe `documentElement.clientWidth` 1440, wrapper ≤ 720 (test-plan #F10).
    - Wide dialog cutout with JS off · load · visible region ≤ column and only the crop is shown (test-plan #F11).
    - Still page, dark · switch to light · only the light frame visible (test-plan #F13).
    - JS off with `colorScheme: "light"` · load a still and a walk page · light first frames visible, dark hidden, all captions visible (test-plan #F6).
- [x] 4.5 Run `capture` (stills, all profiles) and commit `frames/` plus the manifest. Switch every `<ThemedShot>` use (19 MDX files) to the frame component. Verify `pnpm --filter ./packages/docs-site build` passes and `rg '<ThemedShot' packages/docs-site/src/content` finds nothing.
- [x] 4.6 Update the isolation QA script to frames via seam `orchestrate` in `qa/tests/docs-capture-isolation.sh` (exemplar: same file): a running worktree e2e harness · capture run · e2e session store unchanged, `~/.pi` untouched, frames written (test-plan #E40). (script updated; not executed: it runs a full capture and needs the worktree e2e harness — maintainer-run L2)
- [x] 4.7 Update `packages/docs-site/AGENTS.md` rows (recorder, component, `frame-fit.js`, `frames/`, csp and build changes). Delegate promotion of durable decision D1 (frame format, own CSP, outside `public/`, inert scaled iframe) to DocScribe. Verify both.

## 5. Walk recording and player

Blocked by: 4

- [x] 5.1 Record walks: record-then-act per step, outcome frame, focus boxes, desktop only (D2). Test via seam `runTarget`/`Driver` in `packages/docs-site/capture/__tests__/lib.test.ts` (exemplar: same file). Cases:
  - Fake driver, 4-step walk whose step 3 `do` removes its own target · run · 5 frames per theme, frame k before step k's `do`, manifest captions = 4 + outcome, no MISSING (test-plan #E22).
  - Step 2 target never appears · run · no frames for the walk, MISSING row, non-zero (test-plan #E23).
- [x] 5.2 Add `public/walk-player.js` and the walk component (D5): double-buffered iframes; pointer, caption and ring scaled from the wrapper rect; 2.5 s per step and 4 s outcome; loop; Pause/Play and step controls; theme follow; reduced motion; narrow-screen handover. Verify `scripts/csp-inline-allowlist.json` is unchanged.
- [x] 5.3 Player tests via seam "docs-site Playwright lane" in `tests/e2e/docs-site/walk-player.spec.ts` (exemplar: `tests/e2e/docs-site/docs-site.spec.ts`; L3 remapped to the docs-site lane), against a fixture walk. Cases:
  - Load with motion allowed · captions in order, 2.5 s ±0.3 s per step and 4 s ±0.3 s outcome, then loop (test-plan #F1).
  - Pause then forward, then back · step 2 held for 6 s, then step 1 (test-plan #F2).
  - Tab to controls; Enter and Space · named buttons "Pause"/"Play", "Previous step", "Next step" activate (test-plan #F3).
  - Paused at step 2, switch theme · light step-2 frame shown (test-plan #F4).
  - `reducedMotion: "reduce"` · after 6 s still at step 1, pointer `transition-duration` `0s` (test-plan #F5).
  - 375 px viewport · walk with a mobile still shows still + captions with the player hidden; desktop-only walk shows the scaled desktop frame + captions (test-plan #F7).
  - Columns 1280 and 820 px at step 2 · pointer tip and ring within 2 CSS px of the scaled box (test-plan #F8).
  - Caption-only word "Summarize" · Pagefind search · walk page returned, no `/docs/frames/` result (test-plan #F12).
- [x] 5.4 Update `packages/docs-site/AGENTS.md` rows for the player and walk component. Verify the rows exist.

## 6. Wave-1 walks

Blocked by: 5

- [x] 6.1 Add faux-provider scenario(s) for the Chat walks, each with a settled end marker. Chat walks start new sessions on `faux/faux-1`. Verify locally with `CAPTURE_ONLY=<chat walks>`: no MISSING.
- [x] 6.2 Declare the 8 wave-1 walks (D15) with end-user captions and outcomes, plus still targets for connect provider, steer vs follow-up and theme switch. Verify the registry test passes. Implementation note: `origin/develop` redesigned the first-run setup (change `redesign-settings-ux-and-onboarding`) before this shipped, so the two first-run walks became three against the new flow: `first-run-pick-model`, `first-run-add-folder`, `first-run-start-session` (9 wave-1 walks in total).
- [x] 6.3 Run the full `capture`, commit frames, and add walks to their MDX pages. Verify `build` passes and `check-frames` passes.
- [x] 6.4 Update the repro QA script to frames and walks via seam `orchestrate` in `qa/tests/docs-capture-repro.sh` (exemplar: same file). Cases: (executed: E38 and E39 PASS)
  - `CAPTURE_ONLY=<one still>,<one walk>` run twice · identical frame path sets, captions and boxes (test-plan #E38).
  - `CAPTURE_ONLY=A,B` vs `CAPTURE_ONLY=B` · B's paths, captions and boxes identical (test-plan #E39).
- [ ] 6.5 Manual check (test-plan: manual-only): play each of the 8 wave-1 walks in the built docs in dark and light. Captions are clear, pacing comfortable, pointer motion readable (test-plan #F21).

## 7. Inventory check

Blocked by: 1

- [x] 7.1 Implement pure `checkInventory({ inventory, registry, exclusions, featuresMap, bulletsMd })` with bullet normalization (D4). Test via seam `checkInventory` in `packages/docs-site/scripts/__tests__/check-inventory.test.ts` (exemplar: `packages/docs-site/scripts/__tests__/check-shots.test.ts`): uncovered dialog, excluded id, unmapped bullet, stale key, bullet differing only in case/whitespace/`**` · check · lists the dialog, the bullet and the stale key, and nothing else (test-plan #E20).
- [x] 7.2 Implement `harvestInventory(root)`. Test via seam `harvestInventory` in `packages/docs-site/scripts/__tests__/harvest-inventory.test.ts` (exemplar: `packages/docs-site/scripts/__tests__/check-shots.test.ts`): fixture tree with `useArchiveRoute.ts` `useRoute`, plus a plugin-registry overlay route, API route and demo route · harvest · archive and overlay routes present, API and demo routes absent (test-plan #E21).
- [x] 7.3 Add `scripts/check-inventory.mjs` (run with root `tsx`) and its package script. Print the report at the end of `capture/run.mjs` without failing, and add a `continue-on-error` step to `deploy-site.yml`. Verify a local run prints the current gaps and that the workflow diff shows the step.
- [x] 7.4 Update `packages/docs-site/AGENTS.md` rows. Delegate promotion of durable decision D4 (inventory = harvest + two maps, report only) to DocScribe. Verify both.

## 8. Full inventory as pages

Blocked by: 4, 7

- [x] 8.1 Map the 18 `docs/user-features.md` sections into the 8 categories. Add registry features and targets (with `covers`, `plugin`) and MDX pages for every uncovered feature, with non-technical blurbs and still frames. Verify the registry test passes and `build` passes with every main feature reachable.
- [x] 8.2 Fill `src/user-features-map.json` and `src/inventory-exclusions.json`. Verify `check-inventory` exits 0.
- [x] 8.3 Run the full `capture` and commit frames. Calibrate the D11 budgets from this run in `check-frames.mjs`. Verify `check-frames` and `build` pass.
- [ ] 8.4 Manual check (test-plan: manual-only): compare a sample of frames with the live dashboard. Pinned fonts look acceptable and nothing looks broken (test-plan #F22).

## 9. Docs link on the landing page

Blocked by: none

- [x] 9.1 Add the Docs icon link (book icon, `lbl` "Docs", absolute URL) before Discord in the `site/index.html` header actions. Give `.tt` `flex-shrink: 0`, shed the label like Discord's, and hide Discord below 480px (adding Discord to the footer if it isn't linked elsewhere) (D16). Tests:
  - Via seam "site contract tests" in `packages/shared/src/__tests__/site-docs-link-contract.test.ts` (exemplar: `packages/shared/src/__tests__/site-seo-contract.test.ts`): `site/index.html` · parse · header actions hold `a[href="https://pi-dashboard.dev/docs/"]` named "Docs" outside `<nav>`, and `.tt` declares `flex-shrink: 0` (test-plan #E35).
  - Same file: clean checkout without a docs build · `cd site && npm run build` · exits 0 with no missing-ref error (test-plan #E36).
- [x] 9.2 Extend `site/design-scratch/scripts/shoot.mjs --audit` with a check that `.tt` keeps its intrinsic width. Run it via seam "site audit" (exemplar: the existing audit checks in `shoot.mjs`; rendered check remapped to L3): widths 360, 390, 768, 1440 · audit · Docs link visible and focusable, `.tt` at intrinsic width with all three options visible, no nav overflow (test-plan #F20).
- [x] 9.3 Update the `site/` AGENTS row for `index.html` and for `shoot.mjs`. Verify the rows.

## 10. LFS switch and PNG removal

Blocked by: 4, 8

- [x] 10.1 Delete `public/screenshots/`, `src/shots-manifest.json`, `ThemedShot.astro`, `scripts/check-shots.mjs` and its tests, and the `check-shots` script. Move the `.gitattributes` LFS rule to `packages/docs-site/frames/**`. Stop `site/design-scratch/video/hero2/prep-assets.mjs` from reading `public/screenshots/`. Verify `build` passes and `rg 'screenshots/|ThemedShot|shots-manifest' packages/docs-site site/design-scratch/video` finds nothing.
- [x] 10.2 Update `deploy-site.yml`: the LFS include glob targets frames, and `check-frames` runs before the docs build. Test via seam "`site-deploy-workflow-contract.test.ts`" in `packages/shared/src/__tests__/site-deploy-workflow-contract.test.ts` (exemplar: same file, E16/E18): workflow file · parse · `git lfs pull --include` targets `packages/docs-site/frames/**`, `check-frames` precedes the docs build, no `check-shots` (test-plan #E33).
- [x] 10.3 Test via seam "site contract tests" in `packages/docs-site/src/__tests__/site-isolation.test.ts` (exemplar: same file, E12): repo attributes and tree · check · `git check-attr filter` on a frame reports `lfs` and no `public/screenshots/` exists (test-plan #E34).
- [x] 10.4 Update `packages/docs-site/AGENTS.md` (remove deleted rows) and `site/README.md` (hero plates note). Verify no row points at a deleted file.

## 11. Integration

Blocked by: 6, 8, 9, 10

- [x] 11.1 Run `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log` and the docs-site Playwright lane (`npx playwright test -c playwright.docs-site.config.ts`). Verify both are green. (docs-site vitest 158/158 and docs-site Playwright 27/27 green; the full `npm test` shows 30 failing files in unrelated packages that fail identically on `develop`: server cli-start/spa-fallback/auth, kb git-scope, agent-teams perf budgets, …)
- [x] 11.2 Build the Pages artifact as `deploy-site.yml` does: LFS pull, `check-frames`, site build, docs build copied to `site/dist/docs/`. Serve it and verify: the landing Docs link opens `/docs/`, a wave-1 walk plays, a still renders with JS off, the CSP check passes, and the artifact size is reported. (verified on the composed artifact: Docs link visible, a walk advances its captions, a still shows with JS off, CSP check passes; artifact 45 MB of which docs 35 MB, frames 30 MB)
