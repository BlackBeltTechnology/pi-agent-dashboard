# file-and-url-preview Specification

## Purpose
TBD - created by archiving change render-file-previews. Update Purpose after archive.

## Requirements

### Requirement: ViewTarget discriminated union

The dashboard SHALL define a `ViewTarget` discriminated union in `packages/shared/src/types.ts` with exactly two variants: `{ kind: "file"; cwd: string; path: string }` and `{ kind: "url"; url: string }`. The `/view` composer command SHALL parse `@<relPath>` into a file target and `http(s)://…` into a URL target, then route that target to the internal editor pane (see `internal-monaco-editor-pane` → "`/view` opens its target in the editor pane"). `ChatMessage` SHALL NOT carry a `view?` field; `/view` no longer injects an inline preview row into the chat transcript.

#### Scenario: File target shape

- **GIVEN** the user runs `/view @docs/foo.md` while in a session with `cwd = "/home/u/proj"`
- **WHEN** the composer constructs a `ViewTarget`
- **THEN** the result is `{ kind: "file", cwd: "/home/u/proj", path: "docs/foo.md" }`

#### Scenario: URL target shape

- **GIVEN** the user runs `/view https://youtu.be/abc123`
- **WHEN** the composer constructs a `ViewTarget`
- **THEN** the result is `{ kind: "url", url: "https://youtu.be/abc123" }`

#### Scenario: No inline view row

- **GIVEN** the user runs `/view @docs/foo.md`
- **WHEN** the command is handled
- **THEN** no `ChatMessage` with a `view` field is produced and the chat transcript gains no inline `PreviewCard`
- **AND** the target opens in the editor pane instead

#### Scenario: Legacy `view` field is inert on replay

- **GIVEN** an OLD persisted session whose messages were serialized with a `view` field
- **WHEN** that session is reduced/replayed by code that includes this change
- **THEN** the `view` field is silently ignored (dropped) — no error is thrown, no inline `PreviewCard` renders
- **AND** every other field on the message remains intact

### Requirement: Renderer dispatch is purely shape-based

A pure function `dispatchPreview(target: ViewTarget): RendererKind` SHALL select the
renderer using only the target's shape (extension for files; host + URL extension for
URLs). It SHALL NOT perform server round-trips, MIME sniffing, or file reads to make the
decision. `RendererKind` SHALL be one of
`"markdown" | "asciidoc" | "html" | "pdf" | "video" | "audio" | "image" | "youtube" | "docx" | "pptx" | "spreadsheet" | "email" | "diagram" | "webpage" | "fallback"`.
The `.pptx` file extension (compared case-insensitively) SHALL map to `"pptx"`. An http(s) URL target that is not a YouTube host SHALL map to `"webpage"` unless its path has a media or document extension whose renderer accepts URL targets; `.html`, `.htm`, `.md` and other file-only kinds map to `"webpage"` for URL targets. Framing decisions are made by that renderer, not by dispatch. `"webpage"` is not a canvas type.

#### Scenario: Markdown extension
- **WHEN** `dispatchPreview({ kind: "file", cwd, path: "x.md" })` is called
- **THEN** the result is `"markdown"`

#### Scenario: PDF extension
- **WHEN** the file extension is `.pdf`
- **THEN** the result is `"pdf"`

#### Scenario: Video extensions
- **WHEN** the file extension is one of `.mp4`, `.webm`, `.mov`
- **THEN** the result is `"video"`

#### Scenario: Audio extensions
- **WHEN** the file extension is one of `.mp3`, `.wav`, `.ogg`, `.m4a`, `.flac`
- **THEN** the result is `"audio"`

#### Scenario: Image extensions
- **WHEN** the file extension is one of `.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.webp`
- **THEN** the result is `"image"`

#### Scenario: HTML extension
- **WHEN** the file extension is `.html` or `.htm`
- **THEN** the result is `"html"`

#### Scenario: DOCX extension
- **WHEN** the file extension is `.docx` (compared case-insensitively)
- **THEN** the result is `"docx"`

#### Scenario: PPTX extension
- **WHEN** the file extension is `.pptx` (compared case-insensitively)
- **THEN** the result is `"pptx"`

#### Scenario: Spreadsheet extensions
- **WHEN** the file extension is `.xlsx` or `.csv` (compared case-insensitively)
- **THEN** the result is `"spreadsheet"`

#### Scenario: EML extension
- **WHEN** the file extension is `.eml`
- **THEN** the result is `"email"`

#### Scenario: PlantUML extensions
- **WHEN** the file extension is `.puml` or `.plantuml` (compared case-insensitively)
- **THEN** the result is `"diagram"`

#### Scenario: Unknown file extension
- **WHEN** the file extension is unrecognized (e.g. `.dat`)
- **THEN** the result is `"fallback"`

#### Scenario: Generic web URL
- **WHEN** `dispatchPreview({ kind: "url", url: "https://example.com/docs" })` is called
- **THEN** the result is `"webpage"`

#### Scenario: Web URL with a media extension
- **WHEN** the URL is `https://example.com/clip.mp4`
- **THEN** the result is `"video"`

#### Scenario: Web URL ending in .html
- **WHEN** the URL is `https://example.com/index.html`
- **THEN** the result is `"webpage"`

### Requirement: Binary-safe file serving endpoint

The server SHALL expose `GET /api/file/raw?cwd=&path=` that streams the file contents with `Content-Type` derived from the file extension via a shared `extToContentType` mapping. The endpoint SHALL enforce the same anti-traversal gate as `/api/file`: `cwd` must be admitted by the shared cwd admission guard (`core-cwd-admission`: a known folder — session cwd, pinned directory or workspace folder — or a subdirectory / linked worktree whose main checkout is a known folder), and the resolved path must pass the layered file-read containment check (`file-read-containment`: cwd, git common root, artifact roots, or an access grant). The endpoint SHALL support HTTP `Range` requests so `<video>` seek bars work.

The endpoint SHALL accept an optional `download` query parameter. When its value is exactly `1`, the response SHALL carry `Content-Disposition: attachment; filename="<ascii>"; filename*=UTF-8''<encoded>`, where the name is the basename of the resolved path. `<ascii>` SHALL replace every character outside printable ASCII (0x20–0x7E), plus `"` and `\`, with `_`. `<encoded>` SHALL be the RFC 5987 percent-encoding of the UTF-8 basename. Otherwise the response SHALL carry `Content-Disposition: inline`. The `download` parameter SHALL NOT change admission, containment, `Content-Type`, the scriptable-type sandbox CSP and `nosniff` headers, caching or Range handling.

#### Scenario: Unknown cwd rejected

- **GIVEN** `cwd` is not admitted (not a known folder, nor a subdirectory or linked worktree whose main checkout is a known folder)
- **WHEN** the client requests `/api/file/raw?cwd=/unknown&path=foo.pdf`
- **THEN** the server responds with HTTP 403 and `{ success: false, error: "unknown session path", code: "cwd_unknown" }`

#### Scenario: Path traversal rejected

- **GIVEN** `cwd` is a known session cwd
- **WHEN** the client requests `/api/file/raw?cwd=/home/u/proj&path=../../../etc/passwd`
- **THEN** the server responds with HTTP 403 and `{ success: false, error: "path outside working directory" }`

#### Scenario: PDF served with correct Content-Type

- **GIVEN** `foo.pdf` exists inside a known cwd
- **WHEN** the client requests `/api/file/raw?cwd=…&path=foo.pdf`
- **THEN** the response Content-Type is `application/pdf` and the body is the raw file bytes

#### Scenario: Range request returns 206

- **GIVEN** `video.mp4` exists inside a known cwd
- **WHEN** the client requests with `Range: bytes=1024-2047`
- **THEN** the response status is 206 (Partial Content) with the requested byte range and a `Content-Range` header

#### Scenario: Missing file returns 404

- **GIVEN** the resolved path does not exist on disk
- **WHEN** the client requests `/api/file/raw`
- **THEN** the response status is 404

#### Scenario: Pinned folder without a session is served
- **GIVEN** `cwd` is a pinned directory with no live session
- **WHEN** the client requests `/api/file/raw?cwd=<pinned>&path=report.pdf`
- **THEN** the server SHALL stream the file with HTTP 200

#### Scenario: Download mode sends an attachment disposition
- **GIVEN** `notes/summary.md` exists inside a known cwd
- **WHEN** the client requests `/api/file/raw?cwd=…&path=notes/summary.md&download=1`
- **THEN** the response status is 200, the body is the file bytes, and `Content-Disposition` is `attachment; filename="summary.md"; filename*=UTF-8''summary.md`

#### Scenario: Default stays inline
- **WHEN** the client requests `/api/file/raw` without `download`, or with `download=0`
- **THEN** `Content-Disposition` is `inline`

#### Scenario: Unsafe file name cannot inject headers
- **GIVEN** a file whose basename is `a"b\r\nX-Evil: 1 é.txt` exists inside a known cwd
- **WHEN** the client requests it with `download=1`
- **THEN** the `filename` value contains no `"`, CR, LF or non-ASCII byte, no `X-Evil` response header exists, and `filename*` percent-encodes the original name

