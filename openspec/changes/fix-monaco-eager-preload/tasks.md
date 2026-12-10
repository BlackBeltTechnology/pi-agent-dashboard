# Tasks

## 1. Baseline measurement
Blocked by: none

- [ ] 1.1 Record baseline `packages/client/dist/index.html` modulepreload/stylesheet links and gzipped sizes of all eagerly preloaded assets.

## 2. Fix `manualChunks` preload-helper placement
Blocked by: 1

- [ ] 2.1 In `packages/client/vite.config.ts`, route Vite's `preload-helper` (and any other synthetic helper creating an eager `-> monaco` static edge) into the eager leaf chunk `react-vendor` inside `manualChunks`, and update the rationale comment (`See change: fix-monaco-eager-preload`).
- [ ] 2.2 Run `npm run build`, inspect the emitted chunk graph, and verify zero `Circular chunk` warnings and ≥900 KB gzipped reduction in eager transfer (exemplar: `packages/client/src/__tests__/monaco-chunk-size.test.ts`; Triple: production `npm run build` · inspect Rollup output and gzipped eager asset sum · zero `Circular chunk` warnings and eager gzipped transfer drops by ≥900 KB) (test-plan #S4).

## 3. Regression guards and verification
Blocked by: 2

- [ ] 3.1 Extend `packages/client/src/__tests__/lazy-feature-preload.test.ts` (exemplar: `packages/client/src/__tests__/lazy-feature-preload.test.ts`) to guard `monaco` JS + CSS exclusion from `dist/index.html` with positive emitted-asset backstops for both `monaco-*.js` and `monaco-*.css` (Triple: built `dist/index.html` and `dist/assets/` · parse `modulepreload` and `stylesheet` links · zero `monaco-*.js` preloads, zero `monaco-*.css` stylesheets, and both `monaco-*.js` and `monaco-*.css` exist in `dist/assets/`) (test-plan #S1).
- [ ] 3.2 Extend `packages/client/src/__tests__/lazy-feature-preload.test.ts` (exemplar: `packages/client/src/__tests__/mdi-chunk-size.test.ts` `landingGraph()`) to walk the transitive static-import closure of the cold-landing graph excluding dynamic `import()` (Triple: built `dist/` landing graph · traverse static `import ... from` and bare `import "..."` edges · zero chunks in the closure statically import `monaco-*.js`) (test-plan #S2).
- [ ] 3.3 Confirm `packages/client/src/__tests__/lazy-feature-preload.test.ts` preserves the clean skip when `packages/client/dist/` is absent (exemplar: `packages/client/src/__tests__/lazy-feature-preload.test.ts`; Triple: checkout without `packages/client/dist/` · run `lazy-feature-preload.test.ts` · skips cleanly with exit 0) (test-plan #S3).
- [ ] 3.4 Add a Playwright E2E assertion in `tests/e2e/` (exemplar: `tests/e2e/access-grant-dialog.spec.ts`) verifying on-demand Monaco loading (Triple: cold session load in browser · open a `.ts` file in editor pane and switch a `.md` tab to Edit · zero `monaco-*.js` requests on cold load, `monaco-*.js` + `monaco-*.css` fetched on editor open, Monaco mounts with zero page errors) (test-plan #S5).
- [ ] 3.5 Update `packages/client/AGENTS.md` if `vite.config.ts` has a row, then run `npm test` and `npm run quality:changed`.
