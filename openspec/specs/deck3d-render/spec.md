# deck3d-render Specification

## Purpose
Turn a validated Deck IR into a single, offline, self-contained HTML file that presents the deck as an animated 3D scene.

## Requirements

### Requirement: Render is deterministic and self-contained
The same IR with the same package version and the same referenced local effect files SHALL produce a byte-identical `deck.html`. The output SHALL be a single file with every asset (3D runtime, fonts, images, textures, local effect sources) embedded; opening it from `file://` with no network SHALL show the full deck.

#### Scenario: Byte-identical re-render
- **WHEN** the same `deck.json` is rendered twice
- **THEN** the two HTML files are byte-identical

#### Scenario: Offline open
- **WHEN** `deck.html` is opened from disk with networking disabled
- **THEN** every slide, title, diagram and font renders and the browser console shows no failed resource loads

#### Scenario: Local effects embedded
- **WHEN** a deck referencing `local:neural-mesh` is rendered
- **THEN** the HTML contains the module source and card inline, loads no external script, and the effect runs on its slide offline

### Requirement: Navigation and slide model
The deck SHALL step through slides in IR order with keyboard (`ArrowRight`/`ArrowDown`/`PageDown`/`Space` forward; `ArrowLeft`/`ArrowUp`/`PageUp` back; `Home`/`End` first/last), with a primary-button click or tap anywhere outside the configurator panel (forward), and with a URL hash `#<n>` that lands directly on slide n both at load and when the hash changes afterwards. Stepping SHALL clamp at the first and last slide (no wrap), SHALL keep `location.hash` equal to the current 1-based index, SHALL ignore key events carrying a modifier, and SHALL be suppressed while a configurator input has focus. Each slide SHALL show its title, optional subtitle, bullets, and its diagram or built topology when present.

#### Scenario: Deep link
- **WHEN** `deck.html#5` is opened
- **THEN** slide 5 is shown without playing the earlier transitions

#### Scenario: Arrow keys step
- **WHEN** the deck is on slide 1 and `ArrowRight` is pressed twice then `ArrowLeft` once
- **THEN** the deck is on slide 2 and `location.hash` is `#2`

#### Scenario: Clamped at the ends
- **WHEN** the deck is on the last slide and `ArrowRight` or a click occurs
- **THEN** the deck stays on the last slide

#### Scenario: Live hash change
- **WHEN** `location.hash` is set to `#7` after load
- **THEN** the deck transitions to slide 7

#### Scenario: Click advances
- **WHEN** the presenter clicks the scene on slide 4
- **THEN** the deck is on slide 5

### Requirement: Hungarian titles render intact
Extruded 3D title text SHALL render every Hungarian glyph, including `ő ű Ő Ű`, from an embedded, subset TrueType font. Glyph outlines SHALL not be dropped or corrupted.

#### Scenario: Double-acute glyphs
- **WHEN** a slide title contains `Ágensrajokig` and `Fejlesztő`
- **THEN** every glyph is visible as extruded geometry with no missing or clipped characters

### Requirement: Diagram builders map IR to 3D
Flowchart nodes SHALL map shape → primitive (`rect` slab, `stadium`/`round` capsule, `circle` sphere, `hexagon`/`diamond` accent metal prism), edges → tubes following the IR path with a travelling pulse, `thick` edges thicker and labelled, `dotted` edges dimmed/dashed, groups → a translucent plate behind their members, and rank → depth offset (depth relief). Sequence diagrams SHALL map actors → header slabs, time → depth (later messages further along the depth axis), messages → arrows lit in source order with a travelling pulse, `dotted` replies dimmed. Built topologies SHALL render from `diagram.kind` without a mermaid source: `brain` (node cloud with connections), `loop` (ring of three or more stations with a travelling pulse), `swarm` (hub with orbiting agents), `bars` (one column per `data.labels` entry, height ∝ `data.values`, a value of `0` rendering a flat plinth-height stub that still carries its label, equal heights when values are absent, label below each column), `funnel` (stacked slabs narrowing downward, one per label), `timeline-rail` (milestone pucks along a rail, labels alternating above/below), `globe` (wire sphere with arcs between seeded points), `orbit-cluster` (hub sphere with satellites on tilted rings, one per label), `stack` (offset layered slabs, one per label). Every built topology SHALL expose its labelled parts to `measure()` like diagram nodes. Diagram labels SHALL face the viewer at every time step, regardless of any rotation their topology applies to the group that holds them.

