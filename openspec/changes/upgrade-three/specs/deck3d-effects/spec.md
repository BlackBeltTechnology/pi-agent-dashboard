## MODIFIED Requirements

### Requirement: v1 corpus content
The v1 corpus SHALL contain at least the effects present in the strategy-lab mockup (`tokens`, `rings`, `swarm`, `particles` backgrounds; `bloom`, `film` post; `glass`, `metal`, `emissive` materials; `mirror-floor`, `fog`, `soft-shadows`, `room-ibl` staging; `signal-pulse` edge; `dolly` transition) plus permissively-licensed additions ported from three.js examples (MIT), `pmndrs/postprocessing` (Zlib — the runtime's single `EffectComposer`; `bloom`/`film` are re-expressed as its `BloomEffect`/`NoiseEffect`) and `@pmndrs/drei-vanilla` (MIT): `starfield`, `aurora`, `grid-horizon`, `hex-grid`, `data-columns`, `glyph-rain`, `constellation` backgrounds; `vignette`, `chromatic-aberration`, `depth-of-field`, `god-rays`, `sao`, `selective-bloom`, `smaa` post; `holo-fresnel`, `wireframe-overlay`, `iridescent`, `matcap` materials; `lightformers`, `accent-cycle`, `volumetric-spot` lights; `float`, `orbit`, `stagger-reveal`, `trail`, `camera-drift` motion; `dashed-flow`, `glow-tube`, `particle-stream` edges; `fade`, `iris`, `flythrough` transitions. The corpus SHALL further contain topic-world backgrounds built from 3D scenery (not only points and cubes), each with `tags.topic`: `globe-arcs` (geo), `city-grid` (work, sales), `neural-mesh` (ai), `vault-glyphs` (trust, security), `server-racks` (compute), `market-tape` (money, data), `orbit-agents` (agents), `paper-stack` (process); and the existing `hex-grid`, `grid-horizon`, `constellation`, `data-columns`, `glyph-rain` SHALL carry at least one `tags.topic`. Every topic in the vocabulary SHALL be covered by at least one background card. Each topic-world background SHALL expose `density` and `speed` params, use the seeded generator (never `Math.random`) and scale instance counts with `quality`.

#### Scenario: Corpus size and licence audit
- **WHEN** the corpus test runs
- **THEN** every listed id exists with a card, every card's `licence` is permissive and `source` resolves to a URL, and the generated catalogue lists them all

#### Scenario: Every topic has a background
- **WHEN** the corpus test runs
- **THEN** for each of the twelve topic values at least one `background` card lists it in `tags.topic`

#### Scenario: Topic background is deterministic
- **WHEN** `fx preview globe-arcs` is run twice
- **THEN** the two PNGs are pixel-identical

### Requirement: Post corpus content
The corpus SHALL provide working `post` cards for: `bloom`, `selective-bloom` (param `parts`: `diagram` | `title` | `props` | `all`), `film`, `vignette`, `smaa`, `sao` (scalable ambient obscurance; the package carries its own copy of three's former `SAOPass`; replaces the former `n8ao` id), `depth-of-field`, `chromatic-aberration`, `god-rays`, `pixelate`, `outline` (outlines diagram parts), `sobel`, `dot-screen`, `ascii`. Each SHALL pass the corpus gate and declare bounded params.

#### Scenario: Every post card renders deterministically
- **GIVEN** each `post` card in turn on a fixture slide
- **WHEN** rendered in two separate page loads at the same `setTime`
- **THEN** the frames are pixel-identical within GPU tolerance (no channel differs by more than 4 levels, on fewer than 0.01% of pixels — multi-pass half-float blurs are not bit-exact across runs) and no console error is raised

#### Scenario: Ambient obscurance darkens contact areas
- **GIVEN** a fixture slide with a built diagram
- **WHEN** it is rendered once with `effects: [{id:"sao"}]` and once with an empty effect list, at the same `setTime`
- **THEN** `effects().active` contains `SAOPass` only in the first render, and the first frame is darker on average than the second
