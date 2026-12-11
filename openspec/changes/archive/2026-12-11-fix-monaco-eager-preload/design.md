# Design

## Context

See `proposal.md` — Why. In `packages/client/vite.config.ts:121-172`, `manualChunks` maps `monaco-editor` and `@monaco-editor/react` into the `monaco` chunk while returning `undefined` for Vite's synthetic `\0vite/preload-helper.js` module. Rollup placed `preload-helper` inside `monaco-DwIAu1bp.js` (exported as `ke as _`), causing `index-CQyKYcsr.js` and 13 other emitted chunks to statically import `monaco-*.js`.

## Goals / Non-Goals

**Goals:**
- Route `vite/preload-helper` (and any other synthetic Rollup/Vite helper that would otherwise land in a lazy chunk) into the eager leaf chunk `react-vendor`.
- Extend the existing cold-landing build guard (`packages/client/src/__tests__/lazy-feature-preload.test.ts`) to cover `monaco` JS + CSS exclusion, transitive static-import closure, and emitted-asset backstops.
- Preserve zero `Circular chunk` warnings in `npm run build`.

**Non-Goals:**
- Splitting additional routes or components out of `index` (covered separately by `lazy-load-route-views-and-previews`).
- Changing Monaco's bundled workers or theme wiring in `packages/client/src/components/editor-pane/monaco-setup.ts`.

## Decisions

1. **Pin `vite/preload-helper` into `react-vendor` inside `manualChunks`** (`packages/client/vite.config.ts`)
   - Rationale: `react-vendor` is already eagerly modulepreloaded on every page load, has zero outgoing static imports (making `Circular chunk` warnings structurally impossible), and `monaco` already imports `react-vendor`.
   - Alternative considered: `util` — `util` imports `react-vendor` and is not currently imported by `monaco` or several other lazy chunks, adding unnecessary cross-chunk edges and circular-chunk risk.
   - Alternative considered: dedicated `preload-helper` chunk — adds an extra HTTP request on initial load for <1 KB of code.

2. **Extend `packages/client/src/__tests__/lazy-feature-preload.test.ts` (following existing repo conventions)**
   - Rationale: `lazy-feature-preload.test.ts` already enforces cold-landing `modulepreload` JS + `stylesheet` CSS exclusion and emitted-asset backstops for `xterm` and `diff` (and skips cleanly when `packages/client/dist/` is absent so unit-only `npm test` stays build-independent, while CI runs `npm run build` before tests). Adding `monaco` plus a transitive static-import closure check (matching `landingGraph()` in `packages/client/src/__tests__/mdi-chunk-size.test.ts:201-219`, distinguishing static `import ... from "./monaco-..."` / `import "./monaco-..."` from dynamic `import("./monaco-...")`) reuses proven test infrastructure.

## Risks / Trade-offs

- [Risk] Another synthetic helper (e.g. `commonjsHelpers.js`) could be hoisted into `monaco` after `preload-helper` is moved → Mitigation: inspect the rebuilt `dist/index.html` and transitive static imports of the landing graph immediately after `npm run build`; if another synthetic helper creates an edge, pin it into `react-vendor` as well and let the transitive-closure guard verify zero edges remain.

## Migration Plan

Pure client build config change. Rollback is reverting the `manualChunks` line in `packages/client/vite.config.ts` and rebuilding (`npm run build`).