#### Scenario: Download mode keeps the scriptable-type sandbox
- **GIVEN** `page.svg` exists inside a known cwd
- **WHEN** the client requests it with `download=1`
- **THEN** the response carries the same sandbox `Content-Security-Policy` and `X-Content-Type-Options: nosniff` as without `download`

#### Scenario: Download mode does not widen admission
- **WHEN** the client requests `/api/file/raw?cwd=/unknown&path=foo.pdf&download=1` or a traversal path with `download=1`
- **THEN** the server responds with the same 403 as without `download`

### Requirement: AsciiDoc rendering endpoint

The server SHALL expose `GET /api/file/render?cwd=&path=` that runs `asciidoctor` in `safe: "secure"` mode against the file and returns `{ success: true, data: { html, repairs, warnings, mtime } }` (`mtime` = the file's modification token at read time). The convert SHALL set the `showtitle` attribute so the document title (`= Title`) is kept as an `<h1>` in the embedded output. The server SHALL run AsciiDoc markup repair (see `markup-repair`) on the source and convert the repaired source when any repair applies, else the original, converting once per request; with the query parameter `repair=0` the server SHALL skip repair and convert the original source (`repairs: []`); `repairs` SHALL list each applied repair `{ rule, line }` (empty when none) and `warnings` SHALL list the converter's diagnostics for the converted source (empty when none). It SHALL reject any extension other than `.adoc` / `.asciidoc` with HTTP 400. It SHALL enforce the same anti-traversal gate as `/api/file/raw`.

#### Scenario: AsciiDoc rendered to sanitized HTML

- **GIVEN** `notes.adoc` exists in a known cwd and contains valid AsciiDoc
- **WHEN** the client requests `/api/file/render?cwd=…&path=notes.adoc`
- **THEN** the response is `{ success: true, data: { html: "<HTML>", repairs: [], warnings: [], mtime: <number> } }` with HTML safe to render via `dangerouslySetInnerHTML`

#### Scenario: Repaired AsciiDoc reports repairs

- **GIVEN** `guide.adoc` contains a listing block that is never closed before `== Next`
- **WHEN** rendered through this endpoint
- **THEN** `repairs` contains an `A2` entry with the opener's line and `html` renders `Next` as a section heading

#### Scenario: Repair skipped on request

- **GIVEN** `guide.adoc` contains a listing block that is never closed before `== Next`
- **WHEN** the client requests `/api/file/render?cwd=…&path=guide.adoc&repair=0`
- **THEN** `repairs` is empty and `html` renders `Next` inside the unterminated listing

#### Scenario: Non-AsciiDoc rejected

- **WHEN** the path's extension is `.md`
- **THEN** the response status is 400 and `{ success: false, error: "renderer not supported for extension" }`

#### Scenario: Secure mode neutralizes includes

- **GIVEN** `evil.adoc` contains `include::/etc/passwd[]`
- **WHEN** rendered through this endpoint
- **THEN** the returned HTML does NOT contain `/etc/passwd` contents (the include directive is neutralized by `safe: "secure"`)

#### Scenario: Document title is rendered

- **GIVEN** `guide.adoc` starts with `= Field Guide`
- **WHEN** rendered through this endpoint
- **THEN** the returned HTML contains `<h1>Field Guide</h1>`

### Requirement: HTML preview is sandboxed without script execution

The `HtmlPreview` component SHALL render local `.html` files by framing a live-server **static target** for the file, so relative stylesheets, scripts and images resolve against the file's document root. The frame SHALL never carry `allow-same-origin`. On a surface that declares operator provenance (the preview overlay opened by a click, an editor tab last activated by the operator), it SHALL run scripts with open egress. On every other surface it SHALL use the restricted preview-egress policy. A "Static (no scripts)" mode SHALL render the same document with an empty sandbox. The component SHALL NOT populate `srcdoc` from file contents. HTML in chat content SHALL NOT be rendered by this component.

#### Scenario: Sandbox excludes scripts

- **GIVEN** a local `.html` file containing a `<script>` tag
- **WHEN** the user opens it and selects "Static (no scripts)"
- **THEN** the frame's sandbox is empty and the `<script>` does not execute

#### Scenario: Scripts run isolated on operator open

- **GIVEN** a local `.html` file whose script writes text into the page
- **WHEN** the user opens it from the file tree or by clicking a chat file link
- **THEN** the script runs and its output is visible
- **AND** the frame's sandbox does not contain `allow-same-origin`

#### Scenario: Undeclared surface is restricted

- **GIVEN** an agent-emitted preview card for a local `.html` file
- **WHEN** it renders without an operator click
- **THEN** it uses the restricted preview-egress policy

#### Scenario: Observe-tier reader still previews HTML

- **GIVEN** a browser authenticated with a tier that may read files but not control live servers
- **WHEN** it opens a local `.html` preview
- **THEN** the page renders as a static target

#### Scenario: Relative assets resolve

- **GIVEN** `mockups/a/index.html` linking `./style.css` and `img/logo.png`
- **WHEN** it opens in the chat preview overlay or the editor pane
- **THEN** both assets load and the page renders styled

#### Scenario: Chat HTML content NOT rendered

- **GIVEN** an agent message contains an `<html>` block in its content
- **WHEN** the message renders in `ChatView`
- **THEN** the existing markdown / text rendering path runs; the `HtmlPreview` component does NOT render chat content (HtmlPreview is only invoked for a local `.html` file target)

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

### Requirement: Preview overlay does not block the composer

The file/URL preview overlay SHALL be a non-blocking inspector: while it is open, the chat composer (textarea and all its controls, including the send button) SHALL remain interactive. The overlay's dimming backdrop SHALL NOT intercept pointer events over the composer region, so a user can send a new prompt without first dismissing the preview. Explicit dismissal (Esc, close button, backdrop click outside the panel) SHALL still close the overlay.

This preserves the companion invariant (change `fix-file-preview-survives-message-churn`): the overlay stays open with its content intact across a new message, streaming tokens, and the streaming→committed transition.

#### Scenario: Send a prompt while a preview is open

- **WHEN** a file preview overlay is open
- **AND** the user types a prompt into the composer and clicks the send button
- **THEN** the prompt SHALL be sent (the send-button click SHALL NOT be intercepted by the preview backdrop)
- **AND** the overlay SHALL remain open with its content intact

#### Scenario: Explicit dismissal still closes the overlay

- **WHEN** a file preview overlay is open
- **AND** the user presses Escape
- **THEN** the overlay SHALL close

### Requirement: Markdown preview enables frontmatter properties

When a file dispatches to the `"markdown"` renderer (a `.md`/`.mdx` file in `FilePreviewOverlay` or any inline markdown preview surface), the renderer SHALL pass `frontmatter="properties"` to `MarkdownContent` so a leading YAML frontmatter block renders as a collapsed Properties panel above the body instead of being hidden or mangled.

#### Scenario: Markdown file with frontmatter opened in overlay

- **WHEN** the user opens a `.md` file whose content begins with a YAML frontmatter block in `FilePreviewOverlay`
- **THEN** the overlay SHALL render a collapsed Properties panel above the markdown body
- **AND** the frontmatter SHALL NOT render as a heading or a thematic break

#### Scenario: Markdown file without frontmatter

- **WHEN** the user opens a `.md` file with no leading frontmatter block
- **THEN** no Properties panel SHALL render and the body SHALL render normally

### Requirement: Audio preview renderer

The dashboard SHALL provide an `AudioPreview` renderer for audio file targets. It SHALL
stream bytes from `/api/file/raw` into an `<audio controls preload="metadata">` element,
relying on the raw endpoint's HTTP Range support for seeking. It SHALL show a loading
state and an error state on fetch failure, mirroring the other `preview/*` renderers.

#### Scenario: Audio file renders with native controls
- **GIVEN** a target `{ kind: "file", cwd, path: "assets/chime.mp3" }`
- **WHEN** the audio preview renders
- **THEN** it mounts `<audio controls>` sourced from `/api/file/raw?cwd=&path=assets/chime.mp3`
- **AND** the seek bar works via the endpoint's Range responses

### Requirement: DOCX rendered two ways, engine-gated

The server render endpoint `GET /api/file/render?cwd=&path=` SHALL, for a `.docx` file, return a
discriminated result `{ success: true, data: { mode, … } }` where `mode` is `"pdf"` or `"html"`:

- When the `document-converter` engine is available, the endpoint SHOULD render the docx to PDF
  via the existing `renderPdf` facade, cache it (keyed by path + mtime + size), and return
  `{ mode: "pdf" }`; the PDF bytes SHALL be streamed by a companion
  `GET /api/file/rendered-pdf?cwd=&path=` endpoint, not inlined in this response.
- Otherwise — or when any engine call fails (`DOCKER_UNAVAILABLE`, non-zero exit, timeout) — the
  endpoint SHALL fall back to `{ mode: "html", html, truncated, imageCount, note }`, where `html`
  is produced by `mammoth` and DOMPurify-sanitized server-side. The `mammoth` parse SHALL apply
  a `transformDocument` hyperlink-guard that sets `href` to an empty string on any hyperlink node
  whose href and anchor are both null, so documents that would otherwise crash `mammoth` render
  successfully, and SHALL apply the bounded-preview policy (strip images past a count/byte cap).

The endpoint SHALL reject any extension it does not support (compared case-insensitively) with
HTTP 400, SHALL enforce anti-traversal by calling the same shared gate helper as
`/api/file/raw`, and SHALL reject a file whose size exceeds a configured cap (HTTP 413) before
reading it into memory. The raw `.docx` bytes SHALL NOT be returned to the client. A missing or
unavailable engine SHALL never fail the request.

#### Scenario: Engine available renders to PDF
- **GIVEN** the `document-converter` engine is available
- **WHEN** a valid `.docx` is requested
- **THEN** the response is `{ mode: "pdf" }` and `GET /api/file/rendered-pdf` streams the PDF bytes

#### Scenario: Engine unavailable falls back to sanitized HTML
- **GIVEN** the engine is unavailable (or its call fails)
- **WHEN** a valid `.docx` with headings and a table is requested
- **THEN** the response is `{ mode: "html" }` whose `html` contains the heading and table markup
  with no `<script>` or event-handler attributes

#### Scenario: Hyperlink-guard prevents the null-href crash (html mode)
- **GIVEN** the engine is unavailable and a `.docx` contains a hyperlink with neither a URL
  target nor an internal anchor
- **WHEN** it is rendered
- **THEN** the response is `success: true`, `mode: "html"` with rendered HTML (no server error)

#### Scenario: Image-heavy docx is bounded (html mode)
- **GIVEN** the engine is unavailable and a `.docx` whose image count or HTML size exceeds the cap
- **WHEN** it is rendered
- **THEN** `data.truncated` is `true`, images are replaced with placeholders, and `data.html`
  stays below the byte cap

#### Scenario: Corrupt docx degrades, does not crash
- **WHEN** a corrupt or non-zip `.docx` is requested
- **THEN** the response is `{ success: false, error }` and the worker does not crash

#### Scenario: Oversize docx rejected before read
- **WHEN** a `.docx` larger than the size cap is requested
- **THEN** the response is HTTP 413 and the full file is not read into memory

### Requirement: Spreadsheet parse endpoint

The server SHALL expose `GET /api/file/sheet?cwd=&path=&limit=` that parses a `.xlsx` or `.csv`
file with SheetJS and returns
`{ success: true, data: { sheets: [{ name, header, rows, totalRows, totalCols, truncated }], activeSheet, encoding } }`.
Each sheet's `rows` SHALL be bounded to the first N rows (default 500, overridable up to a
maximum by `limit`) and to a configured column cap, with `truncated` set when the sheet exceeds
either cap and `totalRows`/`totalCols` reporting the true dimensions. For `.csv`, the endpoint
SHALL detect the file encoding and decode to UTF-8 before parsing, reporting the decoded charset
in `data.encoding`. The endpoint SHALL reject any extension other than `.xlsx`/`.csv` (compared
case-insensitively) with HTTP 400, SHALL enforce anti-traversal by calling the same shared gate
helper as `/api/file/raw`, and SHALL reject a file whose size exceeds a configured cap
(HTTP 413) before reading it into memory.

