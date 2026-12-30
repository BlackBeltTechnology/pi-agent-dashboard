## Why

The client's lazy render libraries are behind breaking releases (npm, checked 2026-12-27):

| package | now | target | where |
|---|---|---|---|
| `mermaid` | 11.17.2 | 13.0.0 | client, deck3d (exact pin) |
| `katex` | 0.16.47 | 0.19.3 | client, and transitively `rehype-katex` |
| `monaco-editor` | 0.52.2 | 0.58.0 | client |
| `@types/dompurify` | 3.2.0 | removed | client |

- Mermaid 13 is a rewrite with no DOM or DOMPurify use in its render path. The JavaScript loaded for a first flowchart drops from 788 kB to 310 kB (spike, uncompressed).
- KaTeX up to 0.18.1 has a low advisory (GHSA-238p-pmpm-9mq7).
- Monaco 0.52.2 vendors DOMPurify 3.1.7. 0.58.0 vendors 3.4.17.
- `@types/dompurify` is a deprecated stub. `dompurify` ships its own types.

`bump-runtime-security-advisories` names this change as the owner of the `katex` and `monaco-editor` bumps.

## What Changes

- **Mermaid 13.0.0 in the client.**
  - Adopt Mermaid 13's new default look in light and dark: solid cards with offset shadows, 2 px lines, rounded connectors, and its own indigo and pastel colours. (owner decision 2026-12-27) Every existing diagram looks different after this change.
  - Keep our accent tint on top of it. Each node without an author colour gets one of the theme's six accents, mixed into Mermaid's solid fill instead of a transparent wash, and Mermaid's text colour stays.
  - Darken or lighten the diagram viewport one step (`--bg-surface` to `--bg-tertiary`), so diagram text reaches 4.5:1 in all 18 palette and mode pairs. In Solarized it does not reach that on today's background.
  - Critical gantt tasks get a darker (dark mode) or lighter (light mode) red than Mermaid's, whose label contrast is too low.
  - The owner accepted the exact tint, background and red on a mockup (2026-12-30).
  - Correct the colorization spec. It says only flowcharts and class diagrams are tinted, but state, ER, requirement, block and kanban diagrams are too. This stays. Mindmaps lose the tint and class-diagram notes gain it. (owner decision 2026-12-27)
  - Sanitizing stays as it is: DOMPurify still runs last and fails closed.
- **Mermaid 13.0.0 in deck3d.** `mermaidAPI.getDiagramFromText` and `diagram.db` are gone. The harvest harness reads the public `prepare()` model and finds elements by `data-id`. Node, edge and message ids in `deck.json` do not change. Coordinates do. The style of the slides does not change: deck3d draws the nodes itself and keeps the old Mermaid sizes and curves. Diagrams with a subgraph can get longer, and are then drawn smaller.
- **AI repair error length.** Mermaid 13 errors quote the source line up to three times, so they can exceed the repair route's 2000-character limit. The client cuts the text to 2000 characters before sending. The reason comes first in the message, so it is kept.
- **KaTeX 0.19.3 with one pnpm override.** `rehype-katex` 7.0.1 (the latest) still asks for `katex ^0.16.0`. Without the override, markdown math renders with class names the new stylesheet does not have. (owner decision 2026-12-27)
- **Monaco 0.58.0 through its supported entry points.** The old `monaco-editor/esm/vs/...` worker paths no longer resolve. Importing the full package would also ship a 7 MB TypeScript worker, so `monaco-setup.ts` imports only the features and languages it needs.
- **Remove `@types/dompurify`.**

Known losses in Mermaid diagrams (accepted, owner decision 2026-12-27): block HTML and images in labels, `fa:` icons, `$$` math, the hand-drawn look and the ELK layout. Each needs an optional plugin now. The diagram still renders, without that feature.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mermaid-diagram`: the new look and its contrast floor, how the tint is mixed, how an author-coloured node is recognised, and the list of tinted diagram types (corrected to match what the app does). The requirement about hex-only accent fallbacks is removed, because the tint now uses the theme variables directly.
- `client-untrusted-content-sanitization`: labels are SVG text and the SVG has no `<style>` element, so three scenarios change wording. The guarantees stay.
- `client-trusted-types`: one scenario mentions a flowchart "with HTML labels". It now says "multi-line labels". The guarantee stays.

`deck3d-mermaid-harvest` does not change. Its pin and id-stability requirement names no version and still holds.

## Impact

- **Code:**
  - `packages/client/package.json`, `packages/deck3d/package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`
  - `packages/client/src/components/preview/{mermaid-config.ts,MermaidBlock.tsx}`, `ui-contract.md`; `mermaid-accent-guard.test.ts` is deleted
  - `packages/client/src/components/editor-pane/monaco-setup.ts`
  - `packages/client/src/lib/api/mermaid-repair-api.ts`
  - `packages/deck3d/src/parse/harvest/{harness.ts,shapes.ts,locate.ts}` (`locate.ts` is new), `src/parse/derive.ts`, `src/cli.ts`, `fixtures/strategy-lab.json`
  - unit and E2E tests that assert Mermaid 11 markup, error text or Trusted Types calls
- **Compatibility:** existing `deck.json` files keep working. Re-parsing a deck moves its diagram nodes, mostly slightly; with a subgraph the diagram can get clearly longer, and its labels may then need a smaller size. Overrides still match, because ids are stable.
- **Migration:** none for users or stored data.
- **Rollback:** each package bump is its own commit and can be reverted alone. Reverting the client Mermaid commit also brings the old look back.
- **Related:** `bump-runtime-security-advisories` (blocker), `upgrade-build-toolchain` (same `vite.config.ts` chunking), `upgrade-media-libs` and `upgrade-three` (same deck3d manifest), `upgrade-server-libs` (DOMPurify on the server).
- Docs: `packages/docs-site/src/content/docs/chat/rich-rendering.mdx` (what diagram labels can contain, and the look and layout that are ignored). No `screens` or `catalog` entry: no recorded frame shows a Mermaid diagram, and the catalog line does not name these features. The `docs/architecture.md` version note is developer documentation (via DocScribe).
- Mockup: openspec/changes/upgrade-mermaid-13/mockups/2026-12-27-mermaid-13-look (in this change; accepted by the owner on 2026-12-30)

## Discipline Skills

- `security-hardening`: Mermaid source is untrusted, and its sanitizing and Trusted Types path is touched.
- `performance-optimization`: these libraries dominate the client's lazy chunks.
- `doubt-driven-review`: Mermaid 13.0.0 is a rewrite released on 2026-12-16.
- `review-code`: before commit.
