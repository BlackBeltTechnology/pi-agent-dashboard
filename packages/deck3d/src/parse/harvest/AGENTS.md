# DOX — packages/deck3d/src/parse/harvest

Mermaid → graph IR harvest. Runs only in headless chromium at parse time (design D2).

| File | Purpose |
|------|---------|
| `AGENTS.md` | This file. |
| `shapes.ts` | Pure mermaid→IR enum maps: `mapNodeShape` (`square`→`rect`, `stadium`, `circle`, `doublecircle`, `hexagon`, `diamond`, `cylinder`, unknown→`rect`), `mapEdgeKind` (`thick`/`dotted`/`normal`), `mapMessageKind` (ten `arrow` names → `solid`/`dotted`; others, e.g. half arrows, undefined: mapping one shifts message ids). Browser-free. |
| `locate.ts` | `locateVertices(vertices, subgraphs, elements)` → `{vertex, element}[]` by exact `data-id`; missing element throws naming the node; subgraph used as edge endpoint skipped. Browser-free. See change: upgrade-mermaid-13. |
| `harness.ts` | Browser-side code, bundled by esbuild. `mermaid.initialize` (`theme:base`, `securityLevel:strict`, Poppins, mermaid 11 curve + node sizes: `curve:basis`, `minNodeWidth:0`, `wrappingWidth:200`); semantics from `prepare().parse.model` (`vertices`/`edges`/`subgraphs`/`direction`, `participants`/nested `statements`), layout from `render()` SVG (`g.node` via `locate.ts`: transform + `getBBox`; `g.edge` by `data-id` = edge id, first path sampled 17 pts via `getPointAtLength`). Flowchart `<br/>` → `<br>` so deck labels do not change. Exposes `window.__deck3dHarvest(source, renderId)`; `window.__DECK3D_STALL` never resolves. |
| `harness.html` | Inert page shell. `@font-face` Poppins from base64 `__FONT__`, `#mmhost` host, inline `__BUNDLE__`; placeholders are valid JS string literals so Biome can parse the file. |
| `bundle.ts` | `buildHarnessBundle` (esbuild IIFE → `dist/harvest/harness.js`), `getHarnessBundle` (rebuild when missing or older than `harness.ts`; after a `shapes.ts`/`locate.ts`/pin change run `build:harvest`), `renderHarnessHtml` (`__BUNDLE__`/`__FONT__`/`__STALL__` substitution, `</script` escaped). Paths via `pkgRoot()` so a bundled `dist/cli.js` resolves the same `src/` + `dist/` locations. |
| `index.ts` | Node driver. `harvestDiagram`: launch chromium `channel:"chromium"`, inject harness, timeout `DECK3D_HARVEST_TIMEOUT_MS` (default 60 s), stall via `DECK3D_HARVEST_STALL=1`, install hint when chromium is missing. `toDiagram` assigns edge ids `<from>-><to>#<k>` + message ids `m<i>`, unsupported type → `kind:"none"` + `warn unsupported diagram <type> slide <id>`. `HarvestError` carries the one-line CLI reason. |
