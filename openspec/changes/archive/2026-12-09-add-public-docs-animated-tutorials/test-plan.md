# Test Plan — add-public-docs-animated-tutorials

Stage: design   Generated: 2026-12-08

Hard gate: two gaps were resolved with the user before writing — pointer/ring tolerance (2 CSS px) and auto-play dwell (2.5 s per step, 4 s outcome). No open clarifications.

Level notes:
- L1 = vitest, `packages/*/**/__tests__/*.test.ts`.
- L2 = `qa/tests/*.sh` (docker capture runs).
- L3 = Playwright. Docs-site rows run in the existing docs-site lane `tests/e2e/docs-site/*.spec.ts` (`playwright.docs-site.config.ts`, serves built `dist/`, no docker harness). That path is outside the configured L3 glob `tests/e2e/*.spec.ts`; the remap is stated in each folded task.
- The landing-header row runs in the site audit driver (`site/design-scratch/scripts/shoot.mjs --audit`), a rendered check remapped to L3.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | walk: captioned walk | EP | L1 | automated | registry with a walk whose step 2 caption is `""` | `validateRegistry` | error names the target and step index 2 |
| E2 | walk: walk on cutout rejected | decision-table | L1 | automated | `kind: "dialog"` target declaring a walk | `validateRegistry` | error names the target |
| E3 | walk: outcome required | EP | L1 | automated | walk with `outcome` missing; walk with `outcome: ""` | `validateRegistry` | error names the target in both cases |
| E4 | walk: theme control banned | decision-table | L1 | automated | walk step `do: [{ click: { testid: <theme control test id> } }]` | `validateRegistry` | error names the target and step |
| E5 | drift: removed test id | EP | L1 | automated | fixture source tree without `prompt-input`; walk step targets `prompt-input` | drift check | error names the target, step and `prompt-input` |
| E6 | drift: registry text does not satisfy | EP | L1 | automated | registry css loc `[data-testid=git-branch-btn] >> nth=0`; fixture client source lacks `git-branch-btn` | drift check | fails naming the target and `git-branch-btn` (the registry's own text is not counted) |
| E7 | drift: recursive anyOf | EP | L1 | automated | `{ anyOf: [{ testid: "a" }, { testid: "b" }] }`; source has `a` only | drift check | fails naming `b` |
| E8 | drift: template prefix | BVA | L1 | automated | source `data-testid={`folder-header-cluster-${cwd}`}`; registry `folder-header-cluster-abc`, and `folder-header-clusterX` | drift check | first passes; second fails |
| E9 | drift: testId prop | EP | L1 | automated | source `testId="commit-dialog"` only | drift check on target `commit-dialog` | passes |
| E10 | drift: absent plugin skipped | decision-table | L1 | automated | target `plugin: "flows-plugin"`; workspace without `packages/flows-plugin` | drift check + plugin rule | no failure for that target |
| E11 | plugin enable/exclude | decision-table | L1 | automated | bundled plugin with a page claim absent from `plugins.json`; plugin-page target whose plugin is only in `exclude` | `validateRegistry` | two errors naming each plugin |
| E12 | frames: no active content | EP | L1 | automated | HTML with `<script>`, `onclick`, `href="javascript:x"`, `<link rel="modulepreload">`, `<style>`, `<button formaction>`, `<object>`, `<iframe>`, `<svg><use href="#i">` + symbol | `scrubFrame` | none of them remain; `<use>` replaced by symbol content; `noindex` + script-free CSP meta present; `<body inert>` |
| E13 | frames: scrubbed values | EP | L1 | automated | text and attributes containing `/home/pi/x`, `/fixtures/sample-git`, `/tmp/inert-folder`, `http://localhost:18432/a`, fixture session UUIDs in manifest order, a walk-created UUID, `[[faux:chat-basic]]`, seeded token value | `scrubFrame(ctx)` | `~/x`, `~/Projects/sample-git`, `~/tmp/inert-folder`, `http://dashboard.local/a`, `session-1`/`session-2`…, `new-session-1`, marker gone, `•••` |
| E14 | frames: scrub stable | invariant | L1 | automated | output of E13 | `scrubFrame` applied again | byte-identical |
| E15 | denylist | BVA | L1 | automated | frames containing `sk-` + 19 chars, `sk-` + 20 chars, `sk-... or $ENV_VAR_NAME`, a JWT, `/Users/a`, `127.0.0.1:9`, a UUID, `[[faux:x]]` | `checkFrames` | 19-char and placeholder pass; every other value exits non-zero naming frame and pattern |
| E16 | frames: own CSP | decision-table | L1 | automated | frame without CSP meta; frame whose CSP has `script-src 'self'` | `checkFrames` | both exit non-zero naming the frame |
| E17 | frames: confined resources | EP | L1 | automated | frame referencing `/assets/x.css`, `https://cdn/x.png`, `data:image/png;base64,…`, `css/<sha>.css` (present) | `checkFrames` | first two fail; last two pass |
| E18 | frame budgets | BVA | L1 | automated | frame of 300 KB and 300 KB + 1 B; walk of 3 MB and 3 MB + 1 B; tree of 80 MB and 80 MB + 1 B (budgets injected) | `checkFrames` | at-limit passes; +1 B fails naming the offender |
| E19 | frame integrity | EP | L1 | automated | listed frame as LFS pointer; listed stylesheet with sha mismatch; unlisted file in `assets/` | `checkFrames` | each exits non-zero naming the file |
| E20 | inventory: maps | decision-table | L1 | automated | inventory id `dialog:NewThingDialog` uncovered; id in exclusions; bullet unmapped; map key for a removed bullet; bullet differing only in case/whitespace/`**` from its key | `checkInventory` | lists the dialog, the unmapped bullet and the stale key; excluded id and normalized bullet not listed |
| E21 | inventory: harvest | EP | L1 | automated | fixture tree with `useRoute("/folder/:encodedCwd/openspec/archive")` in `lib/nav/useArchiveRoute.ts`, plugin-registry entries: `shell-overlay-route`, an `/api/plugins/x` route, a demo-plugin route | harvest | archive route and overlay route present; API and demo routes absent |
| E22 | record-then-act | state-transition | L1 | automated | fake `Driver`; walk of 4 steps whose step 3 `do` removes its own target | `runTarget` | 5 frames per theme; frame k captured before step k's `do`; manifest captions = 4 step captions + outcome; no MISSING |
| E23 | unreachable step | fault-injection (abort) | L1 | automated | fake `Driver` where step 2 target never appears | `runTarget` | no frame files for the walk; MISSING row; non-zero result |
| E24 | mobile still of walk target | decision-table | L1 | automated | walk target with `viewports: ["desktop","mobile"]`, `seed: "first-run"` | capture planning | mobile: 1 still per theme, planned in the `first-run` profile; desktop: animated walk |
| E25 | fresh harness per profile/walk | state-transition | L1 | automated | plan with 2 still profiles and 3 walks; launcher fake fails on walk 2 | `orchestrate` | 5 boots planned in order; after failure every started harness torn down; exit non-zero |
| E26 | keep last good | fault-injection (abort) | L1 | automated | staged run whose `checkFrames` fails | `promoteStaged` | `frames/` and manifest byte-identical to before |
| E27 | sheet/asset GC | EP | L1 | automated | staged tree with referenced and unreferenced `css/` and `assets/` files | promotion | unreferenced removed, referenced kept, manifest lists exactly the kept files |
| E28 | session-id gate per profile | decision-table | L1 | automated | `first-run` profile with 1 session in store; `default` with the 5 manifest ids | inventory gate before capture | first exits non-zero before any frame; second passes |
| E29 | frame component markup | EP | L1 | automated | built docs page with a still, a cutout and a walk | `astro build` (build-output test) | iframe has `sandbox` without `allow-scripts`, `tabindex="-1"`, `title`=alt; per-capture `@container` rules exist; theme + `prefers-color-scheme` fallback + `max-width: 767px` reveal rules exist; captions are `<ol><li>`; no `.png` reference |
| E30 | unknown/incomplete capture | EP | L1 | automated | page using an unknown capture name; capture whose light mobile frame is missing in the manifest | docs build | fails naming page and capture |
| E31 | build without hydration | fault-injection | L1 | automated | `frames/` populated with LFS pointer text files | docs build (`astro build` + copy + `csp.mjs`) | succeeds; E14 assertions skip `frames/` |
| E32 | csp.mjs vs frames | EP | L1 | automated | dist with `frames/x.html` lacking `<head>` and `frames/css/k.css` with a `data:` font | `csp.mjs dist` | passes; a page iframe ref to a missing `frames/y.html` fails naming it |
| E33 | deploy workflow | EP | L1 | automated | `.github/workflows/deploy-site.yml` | workflow contract test | `git lfs pull --include` targets `packages/docs-site/frames/**`; `check-frames` step precedes the docs build; no `check-shots` |
| E34 | LFS + isolation | EP | L1 | automated | repo `.gitattributes`; `packages/docs-site` tree | site-isolation test | `git check-attr filter` on a frame = `lfs`; no `public/screenshots/` |
| E35 | landing link markup | EP | L1 | automated | `site/index.html` | site contract test | header actions contain `a[href="https://pi-dashboard.dev/docs/"]` with accessible name "Docs" outside `<nav>`; `.tt` declares `flex-shrink: 0` |
| E36 | site build independent | EP | L1 | automated | clean checkout, `packages/docs-site` not built | `cd site && npm run build` | exits 0; no missing-ref error for the Docs link |
| E37 | flows boundary | EP | L1 | automated | registry with `plugin: "flows-plugin"` | `scripts/check-flows-boundary.mjs` test | passes (no bare `"flows"`/`"subagents"` literal) |
| E38 | deterministic capture | invariant | L2 | automated | `CAPTURE_ONLY=<one still>,<one walk>` | capture run twice | identical frame path sets, captions and focus/crop boxes in both manifests |
| E39 | walk isolation | invariant | L2 | automated | walks A (creates project) and B (lists projects) | capture `CAPTURE_ONLY=A,B` vs `CAPTURE_ONLY=B` | B's paths, captions and boxes identical |
| E40 | no real data / own harness | state-transition | L2 | automated | running e2e harness for the worktree | capture run | e2e harness session store unchanged; `~/.pi` untouched; frames written |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | player advances | state-transition | L3 | automated | fixture walk (3 steps + outcome) in built docs | load page, motion allowed | captions `1/3`→`2/3`→`3/3`→outcome in order; each step 2.5 s ±0.3 s, outcome 4 s ±0.3 s; then `1/3` again |
| F2 | pause and step | state-transition | L3 | automated | playing walk at step 1 | Pause, then step forward; then step back | after forward: step 2 frame + caption, no further advance for 6 s; after back: step 1 |
| F3 | keyboard | EP | L3 | automated | walk page | Tab to controls; Enter on Pause; Space on forward | three buttons focusable with names "Pause"/"Play", "Previous step", "Next step"; both keys activate |
| F4 | theme follow | state-transition | L3 | automated | walk paused at step 2, dark | switch docs theme to light | step 2 still shown; visible frame `src` is the light step-2 file |
| F5 | reduced motion | decision-table | L3 | automated | `reducedMotion: "reduce"` | load page, wait 6 s | still at step 1; pointer computed `transition-duration` = `0s`; changes only on step controls |
| F6 | no JS | decision-table | L3 | automated | `javaScriptEnabled: false`, `colorScheme: "light"` | load walk page and a still page | light first frame visible, dark hidden; all captions visible as text |
| F7 | narrow screen | decision-table | L3 | automated | 375 px viewport; walk with mobile still; desktop-only walk | load each | first: mobile still + captions, player hidden; second: scaled desktop frame + captions, iframe content width 1440 |
| F8 | pointer placement | BVA | L3 | automated | fixture walk with known focus box; columns 1280 and 820 px | step to step 2 | pointer tip and ring edges within 2 CSS px of the scaled box at both widths |
| F9 | frame inert | EP | L3 | automated | page: link, frame, next link | Tab from first link; click inside frame | focus goes to the next link (never inside the frame); frame URL unchanged after click |
| F10 | scale not reflow | EP | L3 | automated | still in an 720 px column | load | iframe document `documentElement.clientWidth` = 1440; wrapper width ≤ 720 |
| F11 | cutout no JS | EP | L3 | automated | dialog cutout with crop wider than column, JS off | load | visible region width ≤ column; region shows only crop (pixel outside crop not rendered — wrapper clips at crop bounds) |
| F12 | search | EP | L3 | automated | caption-only word "Summarize" in a walk | Pagefind search "Summarize" | walk page returned; no `/docs/frames/` URL in results |
| F13 | still theme swap | state-transition | L3 | automated | still page, dark | switch to light | only the light frame visible |
| F14 | state baking | EP | L3 | automated | fixture page: filled input "Summarize this repo", checked box, selected option | recorder serializes | frame shows the value, checked and selected state with JS off |
| F15 | scroll baking | EP | L3 | automated | fixture chat container scrolled to bottom; focus box on last message | record + show frame | last message visible at the recorded position; focus box overlaps it within 2 px |
| F16 | canvas | decision-table | L3 | automated | fixture with a QR canvas (unsafe) and a chart canvas listed in `safeCanvases` | record | QR → placeholder of equal size; chart → `<img src="data:…">` of equal size |
| F17 | media resolution | EP | L3 | automated | fixture rule `@media (hover:none){.x{opacity:1}}` recorded with touch emulation | show frame in desktop browser | `.x` computed opacity 1 |
| F18 | pinned fonts | EP | L3 | automated | recorded frame | show frame | computed font of body text resolves to the pinned font face (document.fonts check loaded) |
| F19 | theme pair | invariant | L3 | automated | fixture page using `useThemeContext()`-style JS colour + `data-theme` CSS | record pair via `emulateMedia` | dark and light frames differ in the JS-derived colour; DOM text content identical |
| F20 | landing header | EP | L3 | automated | `site/index.html` at 360, 390, 768, 1440 px | site audit | Docs link visible + focusable at all widths; `.tt` width = intrinsic width (all three options visible); no nav overflow |
| F21 | wave-1 walks read well | visual/subjective | — | manual-only | the 8 wave-1 walks in built docs | human plays each in dark and light | [judgment: captions clear, pacing comfortable, pointer motion readable] |
| F22 | pinned-font fidelity | visual/subjective | — | manual-only | frames vs live dashboard | human compares | [judgment: pinned fonts acceptable, nothing looks broken] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | plugin activation | fault-injection (abort) | L1 | automated | fake plugin reports inactive after `/api/restart` | profile setup | container restart requested once; if still inactive, its targets MISSING and run exits non-zero |
| X2 | harness boot fails | fault-injection (abort) | L1 | automated | launcher refuses capacity for the first profile | `orchestrate` | exits non-zero before any seed; nothing written |
| X3 | deploy unhydrated | fault-injection | L1 | automated | `frames/` contains pointer files in deploy | `checkFrames` | exits non-zero naming the pointer file |

## Coverage summary

- Requirements covered: 24/24 delta requirements (docs-walk-recordings 13, end-user-documentation 8, marketing-site 2 + the modified deploy requirement via E33).
- Scenarios by class: edge 40 · perf 0 (budgets covered as boundaries in E18) · frontend 22 · error 3.
- Scenarios by level: L1 40 · L2 3 · L3 20 · manual 2.
- Scenarios by disposition: automated 63 · manual-only 2.

## New infra needed

- A docs-site Playwright fixture: a small built docs page set with a fixture walk, a still, a cutout and recorder fixture pages, served from `dist/` (the existing docs-site lane pattern).
- No new levels or harnesses.
