# DOX — packages/deck3d/src/art

`deck3d art trace|icon|cutout`. Pixels in/out through a pure-TS PNG codec; images decode in a sandboxed chromium page. Spec deck3d-art-tooling.

| File | Purpose |
|------|---------|
| `AGENTS.md` | This file. |
| `png.ts` | Pure-TS PNG encode (8-bit RGBA, deterministic) / decode (8-bit non-interlaced; refuses > `PNG_MAX_PIXELS` from the header and bounds inflation, so a compressed bomb is never allocated), `cropRgba`, `resizeRgba`. See change: deck3d-pptx-import. |
| `decode.ts` | `openSandbox`: chromium page with JS off, every request but the input aborted, 20 MB cap; SVG rasterised as `<img>`. `DecodeUnavailableError` carries the install hint; `openSandbox(launch?)` closes the browser if the context cannot be created. `assertDecodable`/`peekDimensions`: decoded-size cap (16.7 MP) enforced from the container header BEFORE the page decodes, and again before the canvas is allocated. See change: deck3d-pptx-import. |
| `trace.ts` | `traceImage`: classify (palette) → 4-connected components → crack-following boundary loops → RDP; outer CCW (area > 0), holes CW; byte-identical for identical pixels. See change: deck3d-pptx-import. |
| `icon.ts` | `svgToPolylines`: SVG parsed as data (caps: 2 MB, 50 000 elements, 500 000 points checked by a `PointBudget` BEFORE curves/arcs/ellipses are built, no DOCTYPE; stray numbers after `Z` are skipped); paths `MLHVCSQTAZ`, shapes, transforms; arcs sampled on the true ellipse. See change: deck3d-pptx-import. |
| `cutout.ts` | `cutout`: colour-to-alpha, 8-connected `--split` regions with source-pixel boxes, `--max` downscale. See change: deck3d-pptx-import. |
| `__tests__/art.budget.test.ts` | Budget lane. Valid 64 MP PNG refused with < 64 MiB ArrayBuffers allocated; over-cap curve < 1500 ms, circle/ellipse < 300 ms. Blocking `art.test.ts` keeps the refusals without bounds. See change: migrate-budget-assertions |