#### Scenario: Multi-sheet workbook parsed with tabs
- **WHEN** a `.xlsx` with multiple sheets is requested
- **THEN** `data.sheets` has one entry per sheet and `data.activeSheet` names the first

#### Scenario: Large sheet is bounded
- **GIVEN** a sheet with more rows than the cap
- **WHEN** it is requested
- **THEN** its `rows` length equals the cap, `truncated` is `true`, and `totalRows` reports the
  true row count

#### Scenario: Non-UTF-8 csv decoded
- **GIVEN** a `.csv` encoded as windows-1250 (e.g. Hungarian, with ő/ű double-acute vowels)
- **WHEN** it is requested
- **THEN** the accented characters decode correctly and `data.encoding` reports a
  Central-European (Latin-2 family) charset such as `"ISO-8859-2"` or `"windows-1250"`
  (statistical detection may label either; both decode the shared Hungarian letters identically)

#### Scenario: Password-protected or corrupt spreadsheet degrades
- **WHEN** a password-protected or corrupt spreadsheet is requested
- **THEN** the response is `{ success: false, error }` and the worker does not crash

#### Scenario: Oversize spreadsheet rejected before read
- **WHEN** a `.xlsx`/`.csv` larger than the size cap is requested
- **THEN** the response is HTTP 413 and the full file is not read into memory

### Requirement: DOCX and spreadsheet renderers mount in shared shells

`PreviewBody` SHALL render the `"docx"` kind with a `DocxPreview` component and the
`"spreadsheet"` kind with a `SpreadsheetPreview` component, so both the inline `PreviewCard` and
the `/view` overlay use the same renderer. `DocxPreview` SHALL fetch `/api/file/render`, show
loading and error states, and branch on `data.mode`: for `"pdf"` it SHALL mount the existing
`PdfPreview` against `/api/file/rendered-pdf`; for `"html"` it SHALL render the sanitized HTML
via `dangerouslySetInnerHTML` and show a truncation banner when `data.truncated`.
`SpreadsheetPreview` SHALL fetch `/api/file/sheet`,
render a frozen-header grid with sheet tabs for multi-sheet workbooks, and show a truncation
banner reporting bounded vs. total rows (and decoded charset for `.csv`). Any server
`{ success: false }` SHALL render the existing `FallbackPreview` download card, except an HTTP 413
size-cap refusal, which SHALL render `TooLargePreview` with the office size cap for that kind
(see `untrusted-content-ingestion`).