#### Scenario: Flowchart fixture
- **WHEN** the flowchart fixture is rendered and screenshotted
- **THEN** each node is present with the primitive for its shape, every edge is a tube ending in an arrowhead at its target, and the group plate encloses exactly its members

#### Scenario: Spinning topologies keep their captions readable
- **WHEN** a topology that rotates its group (`globe`, `loop`, `swarm`, `orbit-cluster`) plays
- **THEN** every caption SHALL keep facing the viewer as the group turns, instead of going edge-on and then away

#### Scenario: The deck runs on a live clock
- **WHEN** a rendered deck is opened in a browser and left alone
- **THEN** diagrams, backgrounds, props and `local:` effects SHALL advance on the wall clock; the clock SHALL be pinned ONLY by `setTime` (used by `check`), and priming the first frame at boot SHALL NOT pin it

#### Scenario: Message order animation
- **WHEN** the sequence fixture plays
- **THEN** exactly one message is highlighted at a time, in source order, with its tube, arrowhead and label moving as one unit

#### Scenario: Bars from data
- **WHEN** a slide has `diagram.kind: bars` with `data.labels: ["A","B","C"]` and `data.values: [1, 2, 4]`
- **THEN** three columns render with heights in ratio 1:2:4, each label measurable by `measure()` as kind `node`

#### Scenario: Zero-value bar
- **WHEN** a slide has `diagram.kind: bars` with `data.values: [0, 5]`
- **THEN** the first column is a plinth-height stub whose label is still returned by `measure()`

#### Scenario: Timeline rail
- **WHEN** a slide has `diagram.kind: timeline-rail` with four labels
- **THEN** four pucks lie along one rail in label order with labels alternating above and below the rail

### Requirement: Diagram labels are legible
Diagram label text (node, edge, group, actor, message) SHALL render unlit with an outline in the background colour so it stays readable over any material and never blooms. Labels SHALL sit in front of their node's surface, never inside it.

#### Scenario: Light and dark
- **WHEN** the same slide is rendered in `dark` and `light` mode
- **THEN** labels are readable in both: light text with dark outline on dark, dark text with light outline on light

#### Scenario: Label on round node
- **WHEN** a `stadium` or `circle` node has a label
- **THEN** the label is fully visible in front of the surface, not clipped by the mesh

### Requirement: Render loop tolerates hidden tabs
Animation SHALL continue while the page is hidden or in a headless/background tab, so build-time screenshots and automated verification capture a finished frame.

#### Scenario: Headless screenshot
- **WHEN** the deck is opened headless and a screenshot is taken after the transition duration
- **THEN** the camera has arrived and the slide is fully rendered

### Requirement: Quality tiers
A `quality` value (`low` | `medium` | `high`) in the IR SHALL scale post-processing, shadow resolution, reflection and particle counts so a weaker GPU still plays the deck.

#### Scenario: Low quality
- **WHEN** `quality: low` is set
- **THEN** the deck renders without bloom and mirror reflections, and with reduced particle count, while all content remains present

### Requirement: Rendered deck exposes a measurement hook
The rendered HTML SHALL expose `window.__deck3d` with `gotoSlide(n)`, `setTime(t)` (deterministic animation clock), `ready()` (resolves after camera arrival and one rendered frame) and `measure()` returning, for every labelled object on the current slide (title, bullets, diagram nodes/edges/actors/messages, props, and text items drawn by `slide-layer` with kind `layer-text`), its projected screen rect in CSS px, its label cap height in px, its kind and id, and the first raycast hit between camera and label centre. It SHALL also expose `fonts()` returning `{ fallbacks: string[] }`, the sorted, de-duplicated names of fonts the deck drew with a fallback. `ready()` SHALL additionally wait until every deck asset is decoded.

#### Scenario: Measurement is stable
- **WHEN** `measure()` is called twice at the same slide and `setTime` value with a fixed viewport
- **THEN** both results are identical

