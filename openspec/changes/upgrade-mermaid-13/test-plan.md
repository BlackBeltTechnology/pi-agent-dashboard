# Test Plan — upgrade-mermaid-13

Stage: design   Generated: 2026-12-27

Sources: the `mermaid-diagram`, `client-untrusted-content-sanitization` and `client-trusted-types` deltas, and design D2 to D7. Rows cover only what this upgrade can break. E3, E4 and F2 describe tint variant A, the `--bg-tertiary` viewport and the adjusted red of critical gantt tasks, as accepted on the mockup (design D2, D3).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | D2 config keys; "Theme-aware diagrams" | EP over diagram types × theme | L1 | automated | flowchart, class, state, ER, sequence and gantt sources; `mermaidConfig("dark")` and `("light")` | real `mermaid.render()` | `warnings` is empty in all 12 renders |
| E2 | "Theme-aware diagrams"; D2 light node colours | comparison of two configs | L1 | automated | flowchart, class, ER and sequence sources; the dark config, the light config, the light config without `bkgColorArray` | real `mermaid.render()` | `#23254a` in the dark and `#f0f1fe` in the light flowchart; light SVGs with and without the list are identical apart from the `var(--mermaid-node-N, …)` wrapper |
| E3 | "Default node auto-colorization" | decision table (diagram type × author style × theme) | L1 | automated | real SVG, dark and light: plain, `style`, `classDef`, stroke-only, `color:` and `text`-shape nodes; class, state, ER with attributes, requirement, block, kanban; class with an author fill, one of them equal to its slot's pastel; sequence, mindmap, C4 | `colorizeDefaultNodes()` | plain and stroke-only nodes and ER rows get a 12% `color-mix` of one accent into their own fill, borders and dividers get that accent; author fills and all text colours are unchanged; `text` shape, sequence, mindmap and C4 contain no `--accent-` |
| E4 | "Color is stable across diagram edits" | state-convergence | L1 | automated | nodes `A` to `F`, then the same with `Z` added first, under another render id | `colorizeDefaultNodes()` on both | `A` to `F` keep their accent; at least 2 different accents among them |
| E5 | "init directive cannot inject theme CSS" | attack input | L1 | automated | `init` directive with `themeCSS` `@import`, two `fontFamily` payloads, `mainBkg: #123456` | real `mermaid.render()` with our config | no `@import`, `evil.example`, `display:none` or `<style` in the SVG; `CONFIG_SECURE_KEY` for `themeCSS` and `fontFamily`; `#123456` is present |
| E6 | D4 AI repair error length | BVA at 2000 | L1 | automated | error texts of 2000, 2001 and 15216 characters starting with `Error at line 3` | `repairMermaidWithAi()` | sent `error` is 2000 characters each time and keeps its start; `code` is unchanged |
| E7 | D6 one KaTeX copy | comparison of two paths | L1 | automated | `a^2+\sqrt{\frac{a}{b}}` and a 2×2 `pmatrix` | typeset through `rehypeKatex` and through `katex.renderToString` | both outputs use the same set of CSS class names |
| E8 | D7 selected Monaco imports | EP over worker files | L1 | automated | `packages/client/dist/assets` after a build | list the worker files | editor, JSON, CSS and HTML workers exist; no `ts.worker-*` |
| E9 | D5 arrow names, message ids stay; deck3d "Sequence converted" | decision table | L1 | automated | sequence diagram with a half arrow first, one message per mapped arrow (full, open, cross, point, bidirectional; solid and dotted), and a half arrow in the middle | `deck3d parse` | 10 messages `m0` to `m9` in source order with the kinds of the source; no half-arrow message. Same result before and after the bump |
| E10 | "Diagram chooses its own mermaid theme" | decision table (mode × chosen theme) | L1 | automated | class and gantt sources with `theme` `dark`, `default` and `forest`, by `init` directive and by front matter; one that fails to parse | real `MermaidBlock` | no light pastel on a `dark` diagram; the critical red fits the chosen theme; the next diagram has our colours again, also after a failure |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | D7 editor languages and workers | EP over languages, Trusted Types `enforce` | L3 | automated | seeded `.ts`, `.json`, `.css` and `.py` files | open each in the editor pane | at least 2 token classes per file; `json.worker` and `css.worker` start; no page error, no Trusted Types violation |
| F2 | "Labels are readable in every palette" | EP over 9 palettes × 2 modes × 17 diagram types | L3 | automated | the 13 gallery diagrams plus requirement, block, kanban, C4 and a gantt with a `crit` task; a control with white text across a dark and a white area | open in each palette and mode; compare each SVG text colour with the pixels painted under its glyphs, worst case | every text has a contrast of at least 4.5:1 and has glyph pixels; the control is below 4.5:1 |
| M1 | Risks: 36 small files, shadows, CSS relative colours on older browsers | real device | — | manual-only | chat with flowchart, sequence, class and ER diagrams | open through a tunnel on a phone (oldest iOS available from 18 on), empty cache, Safari and Chrome; zoom one diagram | [judgment: nothing missing, wait and zooming are acceptable — needs a real phone and network] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | D5; deck3d "Engine upgrade breaks ids" | missing, look-alike and subgraph element | L1 | automated | rendered elements `A-1`, `A`, `L_A`; vertices `A` and the subgraph `S1`, then also `B` | locate all vertices | first only `A`, exactly matched; with `B` an error that contains `B` |

---

## Covered by existing tests (no row)

| behaviour | test | needs an edit |
|---|---|---|
| Repair rules against the real parser | `mermaid-repair.parse.test.ts` | no |
| 2000-character limit on the server | `mermaid-repair-routes.test.ts` | no |
| Tint, author colour, arrowheads, line breaks and CSS injection in a real browser | `tests/e2e/mermaid-colorize.spec.ts` | yes (6.12) |
| Same picture with and without Trusted Types, 13 diagram types | `tests/e2e/trusted-types-visual.spec.ts` | yes (6.12) |
| Default-policy calls per page | `tests/e2e/trusted-types-budget.spec.ts` | budget file (6.12) |
| Sanitizer failure, handlers, `<foreignObject>` | `MermaidBlock.test.tsx` | fixtures (6.11) |
| deck3d ids, shapes, sequence, Hungarian text, pin | `e13` to `e18`, `x12-engine-pin.test.ts` | snapshot (7.6) |
| deck3d syntax error names the slide | `x3-syntax-error.test.ts` | wording (7.5) |
| Math renders; KaTeX loads lazily | `MarkdownContent*.test.tsx`, `adoc-math.test.ts`, `mdi-chunk-size.test.ts` | no |
| Monaco chunk size | `monaco-chunk-size.test.ts` | no |

---

The look itself is not a test row: the owner accepts it on the mockup (tasks 1.4 and 6.14).

---

## Coverage summary

- Requirements covered: the 3 deltas and design D2 to D7
- Scenarios by class: edge 10 · perf 0 · frontend 3 · error 1
- Scenarios by level: L1 11 · L3 2
- Scenarios by disposition: automated 13 · manual-only 1

## New infra needed

- none. The L1 files are in the client and deck3d vitest projects. CI builds the client before E8 runs, and `ci-e2e-browser.yml` runs F1 and F2.
