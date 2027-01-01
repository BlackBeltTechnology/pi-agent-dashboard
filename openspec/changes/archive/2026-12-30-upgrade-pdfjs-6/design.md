## Context

See proposal.md - Why. Facts were checked 2026-12-27 against npm, the pdf.js
GitHub releases, the package tarballs and a spike.

**Consumers.** Only `packages/client/package.json:85` declares `pdfjs-dist`,
and only `packages/client/src/components/preview/PdfPreview.tsx` imports it.
The lockfile has one copy (4.10.38). `DocxPreview`, `PptxPreview`,
`EmlPreview`, `PreviewCard` and
`packages/client/src/components/editor-pane/viewer-registry.tsx` all reuse
`PdfPreview`.

**Versions.** `latest` is 6.5.438, published 2026-11-01, Apache-2.0.
`engines.node` is `>=22.13.0 || >=24`; it matters only for pdf.js in Node,
which we do not use.

**Breaking changes from 4.10 to 6.5 that hit us**

| Change | pdf.js | Our call site |
|---|---|---|
| `PDFDocumentProxy.destroy()` removed; use `loadingTask.destroy()` | 6.0, PR 21245 | `PdfPreview.tsx:61` |
| JPEG 2000 decoder moved out of the worker; needs `wasmUrl` | 5.0, PR 19329 | `getDocument` at `PdfPreview.tsx:72` |
| JBIG2 and CCITT decoders moved out too | 5.4.624, PR 20546; 5.7, PR 21139 | same |
| `enableAutoLinking` defaults to on | 5.1, PR 19701 | `new PDFViewer` at `PdfPreview.tsx:76` |
| Minimum browsers: Chrome 125, Safari 18, and only with the legacy build | 6.0, PR 21152 | all four imports |
| The viewer stylesheet sets `color-scheme: light dark` on `:root` | new in 6.x, absent in 4.10.38 | `pdf_viewer.css` import at `PdfPreview.tsx:48` |

These do not apply: `getDocument` without a parameter object, the merged
exception classes (we read only `message`), `Map`/`Set` return types, viewer
`render` parameter objects, `PDFDataRangeTransport`, the merged data factory
options, the removed `length` option, `userUnit` scaling, Node 22.

**Unchanged.** `web/pdf_viewer.mjs` still reads `globalThis.pdfjsLib` when it
loads (line 91 of 6.5.438), so the load-order rule in the spec stays. The new
renderer worker (6.5) is off unless `GlobalWorkerOptions.rendererSrc` is set,
so drawing stays on the main thread as today.

**Advisories.** GHSA-hq66-cqwq-w95j (high, script execution from a malicious
PDF) affects `>=5.6.83 <6.2.108`. It needs document scripting, which our
viewer never enables (no `scriptingManager`). 4.10.38 and 6.5.438 are both
outside the range. A fallback to 5.7, 6.0 or 6.1 would be inside it.

**CSP today.** The strict policy has `script-src 'self'` plus a nonce on HTML
only (`buildStrictCsp`, `packages/server/src/auth/csp.ts:89-91`). A worker takes its policy from
its own response, so the pdf.js worker runs under plain `script-src 'self'`:
no eval and no WebAssembly. `worker-src 'self' blob:` already covers the
same-origin worker.

**Trusted Types.** pdf.js passes the worker URL to `new Worker` as a string.
The default policy accepts `/assets/<file>.m?js`
(`packages/client/src/lib/security/trusted-types.ts:93`). The built legacy
worker is `assets/pdf.worker.min-<hash>.mjs`, which matches.

### Spike results

Vite 6.4.3 build with the same calls as `mountViewer`, served with our CSP
values. Test files come from the pdf.js repository. Engines: Chromium 151,
WebKit 26.5, Firefox 153 (Playwright 1.62.1).

| Case (Chromium) | 4.10.38 | 6.5.438, code unchanged | 6.5.438 with `wasmUrl` |
|---|---|---|---|
| JBIG2, no CSP | renders | **blank** | renders, same pixels as 4.10 |
| CCITT, no CSP | renders | **image missing** | renders, same pixels |
| JPEG 2000, no CSP | renders | **blank** | renders, same pixels |
| All three, strict enforced | JPEG 2000 **blank** | not run | render through the JavaScript decoders |
| Shift-JIS, font not embedded | blank | blank | text shows once `cMapUrl` is also set |

- With `useWasm: false` all three image types render the same pixels as 4.10
  in Chromium and Firefox. In WebKit they render too.
