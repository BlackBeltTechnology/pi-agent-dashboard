## ADDED Requirements

### Requirement: Approved look
The test suite SHALL compare rendered frames of fixed fixture slides with approved reference frames, using a software WebGL renderer, a fixed deck time and a runtime built from the current sources. The slides SHALL cover the dark and light theme, bloom, `sao` and the water floor. It SHALL fail when a frame is outside the look limits or its reference is missing. Without Chromium the comparison is skipped.

#### Scenario: Unchanged sources pass
- **WHEN** the comparison runs twice on unchanged sources
- **THEN** every frame is within the limits both times

#### Scenario: Lighting drift is caught
- **GIVEN** a runtime whose environment light is 10 % stronger than the approved one
- **WHEN** the comparison runs
- **THEN** it fails and names each differing frame with its similarity, colour difference and brightness difference

#### Scenario: Missing reference fails
- **GIVEN** one reference frame is absent
- **WHEN** the comparison runs
- **THEN** it fails, naming the slide and the accept command

#### Scenario: Host fonts do not matter
- **GIVEN** two hosts whose default sans-serif fonts differ
- **WHEN** the comparison runs on both
- **THEN** card text is drawn with the package's own font on both, and every frame is within the limits

### Requirement: Look comparison runs in CI
The pull request workflow SHALL run the look comparison for every change under `packages/deck3d`, and the nightly workflow SHALL run it with the unit tests. In both, a skipped comparison SHALL fail the job.

#### Scenario: Every deck3d pull request runs the comparison
- **GIVEN** a pull request that changes only `packages/deck3d/src/runtime/scene.ts`
- **WHEN** the affected-test selection runs
- **THEN** the comparison is among the selected tests

#### Scenario: A skipped comparison fails in CI
- **GIVEN** a unit test shard of the pull request workflow that was assigned the comparison
- **WHEN** Chromium cannot be found and the comparison is skipped
- **THEN** the shard fails and names the test file

### Requirement: Look limits
A frame SHALL count as within the look limits when its structural similarity to the reference is at least 0.985, its mean colour difference is at most 0.8 and its mean brightness difference is at most 0.8, both on a scale of 255.

#### Scenario: Same sources on another platform
- **GIVEN** reference frames made on macOS
- **WHEN** the comparison runs on x86 Linux with the same sources
- **THEN** every frame is within the limits

#### Scenario: Bloom removed
- **GIVEN** a runtime whose baseline bloom strength is 0
- **WHEN** the comparison runs
- **THEN** at least one frame is outside the limits

### Requirement: Look approval is recorded
Only an explicit accept command that names an approver SHALL write reference frames. It SHALL record the approver, the date and the `three` version. The test suite SHALL fail when the recorded `three` version is not the installed one, also on a host without Chromium.

#### Scenario: Version bump needs a new approval
- **GIVEN** an approval recorded for another `three` version than the installed one
- **WHEN** the test suite runs on a host without Chromium
- **THEN** it fails, naming both versions and the accept command

#### Scenario: Comparing never changes the references
- **GIVEN** a frame outside the limits
- **WHEN** the test suite or the frame script runs without the accept option
- **THEN** the reference frames and the approval record are unchanged

#### Scenario: Accept without an approver
- **WHEN** the accept command runs without naming an approver
- **THEN** it exits non-zero and writes nothing

### Requirement: One runtime build
The runtime inlined into `deck.html` SHALL be minified. The package build and the on-demand build SHALL produce byte-identical runtimes from the same sources, so that the same package version always writes the same deck.

#### Scenario: Both build paths agree
- **WHEN** the runtime is built by the package build script and by the on-demand path from the same sources
- **THEN** the two results are byte-identical

#### Scenario: A deck runs without warnings
- **WHEN** the strategy-lab fixture deck is opened in Chromium and every slide is visited
- **THEN** the browser console shows no error and no warning from `three`
