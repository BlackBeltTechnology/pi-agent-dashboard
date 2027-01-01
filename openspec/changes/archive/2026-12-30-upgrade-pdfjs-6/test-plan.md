# Test Plan — upgrade-pdfjs-6

Stage: design   Generated: 2026-12-27

Sources: the `file-and-url-preview` delta, design D1 to D6, the spike results and
"Seams under test". No clarification gaps. The rows follow the owner decisions
of 2026-12-27: WebAssembly decoders with the strict policy unchanged (D2), and
character maps included (D4).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | "PDF data files are served from a versioned same-origin path" (Files are in the build); D3 | EP (listed / not listed) | L1 | automated | `packages/client/dist` after a build; version read from the installed `pdfjs-dist/package.json` | the build contract test lists the files | `assets/pdfjs-<version>/wasm/` holds exactly `jbig2.wasm`, `openjpeg.wasm`, `jbig2_nowasm_fallback.js`, `openjpeg_nowasm_fallback.js` (each plus `.gz`), `LICENSE_JBIG2`, `LICENSE_OPENJPEG`, `LICENSE_PDFJS_JBIG2`, `LICENSE_PDFJS_OPENJPEG`, besides any other `.gz`; no `quickjs*` and no `qcms*` file anywhere in `dist` |
| E2 | same requirement (Vite dev server); D3 | decision table | L1 | automated | requests for: `wasm/jbig2_nowasm_fallback.js`; `wasm/jbig2.wasm`; `wasm/quickjs-eval.js`; `wasm/qcms_bg.wasm`; `wasm/../package.json`; `wasm/%2e%2e%2fpackage.json`; the listed decoder under version `0.0.0` | the plugin's dev middleware runs with a fake request and response | listed: status 200, a JavaScript content type or `application/wasm`, body bytes equal to the package file. All others: `next()` called once and nothing written |
| E3 | "works under the strict CSP without relaxing it" (Ordinary PDF raises no violation), "treats the document as inert content" (both scenarios); D2, D5 | EP (option set) | L1 | automated | pdf.js mocked with `version: "9.9.9"` | `PdfPreview` mounts | `getDocument` receives `wasmUrl: "/assets/pdfjs-9.9.9/wasm/"`, `useWorkerFetch: false`, and a `useWasm` that is not `false`; `PDFViewer` receives `enableAutoLinking: false` and no `scriptingManager` |
| E4 | "shows CJK text with non-embedded fonts"; D4 | EP | L1 | automated | `packages/client/dist` after a build; pdf.js mocked with `version: "9.9.9"` | the build contract test, and `PdfPreview` mounts | `assets/pdfjs-<version>/cmaps/` holds 168 `.bcmap` files and `LICENSE`; `getDocument` receives `cMapUrl: "/assets/pdfjs-9.9.9/cmaps/"` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | "decodes scanned-page images"; "works under the strict CSP without relaxing it" (Scanned page under enforce); D2 | decision table (JBIG2 / CCITT / JPEG 2000 / PostScript function) | L3 | automated | `bitmap-halftone.pdf`, `ccitt_EndOfBlock_false.pdf`, `bug_jpx.pdf`, `postscript_type4_many_outputs.pdf`; the worker response's own strict policy sent as the enforcing header; a violation recorder in the worker | each file is opened | the non-white share of the page canvas settles in 5-10 %, 55-75 %, 1-3 % and above 90 %; each scan requested its `.wasm` file and then its `_nowasm_fallback.js` file; the worker recorded 1, 1, 1 and 2 violations, all `script-src` with blocked URI `wasm-eval`; no "Unable to decode image" warning |
| F2 | "keeps its browser floor"; D1 | EP (function present / absent) | L3 | automated | `Map.prototype.getOrInsertComputed`, `WeakMap.prototype.getOrInsertComputed` and `Math.sumPrecise` deleted in the page and in the worker | `doc.pdf` and `bitmap-halftone.pdf` are opened | `doc.pdf`: text layer reads `sample-git fixture PDF`; `bitmap-halftone.pdf`: 5-10 % non-white; no error message in the preview |
| F3 | "shows CJK text with non-embedded fonts"; D4 | EP | L3 | automated | `noembed-sjis.pdf` (uses `90ms-RKSJ-H`, embeds no font); a browser with a Japanese font, checked first | the file is opened | the text layer reads `あいうえお`, more than 0.05 % of the page canvas is not white, and `cmaps/90ms-RKSJ-H.bcmap` answered 200 |
| F4 | "PDF data files…" (Text-only PDF loads no data file) | EP | L3 | automated | `doc.pdf` | the file is opened; requests are recorded | after the text layer reads `sample-git fixture PDF`, 0 requests went to `/assets/pdfjs-` |
| F5 | "does not restyle the dashboard"; D6 | state-transition (before / after the first PDF) | L3 | automated | the browser prefers a dark colour scheme | the computed root `color-scheme` is read on the start page, then `doc.pdf` is opened | after the text layer reads `sample-git fixture PDF`, the value is `normal`, as before |
| F6 | "works under the strict CSP without relaxing it" (Scanned page in report mode; Ordinary PDF raises no violation); D2 | decision table (same four files / text only) | L3 | automated | the four files of F1 and `doc.pdf`; the worker response's own strict policy sent as the only, report-only header; the recorder of F1 | each file is opened, then the four files once more with the header of F1 | the same canvas shares as F1; at most 0.5 % of the canvas pixels differ between the two openings of a file; no "Unable to decode image" warning; each scan requested its `.wasm` file and no `_nowasm_fallback.js` file; the worker recorded 1, 1, 1 and 4 violations (4 since Chromium 161, see design "Implementation notes"; the spike saw 2), all `wasm-eval`, and 0 for `doc.pdf` |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | "keeps its browser floor" | real device | — | manual-only | an iPhone on the oldest iOS available (18.x preferred), over the usual remote access | open an ordinary PDF and a JPEG 2000 scan | [judgment: pages show and the wait is acceptable; needs real iOS Safari hardware] |
| M2 | "renders as a continuous-scroll viewer" with the new viewer stylesheet | visual check | — | manual-only | the Electron app and a desktop browser, dark and light dashboard theme; a multi-page PDF, a scan, a Word file rendered to PDF, a PDF email attachment | scroll, select text, use the browser's find, look at the gutter and page edges | [judgment: looks and feels as before; the find bar is browser UI that a test cannot drive] |