- With strict plus `require-trusted-types-for 'script'` enforced, the worker
  starts and the JavaScript decoder loads. The dynamic `import()` inside the
  worker is not blocked.
- Time from navigation to first page drawn, single runs on a desktop Mac:

| File | 4.10.38 | WebAssembly | JavaScript |
|---|---|---|---|
| `perf_codecs_jpx` (Chromium / WebKit) | 0.29 / 0.80 s | 0.32 / 0.48 s | 1.68 / 1.45 s |
| `perf_codecs_jbig2` (Chromium / WebKit) | 0.21 / 0.38 s | 0.21 / 0.37 s | 0.26 / 0.40 s |
| `perf_codecs_ccitt` (Chromium / WebKit) | 0.18 / 0.33 s | 0.19 / 0.37 s | 0.18 / 0.43 s |

- Built size (raw / gzip):

| Chunk | 4.10.38 | 6.5.438 modern | 6.5.438 legacy |
|---|---|---|---|
| main | 365 / 107 KB | 501 / 149 KB | 558 / 169 KB |
| viewer | 149 / 47 KB | 187 / 57 KB | 231 / 72 KB |
| viewer CSS | 112 / 23 KB | 227 / 41 KB | 227 / 41 KB |
| worker | 1376 / 402 KB | 1272 / 378 KB | 1328 / 394 KB |

- The call sites type-check against the 6.5.438 types with the repo's
  TypeScript, and `doc.destroy()` is a type error.

- The strict policy can be enforced on the worker alone: a Playwright route
  that moves the policy of the worker response from the report-only to the
  enforcing header blocks WebAssembly and `eval` in the worker. A
  `securitypolicyviolation` listener on the page does not see worker events,
  so the listener has to be added to the worker script.
- With `Map.prototype.getOrInsertComputed`, its `WeakMap` twin and
  `Math.sumPrecise` deleted in the page and in the worker, the legacy build
  renders and the modern build fails with a `TypeError`.
- Part of the canvas that is not white: JBIG2 7 %, CCITT 65 %, JPEG 2000 1.7 %.
  When the decoder is missing: 0 %, **95 %**, 0 %. A plain "not empty" check
  would miss the CCITT fault.
- After the 6.5.438 stylesheet loads on a system set to dark, an unstyled text
  input turns from white to dark grey and its text from black to white. The
  4.10.38 stylesheet changes nothing.

### Spike results: policy modes with WebAssembly on

Second spike, 2026-12-27. The server used the repo's own `registerCsp`,
`registerCspReportSink` and `CspReportStore`, so the counts are what
`cspReports` would show. Client: the 6.5.438 legacy build with the options of
D2 and all four decoder files. Engines: Chromium 151, Firefox 153, WebKit 26.5.

**What happens to a scan** (JBIG2, CCITT and JPEG 2000 behave the same)

| `PI_DASHBOARD_CSP` | Decoder used | Page | Strict `script-src` count per opening: Chromium / Firefox / WebKit |
|---|---|---|---|
| `off` | WebAssembly | renders | 0 / 0 / 0 |
| `report` (default) | WebAssembly | renders | 1 / 1 / 0 |
| `enforce` | WebAssembly refused, then JavaScript | renders, same share of non-white pixels | 1 / 1 / 0 |

- **The fallback is automatic.** pdf.js catches the refused compile and imports
  `<name>_nowasm_fallback.js` from `wasmUrl` (`WasmImage.#instantiateWasm`,
  `legacy/build/pdf.worker.mjs:14436-14451`). PostScript functions fall back to
  an interpreter inside the worker and need no file. We write no fallback code.
- **The JavaScript files must be shipped.** Without them, a scan under
  `enforce` is blank in all three engines ("JBig2 failed to initialize").
- WebKit 18.2 (Playwright 1.50.1) falls back and renders in the same way.
- Vite-proxied dev responses carry only the baseline policy. It allows
  WebAssembly: no violation and no fallback, in `report` and in `enforce`.

**How many violations, exactly** (`report` and `enforce` alike)

| Document, opened once | Chromium | Firefox | WebKit |
|---|---|---|---|
| Scan with one image format, 1 or 12 pages | 1 | 1 | 0 |
| JBIG2 and JPEG 2000 in one file | 1 | 2 | 0 |
| 2 PostScript functions | 1 | 2 | 0 |
| 30 PostScript functions | 1 | 30 sent, 10 to 20 counted, the rest `dropped` | 0 |
| Text only, or ICC colours | 0 | 0 | 0 |
| For comparison, 4.10.38: JBIG2 / JPEG 2000 / 1 PostScript function | 0 / 1 / 2 | 0 / 1 / 2 | 0 / 0 / 0 |