#### Scenario: docx inline and overlay share the renderer
- **WHEN** a `.docx` is viewed inline and then expanded to the `/view` overlay
- **THEN** both render via `DocxPreview`

#### Scenario: docx pdf mode mounts PdfPreview
- **GIVEN** a `/api/file/render` response with `mode: "pdf"`
- **WHEN** `DocxPreview` renders
- **THEN** it mounts `PdfPreview` pointed at `/api/file/rendered-pdf`

#### Scenario: Truncation banner shown when bounded
- **GIVEN** a spreadsheet response with `truncated: true`
- **WHEN** `SpreadsheetPreview` renders
- **THEN** a banner shows the bounded row count, the total row count, and a download affordance

#### Scenario: Server failure falls back to download
- **GIVEN** a server response `{ success: false }` with a status other than 413
- **WHEN** the renderer handles it
- **THEN** the existing `FallbackPreview` download card is shown

#### Scenario: Size-cap refusal shows the too-large notice
- **GIVEN** a server response with HTTP status 413
- **WHEN** `DocxPreview` or `SpreadsheetPreview` handles it
- **THEN** `TooLargePreview` is shown with that kind's office size cap and an open-raw affordance, and `FallbackPreview` is not shown

### Requirement: EML parse endpoint

The server SHALL expose `GET /api/file/eml?cwd=&path=` that parses the file as a MIME
`message/rfc822` document with `mailparser`, sanitizes the HTML body with DOMPurify
(server-side), and returns `{ success: true, data: { headers, html, text, attachments } }`
where `attachments` is an array of `{ index, filename, mimeType, size, contentId, isInline }`
(metadata only — no attachment bytes). Parsing SHALL occur server-side; the raw `.eml` bytes
and inlined attachment base64 SHALL NOT be returned to the client. The endpoint SHALL reject
any extension other than `.eml` (compared case-insensitively) with HTTP 400. It SHALL reject a
file whose size exceeds a configured cap (default 25 MB) with HTTP 413 **before** reading it
into memory. It SHALL enforce anti-traversal by **calling the same shared gate helper as
`/api/file/raw`** (not a re-implementation). The parse result MAY be memoized in a short-lived
cache keyed by path + mtime + size so the attachment endpoint does not re-parse per request.

#### Scenario: EML parsed to headers, sanitized body, attachment metadata
- **GIVEN** `mail.eml` exists in a known cwd and contains a `multipart/mixed` message with an
  HTML body and one PDF attachment
- **WHEN** the client requests `/api/file/eml?cwd=…&path=mail.eml`
- **THEN** the response is `{ success: true, data: { headers, html, text, attachments } }`
- **AND** `attachments` has one entry with `mimeType: "application/pdf"` and its `filename`,
  `size`, and `index`
- **AND** `data` does NOT contain the attachment's base64 bytes

#### Scenario: Body HTML is sanitized
- **GIVEN** an `.eml` whose HTML body contains a `<script>` tag and an `onclick` attribute
- **WHEN** parsed through this endpoint
- **THEN** the returned `html` contains neither the `<script>` element nor the `onclick`
  attribute

#### Scenario: Non-EML rejected
- **WHEN** the path's extension is `.pdf`
- **THEN** the response status is 400 and `{ success: false, error: "renderer not supported for extension" }`

#### Scenario: EML extension matched case-insensitively
- **WHEN** the path is `Mail.EML`
- **THEN** the endpoint accepts it (extension compared lowercased) and parses normally

#### Scenario: Oversized EML rejected before read
- **GIVEN** an `.eml` file larger than the configured size cap (default 25 MB)
- **WHEN** the client requests `/api/file/eml`
- **THEN** the response status is 413 and the server does NOT read the full file into memory

#### Scenario: Unknown cwd rejected
- **GIVEN** `cwd` is not admitted (not a known folder, nor a subdirectory or linked worktree whose main checkout is a known folder)
- **WHEN** the client requests `/api/file/eml?cwd=/unknown&path=mail.eml`
- **THEN** the server responds with HTTP 403

#### Scenario: Malformed MIME fails gracefully
- **GIVEN** a `.eml` file whose MIME structure is corrupt/truncated
- **WHEN** parsed through this endpoint
- **THEN** the server responds with an HTTP **400** error and `{ success: false, error: … }`
  and does NOT crash the process (malformed parse uses 400, consistent with the file-routes
  error convention of 400/403/404/413/500 — not 422)

### Requirement: EML attachment streaming endpoint is content-type-safe

The server SHALL expose `GET /api/file/eml-attachment?cwd=&path=&index=` that parses the
`.eml` and streams the single decoded attachment part at `index`. The response SHALL set
`Content-Type` to the part's declared MIME type, and SHALL ALWAYS set
`Content-Disposition: attachment` (never `inline`) carrying the part's original filename AND
`X-Content-Type-Options: nosniff`, so an attacker-declared `text/html`/SVG part cannot execute
in the dashboard origin. It SHALL enforce anti-traversal by calling the same shared gate helper
as `/api/file/raw`. `index` SHALL be parsed as a 0-based integer; a non-integer/negative value
SHALL return HTTP 400 and an index outside the parsed attachment range SHALL return HTTP 404.

#### Scenario: Attachment streamed with safe headers
- **GIVEN** `mail.eml` has a PDF attachment at index 0
- **WHEN** the client requests `/api/file/eml-attachment?cwd=…&path=mail.eml&index=0`
- **THEN** the response Content-Type is `application/pdf`
- **AND** `Content-Disposition` is `attachment` with the original filename
- **AND** the `X-Content-Type-Options: nosniff` header is present
- **AND** the body is the decoded attachment bytes

#### Scenario: HTML-typed attachment cannot execute in origin
- **GIVEN** an attachment whose declared MIME type is `text/html`
- **WHEN** the client requests it from `/api/file/eml-attachment`
- **THEN** the response carries `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`
  (the browser downloads it; it does NOT render as a document in the dashboard origin)

#### Scenario: Non-integer index rejected
- **WHEN** the client requests `index=abc` (or `index=-1`)
- **THEN** the response status is 400

#### Scenario: Out-of-range index returns 404
- **GIVEN** `mail.eml` has 2 attachments (indices 0 and 1)
- **WHEN** the client requests `index=5`
- **THEN** the response status is 404

### Requirement: EmlPreview renders headers, isolated body, and attachments

The client SHALL provide an `EmlPreview` renderer (registered for `RendererKind "email"`)
that fetches `/api/file/eml`, displays the message headers (from, to, subject, date), renders
the sanitized body inside an `<iframe>` whose `sandbox` attribute is the **empty string**
(opaque origin — NOT `allow-same-origin`, and no `allow-scripts`, `allow-forms`,
`allow-top-navigation`, or `allow-popups`), and lists the attachments. This is deliberately
stricter than `HtmlPreview` (which may run scripts in an opaque origin for local `.html`)
because `.eml` bodies are untrusted sender HTML: an opaque origin removes any same-origin
access to `/api/*` from embedded refs. Header values SHALL be rendered as escaped text nodes
(never `dangerouslySetInnerHTML`). Like every other renderer, `EmlPreview` SHALL be wired
through `PreviewBody` so it is usable both inline within `PreviewCard` and full-screen within
the `/view` overlay, and SHALL NOT own navigation or surface chrome.

#### Scenario: Body rendered in an opaque-origin, script-free sandbox
- **GIVEN** an `.eml` whose body HTML (post-sanitize) is rendered by `EmlPreview`
- **WHEN** the component mounts
- **THEN** the body iframe's `sandbox` attribute is exactly `""` (empty — no `allow-same-origin`,
  no `allow-scripts`) and no body script executes and the body has no same-origin API access

#### Scenario: Header values are escaped, not HTML
- **GIVEN** an `.eml` whose decoded Subject header contains `<img src=x onerror=alert(1)>`
- **WHEN** `EmlPreview` displays the headers
- **THEN** the subject is shown as literal text (escaped); no element is created from it

