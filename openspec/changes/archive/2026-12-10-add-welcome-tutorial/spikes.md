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

## 0.2 — dashboard components as live specimens in the opaque-origin frame

Result: **feasible, design D7 holds** (two figures fall back to shots; no client component needed a refactor beyond two attribute/provider seams). Evidence: smoke tests of every specimen in jsdom × `en`/`hu`/`zh-CN`, plus real Chromium (`sandbox-frame.browser.test.ts`: gallery renders inside `sandbox="allow-scripts"`, styled, themed, no API traffic, no page errors). Visual check of `#/specimens` in dark + light.

### Verdicts

| Component | Verdict | Needed |
|---|---|---|
| `FolderKbSection` (KB row, sidebar + card placement) | renders as-is | mock REST `GET /api/kb/stats`; plugin-owned specimen |
| `KbFolderPage` (KB settings) | renders as-is | mock REST stats/config/sources/stale-summary |
| `BuiltInRolesSettings` (Model roles) | renders as-is | `CurrentPluginLayer` + plugin config blob + a lean UI-primitive registry (model selector) |
| `SessionCard` | renders as-is | 3 mock routes (git status, openspec config, acp agents); fixed `now` |
| `ask_user` cards (`SelectRenderer` / `ConfirmRenderer`, pending state) | renders as-is | pure props; project-init questions = 8 fixtures; heavy markdown swapped (below) |
| Provider list (`ProviderAuthSection`) | renders as-is | 6 mock routes; **exclusive** (id-less endpoints) |
| Composer (`CommandInput`) | renders as-is | props-driven + `GET /api/roles` |
| Pairing code-approval row (`PairingWaiting`) | renders as-is | seed the module-global store; **exclusive** |
| `PairingApprovalDialog` | **shot** | modal `Dialog` (portal to `body`, focus trap, escape stack): inline it hijacks focus and dims the tutorial |
| Directory card | **shot** | inline JSX inside the 3.6k-line `SessionList` render function; no component to mount |

Seams added to client code (zero behaviour change): `StaticThemeProvider` (client `ThemeProvider.tsx`: `useTheme` would fight the bridge-owned theme), `tourAnchor` prop on `Dialog` (attribute only), `data-tour` attributes (5.1).

### Problems and how they are solved

1. **Styling.** The frame has no stylesheet; the client is Tailwind v4 + CSS variables. `src/specimens.css` is compiled by `@tailwindcss/vite`: `theme` + `utilities` only (no global Preflight, so tutorial prose is untouched; a scoped Preflight subset for `.specimen` replaces it), `source(none)` + explicit `@source` dirs, so only the utilities the specimen sources use are emitted. Tokens, `@utility` blocks, `.input`, focus ring, markdown + card-sweep CSS are **sliced from `packages/client/src/index.css`** between its `@specimen-css:begin|end` markers (no copy to drift). Bridge `theme` still owns the 37 bridged tokens; the non-bridged ones (severity, tint, accents, z-scale) follow `data-theme` from the slice. A test fails when a specimen module sits outside the `@source` set.
2. **Global contexts.** `SpecimenProvider` = in-memory router, static theme, client `I18nProvider` (core catalog loaded before first paint), `MobileProvider`, `PluginContextProvider` (mock WS store: fixture sessions, `connected`, recorded `send`), lean `UiPrimitiveProvider`. `fetch`, `localStorage`/`sessionStorage` and `WebSocket` are replaced process-wide (refcounted: a chapter mounts many specimens); the union of mounted specimens' routes answers; an unmatched request is a 404 and fails the smoke test. Two mounted specimens claiming one endpoint log a warning; id-less ones are flagged `exclusive` (gallery shows a picker).
3. **Forbidden heavy imports.** `monaco-editor`, `mermaid`, `xterm`, `@xterm/*` resolve to throwing stubs in the build and are recorded; the guard test fails on any hit (none today) and on any real module of them in the bundle. The real heavy path was not those but markdown: `MarkdownContent` / `InlineMarkdown` pull react-markdown + rehype-raw (parse5) + katex + react-syntax-highlighter (refractor) + dompurify + yaml. They are redirected to `specimens/lite-markdown.tsx` in this bundle only.
4. **Per-language catalogs.** The client i18n imports `i18n-hu` / `i18n-zh-CN` dynamically (single-file inlining would ship all, +~540 KB); non-target catalogs are stubbed per build (`en` needs none).

### Sizes (single-file `index.html`, minified; measured by `scripts/analyze-bundle.mjs`)

| | before swaps | now (`en`) | `hu` | `zh-CN` |
|---|---|---|---|---|
| page | 3 906 KB | 1 037 KB (291 KB gz) | 1 304 KB (371 KB gz) | 1 268 KB (367 KB gz) |
| of which stylesheet | – | 130 KB (21 KB gz) | same | same |

Tutorial without specimens was ~210 KB. Largest contributors now: react-dom, `components/settings` (provider list), session, worktree, kb-plugin, openspec. `@source` per exact module file instead of per dir measured 75 KB css (−55 KB/language): not adopted (it needs a generated, committed file list that every client import change would stale). The budget is asserted in `scripts/__tests__/specimen-bundle.test.ts` (html < 1.3 MB, style < 160 KB, `en`); the per-chapter-chunk budget of 5.6 stays page-level because chunks are folded (spike 0.3 finding 2).

### Plugin boundary (design-relevant)

The tutorial (core) cannot import `FolderKbSection` / the roles panel: `check-plugin-boundary` allows `integration-keep` only on test / devDependency edges, so a production or `@source` edge is permanent debt. Resolution: a package contributes specimens itself as `packages/<name>/src/specimens.tsx` (types + `mockRoute` in `dashboard-plugin-runtime/specimens`, added to the allowed plugin subpaths); the welcome build discovers them with `import.meta.glob` and derives the Tailwind `@source` dirs from the same files, so the tutorial names no plugin. `kb-plugin` and `roles-plugin` ship theirs.

### Open

- Fidelity gap by design: markdown in specimen text is the light subset (no tables, fences, links).
- `SessionCard` carries no OpenSpec / process / worktree sub-cards (folder-level data the list supplies); add fixtures when a chapter needs them.
- Plugin specimen i18n: plugin catalogs for all three languages travel with each plugin's specimen module (small).