- Each opening starts its own worker, and a worker compiles each decoder once.
  So the number of pages does not matter, but every reopening counts again
  (5 openings: 5). Chromium sends identical reports of one worker only once;
  Firefox sends each one.
- All of them have the directive `script-src` and the blocked URI `wasm-eval`.
  Their document path is the worker, `/assets/pdf.worker.min-<hash>.mjs`, not
  the page.
- In `report` mode Firefox sends the same number to the `baseline` label,
  although that policy has `'unsafe-eval'`. The soak gate ignores that label,
  but the reports use up the limiter (20 at once, then 1 per second).
- 20 openings without a pause: Chromium 20 counted, 0 dropped; Firefox 11
  counted, 15 dropped.
- **ICC trap.** With `useWasm` on, pdf.js also compiles a colour module
  (`qcms_bg.wasm`) for every PDF with ICC colours, but only when the worker
  fetches files itself. That is the default as soon as `cMapUrl`, `wasmUrl` and
  `standardFontDataUrl` are all set. Such a PDF then logs 1 violation too. With
  `useWorkerFetch: false` it logs none.

**Browser floor.** MDN browser data: `Promise.try`, which 4.10.38 calls
without a polyfill, needs Safari 18.2 and Chrome 128. That is today's floor.

**WebKit 18.2.** The legacy build was run in the WebKit 18.2 of Playwright
1.50.1 (macOS) with the strict policy enforced. `doc.pdf`, the three scan
formats and a PostScript file render, the scans through the fallback.

**Not verified:** a real iPhone. Playwright's WebKit is close to iOS Safari, not
the same.

## Goals / Non-Goals

**Goals**
- Same rendering as today for every PDF that works today.
- No CSP relaxation.
- No higher browser floor.

**Non-Goals**
- New viewer features (search bar, comments, signatures, renderer worker).
- ICC colour profiles. pdf.js 4 did not have them either, and they would add a
  violation per document (D2).
- Bundled standard fonts. System fonts are used, as today.

## Decisions

### D1 — Use the `legacy/` build

- **Choice:** import `legacy/build/pdf.mjs`,
  `legacy/build/pdf.worker.min.mjs?url`, `legacy/web/pdf_viewer.mjs` and
  `legacy/web/pdf_viewer.css`. All four move together: pdf.js requires the
  API and the worker to be the same version.
- **Why:** the modern 6.5 build calls `Map.prototype.getOrInsertComputed`
  (Safari 26.2, Chrome 145) and `Math.sumPrecise` (Safari 26.2, Chrome 147) on
  normal paths. The preview would stop working on any iPhone below 26.2.
  Today's floor is `Promise.try`: Safari 18.2, Chrome 128. The legacy build
  polyfills all of these.
- **Cost:** about 50 KB more gzip than the modern build across main, viewer
  and worker.
- Electron is not affected by either choice (44.9.1 has Chromium 152).
- **Rejected:** the modern build plus our own polyfills. The worker needs them
  too, and the list would grow with each release.

### D2 — WebAssembly decoders, strict policy unchanged (owner decision 2026-12-27)

- **Choice:** leave `useWasm` at its default (on), set `wasmUrl`, ship both
  forms of each decoder, and do not touch the CSP. Under `enforce` pdf.js falls
  back to the JavaScript files by itself.
- **Why:** JPEG 2000 pages draw about five times faster in Chromium wherever
  WebAssembly is allowed, which includes the default `report` mode. Scans still
  render under `enforce`, and the policy stays as strict as it is.
- **Also set `useWorkerFetch: false`.** We do not set `standardFontDataUrl`, so
  this is already the effective value. Written down, it keeps a later font
  option from switching on the ICC module and with it a violation for every PDF
  with ICC colours.
- **Accepted cost:** every scan logs violations, and that holds up
  `enforce-strict-csp-default`. See "Effect on `enforce-strict-csp-default`".
- **Rejected:**
  - JavaScript decoders in every mode (`useWasm: false`). No violations at all,
    but slower JPEG 2000 in every mode. This was the drafted recommendation.
  - WebAssembly plus `'wasm-unsafe-eval'` in the strict policy. It relaxes the
    policy and changes `baseline-content-security-policy`.

