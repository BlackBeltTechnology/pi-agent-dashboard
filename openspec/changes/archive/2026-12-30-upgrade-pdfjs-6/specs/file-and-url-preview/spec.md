## ADDED Requirements

### Requirement: PDF preview decodes scanned-page images

`PdfPreview` SHALL render page images encoded as JBIG2, CCITT fax and JPEG 2000. The decoders are separate files since pdf.js 5, so the preview SHALL tell pdf.js where they are.

#### Scenario: Scanned pages are not blank

- **GIVEN** three `.pdf` files whose only page content is a JBIG2, a CCITT and a JPEG 2000 image
- **WHEN** each is previewed
- **THEN** each page shows its image and pdf.js logs no "Unable to decode image" warning

### Requirement: PDF preview works under the strict CSP without relaxing it

The PDF preview SHALL decode images with WebAssembly where the CSP allows it. Where the CSP refuses WebAssembly, it SHALL fall back to the JavaScript decoders and show the same page. It SHALL NOT evaluate strings as code, and the `strict` policy SHALL NOT be relaxed for it. The `wasm-eval` violations this causes are accepted.

#### Scenario: Scanned page under enforce

- **GIVEN** `PI_DASHBOARD_CSP=enforce` in production mode, so the pdf.js worker response enforces the `strict` policy
- **WHEN** a `.pdf` with a JBIG2, CCITT or JPEG 2000 image is previewed
- **THEN** the image renders through the JavaScript decoder
- **AND** every violation raised by the pdf.js worker is a `script-src` violation with blocked URI `wasm-eval`

#### Scenario: Scanned page in report mode

- **GIVEN** the default `report` mode
- **WHEN** a `.pdf` with images of one of these formats is previewed once, whatever its number of pages
- **THEN** the image renders through the WebAssembly decoder and no JavaScript decoder is requested
- **AND** the pdf.js worker raises at most one `script-src` violation of the `strict` policy

#### Scenario: Ordinary PDF raises no violation

- **WHEN** a `.pdf` without such images and without PostScript functions is previewed, also one with ICC colours
- **THEN** the pdf.js worker raises no `script-src` violation

### Requirement: PDF data files are served from a versioned same-origin path

The client build SHALL place the pdf.js data files the preview needs under `assets/pdfjs-<version>/`, where `<version>` is the installed `pdfjs-dist` version. The preview SHALL request them from the same version it runs, and only when a document needs them.

#### Scenario: Files are in the build

- **WHEN** `npm run build` runs
- **THEN** `dist/assets/pdfjs-<version>/wasm/` holds each image decoder as WebAssembly and as JavaScript, and their licence files
- **AND** no file of the pdf.js scripting sandbox (`quickjs-eval.*`) and no colour module (`qcms_bg.wasm`) is in the build

#### Scenario: Text-only PDF loads no data file

- **WHEN** a `.pdf` that holds only Latin text in a standard font is previewed
- **THEN** no request goes to `assets/pdfjs-<version>/`

#### Scenario: Vite dev server

- **GIVEN** the dashboard runs with `--dev`
- **WHEN** a `.pdf` with a JBIG2 image is previewed
- **THEN** the decoder file is served and the image renders
- **AND** it renders through the WebAssembly decoder in `enforce` mode too, because responses proxied to Vite carry only the `baseline` policy

### Requirement: PDF preview keeps its browser floor

The PDF preview SHALL NOT need a newer browser than pdf.js 4.10.38 did. That version needs `Promise.try`, which arrived in iOS Safari 18.2 and Chromium 128. A `pdfjs-dist` update SHALL NOT raise that floor without a spec change.

#### Scenario: Browser without the newest JavaScript functions

- **GIVEN** a browser that lacks `Map.prototype.getOrInsertComputed` and `Math.sumPrecise`, as iOS Safari 18.2 does
- **WHEN** a `.pdf` is previewed
- **THEN** the pages render

### Requirement: PDF preview treats the document as inert content

A previewed PDF is untrusted. The preview SHALL NOT run JavaScript contained in the document, and SHALL NOT turn plain text in a page into links. Link annotations made by the document author keep working.

#### Scenario: Document script does not run

- **GIVEN** a `.pdf` with an open action or a form field that contains JavaScript
- **WHEN** it is previewed
- **THEN** no document script runs

#### Scenario: Plain-text address stays text

- **GIVEN** a `.pdf` whose page text contains `https://example.com` without a link annotation
- **WHEN** it is previewed
- **THEN** the address is selectable text, not a link

### Requirement: PDF preview does not restyle the dashboard

Opening a PDF loads the pdf.js viewer stylesheet, which stays loaded. It SHALL NOT change the `color-scheme` of the dashboard page, so native inputs and scrollbars outside the preview look the same before and after.

