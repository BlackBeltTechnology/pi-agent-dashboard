## Context

Motivation is in proposal.md. The facts below come from a spike in `/tmp` on 2026-12-27 (Node 26.13.1, the repo's Vite 6.4 and Playwright Chromium, plus one WebKit run).

### Mermaid 11 → 13

Sources: the 12.0.0 release notes, and `packages/docs/config/migration.md` at tag `mermaid@13.0.0`.

| breaking change | call site here |
|---|---|
| `mermaid.mermaidAPI` removed | `packages/deck3d/src/parse/harvest/harness.ts`, `packages/client/src/components/preview/__tests__/mermaid-config-secure.test.ts` |
| Diagram `db` object removed | `harness.ts` (`getVertices`, `getEdges`, `getActors`, …) |
| `default` and `dark` are new designs; the old ones are `classic` and `classic-dark` | `mermaid-config.ts` |
| Labels are SVG `<text>`; `flowchart.htmlLabels` removed | `mermaid-config.ts`, `setLabelColor` in `MermaidBlock.tsx` |
| Nodes have `data-id`, no `id`; author fill is an attribute | `colorizeDefaultNodes` in `MermaidBlock.tsx`; `tests/e2e/mermaid-colorize.spec.ts` |
| No `<style>` or `<marker>` elements in the SVG | `tests/e2e/mermaid-colorize.spec.ts` (F2, F3) |
| Default curve and node minimum width changed | `mermaid-config.ts`, `harness.ts` |
| Errors are `MermaidError` with a multi-line code frame | AI repair request (see D4) |

Not applicable: CDN builds, `run()`/`startOnLoad`, custom diagrams, `defaultRenderer`, layout exports, JISON `err.hash`.

Spike results. The rows about sizes, tint counts and rendering time were repeated with the new default look the owner chose:

- **Parser parity.** All 707 distinct Mermaid sources in the repo's tracked Markdown gave the same verdict in 11.17.2 and 13.0.0: 654 accepted, 53 rejected. This compares `parse()` in 11 with `render()` in 13.
- **Rule repair.** All 8 repair fixtures behave as before. Broken ones are rejected, repaired ones are accepted. `mermaid-repair.ts` needs no change.
- **Rendering.** 13 diagram types rendered with the adapted colorizer and the real DOMPurify profile, in Chromium and WebKit. Four more types (requirement, block, kanban, C4) rendered with the new look. With the rule of D3 the tinted types are those of version 11, except mindmap, which goes from tinted to not tinted. Class-diagram notes go the other way.
- **Trusted Types.** Under `require-trusted-types-for 'script'` with no default policy, 13 renders. Version 11 throws on `innerHTML`. With a counting default policy, the 13 gallery diagrams of `tt-fixtures.ts` make 38 calls in 11 (the number in `trusted-types-budget.json`) and 0 in 13.
- **New look, size.** Over the 654 accepted repo diagrams, against version 11's sizes: flowcharts (506) are 16% narrower and 9% taller (median), and 325 instead of 379 are wider than 700 px. State diagrams (25) are 5% wider. Sequence diagrams (114) are 7% taller.
- **New look, contrast.** Every diagram text of 17 types was measured against the painted pixels behind it, in all 9 palettes, dark and light:

  | tint variant (D3) | lowest contrast on `--bg-surface` (viewport today) | on `--bg-tertiary` |
  |---|---|---|
  | A: accent mixed into Mermaid's fill | 3.50 | 5.64 |
  | B: accent border only | 3.50 | 5.64 |
  | C: today's transparent wash | 2.75 | 3.19 |
  | no tint | 3.50 | 5.64 |

  For A and B every text below 4.5 is in Solarized (dark 3.50 to 4.47, light 4.09), in text drawn directly on the viewport. C also fails inside nodes, in Tokyo Night light and Catppuccin light, because it puts the palette's text colour on a see-through fill.
- **New look, light fills.** The light theme fills class, ER and requirement nodes with a literal pastel from a 12-colour list (`bkgColorArray`), the dark theme with a `var(…)`. Passing the same list through `themeVariables` gives byte-identical SVG. Passing each colour as `var(--mermaid-node-N, <colour>)` raises no warning and gives the same SVG apart from that wrapper, in 27 of 28 types. In kanban the label colour comes from another expression; its contrast passes. An empty list gives `var(…)` fills, but also removes the pastels from sequence actors and subgraphs.
- **New look, speed.** A 500-node flowchart with tint and shadows renders in about 45 ms. Zooming it takes the same time per frame with and without shadows, in Chromium and WebKit on a desktop. A phone was not tested.
- **jsdom.** `render()` works without layout, so real output can be checked in unit tests.
- **Text measured under the glyphs.** A second run on 2026-12-27 drew each text once in black and once in white. The pixels that differ are the glyphs, and their real background decides the contrast. The 17 types all reach 4.5 on `--bg-tertiary` in the 9 palettes, dark and light. Of 11 further types only Venn fails (3.70 to 4.32 in light): Mermaid draws its set names in the set's own colour. White text that starts on a dark area and ends on a white one scores 18.88 when the most frequent colour of the box is taken, and 1.00 with this method.
- **Label text.** Chromium, 11 against 13. Unquoted `**bold**` in a flowchart or sequence diagram was plain text before too. Bold through `<b>` or through a quoted Markdown string (``"`**bold**`"``) works in both. Two things change: Markdown in a class label now shows its asterisks, and tags such as `<div>` and `<span>` show as text. 3 of the 654 accepted repo diagrams trigger one of these warnings.
- **Directives.** `themeCSS` and `fontFamily` directives are refused with `CONFIG_SECURE_KEY`. `themeVariables.fontFamily` can still set a plain font name; values with `;`, `url(` or `)` are replaced by the default.
- **deck3d.** A prototype harness gave the same ids, labels, shapes, groups, edges and messages as the committed `strategy-lab.json`. Only coordinates differ. The harness bundle is 6.0 MB; the existing local build is 7.9 MB.

### KaTeX 0.16 → 0.19

- 0.18.0 prefixes internal CSS classes (`base` → `katex-base`, `strut`, `sizing`, `accent`). 0.17.0 changes an internal API. 0.19.0 reports missing glyphs through `strict`.
- We target only `.katex` and `.katex-display`, which keep their names (`TrailingEdge.tsx`, `AsciiDocPreview.tsx`).
- `rehype-katex` 7.0.1 is the latest release and depends on `katex ^0.16.0`. With two copies installed, its output uses `base`, `strut` and `sizing`, which the 0.19 stylesheet does not define. With one copy forced to 0.19.3, the output is correct, including the error fallback.
- `micromark-extension-math` also declares `katex ^0.16.0`.

### Monaco 0.52 → 0.58

- 0.56.0 added an `exports` map. `monaco-editor/esm/vs/editor/editor.worker?worker` now fails the build. `monaco-editor/editor/editor.worker?worker` works.
- 0.58.0 stops loading remote images in editor Markdown. We register no hover or completion providers.
- 0.55.0 moved `languages.json` and similar namespaces. We do not use them.
- Built with the repo's Vite:

| entry | monaco chunk (gzip) | TypeScript worker |
|---|---|---|
| 0.52.2, full | 1,001 kB | none |
| 0.58.0, full | 1,225 kB | 7,088 kB file emitted |
| 0.58.0, selected imports | 1,201 kB | none |

- The size guard warns at 2 MB and fails at 3 MB (`monaco-chunk-size.test.ts`).
- The type-check of the selected imports with `@monaco-editor/react` 4.7.0 passes on the repo's TypeScript 7.0.2.
- No fixed policy-name list is sent in our CSP (`packages/server/src/auth/csp.ts`), so Monaco's new policy names are not blocked.

### Platform

All three are plain JavaScript under MIT, with no native code. Mermaid needs Node ≥ 20 and the repo requires 26. No Electron or macOS floor moves. Mermaid 13 computes the colour of node and edge label text with CSS relative colours (`color(from …)`). According to MDN's compatibility data 8.1.14 they need Chrome 119, Firefox 128 or Safari 18; Safari 16.4 to 17.6 calculates them wrongly. On macOS 13, the oldest system we support, the desktop app brings its own Chromium 152, so it is not affected. Diagrams therefore need Safari 18 on an iPhone. A run in an old WebKit was not possible (the download failed), so this rests on the compatibility data and on test-plan M1.

## Goals / Non-Goals

**Goals:** move the three libraries, adopt Mermaid 13's new default look in the client with our accent tint on top, keep math and editors as they are now, and keep every sanitizing guarantee.

**Non-Goals:**
- ASCII output or optional Mermaid plugins.
- Mapping our palettes onto Mermaid's theme. Lines, text and base fills are Mermaid's own indigo in every palette, as version 11 used its own colours.
- Changing how deck3d slides look (D5).
- Dropping the headless browser from the deck3d harvest, although Mermaid 13 no longer needs one.
- Replacing `rehype-katex`.

## Decisions

### D1 — Go to Mermaid 13.0.0 directly, pinned exactly in deck3d (owner decision 2026-12-27)

- 12.x keeps the old dependency tree, still leaves 13 to do, and does not have the new look.
- At implementation, take the newest 13.x that is past the release-age floor, and re-run the parity checks.
- Rejected: stop at 12.4.1, and a separate change for Mermaid. 12.4.1 is the fallback if 13 shows a blocking bug. It would mean the old look.
- Accepted losses (owner decision 2026-12-27): block HTML and images in labels, `fa:` icons, `$$` math, the hand-drawn look and the ELK layout. Rejected: adding the plugins now.

### D2 — Adopt the new default look, unchanged but for one red (owner decision 2026-12-27)

- `theme` stays `"dark"` for dark and `"default"` for light. In Mermaid 13 these names are the new designs.
- We set no curve, node width, wrapping or line width. Mermaid's rounded connectors, 120 px minimum node width, 2 px lines and offset shadows apply. `htmlLabels` goes away; fonts, `useMaxWidth` and `secure` stay.
- The light config passes Mermaid's own 12 node pastels as `themeVariables.bkgColorArray`, each written as `var(--mermaid-node-N, <pastel>)`. We never define these variables, so the colours do not change. The wrapper marks the fill as Mermaid's own, so the colorizer can tell it from an author colour (D3). A test compares the output with and without the list, so a new Mermaid version with other pastels fails it.
- `themeVariables.critBkgColor` is `#b91c1c` in dark and `#fca5a5` in light. Mermaid's pure red leaves the label of a critical gantt task at 3.32 (dark) and 3.86 (light) in every palette; these reds give 5.37 and 8.13. (found while building the mockup, owner decision 2026-12-30)
- Both colour settings belong to our own theme only. A diagram that asks for another one (`theme` in an `init` directive or front matter) is rendered with a config without them, or with the pair of the theme it asks for. Otherwise a `dark` diagram in the light dashboard would put its near-white text on our pastels. (found in review, 2026-12-31)
- The viewport background changes from `--bg-surface` to `--bg-tertiary`. This lifts the lowest text contrast from 3.50 to 5.64 (table above); on the 17 mock sources, with the adjusted red, from 2.95 to 4.70. It is one class in `MermaidBlock.tsx`, and part of what the owner approves in the mockup.
- We keep the new `maxEdges` default (5,000, was 500). The text limit stays at 50,000 characters. A flowchart with 4,900 edges takes about 0.2 s with the new look; version 11 needs 0.3 s for 484 edges.
- The owner approves the result on a mockup (tasks group 1) before any look-dependent code. If the accepted mockup differs from D2 or D3, the artifacts change first.
- Rejected: `classic` / `classic-dark` with version 11's sizes, which keeps today's look. It was the draft's recommendation.

### D3 — Tint on top of the new themes (tinted types: owner decision 2026-12-27; recipe: variant A, accepted in the mockup on 2026-12-30)

**Which nodes.** Only `g.node` in flowchart, class, state, ER, requirement, block and kanban diagrams, chosen by the SVG's `aria-roledescription`. This is the set version 11 tints today, without mindmap. A list is needed because C4 shapes now have `var(…)` fills and would become tinted; version 11 leaves them alone.

- A node is default when its shape's `fill` is a `var(…)` reference. With the light list of D2 that holds in both themes. Any other value is left alone: a literal colour means the author set it, and `none` (the `text` and `brace` shapes) has nothing to fill. An author cannot produce a `var(…)` fill: Mermaid 13 drops such a value with `STYLE_VALUE_DROPPED` (class, state, block) or rejects the source (flowchart, ER, requirement). An author who picks exactly a theme pastel writes a plain hex value, so that colour stays too (tested).
- The accent is hashed from `data-id`, the author's node id. Version 11 ids also contained our render id, so a node could change hue between renders. Existing diagrams get different hues once, then keep them.
- Notes in class diagrams are now `g.node`, so they get the tint, as state notes already do.
- Rejected: following the old spec (only flowchart and class), a special rule that tints mindmaps too, and comparing fills with the list of pastels, which would tint an author colour that equals one.

**How.** The mockup showed three variants. The owner chose A:

| variant | fill | border and dividers | text |
|---|---|---|---|
| A (accepted) | `color-mix(in srgb, var(--accent-X) 12%, <Mermaid's fill>)` | `var(--accent-X)` | Mermaid's |
| B | Mermaid's | `var(--accent-X)` | Mermaid's |
| C (today's recipe) | accent at 8% alpha over the viewport | accent at 85% | `--text-primary` |

- A keeps the solid card, the shadow and the line width of the new look, and still gives each node its own hue. All shapes of a node with a default fill get it, so ER rows match their entity.
- C is shown for comparison only. It makes the new solid cards see-through and fails contrast (table above). Making it pass would need another text colour.
- The accents are CSS variables in the SVG, not resolved hex values. The browser resolves them, so `resolveAccents`, `rgba`, `FALLBACK_ACCENTS` and the hex-only guard for palettes are no longer needed; the requirement "Accent fallback literals are test-only" is removed. In the spike the computed colours were identical to the hex version, in Chromium and WebKit, after both sanitize passes.
- Author text colours now survive, because we no longer overwrite text. An author's border colour on a node without an author fill is still replaced, as today.
- Leave `output.cssVariables` on, because the rule depends on it.
- `MERMAID_SVG_PROFILE` stays as it is, including `<foreignObject>`. The default Trusted Types policy uses it for other SVG too.
- Rejected: the HTML-labels plugin. It leaves placeholders in the SVG string and fills them in after insertion, which would bypass our final sanitize step.

### D4 — Shorten the error only for AI repair

The error view shows the full message; it already preserves line breaks. `POST /api/mermaid/repair` rejects errors over 2000 characters with 413. The message can quote the line up to three times: a 5,000-character line produced 15,216 characters. The reason is always in the first line. `repairMermaidWithAi` cuts the text to 2000 characters. Rejected: raising the server limit, which is a specified bound (`mermaid-ai-repair`).

### D5 — The deck3d harness uses `prepare()` and `data-id`; slides keep their look

- The new look does not reach deck3d. It takes only ids, labels, shapes, positions, sizes and paths from Mermaid and draws the nodes itself, and it uses the `base` theme, which is not one of the redesigned ones. We also pin the old curve and node sizes there, so slides without subgraphs stay close to today's. Rejected: the new default sizes in deck3d, which would move every diagram slide for no request.
- One layout difference stays: Mermaid 13 places a node that is outside a subgraph after the whole box instead of beside it, and has no setting for that. Without a subgraph, flowcharts keep their size (median width ×0.98, height ×0.91 over 386 diagrams of this repo); 28 of all 506 get more than 25% longer. A slide has a fixed size, so such a diagram is drawn smaller and its labels may need a smaller `labels.size`; `deck3d check` reports overlaps. The sample deck `strategy-lab` goes from 0.24 to 0.21. (owner decision 2026-12-30, after seeing the slides) Rejected: keeping 11.17.2 in deck3d.
- Line breaks in flowchart labels are written as `<br>` whatever the author wrote, as Mermaid 11 did, so labels in `deck.json` do not change. HTML entities in labels are now decoded (`<` instead of `&lt;`).
- `prepare(source)` returns the typed model: `vertices`, `edges`, `subgraphs`, or `participants` and nested `statements`.
- Elements are matched exactly by `data-id`. A missing element is an error that names the node, instead of being skipped silently as today. The one exception is a subgraph used as an edge endpoint (`c --> S1`): Mermaid lists it as a vertex too, but draws it as a cluster, so ids of subgraphs are skipped. The loop over all vertices, not only the lookup, is one function in `harvest/locate.ts`, without a browser or Mermaid import. A unit test can reach it, and the harness has no loop of its own that could skip a node.
- Sequence arrows are now names instead of numbers. `mapMessageKind` maps the ten names that stand for the ten numbers mapped today: `solid`, `solid_open`, `solid_cross`, `solid_point`, `bidirectional_solid` and the same five with `dotted`. Every other name gives `undefined`, so half arrows (`solid_top`, …) stay dropped as today and message ids (`m0`, `m1`, …) do not shift. That half arrows are dropped without a warning is an old gap; adding them is a separate change.
- `mermaid.initialize` keeps `theme: "base"` and `curve: "basis"`, drops `htmlLabels`, and sets `flowchart.minNodeWidth: 0` and `wrappingWidth: 200`, so nodes keep their size.
- `getHarnessBundle` rebuilds only when `harness.ts` is newer than the bundle. After a change to `shapes.ts`, `locate.ts` or the pin, run `build:harvest` by hand.
- The version string is hard-coded in `cli.ts` and `derive.ts`; both move with the pin.

### D6 — One KaTeX copy through an override (owner decision 2026-12-27)

Add a plain `katex: <version>` override to `pnpm-workspace.yaml`, with a comment giving the reason and the removal condition: every package that depends on KaTeX accepts our version (today `rehype-katex` and `micromark-extension-math`), so that `pnpm why -r katex` shows one version without the override. A plain key also covers our own `^0.19` range. With `katex@<0.19`, a later 0.19.x would install next to the pinned one. The version is the newest 0.19.x past the release-age floor (0.19.3 was published on 2026-12-26). Rejected: staying on 0.16, which keeps the advisory open; and calling KaTeX directly instead of through `rehype-katex`, which is more code to own.

### D7 — Import Monaco by feature, not as a whole

- `monaco-setup.ts` imports `monaco-editor/editor`, all editor features, all language definitions, and the CSS, HTML and JSON language features.
- All language definitions are in today's bundle too, although `internal-monaco-editor-pane` asks for a curated set. This change does not alter that: keeping only the languages named there would remove the colours of C, C++, Java, PHP, Ruby, Lua and XML files, which `MonacoBuffer.tsx` maps.
- TypeScript files keep syntax colouring. The TypeScript language service has never had its worker here.
- `manualChunks.monaco` matches on the package folder and needs no edit.
- pnpm audit will flag Monaco's pinned `dompurify` 3.4.17 (GHSA-hrxw-jjj6-2g2j, fixed in 3.5.0). Monaco runs its own vendored copy, so an override would only silence the report. Neither `SAFE_FOR_TEMPLATES` nor `IN_PLACE` is used in Monaco's own code, so record it as not reachable.

### D8 — The mockup shows stored Mermaid 13 output

The mockup comes before the bump, so the installed Mermaid is still 11, and a mock may not edit app code. The mock therefore stores the SVGs of both versions and shows them in the real `MermaidBlock` by filling its exported `_outcomeCache` (key: source, NUL, theme id).

- Each pane has its own key: the mock adds a comment line with the pane's name (`%% proposed-a-nord-dark`) to the source it passes. Without it, Current and Proposed would share one entry and show the same SVG.
- Each pane sits in a `StaticThemeProvider` with its own palette and mode. All entries are written when the mock loads. The cache is emptied only when Mermaid itself starts, and that happens only when an entry is missing.
- Proposed panes get the new viewport background from a CSS rule scoped to the pane, because the class in `MermaidBlock` is still the old one.

A copy of the D3 recipe lives in the mock folder; because it uses CSS variables, one SVG serves every palette frame. The Current pane also uses stored output, so it stays right after the bump. This wiring was not tried yet. Rejected: a second Mermaid package in the repo just for the mock.

## Seams under test

- `mermaid-repair.parse.test.ts` (real Mermaid): catches parser drift against the repair rules.
- `mermaid-real-render.test.ts` (new, jsdom, real Mermaid): `mermaidConfig()` → `mermaid.render()` → `colorizeDefaultNodes()`. It reads `warnings`, theme colours in the SVG, and the `fill` and `style` of each `[data-id]` node.
- `mermaid-config-secure.test.ts`: must assert on rendered SVG, because `getConfig()` is gone.
- `mermaid-repair-api.test.ts`: the request body that `repairMermaidWithAi` sends.
- `MermaidBlock.test.tsx`: colorize, sanitize and cache. Its SVG fixtures must be regenerated from Mermaid 13, or it passes on markup that no longer exists.
- `tests/e2e/mermaid-*.spec.ts`, `trusted-types-*.spec.ts`: the only layer with real layout and real enforcement. Contrast needs painted pixels under the glyphs (`mermaid-contrast.spec.ts`), because the existing `measureText` probe reads CSS backgrounds and SVG shapes have none.
- `trusted-types-visual.spec.ts` asserts that the gallery reaches the default policy at least once. With Mermaid 13 it never does, so this check needs another trigger. The gallery budget in `trusted-types-budget.json` drops from 38 to 0.
- deck3d harvest suites (`e13`–`e18`, `x3`, `x12`): ids, shapes, sequence, errors, pin. `x3` expects Mermaid 11's error wording.
- `shapes.ts` and `locate.ts`: pure functions, tested without a browser.
- `math-engine`, `MarkdownContent` and `adoc-math` tests check `.katex` only. They would miss the two-copies fault. `loadMathEngine()` returns both KaTeX and `rehype-katex`, so their output can be compared.
- `packages/client/dist/assets` file names, in `monaco-chunk-size.test.ts`: CI fails if the build is missing. `mdi-chunk-size.test.ts` covers lazy loading.
- Monaco in the browser: `page.workers()` URLs and the token classes in `.view-line`.

## Risks / Trade-offs

- [Mermaid 13.0.0 is new; 29 open issues carry "[v13]" in the title] → parity corpus, the E2E matrix, a separate commit, and 12.4.1 with the old look as fallback.
- [Every diagram looks different after the update, also in old chats] → accepted by the owner with the new look; approved on the mockup first. Going back means reverting the client Mermaid commit, or a follow-up to the `classic` themes.
- [Two palettes in one diagram: our accents on nodes, Mermaid's 12 colours on subgraphs, sequence actors, pie, mindmap and timeline] → accepted with decisions 2 and 5. The mockup shows both groups.
- [Label text can get a wrong colour in Safari before 18] → only an old iPhone or iPad, or an old Safari on a Mac, is affected. The desktop app is not. No fallback: a fixed text colour would be unreadable on author fills. M1 checks the oldest iPhone available.
- [Accent borders are not measured against the 3:1 rule for graphics] → same accents as today; fill, shadow and text also mark the node.
- [Authors who use HTML blocks, icons, math or ELK in diagrams lose them] → the diagram still renders. One of the 654 accepted repo diagrams triggers an HTML warning.
- [A first flowchart needs 36 small files instead of 10] → total bytes drop by more than half. A manual check covers it through a tunnel on a phone (test-plan M1).
- [`rehype-katex` runs outside its declared range] → proven in the spike; math tests and the AsciiDoc E2E cover it.
- [Deck diagrams shift after a re-parse, and some with subgraphs get clearly longer] → ids are stable, so overrides still apply. Position overrides may need a visual check, and crowded labels a smaller size (D5). Decks that are not re-parsed do not change.
- [The Vite dev server's dependency pre-bundling with these packages is untested] → a task checks it.
- [`upgrade-build-toolchain` moves to Rolldown] → whichever change lands second re-runs the chunk guards.

## Migration Plan

- One PR with one commit per bump, in this order: dompurify types, KaTeX, Monaco, client Mermaid, deck3d Mermaid. Each commit holds its own `pnpm-lock.yaml` change, so each one passes a frozen install.
- The two Mermaid copies can sit on different majors, so each of those commits reverts alone. Reverting KaTeX also removes its override.
- The client Mermaid commit waits for the accepted mockup; the other commits do not. Nothing is stored in a new format. Rendered diagrams are cached in page memory only.

## Open Questions

None. The owner answered D1, D2, the tinted types of D3, D6 and the lost diagram features on 2026-12-27, and the tint variant, the viewport background and the critical-task red on 2026-12-30.