### D3 — Emit the data files with a small Vite plugin

- **Choice:** `packages/client/pdfjs-assets-plugin.ts`, next to
  `trusted-types-dev-plugin.ts`. It reads the version from
  `pdfjs-dist/package.json`. In a build it emits a fixed list of files to
  `assets/pdfjs-<version>/`. In dev it serves the same paths from the package.
  The client builds the URL from `pdfjs.version`.
- **Why this path:** pdf.js adds fixed file names to a base URL, so hashed
  names cannot work. The version in the path makes the existing "immutable"
  cache header on `/assets/` safe (`packages/server/src/server.ts:4342`), and
  a missing file is already a real 404. No server change is needed.
- **List:** from `wasm/`, `jbig2.wasm`, `openjpeg.wasm`, their two
  `*_nowasm_fallback.js` files (needed under `enforce`, D2) and the licence
  files (`LICENSE_JBIG2`, `LICENSE_OPENJPEG`, `LICENSE_PDFJS_JBIG2`,
  `LICENSE_PDFJS_OPENJPEG`). From `cmaps/`, everything (D4). The QuickJS
  sandbox files and the colour module `qcms_bg.wasm` stay out.
- **Compression:** add `.wasm` to the extension list in
  `packages/client/scripts/precompress.mjs`. Otherwise the server compresses the
  two files on the fly without a `Content-Length`, which that script exists to
  avoid.
- **Rejected:**
  - Copying the files into `public/`: vendored copies that drift from the
    installed version.
  - `vite-plugin-static-copy`: a new dependency for about 30 lines.
  - A custom `BinaryDataFactory` with `?url` imports: the JavaScript decoders
    are loaded inside the worker and never go through the factory.

### D4 — Ship the character maps (owner decision 2026-12-27)

- **Choice:** also emit `cmaps/` (168 maps plus the licence, 1.7 MB) and set
  `cMapUrl`.
- **Why:** without them a CJK PDF with a non-embedded font is blank. That is
  so today as well. The maps say which characters the file means; the shapes come
  from a font on the device. Without a font for the script the text can be
  selected but shows as empty boxes. We ship no fonts. D3 makes the fix one list entry and one option.
- **Rejected:** leaving them out, which keeps such PDFs blank.
- It has its own commit (task groups 3 and 4), so it can be reverted alone.

### D5 — Set the changed viewer default explicitly

- **Choice:** `enableAutoLinking: false`.
- **Why:** pdf.js would otherwise make plain-text addresses in an untrusted
  document clickable. Our links open in the same tab, so a click would leave
  the dashboard.
- Scripting stays off: pdf.js runs document JavaScript only when the viewer gets
  a `scriptingManager`, and we pass none.
- XFA and the annotation editor are off by default and stay off.
  `isEvalSupported` no longer exists, so no eval setting is needed.

### D6 — Keep the viewer stylesheet away from the page's colour scheme

- **Choice:** one rule in `packages/client/src/index.css`, next to
  `.pdfViewerContainer`: `html:root { color-scheme: normal; }`.
- **Why:** the 6.x stylesheet stays loaded after the first PDF. On a system
  set to dark, its `:root` rule would recolour native inputs and scrollbars in
  the whole dashboard, whatever dashboard theme is chosen. The dashboard sets
  no `color-scheme` today, so `normal` keeps the present look. `html:root` is
  more specific than `:root`, so it wins although it loads first.
- **Rejected:** scoping the stylesheet with `@scope` or a cascade layer. It
  needs a build step for one declaration.
- Checked and harmless: none of the new `:root` variables is used by our code,
  and the new global class names (`.sidebar`, `.treeView`, `.popupMenu`,
  `.primaryButton`) are not used in the client.

## Risks / Trade-offs

- [Every scan logs a strict violation in Chromium and Firefox, and that holds up
  `enforce-strict-csp-default`] → accepted by the owner (D2). The numbers
  are in the second spike, the consequences in the section below. A browser test
  pins the number per file, so a later pdf.js that logs more is noticed.
- [A later pdf.js drops the JavaScript decoders, and scans go blank under
  `enforce`] → a browser test renders each format with the policy enforced, and
  the build test lists the files by name.
- [The version bump alone breaks the build: `doc.destroy()` is a type error
  and scans go blank] → the bump, the plugin and the `PdfPreview` changes are
  one commit (task groups 1 and 2).

