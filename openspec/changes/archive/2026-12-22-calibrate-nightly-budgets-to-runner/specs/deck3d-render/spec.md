## MODIFIED Requirements

### Requirement: Build budget
`build` of the fixture deck (`fixtures/strategy-lab.md`: 7 slides, 2 mermaid blocks, no props) SHALL complete in ≤ 20 s measured from after chromium launch, and its `deck.html` SHALL be ≤ 2.5 MB. `build` of the second fixture deck (`fixtures/business-2031/deck.md`: 23 slides, 4 mermaid blocks, deck-local effects and ambient props) SHALL complete in ≤ 60 s measured from after chromium launch, and its `deck.html` SHALL be ≤ 6 MB. The wall-time bounds are GPU-host bounds: they SHALL be asserted by an opt-in measurement test gated on `DECK3D_GPU_MEASURE=1`, run on a host with hardware-accelerated WebGL, and SHALL NOT run in the nightly budget lane, whose runner renders WebGL in software.

#### Scenario: Fixture within budget
- **WHEN** `deck3d build fixtures/strategy-lab.md` runs with `DECK3D_GPU_MEASURE=1` on a GPU host with chromium present
- **THEN** the post-launch wall time is ≤ 20 s and the output file size is ≤ 2,621,440 bytes

#### Scenario: Second fixture within budget
- **WHEN** `deck3d build fixtures/business-2031/deck.md` runs with `DECK3D_GPU_MEASURE=1` on a GPU host with chromium present
- **THEN** the post-launch wall time is ≤ 60 s and the output file size is ≤ 6,291,456 bytes

#### Scenario: GPU budget stays out of the nightly budget lane
- **WHEN** the nightly budget lane runs on a runner without a GPU
- **THEN** the build-budget measurement test is not part of that lane and the wall-time bound is not asserted there (the size bounds stay asserted by the blocking suite)
