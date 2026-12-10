# Test Plan — `fix-monaco-eager-preload`

Generated via `scenario-design` from `proposal.md`, `design.md`, and `specs/client-build-config/spec.md`.

| ID | Class | Level | Disposition | Input | Trigger | Expected Observable Outcome |
|---|---|---|---|---|---|---|
| S1 | edge-case | L1 | automated | Built `packages/client/dist/index.html` and `dist/assets/` | Parse `<link rel="modulepreload">` and `<link rel="stylesheet">` tags in `dist/index.html` | Zero `modulepreload` links match `/assets/monaco-.*\.js$/`; zero `stylesheet` links match `/assets/monaco-.*\.css$/`; `dist/assets/` contains at least one `monaco-*.js` and at least one `monaco-*.css` file (positive backstop) |
| S2 | edge-case | L1 | automated | Built `packages/client/dist/` landing graph (entry `index-*.js` + all `modulepreload` chunks) | Traverse transitive static `import` statements (`import ... from "..."` and bare `import "..."`, excluding dynamic `import("...")`) across every chunk in the landing graph | No chunk in the transitive static-import closure references `monaco-*.js` |
| S3 | edge-case | L1 | automated | Clean checkout with `packages/client/dist/` absent | Run `lazy-feature-preload.test.ts` under `npm test` without prior `npm run build` | Test skips cleanly (returns early) with exit 0 so build-independent unit runs never fail |
| S4 | performance | L1 | automated | Production Vite build (`npm run build`) | Inspect Rollup stdout/stderr and gzipped sizes of `dist/index.html` eager assets before vs after | Zero `Circular chunk` warnings in build output; total eager gzipped transfer drops by ≥900 KB compared to baseline |
| S5 | frontend-quirk | L3 | automated | Running dashboard with built client (`tests/e2e/`) | Navigate to a session on cold load (assert no `monaco-*.js` network request), then open a `.ts` file in the editor pane (`MonacoBuffer`) and switch a `.md` tab to Edit (`MarkdownEditor`) | `monaco-*.js` and `monaco-*.css` are fetched only after opening the editor, and the Monaco editor mounts with zero uncaught console/page errors |