#### Scenario: Headers displayed
- **WHEN** `EmlPreview` renders a parsed `.eml`
- **THEN** the from, to, subject, and date headers are shown

#### Scenario: Same component in both shells
- **GIVEN** the inline `PreviewCard` displays an `.eml` target
- **WHEN** the user activates the `⤢ expand` affordance
- **THEN** the `/view` overlay mounts the SAME `EmlPreview` component with the same `target` prop

### Requirement: EML attachments dispatch by MIME to existing renderers

Within `EmlPreview`, each attachment's inline behavior SHALL be selected by its `mimeType`:
`application/pdf` attachments SHALL render inline via the existing `PdfPreview`; `image/*`
attachments SHALL render inline via the existing `ImagePreview`; all other types SHALL render
as a download-only row with no inline preview. Inline previews SHALL fetch the bytes from
`/api/file/eml-attachment` into a `blob:` URL and pass THAT to the renderer — never a top-level
browser navigation to the route. Attachment bytes SHALL be fetched lazily — only when a
previewable attachment is expanded, an inline `cid:` image resolves, or the user downloads it
— never eagerly on parse.

#### Scenario: PDF attachment previews inline
- **GIVEN** a parsed `.eml` with a PDF attachment
- **WHEN** the user expands that attachment row
- **THEN** the PDF renders inline via `PdfPreview` sourced from `/api/file/eml-attachment?…&index=<n>`

#### Scenario: Image attachment previews inline
- **GIVEN** a parsed `.eml` with a `image/jpeg` attachment
- **WHEN** the user expands that attachment row
- **THEN** the image renders inline via `ImagePreview`

#### Scenario: Non-previewable attachment is download-only
- **GIVEN** a parsed `.eml` with a `.docx` attachment
- **THEN** its row offers download only (no expand affordance, no inline preview)

#### Scenario: Attachment bytes fetched lazily
- **GIVEN** a parsed `.eml` with a 4 MB PDF attachment
- **WHEN** `EmlPreview` first renders (no attachment expanded)
- **THEN** no request to `/api/file/eml-attachment` has been made
- **AND** the request occurs only when the attachment row is expanded or downloaded

### Requirement: Remote content blocked by default in EML bodies

`EmlPreview` SHALL NOT load remote resources referenced by the email body by default; remote
image references SHALL be neutralized so no network request is made on render. The component
SHALL surface a "Load remote content" affordance that re-requests the body with
`?allowRemote=1` and permits remote content for the current view only (not persisted). Remote
resources SHALL be fetched by the **browser** inside the sandboxed iframe; the **server SHALL
NOT fetch remote URLs** on the sender's behalf (no SSRF). Inline `cid:` images (backed by
attachment parts) are NOT remote and SHALL be resolved to `blob:` URLs (case-insensitive
Content-ID match, angle brackets stripped) and displayed by default, including `cid:` refs that
appear in CSS `url()` within `<style>` blocks and inline `style` attributes.

#### Scenario: Remote image blocked on render
- **GIVEN** an `.eml` body referencing `<img src="https://tracker.example/pixel.gif">`
- **WHEN** `EmlPreview` renders it
- **THEN** no request is made to `tracker.example` and the image is shown as a blocked
  placeholder

#### Scenario: Load remote content on demand
- **GIVEN** the blocked-remote-content banner is shown
- **WHEN** the user activates "Load remote content"
- **THEN** the client re-requests the body with `?allowRemote=1` and remote resources in the
  current view are permitted to load (fetched by the browser, not the server)

#### Scenario: Server never fetches remote resources
- **GIVEN** an `.eml` body referencing `<img src="http://localhost:8000/api/file/raw?...">`
  or an intranet URL
- **WHEN** the body is parsed/sanitized server-side (even with `allowRemote=1`)
- **THEN** the server makes NO outbound request to that URL (remote fetches happen only in the
  browser)

#### Scenario: Inline cid image shown by default
- **GIVEN** an `.eml` whose body references an inline image via `cid:logo@x` backed by an
  attachment part
- **WHEN** `EmlPreview` renders it
- **THEN** the image is displayed (sourced from `/api/file/eml-attachment`), not blocked

### Requirement: PPTX renders on demand via a rendering engine

The `.pptx` preview SHALL be rendered by a rendering engine (via `document-converter`, whose
image already bundles LibreOffice) rather than an in-process library, and SHALL be **user-
initiated** (an explicit "Render slides" affordance), NOT auto-rendered on mount — because
engine conversion incurs multi-second Docker latency. On activation the server SHALL convert
the deck to PDF via `renderPdf` (cached by path+mtime+size) and the client SHALL mount the
existing `PdfPreview` against the shared `GET /api/file/rendered-pdf` stream. The render SHALL
be bounded by a `stat.size` cap (oversize → HTTP 413 before conversion); on a 413 the client
SHALL render `TooLargePreview` with the pptx office size cap and its open-raw escape hatch
instead of `FallbackPreview`. Unlike docx, there is NO in-process fallback renderer for pptx: when the engine /
image is unavailable (or conversion fails), the server SHALL return `{ success:false }` and the
client SHALL degrade to the existing `FallbackPreview` download card with a clear reason.

#### Scenario: PPTX preview is user-initiated, not inline-auto
- **GIVEN** a `.pptx` file in the content area
- **WHEN** it first appears
- **THEN** it does not auto-convert; a "Render slides" affordance is offered, and no server
  render request is made until the user activates it

#### Scenario: PPTX render mounts PdfPreview against the streamed PDF
- **GIVEN** the `document-converter` engine is available
- **WHEN** the user activates the render
- **THEN** the server returns `{ mode: "pdf" }` and the client mounts `PdfPreview` against
  `/api/file/rendered-pdf`, which streams `application/pdf`

#### Scenario: Engine unavailable degrades clearly
- **GIVEN** the `document-converter` engine image is not available
- **WHEN** a `.pptx` render is requested
- **THEN** the server returns `{ success:false }` with no in-process render attempted, and the
  client shows the `FallbackPreview` download card with a reason, and no crash

#### Scenario: Oversize deck is size-gated before conversion
- **GIVEN** a `.pptx` file whose size exceeds the pptx size cap
- **WHEN** a render is requested
- **THEN** the server responds HTTP 413 before invoking the engine

#### Scenario: Oversize deck shows the too-large notice
- **GIVEN** a `.pptx` file whose size exceeds the pptx size cap
- **WHEN** the user activates "Render slides" and the server responds HTTP 413
- **THEN** the client shows `TooLargePreview` with the pptx cap and an open-raw affordance, not `FallbackPreview`

### Requirement: Overlay and editor-pane surfaces share renderers

Every renderer (`MarkdownPreview`, `AsciiDocPreview`, `HtmlPreview`, `PdfPreview`, `VideoPreview`, `ImagePreview`, `YouTubePreview`, `DocxPreview`, `PptxPreview`, `SpreadsheetPreview`, `EmlPreview`, `WebPagePreview`, `FallbackPreview`) SHALL be usable in two contexts: the `/pi-view` / `…/view` overlay route (FileLink / OpenFileButton / canvas) and the internal editor pane (`viewer-registry` + `UrlViewer`). The renderer component SHALL NOT contain navigation or surface chrome; the shell is owned by the overlay route component or the editor-pane viewer wrapper, and both shells SHALL offer "Open in browser" for URL targets. Because the editor pane supplies no scroll container of its own, the editor-pane wrapper of a flow-height renderer (`AsciiDocPreview`, `DocxPreview` HTML mode) SHALL provide one, so long documents scroll within the pane instead of overflowing it. There is no longer an in-chat `PreviewCard` surface.

The overlay route SHALL render in a route-backed overlay container: a `Dialog` over a scrim over the pinned background underlay on desktop, and a `MobileShell` depth panel on mobile. It is no longer full-screen on desktop. The URL SHALL be unchanged by this container choice, and the renderer components SHALL be unaffected — the container is owned by the overlay route component, which is exactly the boundary this requirement already draws.

