## Why

The PDF preview runs on `pdfjs-dist` 4.10.38 (January 2025). The latest
release is 6.5.438 (2026-11-01), two majors ahead. Three things make the
update worth doing:

- **Strict CSP.** pdf.js 4 compiles PDF functions with `new Function` and
  JPEG 2000 with inline WebAssembly. Under the strict policy
  (`PI_DASHBOARD_CSP=enforce`) a JPEG 2000 page is blank, and in the default
  `report` mode such files add strict `script-src` violations. pdf.js 6 has no
  string evaluation and falls back to JavaScript decoders, so such pages render
  under the strict policy. The violations do not go away (see Impact).
- **Support.** pdf.js fixes land only in the current line. No known advisory
  affects 4.10.38 today, but the next one would force this same jump in a
  hurry.
- **It cannot be a plain version bump.** A spike showed that 6.5.438 with
  today's code renders scanned pages (JBIG2, CCITT fax, JPEG 2000) blank and
  has no `doc.destroy()`, which the preview calls on every close.

## What Changes

- Bump `pdfjs-dist` `^4.10.38` → `^6.5.438` in `packages/client`, the only
  package that uses it.
- Switch the four imports in `PdfPreview.tsx` to the `legacy/` build. The
  modern build of 6.x needs iOS Safari 26.2; the legacy build keeps today's
  floor (iOS Safari 18.2).
- Replace the removed `PDFDocumentProxy.destroy()` with
  `loadingTask.destroy()`.
- Add a small Vite plugin that puts the pdf.js decoder files under
  `assets/pdfjs-<version>/` in the build and serves them in dev. Point
  pdf.js at them with `wasmUrl`.
- Decode with WebAssembly and leave the strict CSP policy as it is (owner
  decision 2026-12-27). Under `enforce` pdf.js falls back to its JavaScript
  decoders by itself; a spike confirmed that. The build ships both forms.
- Keep today's link behaviour: turn off the automatic linking of plain-text
  addresses that pdf.js switched on in 5.1.
- Stop the new viewer stylesheet from changing the colour scheme of the whole
  dashboard after the first PDF is opened.
- Ship the predefined character maps, so Chinese, Japanese and Korean PDFs
  without embedded fonts show text instead of a blank page. This gap exists
  today and uses the same plugin. (owner decision 2026-12-27)

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-and-url-preview`: the two PDF requirements name the `legacy/` module
  paths. New requirements cover scanned-page images, the fallback under the
  strict CSP, versioned data files, the browser floor, inert document content,
  an unchanged dashboard colour scheme, and CJK character maps.

`baseline-content-security-policy` does not change.

## Impact

- Files:
  - `packages/client/package.json`, `pnpm-lock.yaml`
  - `packages/client/src/components/preview/PdfPreview.tsx`
  - `packages/client/pdfjs-assets-plugin.ts` (new) and
    `packages/client/vite.config.ts`
  - `packages/client/scripts/precompress.mjs` (one extension, `.wasm`)
  - `packages/client/src/components/preview/__tests__/PdfPreview.test.tsx`
    (module mocks name the old paths)
  - `packages/client/src/index.css` (one rule)
  - new tests: `packages/client/src/__tests__/pdfjs-assets-plugin.test.ts` and
    `pdfjs-assets-build.test.ts`, `tests/e2e/pdf-preview.spec.ts`, and five
    small PDFs in `docker/fixtures/sample-git/pdfjs/`
  - the `AGENTS.md` rows of those files
  - `docs/architecture.md` (one stale pdf.js line, via DocScribe)
- Every PDF surface goes through `PdfPreview`: the editor pane, chat preview
  cards, Word and PowerPoint renders, and email attachments. Their code does
  not change.
- Not consumers: `document-converter`, `docs-site` and the Craft PDF validator
  (`validators/pdf.mjs`) do not use `pdfjs-dist`.
- **Cost for `enforce-strict-csp-default`:** each time a scanned PDF is opened in
  Chromium or Firefox, the pdf.js worker logs one strict `script-src` violation
  (`wasm-eval`), in `report` and in `enforce` mode. A PDF with PostScript
  functions logs at least one too. Safari logs none. The soak gate of that change
  wants zero over 14 days, so one such PDF stops it until its owner adds an
  exclusion. Accepted by the owner; numbers in design.md.
- Transitive: the optional `@napi-rs/canvas` moves 0.1.100 → 1.0.x. Today only
  pdf.js pulls it, only its Node path uses it, and it has prebuilds for every
  platform we ship. It has no install script, so `allowBuilds` stays as is.
- Size: the lazy PDF code grows by about 90 KB gzipped (main and viewer
  chunks). The worker shrinks slightly. The build gains about 0.8 MB of
  decoders and 1.7 MB of character maps. A browser fetches
  them only when a document needs one.
- Compatibility: no server, protocol, config or data change. No migration.
- Rollback: revert the commit and rebuild the client.
- Docs: `packages/docs-site/src/content/docs/tools/file-preview.mdx` (one
  sentence on CJK PDFs). Nothing else
  visible changes.
- Mockup: skipped - a dependency update with no intended visual change.

## Discipline Skills

- `security-hardening`: the preview parses untrusted files. Check the CSP
  modes, the worker origin, script execution and link handling.
- `performance-optimization`: under `enforce` the JavaScript JPEG 2000 decoder is
  slower than WebAssembly, and the preview is used on phones.
- `review-code`: before commit.
