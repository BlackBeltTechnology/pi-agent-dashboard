## MODIFIED Requirements

### Requirement: Script health and video export
Each scripted pane SHALL report completed and failed loop counts. A check command SHALL
run a frame reference headlessly for N loops (default 3) and exit non-zero on any failed loop.
Given a mock id instead of a frame reference, the check command SHALL report the mock's
Locate problems, run its Locate frame (and phone Locate frame when required) and every
scripted frame of the mock for N loops each, and exit non-zero on any Locate problem or
failed loop. An export command SHALL record
one loop of a frame reference to a video file. The default
location is the project's build cache directory, never a committed mock directory, and
an output path can be given. The command SHALL print the video's path.

#### Scenario: Flake check
- **WHEN** the check command runs a frame for 10 loops
- **THEN** it reports completed and failed loop counts and exits non-zero if any loop failed

#### Scenario: Default loop count
- **WHEN** the check command runs without a loop count
- **THEN** it runs 3 loops

#### Scenario: Video export
- **WHEN** the export command runs for a frame reference with no output path
- **THEN** a video of one full loop is written under the project's build cache directory and its path is printed

#### Scenario: Check a mock's Locate
- **WHEN** the check command runs with a mock id whose Locate walk reaches its `spot` step and whose scripted frames pass on every loop
- **THEN** it reports loop counts per pane and exits zero

#### Scenario: Broken frame script fails the mock check
- **WHEN** the mock's Locate passes but one scripted frame fails a loop
- **THEN** the check command exits non-zero

#### Scenario: Missing Locate fails the check
- **WHEN** the check command runs with the id of a mock that declares no Locate frame
- **THEN** it prints `NO LOCATE` with the mock id and exits non-zero

#### Scenario: Unknown mock id
- **WHEN** the check command runs with an id no listed mock has
- **THEN** it prints `unknown mock <id>` and exits non-zero without running another mock

#### Scenario: Missing phone Locate fails the check
- **WHEN** the check command runs with the id of a mock that has a `phone: true` frame and no phone Locate frame
- **THEN** it prints `NO PHONE LOCATE` with the mock id and exits non-zero

## ADDED Requirements

### Requirement: Spot step
A script step MAY use the `spot` act. It SHALL move the pointer to the target, dim
the pane outside the target, ring the target and label it `You are here: <say>`, and
keep that spotlight until the loop ends or the pane remounts. The spotlight SHALL
ignore pointer events, follow the target's box, stay under the pointer and caption,
and stay visible with Highlights off. A `spot` step's target SHALL resolve like any
other step's.

#### Scenario: Spot holds to the end of the loop
- **WHEN** a script's last step is `spot` on the question node with caption "question node"
- **THEN** the pane stays dimmed except the node, labelled `You are here: question node`, until the next loop starts

#### Scenario: Spot target missing
- **WHEN** a `spot` step's target is not in the pane within its timeout
- **THEN** the pane stops with `Step n/N "say" failed:` and the selector, and the loop counts as failed

#### Scenario: Highlights off
- **WHEN** the reviewer turns Highlights off while a spotlight is shown
- **THEN** the spotlight stays visible

#### Scenario: Step back past a spot
- **WHEN** a paused pane at its final `spot` step steps back once
- **THEN** the pane remounts without the spotlight and shows the previous step's state