---

## Covered by existing tests, no row added

- Teardown on target change: `PdfPreview.test.tsx` "switching target tears down
  the previous document". Task 2.2 moves its mock to `loadingTask.destroy`.
- Load order, scroll container, text layer option: the other cases of that file.
- pdf.js and its stylesheet stay out of the main bundle:
  `eml-bundle-exclusion.test.ts`.
- Trusted Types with a PDF open: `tests/e2e/trusted-types-budget.spec.ts` and
  `trusted-types-enforce.spec.ts` (run in task 5.4).
- PDF email attachment from a `blob:` URL: `tests/e2e/eml-preview.spec.ts`.
- Delivery of violation reports to the sink: `tests/e2e/csp-strict-report.spec.ts`
  WF4. F1 and F6 count at the source, in the worker, and send nothing to the
  shared counters. They count strict-policy events only: Firefox also reports each
  one under the `baseline` label, which the spike recorded.
  The spike measured what arrives in the store (design "Spike
  results: policy modes with WebAssembly on").
- Document scripts, in a browser: no row. `PDFViewer` can run them only through
  its `scriptingManager` option (`web/pdf_viewer.mjs:13072, 13614`). E3 checks
  that we do not pass one, and E1 that the sandbox files are not shipped.
- PDF with ICC colours, in a browser: no row. E3 checks `useWorkerFetch: false`,
  and E1 that the colour module is not shipped. The spike showed 0 violations.
- WebKit: no CI row. `playwright.config.ts` keeps every spec except
  `large-selection` on Chromium. F2 removes the newer functions instead, the
  spike ran the build in WebKit 18.2 (design "Spike results"), and M1 covers a
  real iPhone.

## Coverage summary

- Requirements covered: 7/7 added, 2/2 modified (by existing tests and M2)
- Scenarios by class: edge 4 · perf 0 · frontend 6 · error 0 · manual 2
- Scenarios by level: L1 4 · L3 6
- Scenarios by disposition: automated 10 · manual-only 2
- No performance row: the JPEG 2000 decoder is slower only under `enforce`, where
  such a page is blank today, and no limit is specified.

## New infra needed

- none. L3 runs in the default shards of `ci-e2e-browser.yml`; no enforcing
  harness is needed.