#### Scenario: Layer text is measured
- **WHEN** `measure()` is called on a settled slide that uses `slide-layer`
- **THEN** every drawn text item of that slide appears with kind `layer-text` and its layout item id

### Requirement: Browser fit-and-legibility check
`check <deck.html> [--viewport WxH[,WxH]] [--slide n] [--strict] [--style] [-o report.json]` (default viewports `1920x1080,1280x720`; 120 s timeout per viewport, exit non-zero naming the viewport on timeout) SHALL open the deck headless at devicePixelRatio 1 with every request whose scheme is not `file:`, `data:`, `blob:` or `about:` blocked, and for every slide at `t=0` and at each animation peak reported by the deck evaluate: **fit** — union of all content rects inside the viewport minus a safe margin (default 4 %); **legibility** — every label cap height ≥ minimum (default 14 px at 1920×1080, scaled by viewport height); **overlap** — no two label rects intersect with IoU > 0.1; **occlusion** — no label's raycast hit is an object other than the label or its own node; **contrast** — luminance ratio between label text colour and the mean rendered pixels behind its rect ≥ 3:1; **local-fx-error** — every entry the deck reports in `effects().errors` for the slide; **fx-content-layer** — every background or `local:` effect whose subtree escaped the backdrop layer onto the content layer; **local-fx-network** — every blocked request attempted while the slide was measured, as `{ slide, host }` deduplicated and sorted; and, under `--style`, **style-defaults** — a slide whose effects equal the parse defaults, that has no prop and whose `diagram.kind` is the parse default. Each finding SHALL name slide, object id/label text, measured vs threshold values, a severity (`error` for fit/overlap/occlusion/local-fx-error/local-fx-network/fx-content-layer, `warn` for legibility/contrast/style-defaults) and a suggested key spelled in the `overrides` grammar (e.g. `overrides.slides["<slideId>"].diagram.scale`; `overrides.slides["<slideId>"].effects` for effect findings). Contrast ratios SHALL be rounded to 0.1; contrast and local-fx-network findings are excluded from the report byte-equality guarantee (GPU- and timing-dependent); all other findings SHALL be identical for the same IR and viewport. The command SHALL write a JSON report, print one line per finding on stderr, and exit non-zero when any `error` exists, or when any finding exists under `--strict`.

#### Scenario: Diagram spills out of frame
- **WHEN** a flowchart's projected right edge exceeds the safe area at 1920×1080
- **THEN** `check` reports `error fit slide <n> diagram right 1123px > 1106px` with suggestion `overrides.slides["<slideId>"].diagram.scale` and exits non-zero

#### Scenario: Label too small
- **WHEN** a node label projects to 9 px cap height
- **THEN** `check` reports a `warn legibility` finding with `9px < 14px` and suggestion `overrides.slides["<slideId>"].labels.size`, and exits 0 unless `--strict`

#### Scenario: Lifted message leaves frame at peak
- **WHEN** a sequence message fits at `t=0` but its lifted position at the pulse peak crosses the safe margin
- **THEN** `check` reports the fit error tagged with the peak time

#### Scenario: Two viewports
- **WHEN** `--viewport 1920x1080,1280x720` is given
- **THEN** findings are evaluated and reported per viewport, and the report groups them by viewport

#### Scenario: Clean deck
- **WHEN** every slide fits, is legible, non-overlapping, unoccluded and contrasting at all viewports
- **THEN** the report has zero findings and `check` exits 0

#### Scenario: Local effect error reported
- **WHEN** a local effect throws during `create` on slide `geo`
#### Scenario: A background can never cover slide content
- **WHEN** a deck renders a background or `local:` effect whose geometry reaches in front of the title, card or diagram
- **THEN** the runtime SHALL draw backdrop objects and content objects as two passes with the depth buffer cleared between them, so the effect renders behind the content regardless of its geometry, and `check` SHALL be clean

#### Scenario: Geometry that escapes the backdrop layer is a finding
- **WHEN** a `local:` module attaches geometry to its object after creation (e.g. during `tick`), which lands on the content layer
- **THEN** `check` reports `error fx-content-layer slide <id> local:<name>` with suggestion `overrides.slides["<id>"].effects` and exits non-zero