#### Scenario: System set to dark

- **GIVEN** the operating system prefers a dark colour scheme
- **WHEN** a `.pdf` is previewed
- **THEN** the computed `color-scheme` of the root element is the same as before the preview opened

### Requirement: PDF preview shows CJK text with non-embedded fonts

The PDF preview SHALL load the predefined character maps a document refers to, so Chinese, Japanese and Korean text whose font is not embedded is shown with a system font. The device has to have a font for that script; the preview ships none.

#### Scenario: Shift-JIS document without an embedded font

- **GIVEN** a `.pdf` that uses the predefined `90ms-RKSJ-H` character map and embeds no font
- **AND** a device with a Japanese system font
- **WHEN** it is previewed
- **THEN** the page shows its text instead of a blank page

## MODIFIED Requirements

### Requirement: PDF preview ships as a lazy chunk

The `PdfPreview` component SHALL be imported via dynamic `import()` (`React.lazy`) so that the `pdfjs-dist` dependency does NOT appear in the main client bundle. The build output SHALL place pdfjs in a separate chunk loaded only when a PDF preview mounts. This includes the pdfjs component viewer (`pdfjs-dist/legacy/web/pdf_viewer.mjs`) and its stylesheet (`pdfjs-dist/legacy/web/pdf_viewer.css`): both SHALL ride the lazy `PdfPreview` chunk and SHALL NOT appear in the main JS or main CSS bundle.

#### Scenario: Main bundle excludes pdfjs

- **WHEN** `npm run build` runs
- **THEN** the main entry chunk (`assets/index-*.js`) does NOT contain `pdfjs-dist`
- **AND** a separate chunk containing `pdfjs-dist` exists

#### Scenario: Main CSS bundle excludes the pdfjs viewer stylesheet

- **WHEN** `npm run build` runs
- **THEN** the main CSS chunk (`assets/index-*.css`) does NOT contain the `pdf_viewer.css` viewer rules (e.g. the `.pdfViewer` / `.textLayer` selectors)
- **AND** those rules appear only in a lazily-loaded asset

### Requirement: PDF preview renders as a continuous-scroll viewer

`PdfPreview` SHALL render the document via the pdfjs component viewer (`PDFViewer` from `pdfjs-dist/legacy/web/pdf_viewer.mjs`) in continuous-scroll mode: all pages stacked vertically in a single scroll container, with page rendering virtualized (only near-viewport pages painted). The component SHALL enable the text layer so text is selectable and in-document find works. It SHALL NOT render a Prev/Next paging toolbar; navigation is native scroll. The public component contract (`Props { target, srcUrl? }`) is unchanged, so `DocxPreview`, `PptxPreview`, and `EmlPreview` reuse it unmodified via `srcUrl`.

Because `pdfjs-dist/legacy/web/pdf_viewer.mjs` reads `globalThis.pdfjsLib` at module-evaluation time (a side-effect global set only when the main `pdfjs-dist/legacy/build/pdf.mjs` module evaluates) and has no static import edge to it, `PdfPreview` SHALL fully load that main module BEFORE importing the viewer module. It SHALL NOT load the two concurrently (e.g. via `Promise.all`), since Vite splits them into separate chunks with no module-graph ordering guarantee and a viewer-first evaluation throws `Cannot destructure property 'AbortException' of 'globalThis.pdfjsLib' as it is undefined`.

#### Scenario: Multi-page PDF scrolls continuously

- **GIVEN** a `.pdf` with multiple pages is previewed
- **WHEN** the user scrolls the preview
- **THEN** pages flow continuously in one scroll container (no Prev/Next click required)
- **AND** no Prev/Next paging toolbar is present

#### Scenario: PDF text is selectable and findable

- **GIVEN** a text-bearing `.pdf` is previewed
- **WHEN** the user selects text or triggers browser find (ctrl-F)
- **THEN** the text layer allows selection and the find matches within the document

#### Scenario: Viewer honours dark theme

- **GIVEN** a dark dashboard theme is active
- **WHEN** a PDF preview mounts
- **THEN** the viewer gutter/background honours the dashboard `--bg-canvas` theme token rather than the pdfjs default light background

#### Scenario: Viewer loads after the pdfjs global is populated

- **GIVEN** a `.pdf` is previewed
- **WHEN** `PdfPreview` mounts the viewer
- **THEN** the main `pdfjs-dist/legacy/build/pdf.mjs` module SHALL be fully loaded (populating `globalThis.pdfjsLib`) before `pdfjs-dist/legacy/web/pdf_viewer.mjs` is imported
- **AND** the viewer mounts without a `globalThis.pdfjsLib` destructuring error
