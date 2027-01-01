## MODIFIED Requirements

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
