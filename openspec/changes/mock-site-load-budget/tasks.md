# Tasks

## 1. Prism from its single-file entry

Blocked by: none

- [ ] 1.1 Import `SyntaxHighlighter` from `react-syntax-highlighter/dist/esm/prism` in the six client files; change the three `DiffPanel*` test mocks to that path with a `default` export; verify client tests and `npm run build` pass.
- [ ] 1.2 Test (seam: DiffPanel component render; exemplar `packages/client/src/components/__tests__/DiffPanelTheme.test.tsx`): input `vi.mock("react-syntax-highlighter/dist/esm/prism", () => ({ default: Stub }))` · trigger render DiffPanel · observable `Stub` receives the code and no barrel import remains (test-plan #F8).

## 2. Only open mocks are imported

Blocked by: none

- [ ] 2.1 Filter `virtual:mock-site/mocks` to open mocks, export `CLOSED`, invalidate + `full-reload` on `decision.json` changes (`plugin.mjs`).
- [ ] 2.2 `Site.tsx`: closed rows, closed entry for a closed-id reference and for a closed `?pane=` document, "No mocks yet" only with no open and no closed mocks.
- [ ] 2.3 Test (seam: plugin `load()` hook; exemplar `packages/mockup-loop/src/__tests__/mock-site-core.test.ts`): input mocks A open, B accepted, C rejected, D malformed `decision.json` · trigger `load("\0virtual:mock-site/mocks")` · observable imports A and D only, `CLOSED` lists B and C with status/by/note (test-plan #E1).
- [ ] 2.4 Test (seam: plugin watcher in `configureServer`; exemplar `packages/mockup-loop/src/__tests__/mock-site-lifecycle-server.test.ts`): input open mock A · trigger create then delete `A/decision.json` · observable virtual module invalidated and `full-reload` sent each time (test-plan #E2).
- [ ] 2.5 Test (seam: fixture browser harness; exemplar `packages/mockup-loop/src/__tests__/mock-site-lifecycle-browser.test.ts`): input open A, accepted B · trigger load shell and `?pane=A/1/proposed` · observable no request ends in `B/mock.tsx` (test-plan #F1).
- [ ] 2.6 Test (seam: fixture browser harness; exemplar `mock-site-lifecycle-browser.test.ts`): input page open on `#A` · trigger `mock-decide reject A "why"` · observable tab reloads, shows A's closed entry `rejected by agent` + note, A's `mock.tsx` not requested after reload (test-plan #F2).
- [ ] 2.7 Test (seam: fixture browser harness; exemplar `mock-site-lifecycle-browser.test.ts`): input B accepted · trigger `mock-decide reopen B` · observable tab reloads and B's frames render (test-plan #F3).
- [ ] 2.8 Test (seam: fixture browser harness; exemplar `mock-site-lifecycle-browser.test.ts`): input B accepted · trigger open `#B/1/proposed/2` · observable B's closed entry with the reopen hint, no other mock's frames (test-plan #F4).
- [ ] 2.9 Test (seam: fixture browser harness; exemplar `mock-site-lifecycle-browser.test.ts`): input (a) no mocks, (b) all mocks decided · trigger open shell · observable (a) "No mocks yet", (b) "Nothing open" and closed rows under `Show accepted / rejected` (test-plan #F5).
- [ ] 2.10 Test (seam: fixture browser harness; exemplar `mock-site-lifecycle-browser.test.ts`): input open A page, accepted B · trigger edit `A/mock.tsx`, edit `B/mock.tsx` · observable A's edit visible within 5 s, B never rendered (test-plan #F7).

## 3. Archive never watched

Blocked by: none

- [ ] 3.1 Add `server.watch.ignored` for `openspec/changes/archive` and below, and `unlinkDir` handling in `onFs` (`plugin.mjs`).
- [ ] 3.2 Test (seam: plugin `config()` hook; exemplar `mock-site-core.test.ts`): input plugin config result · trigger read `server.watch.ignored` · observable patterns for `openspec/changes/archive` and below present (test-plan #E3).
- [ ] 3.3 Test (seam: fixture browser harness; exemplar `mock-site-lifecycle-browser.test.ts`): input open C under `openspec/changes/bar/mockups/` · trigger move `openspec/changes/bar` to `openspec/changes/archive/2026-12-09-bar/` · observable tab reloads within 5 s without C (test-plan #F6).

## 4. Load budget and load record

Blocked by: 1, 2

- [ ] 4.1 Validate `budget` in `options.mjs` (+ `options.d.mts`); `data-mk-iso-panes` in `Site.tsx`; `mock-check` load phase (fresh context per document, own-frame HTTP requests, warm-up, ms to last request start, hash over the mock dir, `.load.json.tmp-<pid>` + rename, `.gitignore` entry for `**/mockups/**/load.json`); `mock-check` / `mock-thumbs` / `mock-video` refuse closed mocks.
- [ ] 4.2 Test (seam: options validation; exemplar `mock-site-core.test.ts`): input `budget` = `{requests:500,ms:2000}`, absent, `{requests:"700"}`, `{requests:500}`, `{requests:0,ms:1}` · trigger load options · observable 500/2000, default 700/3000, last three throw naming `budget` (test-plan #E6).
- [ ] 4.3 Test (seam: `headless.mjs main("check", argv, cwd, deps)`; exemplar `packages/mockup-loop/src/__tests__/mock-site-thumbs.test.ts`): input injected pane at 699 / 700 / 701 requests (1,000 ms) · trigger `main("check", [id], …)` · observable exit 0, 0, 1 with `<spec>: 701 requests > 700` (test-plan #E4).
- [ ] 4.4 Test (seam: `headless.mjs main("check", …)`; exemplar `mock-site-thumbs.test.ts`): input injected 2,999 / 3,000 / 3,001 ms (100 requests) · trigger `main("check", …)` · observable exit 0, 0, 1 naming the ms (test-plan #E5).
- [ ] 4.5 Test (seam: `headless.mjs main("check", …)`; exemplar `mock-site-thumbs.test.ts`): input passing mock; edit only `decision.json` or `load.json` time · trigger recompute hash · observable hash unchanged (test-plan #E9).
- [ ] 4.6 Test (seam: `headless.mjs main(kind, …)`; exemplar `mock-site-thumbs.test.ts`): input accepted mock B · trigger `mock-check B`, `mock-thumbs B`, `mock-video B/1/proposed` · observable each exits non-zero naming `mock-decide reopen`; no `load.json`, PNG or video (test-plan #E11).
- [ ] 4.7 Test (seam: `headless.mjs main("check", …)`; exemplar `mock-site-thumbs.test.ts`): input injected measurement throws for one pane · trigger `main("check", …)` · observable exit non-zero naming the pane; no partial `load.json` (test-plan #X1).
- [ ] 4.8 Test (seam: `headless.mjs main("check", …)`; exemplar `mock-site-thumbs.test.ts`): input mock with a Locate problem, within budget · trigger `main("check", …)` · observable `load.json` written with `pass:true`, exit non-zero for the Locate problem (test-plan #X2).
- [ ] 4.9 Test (seam: `headless.mjs main("check", …)`; exemplar `mock-site-thumbs.test.ts`): input budget fails, other checks pass · trigger `main("check", …)` · observable thumbnails still rendered, exit non-zero (test-plan #X3).
- [ ] 4.10 Test (seam: fixture browser harness; exemplar `mock-site-lifecycle-browser.test.ts`): input fixture mock with one phone frame (2 isolated panes) · trigger `mock-check` · observable page count excludes pane requests, each pane measured separately, WebSocket not counted (test-plan #P1).
- [ ] 4.11 Test (seam: fixture browser harness; exemplar `mock-site-lifecycle-browser.test.ts`): input fixture mock with only inline panes · trigger `mock-check` · observable page document measured, `load.json` lists exactly one document (test-plan #P2).
- [ ] 4.12 Run `mock-check` on every open mock of this repository and record the numbers in `openspec/changes/mock-site-load-budget/measurements.md`; if any document exceeds 700 requests or 3 s, stop and ask the user before group 5 (test-plan: manual-only, #P3).

## 5. Accept gate

Blocked by: 4

- [ ] 5.1 `mock-decide accept` requires a current passing `load.json`; add `load.json` fixtures to existing accept tests in `mock-site-core.test.ts` / `mock-site-server.test.ts` / `mock-site-serve.test.ts`.
- [ ] 5.2 Test (seam: `cli.mjs run(argv, cwd)`; exemplar `mock-site-core.test.ts`): input `load.json` missing, `pass:false`, stale after editing `parts.tsx`, current + pass · trigger `run(["accept", id], cwd)` · observable first three exit non-zero naming `mock-check <id>` with no `decision.json`, last writes `accepted` (test-plan #E7).
- [ ] 5.3 Test (seam: `cli.mjs run(argv, cwd)`; exemplar `mock-site-core.test.ts`): input passing mock dir copied unchanged to another mock root · trigger `run(["accept", id], cwd)` · observable accepted (test-plan #E8).
- [ ] 5.4 Test (seam: `cli.mjs run` + `headless.mjs main("check", …)`; exemplar `mock-site-core.test.ts`): input `load.json` is a symlink · trigger `mock-check` write and `accept` read · observable write refused, accept non-zero, link target untouched (test-plan #E10).
- [ ] 5.5 Test (seam: `cli.mjs run(argv, cwd)`; exemplar `mock-site-core.test.ts`): input 501-char note on a mock with passing `load.json`; unknown id · trigger `run(["accept", …])` · observable note error / unknown-id error, nothing written (test-plan #E12).

## 6. Guidance

Blocked by: 5

- [ ] 6.1 Add one line to both mockup-loop skills next to the `mock-check` step ("`mock-check` also measures load; a mock over budget fails and cannot be accepted — slim it, then re-run"); update `packages/mockup-loop/README.md`, `references/live-mock-site.md` and the `src/mock-site/AGENTS.md` / `site/AGENTS.md` rows; verify the line is present in both skills.
