# Proposal

## Why

The production client build currently emits `<link rel="modulepreload" href="/assets/monaco-*.js">` and `<link rel="stylesheet" href="/assets/monaco-*.css">` in `packages/client/dist/index.html`, and the entry chunk `index-*.js` (along with 13 other emitted chunks that use dynamic `import()`) statically imports from `monaco-*.js`. Every cold page load therefore downloads, parses, and evaluates ~3.7 MB raw (~972 KB gzipped) of Monaco JS plus ~130 KB raw (~20 KB gzipped) of Monaco CSS — roughly 45% of the initial transfer — even though `MonacoBuffer`, `MarkdownEditor`, and `PiSettingsJsonEditor` are all behind `React.lazy`.

Root cause: Rollup places Vite's `vite/preload-helper` module inside the `monaco` manual chunk, turning `monaco` into a static dependency of `index` and every chunk that calls dynamic `import()`.

## What Changes

- Route Vite's `preload-helper` module explicitly into `react-vendor` (an already-eager leaf chunk with zero outgoing imports, so circular-chunk warnings are structurally impossible) in `packages/client/vite.config.ts` `build.rollupOptions.output.manualChunks`, preventing Rollup from placing it in `monaco` or any other lazy chunk.
- Extend `packages/client/src/__tests__/lazy-feature-preload.test.ts` (and/or `monaco-chunk-size.test.ts`) to assert:
  1. `dist/index.html` has no `<link rel="modulepreload">` for `assets/monaco-*.js` and no `<link rel="stylesheet">` for `assets/monaco-*.css`.
  2. The transitive static-import closure of the cold-landing graph (`index.html` entry + `modulepreload` chunks) does not statically import `monaco-*.js`.
  3. Positive backstop: both `assets/monaco-*.js` and `assets/monaco-*.css` are still emitted as separate lazy assets (guarding against vacuous pass if Monaco were folded into `index`).
- Verify zero `Circular chunk` warnings on `npm run build` and record before/after eager transfer sizes.

## Capabilities

### New Capabilities
_(none)_

### Modified Capabilities
- `client-build-config`: require the lazy `monaco` chunk (JS and CSS) to be excluded from the cold-landing HTML preloads and the transitive static-import closure of the landing graph, while still emitted as standalone lazy assets.

## Impact

- `packages/client/vite.config.ts` (`manualChunks`)
- `packages/client/src/__tests__/lazy-feature-preload.test.ts` (extend existing cold-landing guard)
- `packages/client/AGENTS.md` (if `vite.config.ts` rationale row requires update)
- No runtime API, protocol, or user-visible behaviour change; initial page load drops by ~992 KB gzipped (~3.8 MB raw).
- Docs: none - internal Vite chunk-splitting bug fix with no user-visible UI, settings, CLI, or workflow changes.

## Discipline Skills

- `performance-optimization`: capture before/after `packages/client/dist/assets` sizes and `index.html` preload list to verify the ~992 KB gzipped (~45%) reduction.
- `review-code`: verify transitive chunk graph, zero circular-chunk warnings, and guard test before commit.