- **THEN** `check` reports `error local-fx-error slide geo local:<name> create` with suggestion `overrides.slides["geo"].effects`, the report contains no exception message text, and the command exits non-zero

#### Scenario: Network attempt reported
- **WHEN** an effect on slide `ai` attempts to load `https://example.com/tex.png`
- **THEN** the request is blocked and `check` reports `error local-fx-network slide ai example.com`

#### Scenario: Style pass warning
- **WHEN** `check --style` runs on a deck where slide `why` runs on parse-default effects, has no prop and no built diagram
- **THEN** `check` reports `warn style-defaults slide why` and exits 0

### Requirement: Build budget
`build` of the fixture deck (`fixtures/strategy-lab.md`: 7 slides, 2 mermaid blocks, no props) SHALL complete in ≤ 4.5 s per slide (31.5 s) measured from after chromium launch, and its `deck.html` SHALL be ≤ 2.75 MiB. `build` of the second fixture deck (`fixtures/business-2031/deck.md`: 40 slides, 4 mermaid blocks, deck-local effects and ambient props) SHALL complete in ≤ 4.5 s per slide (180 s) measured from after chromium launch, and its `deck.html` SHALL be ≤ 6 MiB. The wall-time bounds are GPU-host bounds: they SHALL be asserted by an opt-in measurement test gated on `DECK3D_GPU_MEASURE=1`, run on a host with hardware-accelerated WebGL, and SHALL NOT run in the nightly budget lane, whose runner renders WebGL in software.

#### Scenario: Fixture within budget
- **WHEN** `deck3d build fixtures/strategy-lab.md` runs with `DECK3D_GPU_MEASURE=1` on a GPU host with chromium present
- **THEN** the post-launch wall time is ≤ 31.5 s and the output file size is ≤ 2,883,584 bytes

#### Scenario: Second fixture within budget
- **WHEN** `deck3d build fixtures/business-2031/deck.md` runs with `DECK3D_GPU_MEASURE=1` on a GPU host with chromium present
- **THEN** the post-launch wall time is ≤ 180 s and the output file size is ≤ 6,291,456 bytes

#### Scenario: GPU budget stays out of the nightly budget lane
- **WHEN** the nightly budget lane runs on a runner without a GPU
- **THEN** the build-budget measurement test is not part of that lane and the wall-time bound is not asserted there (the size bounds stay asserted by the blocking suite)

### Requirement: Build runs check
`build` SHALL run `check` on its output after rendering and print its findings, followed by one line `style: <styled>/<total> slides styled` where a slide counts as styled when it would not raise `style-defaults`; `build` SHALL exit 0 regardless of findings unless `--strict` is passed, in which case any finding fails the build. When chromium is unavailable, `build` SHALL still write the HTML, print `check skipped: chromium missing (<install command>)` and exit 0; under `--strict` an unrunnable check fails the build. `render` and `validate` SHALL never require a browser.

