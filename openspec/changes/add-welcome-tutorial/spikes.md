# Spikes — add-welcome-tutorial

## 0.3 — single-file build in `sandbox="allow-scripts"` + `asset` round trip

Result: **works** (local, real browsers, real dispatcher). Tunnel/cookie auth remains manual (task 6.2).

### Verified

Automated: `packages/welcome/scripts/__tests__/sandbox-frame.browser.test.ts` (real Chromium via Playwright; self-skips when absent) and `build-welcome.test.ts`; jsdom suites in `packages/welcome/src`.

- Built `index.html` (JS + CSS inlined, one file) set as `srcdoc` of `<iframe sandbox="allow-scripts">` boots and renders (Chromium 151). One-off manual run also boots in Firefox 153 and WebKit 26.5 (`window.origin === "null"`, h1 rendered).
- Frame is opaque-origin: parent cannot read `contentWindow.document` (SecurityError); `localStorage` is unusable natively, the SDK storage shim makes storage-touching code work.
- Parent side is the **real** `createHomeBridge` (client dispatcher). `ready` → parent pushes `theme`/`lang`; frame applies vars on `:root`; live light/dark change re-themes (computed `background-color` follows `--bg-primary`).
- `asset` round trip: frame `<Shot>` → `asset {path, id}` → parent `fetch` with `Authorization: Bearer …` (the paired-device model; every parent request carried it) → `ArrayBuffer` transferred → `assetResult` → blob URL in the frame → decoded `<img>` (`naturalWidth === 1` for a 1×1 WebP). Variant follows mode (`shots/en/dark/…` → `shots/en/light/…` after a theme change). Missing shot → labelled placeholder.
- Confinement: a frame posting `asset {path:"../../.pi/agent/auth.json"}` is rejected (`bad-path`) and no parent request is made.
- jsdom: same round trip through `structuredClone(…, {transfer})` (transfer semantics) with the real dispatcher is covered by the SDK unit tests.

### Findings (changes already applied in this change)

1. **Inliner order.** Vite rewrites `__VITE_PRELOAD__` in its own `generateBundle`; an inliner that copies the chunk earlier ships an undefined global and the page stays blank. `inlineSingleFile()` therefore runs `generateBundle` with `order: "post"`; `build-welcome.test.ts` asserts the placeholder is absent.
2. **Chapters are not separate files in the shipped build.** A frame with opaque origin cannot fetch chunks, so `inlineDynamicImports` folds every chapter into the one script (still lazily evaluated; real chunks only in `vite` dev). The per-chapter chunk-size budget (task 5.6) must be measured on the chapter modules (dev/build analysis), not on emitted files. Total page ≈ 210 KB per language today.
3. **Per-language catalogs.** `__WELCOME_LANG__` is a build-time literal: `en` is always bundled, the built language's catalog only; other languages' `import()` branches are dead-code-eliminated (asserted by test).
4. **`asset` needs an `id`; invalid paths are dropped silently** by the parent, so a request that never gets a reply is possible. The SDK client resolves such a request `failed` after 20 s and validates shot paths locally first.

### NOT verified / open

- **Strict CSP / Trusted Types in the parent (blocking for `PI_DASHBOARD_CSP=enforce`).** A `srcdoc` document inherits the embedder's CSP. `server/src/auth/csp.ts` strict policy is `script-src 'self' 'nonce-<n>'` (no `'unsafe-inline'`): the inline module script of the single-file page would be blocked unless it carries the page nonce; `require-trusted-types-for 'script'` additionally makes `iframe.srcdoc = <string>` a sink needing TrustedHTML. Default mode (`report`) and baseline CSP (`'unsafe-inline'`) work, which is all this spike ran. `scripts/check-client-sinks.mjs` already flags `HomeFrame.tsx` (`srcDoc={srcDoc}`) for the same reason. Follow-up in `HomeFrame` (Trusted Types policy + nonce on the inlined `<script>`), to be verified under `enforce` in 6.2.
- **Remote access** (task 6.2, manual): the page and a screenshot rendering through a real tunnel with a paired-device bearer, and with the OAuth/session cookie. The test above only proves that the *parent* fetches with whatever credentials it holds and the frame never does.
- Mobile Safari / Electron `file`-less origin behaviour; Firefox/WebKit are covered only by the one-off boot check, not CI.
