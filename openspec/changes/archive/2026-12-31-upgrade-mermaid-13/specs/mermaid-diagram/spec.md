## MODIFIED Requirements

### Requirement: Theme-aware diagrams
The MermaidBlock component SHALL read the current dashboard theme via `useThemeContext()` and configure mermaid with its redesigned theme: `'dark'` for dark themes, `'default'` for light themes. It SHALL keep that theme's curves, node sizes, line widths and shadows, and its colors except the fill of critical gantt tasks, which is a darker red in dark themes and a lighter red in light themes. In the diagram types listed below, text without an author color SHALL have a contrast of at least 4.5:1 against what is painted behind it, in every palette and mode.

#### Scenario: Dark theme active
- **WHEN** the dashboard is using a dark theme
- **THEN** mermaid diagrams SHALL render with mermaid's `dark` theme

#### Scenario: Light theme active
- **WHEN** the dashboard is using a light theme
- **THEN** mermaid diagrams SHALL render with mermaid's `default` theme

#### Scenario: Theme changes while diagram is displayed
- **WHEN** the user switches the dashboard theme
- **THEN** mermaid diagrams SHALL re-render with the updated theme

#### Scenario: Diagram chooses its own mermaid theme
- **WHEN** a diagram sets a mermaid `theme` in its source that differs from the dashboard's
- **THEN** it SHALL be drawn with node colors that belong to that theme, and later diagrams SHALL keep the dashboard's

#### Scenario: Labels are readable in every palette
- **WHEN** a flowchart, sequence, class, state, ER, gantt, pie, mindmap, journey, git graph, timeline, quadrant, XY chart, requirement, block, kanban or C4 diagram is displayed in any palette, dark or light
- **THEN** its node labels, edge labels, titles and axis texts, and the labels of critical gantt tasks, SHALL each reach 4.5:1 against the node fill, label box or viewport background behind them

### Requirement: Default node auto-colorization
Before the final sanitisation, MermaidBlock SHALL tint every default node of flowchart, class, state, ER, requirement, block and kanban diagrams: 12% of an accent mixed into the node's own theme fill, and borders in the full accent. A node is default when its shape's `fill` comes from the mermaid theme. Any other node, and all text colors, SHALL stay unchanged. The accent SHALL come from a deterministic hash of the author's node id.

#### Scenario: Default node gets a soft accent tint
- **WHEN** a node of a covered diagram type has no author-specified fill
- **THEN** the node SHALL keep a solid fill, made of its theme fill with 12% of an accent color selected by the hash of the node's id, with the node border and dividers drawn in the full accent

#### Scenario: Author-colored node is preserved
- **WHEN** a node has an author-specified color via `style X fill:…`, `classDef`, or class-diagram `style`, even one that equals a color of the mermaid theme
- **THEN** the colorization pass SHALL leave that node's fill and stroke unchanged

#### Scenario: Color is stable across diagram edits
- **WHEN** the same diagram is re-rendered after adding or removing an unrelated node
- **THEN** each retained node SHALL keep the same accent color it had before, because color is keyed by node id hash rather than position

#### Scenario: Label stays legible on the tinted fill
- **WHEN** a default node is filled with the soft accent tint
- **THEN** the node's label SHALL keep the text color mermaid gave it, with a contrast of at least 4.5:1 on the tinted fill

#### Scenario: Palette follows dark/light theme
- **WHEN** the dashboard theme is dark versus light
- **THEN** the tint SHALL use the active theme's live CSS accent variables, so diagrams use that theme's dark or light accent set

#### Scenario: Unsupported diagram type is unaffected
- **WHEN** a diagram type that is not covered is rendered (e.g. sequence, pie, gantt, mindmap, C4)
- **THEN** the colorization pass SHALL make no changes and the diagram SHALL render with mermaid's theme colors

#### Scenario: Colorization survives multi-line labels
- **WHEN** a flowchart node label contains a `<br>` line break and the node has no author-specified fill
- **THEN** the node SHALL be tinted from the accent palette and its full label text SHALL be displayed

## REMOVED Requirements

### Requirement: Accent fallback literals are test-only
**Reason**: The tint refers to the theme's accent variables with `var(…)` inside the SVG. MermaidBlock no longer reads computed colors, parses hex or has fallback literals.
**Migration**: None for users. `FALLBACK_ACCENTS`, its guard test and its exception in `ui-contract.md` are deleted. Palettes may define accents in any CSS color format as far as diagrams are concerned.