#### Scenario: Same component, two shells

- **GIVEN** a `.pdf` target opens in the editor pane via `/view`
- **WHEN** the same file is opened through a FileLink overlay
- **THEN** both mount the SAME `PdfPreview` component with the same `target` prop (no separate variant component)

#### Scenario: Long document scrolls in the editor pane

- **GIVEN** a long `.adoc` or `.docx` (HTML mode) opened in the editor pane or canvas
- **WHEN** it renders taller than the pane
- **THEN** the content scrolls within the pane and does not overflow the pane's footer

#### Scenario: Overlay route renders in a dialog container on desktop

- **WHEN** `/pi-view?url=…` or `/folder/:cwd/view?path=…` matches on a desktop viewport
- **THEN** the preview SHALL render in a `Dialog` over a scrim over the pinned underlay
- **AND** the URL SHALL be unchanged from the pre-conversion path

#### Scenario: Renderers are unchanged by the container swap

- **GIVEN** the overlay route renders inside a dialog container
- **WHEN** any renderer mounts within it
- **THEN** the renderer SHALL receive the same `target` prop as before
- **AND** SHALL NOT contain navigation or surface chrome of its own

#### Scenario: Web page renderer in both shells

- **GIVEN** a web URL opened in the editor pane and through `/pi-view?url=`
- **WHEN** each renders
- **THEN** both SHALL mount the same `WebPagePreview`, and each shell SHALL show "Open in browser"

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

### Requirement: AsciiDoc preview styling

The AsciiDoc preview SHALL render the returned HTML inside a dedicated `.asciidoc-body` scope with stylesheet rules covering asciidoctor's embedded-output class vocabulary, using theme CSS custom properties only (no hardcoded colors), so all registered themes and both dark/light variants track automatically. The styling SHALL cover: section heading hierarchy with distinct sizes per level, the TOC panel when the document declares `:toc:`, tables including `frame`/`grid`/`stripes` attribute variants, admonition blocks (NOTE/TIP/WARNING/IMPORTANT/CAUTION) presented as accent-bordered cards, ordered/unordered/description lists with proper indentation, and listing/source blocks. The `prose prose-invert` classes (dead without `@tailwindcss/typography`) SHALL be removed from the components wrapping rendered AsciiDoc and docx HTML output.

#### Scenario: Headings render hierarchically
- **WHEN** an AsciiDoc document with nested section levels is previewed
- **THEN** each heading level renders at a visually distinct size, larger than body text

#### Scenario: TOC panel styled when declared
- **WHEN** the previewed document declares `:toc:` and the rendered HTML contains a `#toc` element
- **THEN** the TOC renders as a visually distinct panel with indented nesting and themed link colors

#### Scenario: Admonition renders as accent card
- **WHEN** the rendered HTML contains an `admonitionblock` (e.g. NOTE)
- **THEN** it renders as a block card with a type-colored accent border and surface background, not as a bare table

#### Scenario: Key/value table with frame=none
- **WHEN** a table with `frame=none` and `grid=none` attributes is previewed
- **THEN** cells keep padding and alignment without borders

#### Scenario: Striped data table
- **WHEN** a table with `stripes=even` is previewed
- **THEN** even rows render with an alternate surface background and the header row is visually distinct

#### Scenario: Colors come from theme variables
- **WHEN** the active theme changes
- **THEN** the AsciiDoc preview colors follow the new theme without stylesheet changes (all colors resolve through CSS custom properties)

#### Scenario: Docx html-mode shares the typography scope
- **WHEN** a docx file is previewed in html mode
- **THEN** its output renders inside the same `.asciidoc-body` scope and picks up the same typography rules

### Requirement: Diagram source blocks in AsciiDoc preview hydrate

The AsciiDoc preview SHALL upgrade diagram source blocks in the rendered HTML to rendered diagrams, keying on the language attributes that survive the secure embedded convert (`[source,mermaid]` / `[source,plantuml]` blocks) plus content sniffing for listing blocks that start with `@startuml`. Bare `[mermaid]` style blocks on a `----` or `....` delimited block SHALL hydrate as mermaid diagrams via AsciiDoc markup repair, which renders them as `[source,mermaid]` blocks and reports the repair; a `[mermaid]` style applied to a non-delimited paragraph SHALL remain as rendered by the converter. Mermaid blocks SHALL render client-side; PlantUML blocks SHALL render via the diagram render proxy. A hydrated PlantUML diagram SHALL size to its content in the document flow (no fixed-height box): scaled down to the column width when wider, never cropped, aspect ratio preserved, with zoom/pan still available. A block that fails or declines to render SHALL remain visible as its original code listing.

#### Scenario: source,mermaid block hydrates client-side
- **WHEN** a previewed `.adoc` contains a `[source,mermaid]` block with valid mermaid syntax
- **THEN** it renders as a mermaid diagram in place of the code listing, with no server render request

#### Scenario: source,plantuml block hydrates via proxy
- **WHEN** a previewed `.adoc` contains a `[source,plantuml]` block and the proxy resolves an endpoint
- **THEN** it renders as an SVG diagram in place of the code listing

#### Scenario: Tall PlantUML diagram is not cropped
- **WHEN** a hydrated PlantUML SVG is taller than 400px
- **THEN** its container grows to the diagram's height and the whole diagram is visible without panning

#### Scenario: @startuml sniffing
- **WHEN** a plain listing block's content starts with `@startuml`
- **THEN** it is treated as a PlantUML block and hydrated via the proxy

#### Scenario: Declined rendering leaves the listing
- **WHEN** the proxy declines (no endpoint permitted) or fails
- **THEN** the original code listing remains visible, optionally with an unobtrusive notice

#### Scenario: Bare style block hydrates via repair
- **WHEN** a previewed `.adoc` contains a bare `[mermaid]` style on a `----` delimited block (not `[source,mermaid]`)
- **THEN** it renders as a mermaid diagram and the document repair notice lists the repair

#### Scenario: Bare style block stays a listing
- **WHEN** a previewed `.adoc` applies a bare `[mermaid]` style to a non-delimited paragraph
- **THEN** no repair is applied and it is not hydrated as a diagram

### Requirement: AsciiDoc preview renders latexmath

The AsciiDoc preview SHALL render asciidoctor `latexmath` passthrough, inline `\(…\)` (from `stem:[…]`) and display `\[…\]` (from `[stem]` blocks), with KaTeX, decoding HTML entities first and rendering invalid TeX as an inline error rather than failing the preview. Text inside `<pre>`/`<code>` SHALL be left untouched. KaTeX SHALL be loaded on demand only when the rendered HTML contains math delimiters, so documents without math do not pay for it.

#### Scenario: Inline and display math render
- **GIVEN** an `.adoc` with `stem:[n \cdot c]` and a `[stem]` block, under `:stem: latexmath`
- **WHEN** it is previewed
- **THEN** both render as KaTeX (the block in display mode) and no raw `\(` delimiter text is shown

#### Scenario: Code listings keep literal delimiters
- **WHEN** a source block contains `\(x\)` text
- **THEN** that listing is shown literally, not rendered as math

### Requirement: EML sanitizer loads lazily via native require so a broken jsdom cannot block server boot

The server-side HTML sanitizer (`isomorphic-dompurify`) SHALL be loaded lazily at first sanitize
through the shared `loadPurify()` helper, NOT via a static top-level import (it constructs a
`jsdom` window on first evaluation). This applies to every server-side sanitizer consumer: EML
bodies, docx HTML and diagram (Kroki) SVGs. `loadPurify()` SHALL load the package with native
`require` (`createRequire`), NOT dynamic `import()`, so jsdom's CommonJS graph (including its
`interfaces.js` ↔ `create-element.js` require cycle) is evaluated by Node's CommonJS loader
under the server's Node-native TypeScript loader, whose synchronous hooks also observe `require()`. It SHALL NOT cache an instance whose
`sanitize` is not a function, so a failed first load is retried on the next request. A failure to initialize the sanitizer (e.g. a corrupt/torn `jsdom`
install) SHALL therefore surface only on an EML preview request, and SHALL NOT prevent the
server from starting or registering routes.