- [A later pdf.js moves another decoder into a separate file and pages go
  blank without an error] → a test renders one file per image format.
- [The legacy build adds polyfills to the page's global objects] → core-js
  adds only what is missing, and only after a PDF is opened.
- [A tab left open across an update asks for the old version's decoder and
  gets a 404] → the page image is missing until reload. Lazy chunks have the
  same limit today.
- [Under `enforce`, JPEG 2000 is as slow as the JavaScript decoder, plus one
  unused `.wasm` download of up to 221 KB] → it runs in the worker, so the page
  stays responsive. Today such a page is blank under `enforce`.
- [`upgrade-build-toolchain` moves Vite to Rolldown] → `emitFile` and
  `configureServer` must be re-checked there. Recorded as `related`.
- [`docs/architecture.md:10867` says the client sets `isEvalSupported:false`.
  The code does not] → corrected in this change.

### Effect on `enforce-strict-csp-default`

That change is not edited here. Its owner needs these facts:

- **The gate cannot pass as written once a scan is opened.** It wants every
  strict count except Trusted Types at zero for 14 days. One scanned PDF, or one
  with PostScript functions, opened once in Chromium or Firefox is enough to
  stop it. Safari sends no report.
- **No fix will come.** The gate waits "until a fix lands", and its two allowed
  exclusions are browser extensions and the server switcher. These violations
  are intended, so its owner has to add a third exclusion: `script-src` reports
  whose document path is the PDF worker. `soak/csp-soak.mjs` already accepts such
  an entry; only the rule in its proposal is missing.
- **The path can get lost.** The store keeps the first 20 document paths per
  policy and counts the rest as `other`. Session URLs fill that list quickly:
  this machine's counter file had 19 paths. The worker path then disappears, and
  the count can no longer be assigned to PDFs.
- **`dropped` has no exclusion.** A PDF with many PostScript functions, or a
  quick series of scans, in Firefox makes it non-zero and restarts the window.
- **What is new:** JBIG2 and CCITT scans log nothing today. JPEG 2000 and
  PostScript files already log on 4.10.38, so the gate has part of this problem
  without this change.
- **Timing:** releases from v0.11.0 on contain the commit the gate waits for, so
  the window can open at any time. Its evidence file says "not started". If this
  change is released during a window, the first scan stops it.
- **After the flip** nothing breaks: scans render through the fallback, and each
  opening keeps adding to the strict count.

### Found, not fixed here

Task 6.3 hands all four over in the PR body.

- **PDF attachments in `.eml` previews do not load under `enforce`.** They use
  a `blob:` URL and `connect-src` has no `blob:`. The spike shows the same
  failure on 4.10.38 and 6.5.438. It belongs to `enforce-strict-csp-default`,
  whose zero-violation gate includes `connect-src`.
- **The pdf.js worker is not pre-compressed.** `precompress.mjs` skips `.mjs`,
  so the server compresses it on the fly without a `Content-Length`. That is
  the pattern the script exists to avoid on tunnels.
- **PDF link annotations open in the same tab.** pdf.js sets no link target by
  default and we do not override it.
- **`tests/e2e/editor-pane.spec.ts:93` looks for `canvas.max-w-full`.** The
  preview has not used that class since the continuous-scroll viewer. The test
  is quarantined (issue #683), so it does not fail. Whoever lifts the
  quarantine must use a canvas inside `.pdfViewer`. The new browser spec of
  this change covers PDF rendering outside the quarantine.

## Specs checked, no delta needed

The spec-collateral scan was run and each hit read or ruled out by its title.
The close ones stay true:

- `client-build-config` "Production build is free of mechanical warnings":
  `PdfPreview` keeps one import strategy; task 5.1 checks the build log.
- `internal-monaco-editor-pane` and the `file-and-url-preview` renderer
  requirements (Word, PowerPoint, email, shared renderers): the component and
  its props do not change.
- `baseline-content-security-policy`: no directive changes (D2). Its zero
  violation scenarios cover runtime plugins and the page itself, not PDFs.

The other hits share only generic words (file names, `Promise.all`).

## Implementation notes

- **Version (2026-12-30):** `latest` is still 6.5.438, outside every advisory range.
- **Lockfile:** besides `pdfjs-dist` and `@napi-rs/canvas*` (0.1.100 → 1.2.1), the peer
  suffixes of `jsdom` and `vitest` change. `jsdom` 31.2 has an optional peer on
  `@napi-rs/canvas` `^1.0.13`; 0.1.100 did not satisfy it, 1.2.1 does. So jsdom-based
  tests now get a real canvas. No package version of either moves. Only tests are affected.
- **PostScript count in `report` mode is 4, not 2.** The harness runs Chromium 161 (the
  spike ran 151). It reports the synchronous `new WebAssembly.Module` and
  `new WebAssembly.Instance` separately; pdf.js builds each PostScript function with that
  pair. Under `enforce` the first call throws, so it stays 1 per function. Checked with an
  8-byte module in a bare worker, without pdf.js. Scans use `WebAssembly.instantiate` and
  stay at 1. These are events in the worker; identical reports of one worker are still
  sent once by Chromium.
- **Browser spec opens files in the editor pane, not through `fileViewUrl()`.** That overlay
  has no definite height, so a PDF is 0 px high there and renders no page. The
  cause is the overlay's CSS, not pdf.js; 4.10.38 was not re-run there. Found, not fixed here.
- **Built size (raw / gzip, KB), Vite 8:** main 500 / 151, viewer 212 / 66, viewer CSS
  230 / 42, worker 1328 / 395. Against the legacy column of the spike (Vite 6): main is
  10.5 % smaller raw, the others are within 10 %. Main and viewer stay below 700 KB.
  `assets/pdfjs-6.5.438/` is 2.7 MB on disk with its `.gz` files.
- **Browser specs that were already red.** A cold load of `/session/:id/editor?file=…` does
  not open the pane, on `develop` too (CI run 52319410458: `trusted-types-enforce`,
  `editor-pane-chrome`, `monaco-lazy-load`). `pdf-preview.spec.ts` follows the link
  client-side instead. `trusted-types-enforce.spec.ts` stops at its editor step before it
  reaches the PDF, so PDFs were checked under Trusted Types `enforce` separately: no page
  error and no violation for `doc.pdf`, a JBIG2 scan and the Shift-JIS file.

## Migration, compatibility, rollback

- **Order:** land after `bump-runtime-security-advisories`. Facts that depend
  on its end state: the lockfile content, Vite 6.4.6 or later, Electron
  44.9.1, Playwright 1.66.1, and the `vite.config.ts` `util` chunk line.
- **Migration:** none. No stored data, protocol or config changes. The client
  is rebuilt; the server needs only the usual restart.
- **Rollback:** revert the commit, run `pnpm install`, rebuild. D4 can be
  reverted on its own. To stop only the violation reports, set `useWasm: false`:
  the JavaScript files are already shipped, so that is one line. Do not roll back to a 5.x or early 6.x version: 5.6.83
  up to 6.2.107 has the advisory above.

## Seams under test

- `PdfPreview` with pdf.js mocked: catches wrong options (`useWasm`,
  `useWorkerFetch`, `wasmUrl`, `cMapUrl`, `enableAutoLinking`, `scriptingManager`) and a teardown that calls a
  removed method. The mock must not offer `doc.destroy`. Misses rendering.
- The Vite plugin's dev middleware, called with a fake request and response:
  catches a missing decoder and a request that leaves the list.
- The built client (`packages/client/dist`): catches missing data or licence
  files, sandbox files, and pdf.js code in the main bundle. The CI unit shards
  build it first and fail when it is missing.
- A browser spec against the default docker harness, `tests/e2e/pdf-preview.spec.ts`:
  - Files open through `fileViewUrl()`. PDFs live in
    `docker/fixtures/sample-git/pdfjs/`.
  - A route on `**/assets/pdf.worker*.mjs` rewrites the worker response. It takes
    the strict policy of that same response, whichever header carries it, and
    sends it as the enforcing or as the report-only header. It drops the
    `report-uri`, so the test adds nothing to the shared counters. It puts a
    small script in front of the worker code (violation recorder, or removal of
    newer browser functions). So no `PI_DASHBOARD_CSP=enforce` harness is needed,
    and the tests also pass in one. The spike ran both headers against both
    server modes in Chromium.
  - A Japanese font is a precondition of the character-map test. CI has one:
    `playwright install --with-deps` installs `fonts-ipafont-gothic` on Ubuntu.
  - Observables: share of non-white pixels of the page canvas, difference between
    two canvases, decode warnings in the console, text layer
    content, recorded violations read with `worker.evaluate`, request URLs, and
    the computed `color-scheme` of the root element.
- A manual check on an iPhone: the only check of real iOS Safari.

## Open Questions

None. The owner decided D2 and D4 on 2026-12-27.