#### Scenario: Build without chromium
- **WHEN** `deck3d build talk.md` runs on a host without Playwright chromium (the parse step's harvest fixture is pre-cached)
- **THEN** `talk.html` exists, the skip line names the install command, and the exit code is 0 (non-zero with `--strict`)

#### Scenario: Build with findings
- **WHEN** `deck3d build talk.md` produces a deck with one fit error
- **THEN** the finding is printed, `talk.html` exists and the exit code is 0

#### Scenario: Strict build
- **WHEN** `deck3d build talk.md --strict` produces the same deck
- **THEN** the exit code is non-zero and the finding is printed

#### Scenario: Style summary line
- **WHEN** `deck3d build talk.md` runs on a 5-slide deck where two slides carry effect overrides and none carry props or built kinds
- **THEN** the output ends with `style: 2/5 slides styled`

### Requirement: Clips embed into a single-file deck on request
`deck3d render <deck.json> --embed-video` SHALL rewrite every local clip referenced by an effect's `src` into a `data:` URL inside the rendered HTML, so a deck carrying video remains ONE portable file.

A `data:` URL is same-origin by definition, which is what makes a clip renderable from a deck opened directly as a file; a `file://` sibling clip is cross-origin and cannot become a texture.

Embedding SHALL be opt-in, because base64 adds roughly a third to each clip's size. The IR on disk SHALL keep its readable relative paths — only the rendered HTML carries the bytes. Clips already inline (`data:`) or remote (`http(s):`) SHALL pass through untouched, and a clip resolving outside the deck directory SHALL be refused.

#### Scenario: Local clip is inlined
- **WHEN** a deck referencing `video/clip.mp4` is rendered with `--embed-video`
- **THEN** the rendered HTML carries the clip as a `data:video/mp4;base64,...` URL and plays when opened directly from disk

#### Scenario: Source IR is left readable
- **WHEN** the same deck is rendered with `--embed-video`
- **THEN** `deck.json` still records the relative path, not the encoded bytes

#### Scenario: Clip outside the deck is refused
- **WHEN** an effect references a clip outside the deck directory
- **THEN** the render warns and leaves that reference unembedded rather than reading the file

### Requirement: Transition camera motions
On navigation the runtime SHALL move the camera from its current pose to the arriving slide's anchor using the
arriving slide's resolved transition and `durationSec`. Every flying kind SHALL end with the camera exactly at the
anchor's camera position, looking at its target, with zero roll and the deck field of view. `dolly` SHALL be a
straight eased move and `swing` SHALL keep its current sideways arc (both unchanged from before this change).
`revolve` SHALL arc around the arriving slide's target, `crane` SHALL rise above the straight line by mid-move and
descend onto the slide, `bank` SHALL roll the camera into the move and back out (|roll| ≤ 8° by default),
`flythrough` SHALL pass low through the gap with a gentle bank. `fade` SHALL cover the screen with the palette
background colour, switch the camera while fully covered, and uncover; `iris` SHALL do the same with a circular
mask closing to the centre and reopening. `cut` SHALL snap instantly. `path` SHALL follow the slide's
`cameraPath`: keys mapped into the travel frame (from-camera → to-camera, offsets × travel length), joined by a
centripetal Catmull-Rom curve with the start and end pinned, sampled by arc length at the eased time, with
`look`, `roll` and `fov` interpolated between keys.

#### Scenario: Path lands exactly
- **WHEN** a slide with `transition: "path"` and a three-key `cameraPath` is entered and the duration elapses
- **THEN** the camera position equals that slide's anchor camera position and its roll is 0

#### Scenario: Crane rises
- **WHEN** a `crane` move is sampled at its mid-point
- **THEN** the camera is higher than the straight line between start and end

#### Scenario: Fade covers the jump
- **WHEN** a `fade` move is captured at its mid-point
- **THEN** the frame is filled with the palette background colour

### Requirement: Transition motions are deterministic and reversible
A motion SHALL be a pure function of (kind, params, from pose, to pose, normalised time), computed when the move
starts. Under `setTime` two renders of the same deck at the same slide and time SHALL produce the same camera
pose. Navigating backwards from slide n to n−1 SHALL play slide n's motion in reverse (same curve, time 1→0).
For the whole move both the leaving and the arriving slide groups SHALL stay visible regardless of the neighbour
cull radius; other slides keep culling.

#### Scenario: Back mirrors forward
- **WHEN** the camera pose of slide 2→3 at u = 0.3 is compared with the pose of 3→2 at u = 0.7
- **THEN** the two poses are equal

#### Scenario: Wide path keeps both slides
- **WHEN** a `revolve` move swings the camera farther than the cull radius from both slides
- **THEN** both slide groups remain visible until the move lands

### Requirement: Slides cross-fade during a move
During every flying move the leaving slide's backdrop (local effects and background) SHALL fade out and the
arriving slide's backdrop SHALL fade in, by scaling material opacity (or an `opacity` uniform) without cloning
materials; a slide that is culled before (arriving) or after (leaving) the move SHALL fade as a whole group.
Opacity an effect writes itself SHALL compose with the fade, and every material SHALL get its own opacity and
transparency back when the move lands. Camera-pinned overlays that left the slide group SHALL NOT be faded.

#### Scenario: No flash at landing
- **WHEN** a move lands and the leaving slide's local effects are disposed
- **THEN** they were already fully faded out, so nothing disappears abruptly

#### Scenario: No pop-in of the arriving slide
- **WHEN** a move starts and the arriving slide's local effects are created
- **THEN** they start fully transparent and fade in during the move
