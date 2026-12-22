## MODIFIED Requirements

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