#### Scenario: Importing the EML module does not construct jsdom
- **WHEN** the EML parse module is imported at server startup
- **THEN** no `jsdom` window is constructed and the server boots and registers routes normally

#### Scenario: A broken sanitizer degrades to a failed request, not a dead server
- **GIVEN** a `node_modules/jsdom` that throws on construction
- **WHEN** the client requests `/api/file/eml` for an `.eml` with an HTML body
- **THEN** that single request fails with an HTTP error `{ success: false, error: … }`
- **AND** the server process stays up and other routes continue to respond

#### Scenario: Sanitizer works under the server's native loader
- **GIVEN** a process started with `node --import <native-ts-register.mjs URL>` (as the dashboard server is)
- **WHEN** `loadPurify()` sanitizes `<svg><script>…</script><g/></svg>`
- **THEN** it returns `<svg><g></g></svg>` (jsdom initialized correctly, script stripped)

### Requirement: Raw active-content responses are sandboxed

When `GET /api/file/raw` serves a scriptable media type (`text/html`, `image/svg+xml`, `application/xhtml+xml`, `application/xml`, `text/xml`), the response SHALL carry an enforced `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'self'` and `X-Content-Type-Options: nosniff` on every admission path, for 200 and 206, in every CSP mode. Other media types SHALL NOT carry this policy.

#### Scenario: Active-content raw responses carry the sandbox headers

- **GIVEN** `evil.svg` (containing `<script>` and an `onload` handler), `page.html`, `page.HTM` and `LOGO.SVG` exist inside a known cwd
- **WHEN** the client requests each from `/api/file/raw`
- **THEN** each response carries the sandbox `Content-Security-Policy` and `X-Content-Type-Options: nosniff`
- **AND** the `Content-Type` and the body bytes are unchanged

#### Scenario: Script-bearing SVG opened directly cannot run in the dashboard origin

- **GIVEN** `evil.svg` inside a known cwd contains a `<script>` that writes a marker to `document.title`
- **WHEN** a browser navigates directly to `/api/file/raw?cwd=…&path=evil.svg`
- **THEN** the marker is never written
- **AND** the document's `window.origin` is `"null"` (opaque), not the dashboard origin

#### Scenario: XML document types are classified as scriptable

- **GIVEN** the raw route's MIME mapping yields `application/xhtml+xml`, `application/xml`, `text/xml`, `TEXT/HTML; charset=utf-8` or `image/svg+xml`
- **WHEN** the route decides whether to apply the sandbox policy
- **THEN** each of those media types is treated as scriptable, and `text/plain`, `application/pdf`, `image/png` and `application/octet-stream` are not

#### Scenario: Ranged SVG response is sandboxed

- **GIVEN** `big.svg` exists inside a known cwd
- **WHEN** the client requests it with `Range: bytes=0-99`
- **THEN** the response status is 206 and it carries the sandbox `Content-Security-Policy` and `X-Content-Type-Options: nosniff`

#### Scenario: SVG admitted via the artifact root is sandboxed

- **GIVEN** `shot.svg` lives under an artifact root and outside every cwd and git root
- **WHEN** the client requests it from `/api/file/raw`
- **THEN** the response carries the sandbox `Content-Security-Policy` and `X-Content-Type-Options: nosniff`

#### Scenario: Grant-admitted HTML is sandboxed

- **GIVEN** `page.html` lives outside the session's cwd and git root and is admitted by an access grant
- **WHEN** the client requests it from `/api/file/raw`
- **THEN** the response carries the sandbox `Content-Security-Policy` and `X-Content-Type-Options: nosniff`

#### Scenario: Image preview of SVG keeps rendering

- **GIVEN** `logo.svg` with an inline `<style>` exists inside a known cwd
- **WHEN** the file preview renders it as an image from `/api/file/raw`
- **THEN** the rendered image has non-zero natural width and height

#### Scenario: Non-active types do not get the sandbox policy

- **GIVEN** `foo.pdf` and `photo.png` exist inside a known cwd
- **WHEN** the client requests each from `/api/file/raw`
- **THEN** neither response carries the sandbox `Content-Security-Policy`

#### Scenario: Sandbox policy holds in every CSP mode

- **WHEN** the client requests an `.svg` from `/api/file/raw` with the dashboard CSP mode `enforce`, `report` or `off`
- **THEN** the `Content-Security-Policy` header is the sandbox policy in all three modes, with `X-Content-Type-Options: nosniff`
- **AND** in `report` mode the response also carries the baseline `Content-Security-Policy-Report-Only`

### Requirement: Web page views probe and frame only after an operator action

A web page view SHALL request a framing verdict, and SHALL frame the page, only after an operator action for that URL: a plain click on a chat link that opens or re-focuses the view, or the "Check and embed" action on its card. A view opened any other way SHALL show the open-in-browser card with "Check and embed" and SHALL make no request for the URL. Examples: an agent's canvas declaration, a `?url=` route or a `/pi-view` link.

#### Scenario: agent canvas URL is not auto-framed
- **WHEN** an agent declares a canvas target `https://example.com/x`
- **THEN** the view SHALL show the card with "Check and embed", and no probe request and no frame SHALL be made until the user chooses it

#### Scenario: chat link click checks and frames
- **WHEN** the user plain-clicks `https://example.com/docs` in the chat and the verdict is allowed
- **THEN** the page SHALL render in the view in a frame

#### Scenario: operator click on an agent-opened view
- **GIVEN** an agent opened a view for `https://example.com/x` that shows the card
- **WHEN** the user plain-clicks a chat link to the same URL
- **THEN** that view SHALL be focused and SHALL request the verdict

### Requirement: Framing verdicts and what each shows

The probe SHALL answer one of four verdicts: "allowed" frames the page; "refused" and "ineligible" show the open-in-browser card only; "undetermined" shows the card plus "Try to embed", which frames the page under the same isolation. "Undetermined" is only for a checked public target that answered without a clear verdict; every target the probe could not fully check is "ineligible". Any other probe error, including an unavailable route, SHALL show the card only.

#### Scenario: plain http is never framed
- **WHEN** a web page view is asked to show `http://example.com/`
- **THEN** no frame SHALL be created and the card SHALL be shown without "Try to embed"

#### Scenario: internal DNS name is never framed
- **WHEN** `https://wiki.corp.example/` resolves only to `10.1.2.3`
- **THEN** the verdict SHALL be ineligible and no frame or "Try to embed" SHALL be offered

#### Scenario: dashboard-trusted origin is never framed
- **WHEN** the URL is on the dashboard's own tunnel origin
- **THEN** the verdict SHALL be ineligible and no frame SHALL be created

#### Scenario: GitHub refuses framing
- **WHEN** the verdict for `https://github.com/org/repo` is refused
- **THEN** the view SHALL show the card and SHALL NOT contain a frame

#### Scenario: undetermined offers an explicit attempt
- **WHEN** the probe for an eligible URL times out
- **THEN** the card SHALL offer "Try to embed", and choosing it SHALL frame the page

#### Scenario: older server without the probe
- **WHEN** the probe route is unavailable
- **THEN** the view SHALL show the card without "Try to embed"

### Requirement: Framed web pages are isolated from the dashboard

A framed web page SHALL be sandboxed with scripts and forms only: an opaque origin, no same-origin access, no popups and no top-level navigation. It SHALL be loaded with no referrer. The shell SHALL say the page was embedded from the opened URL's host.

#### Scenario: frame cannot take over the dashboard
- **WHEN** a framed page tries to navigate the top-level window
- **THEN** the dashboard page SHALL NOT navigate

