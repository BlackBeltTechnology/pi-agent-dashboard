# DOX — packages/welcome/scripts

Build + build-contract tests. One row per file.

| File | Purpose |
|------|---------|
| `__tests__/build-welcome.test.ts` | Build layout (exact file set), self-contained pages (no src/link, no `__VITE_PRELOAD__`), per-language catalog pruning, `version.json` format + determinism, server accepts output (`readHomeMarker`, `syncWelcome`); inliner unit tests. See change: add-welcome-tutorial. |
| `__tests__/fixtures/parent-harness.ts` | Test-only parent page bundled to IIFE: real `createHomeBridge` around the sandboxed iframe; parent-side `fetchAsset` sends `Authorization: Bearer`. See change: add-welcome-tutorial. |
| `__tests__/fixtures/shot-page/index.html` | Test fixture page entry (SDK `<Shot>` built single-file like the tutorial). See change: add-welcome-tutorial. |
| `__tests__/fixtures/shot-page/main.tsx` | Test fixture entry: storage shim + client + two `<Shot>`s (one present, one absent). See change: add-welcome-tutorial. |
| `__tests__/sandbox-frame.browser.test.ts` | Spike 0.3, REAL Chromium (self-skips without it): built tutorial in `sandbox=allow-scripts` srcdoc (opaque origin, isolation, theme via real dispatcher, hash nav); `<Shot>` asset round trip with parent bearer fetch; out-of-dir asset path causes no request. Tunnel/OAuth cookie + enforce-CSP/Trusted Types NOT covered (manual 6.2). See change: add-welcome-tutorial. |
| `build-welcome.mjs` | `buildWelcome({outDir?,langs?})` (also the CLI; server `build:welcome` calls it): vite build per language with `__WELCOME_LANG__`, writes `{lang}/index.html`, `.pi/home.json` (`WELCOME_MARKER`), `version.json` = `{version:"<pkg>+<sha256-12 of marker+pages>"}` into `packages/server/welcome/`. Owns only those files; never touches `shots/`. See change: add-welcome-tutorial. |
| `inline-single-file.mjs` | Vite plugin `inlineSingleFile()` (generateBundle `order:post`, after Vite's `__VITE_PRELOAD__` rewrite): inlines JS (`<script type=module>`) + CSS into the html, drops them from the bundle, fails if anything else is emitted. Pure `inlineHtml`, `escapeInlineScript` exported for tests. See change: add-welcome-tutorial. |