#### Scenario: navigation onto the dashboard origin stays opaque
- **WHEN** a framed page navigates itself to a URL on the dashboard's own origin
- **THEN** the loaded document SHALL have an opaque origin and SHALL NOT be able to read dashboard data or call dashboard APIs with credentials

#### Scenario: no popups
- **WHEN** a framed page calls `window.open`
- **THEN** no window SHALL open, in the browser or in the Electron shell

#### Scenario: no referrer leaks
- **WHEN** a view frames `https://example.com/docs`
- **THEN** the frame request SHALL carry no `Referer` naming the dashboard

### Requirement: Every web page view offers open in browser

The shell of every web page view, in the editor pane and in the overlay route alike, SHALL show an "Open in browser" control regardless of the verdict. The card SHALL also offer it.

#### Scenario: control present on a framed page
- **WHEN** a web page view in the editor pane renders a framed page
- **THEN** its header SHALL contain an "Open in browser" control that opens the URL in a new browser tab

#### Scenario: control present in the overlay
- **WHEN** `/pi-view?url=https://example.com/` renders
- **THEN** the overlay header SHALL contain an "Open in browser" control

### Requirement: The framing probe only contacts public https origins on port 443

The probe SHALL connect only to `https` origins on port 443 whose host shape is eligible for preview egress and whose address resolution is entirely public. Every redirect hop SHALL be re-checked the same way, and the probe SHALL connect to the address it checked. Special-purpose, reserved, IPv4-embedding IPv6 and unparseable addresses, single-label and internal-suffix hosts, and every dashboard-trusted origin SHALL be refused as "ineligible".

#### Scenario: private address refused
- **WHEN** a probe is requested for `https://10.0.0.5/admin`
- **THEN** the server SHALL NOT connect and SHALL return ineligible

#### Scenario: non-standard port refused
- **WHEN** a probe is requested for `https://example.com:8443/`
- **THEN** the server SHALL NOT connect and SHALL return ineligible

#### Scenario: redirect to a private address
- **WHEN** a public origin redirects to `https://192.168.1.1/`
- **THEN** the server SHALL stop before connecting to the private address and return ineligible

#### Scenario: Teredo or NAT64 address refused
- **WHEN** a host's only AAAA record is in `2001::/32` or `64:ff9b:1::/48`
- **THEN** the server SHALL NOT connect and SHALL return ineligible

#### Scenario: unresolvable host
- **WHEN** the server cannot resolve the host
- **THEN** the verdict SHALL be ineligible

#### Scenario: redirect chain longer than allowed
- **WHEN** an origin redirects more than 3 times
- **THEN** the verdict SHALL be ineligible and no further hop SHALL be contacted

#### Scenario: redirect to plain http
- **WHEN** a public origin redirects to `http://example.com/`
- **THEN** the server SHALL NOT follow it and SHALL return ineligible

#### Scenario: redirect to a dashboard-trusted origin
- **WHEN** a public origin redirects to the dashboard's own tunnel origin
- **THEN** the server SHALL stop before connecting and return ineligible

### Requirement: The framing probe touches only the origin root and returns only a verdict

The client SHALL send only the URL's origin. The probe SHALL send `HEAD /` and follow at most 3 redirects to server-given locations, never `GET`, cookies or credentials. It gives up within 5 seconds and returns only the verdict. It is a state-changing request under the cross-site origin check, needs a browser `Origin` that is one of the dashboard's own origins, requires the `control` tier, and is rate-limited per client with a global concurrency cap. Verdicts are cached per client and origin.

#### Scenario: path and query never sent
- **WHEN** the user opens `https://example.com/reset/abc123?token=x`
- **THEN** the probe request SHALL carry only `https://example.com`, and the first outbound request SHALL be `HEAD https://example.com/`

#### Scenario: cross-site request refused
- **WHEN** a page on another site makes the browser send a probe request
- **THEN** the server SHALL refuse it without any outbound request

#### Scenario: request without a dashboard origin refused
- **WHEN** a probe request carries no `Origin`, or an `Origin` that is not one of the dashboard's own origins
- **THEN** the server SHALL refuse it without any outbound request

#### Scenario: redirect carrying credentials
- **WHEN** a redirect `Location` contains `user:pass@`
- **THEN** the verdict SHALL be ineligible and no request SHALL carry those credentials

#### Scenario: HEAD not supported
- **WHEN** the origin answers `HEAD /` with 405
- **THEN** the verdict SHALL be undetermined and no `GET` SHALL be sent

#### Scenario: verdicts are cached per client
- **WHEN** the same client probes the same origin twice within the cache window
- **THEN** the server SHALL make at most one outbound request

#### Scenario: observe-tier client refused
- **WHEN** a client with only the `observe` tier requests a probe
- **THEN** the server SHALL refuse it without any outbound request

#### Scenario: rate limit
- **WHEN** one client exceeds the probe rate limit
- **THEN** the server SHALL refuse with 429 and make no outbound request

### Requirement: Framing verdict follows the browser's framing precedence

Only a final 2xx response gives "allowed" or "refused"; any other final status is "undetermined". CSP `frame-ancestors` directives, when present, alone decide: "refused" unless each matches the dashboard origin. Without them, `X-Frame-Options` `DENY`, `SAMEORIGIN`, `ALLOW-FROM` or conflicting values (any case) SHALL give "refused"; an unparseable single value is ignored. Otherwise "allowed".

#### Scenario: DENY refuses
- **WHEN** the response has `X-Frame-Options: deny` and no `frame-ancestors`
- **THEN** the verdict SHALL be refused

#### Scenario: frame-ancestors overrides X-Frame-Options
- **WHEN** the response has `X-Frame-Options: SAMEORIGIN` and `Content-Security-Policy: frame-ancestors https:` and the dashboard origin is https
- **THEN** the verdict SHALL be allowed

#### Scenario: frame-ancestors none refuses
- **WHEN** the response has `Content-Security-Policy: frame-ancestors 'none'`
- **THEN** the verdict SHALL be refused

#### Scenario: challenge page is not allowed
- **WHEN** the final response to `HEAD /` is a 403 with no framing headers
- **THEN** the verdict SHALL be undetermined

#### Scenario: conflicting X-Frame-Options
- **WHEN** the response has `X-Frame-Options: DENY, SAMEORIGIN`
- **THEN** the verdict SHALL be refused

### Requirement: PDF preview decodes scanned-page images

`PdfPreview` SHALL render page images encoded as JBIG2, CCITT fax and JPEG 2000. The decoders are separate files since pdf.js 5, so the preview SHALL tell pdf.js where they are.

#### Scenario: Scanned pages are not blank

- **GIVEN** three `.pdf` files whose only page content is a JBIG2, a CCITT and a JPEG 2000 image
- **WHEN** each is previewed
- **THEN** each page shows its image and pdf.js logs no "Unable to decode image" warning

### Requirement: PDF preview works under the strict CSP without relaxing it

The PDF preview SHALL decode images with WebAssembly where the CSP allows it, which the `strict` policy does. Where a CSP refuses WebAssembly, it SHALL fall back to the JavaScript decoders and show the same page. It SHALL NOT evaluate strings as code, and the `strict` policy SHALL NOT be relaxed for it. The `wasm-eval` violations a refusing policy causes are accepted.

#### Scenario: Scanned page

- **GIVEN** the `strict` policy, enforced or in `report` mode, on the pdf.js worker response
- **WHEN** a `.pdf` with JBIG2, CCITT or JPEG 2000 images is previewed
- **THEN** the images render through the WebAssembly decoder and no JavaScript decoder is requested
- **AND** the pdf.js worker raises no `script-src` violation

#### Scenario: Scanned page where WebAssembly is refused

- **GIVEN** an enforced policy without `'wasm-unsafe-eval'`, for example one added by a reverse proxy
- **WHEN** a `.pdf` with a JBIG2, CCITT or JPEG 2000 image is previewed
- **THEN** the image renders through the JavaScript decoder
- **AND** every violation raised by the pdf.js worker is a `script-src` violation with blocked URI `wasm-eval`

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
