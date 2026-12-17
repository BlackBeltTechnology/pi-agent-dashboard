# mockup-site-scripted-interaction Specification

## Purpose
Let a mock show behaviour, not only appearance: real clicks, typing and state changes
on real components, visible to the reviewer as an animated, repeatable walkthrough
that also proves the interaction works.

## Requirements

### Requirement: Frames may declare a script of user interactions
A frame MAY declare `script`, an ordered list of captioned steps, and the side it
drives: proposed (the default), current, or both. Each step targets an element by a
selector (test id first). The runner SHALL perform the step's click, type, clear,
hover, key press or wait on the real rendered DOM of each driven pane. A frame that
declares both `script` and `steps` SHALL be reported as a problem, and the script wins.

#### Scenario: Click and type on a real component
- **WHEN** a frame scripts "click Edit" then "type `0 17 * * *` into the cron field"
- **THEN** the real editor opens and its cron field contains `0 17 * * *` by the component's own input handling

#### Scenario: Script and steps both declared
- **WHEN** a frame declares `script` and `steps`
- **THEN** the page reports the frame as a problem and runs the script

### Requirement: Scripted panes run isolated
Each pane driven by a script SHALL run in its own isolated document on the site's
origin, with its own clock, fixture instance and DOM. Two scripted frames on one page,
or both sides of one frame, SHALL NOT affect each other.

#### Scenario: Two scripted frames on one page
- **WHEN** a page has two scripted frames running at the same time
- **THEN** each completes its own steps, and neither's clicks, typing or fixture writes appear in the other

### Requirement: Step targets resolve with a bounded wait
A step SHALL wait up to a bounded timeout for its target, including content the app
portals out of the pane's root element. The timeout SHALL default to 4000 ms and MAY
be set per step. A target that never appears SHALL fail the
step and name the selector and the step number.

#### Scenario: Missing target
- **WHEN** a step targets a selector that never appears
- **THEN** the run stops at that step and the page shows the step number, caption and selector as the failure

#### Scenario: Late target within the timeout
- **WHEN** a step's target appears 3000 ms after the step starts, with the default timeout
- **THEN** the step succeeds

### Requirement: Steps assert state instead of assuming it
A step MAY declare `unless` (a selector or check): when it holds, the step is skipped.
A step MAY also declare `expect`, which SHALL hold within the step timeout after the
action, or the step fails.

#### Scenario: Toggle already in the wanted state
- **WHEN** a step "switch to raw mode" declares `unless` on the raw input, and the editor opens already in raw mode
- **THEN** the step is skipped and the toggle is not clicked

#### Scenario: Expectation fails
- **WHEN** a step's `expect` does not hold within its timeout
- **THEN** the run fails at that step and names the expectation

### Requirement: Visible cursor and captions
While a script runs, the pane SHALL show a pointer that moves to each target before
its action, a pressed state during clicks, and the current step's caption with its
position (`n/total`). The pointer and caption SHALL stay inside the pane, SHALL NOT
receive pointer events, and SHALL use the project's theme tokens. While the pane is
held, the caption SHALL name the step the pane rests after (`k/total` with that step's
text), or read `0/total start` when no step has run in the current run. Steps skipped
by `unless` SHALL count toward `k`.

#### Scenario: Pointer travels to the target
- **WHEN** a click step runs
- **THEN** the pointer is positioned over the target's center before the click is dispatched

#### Scenario: Paused caption at the start
- **GIVEN** a scripted pane paused before its first step
- **WHEN** the reviewer reads the caption
- **THEN** it reads `0/total start`

### Requirement: Script health and video export
Each scripted pane SHALL report completed and failed run counts in its health record;
the site's bar SHALL show failures only. A check command SHALL run a frame reference
headlessly for N loops (default 3) and exit non-zero on any failed loop. Given a mock id
instead of a frame reference, the check command SHALL report the mock's Locate problems,
run its Locate walks and every scripted frame of the mock for N loops each, then render
its thumbnails (`mockup-site-player`) unless told not to, and exit non-zero on any Locate
problem or failed loop; a failed thumbnail SHALL be a printed warning, and fail the
check only when strict thumbnails are asked for. A `step-<k>` pane document SHALL run
silently to step k and stop, for headless use. An export command SHALL record one loop of a
frame reference to a video file under the project's build cache directory by default,
never a committed mock directory; an output path can be given and the path is printed.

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
- **THEN** it reports loop counts per pane, renders the thumbnails, and exits zero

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
- **WHEN** the check command runs with the id of a mock that has a `phone: true` frame and no phone Locate walk
- **THEN** it prints `NO PHONE LOCATE` with the mock id and exits non-zero

#### Scenario: Failed thumbnail warns
- **WHEN** every loop passes but one pane's thumbnail times out
- **THEN** the check command prints that pane with the failure and exits zero, and exits non-zero when strict thumbnails are asked for

#### Scenario: Headless step pane
- **WHEN** `?pane=<id>/1/proposed/step-3` is opened
- **THEN** the pane shows the state after step 3 without animation and reports one completed run

#### Scenario: The site bar shows failures only
- **WHEN** a started pane plays without failure
- **THEN** its bar shows no run counts

### Requirement: Spot step
A script step MAY use the `spot` act. It SHALL move the pointer to the target, dim
the pane outside the target, ring the target and label it `You are here: <say>`, and
keep that spotlight until the pane remounts (Replay, a step-bar seek, or the next
headless loop). The spotlight SHALL ignore pointer events, follow the target's box,
stay under the pointer and caption, and stay visible with Highlights off. A `spot`
step's target SHALL resolve like any other step's.

#### Scenario: Spot holds to the end of the loop
- **WHEN** a script's last step is `spot` on the question node with caption "question node"
- **THEN** the pane stays dimmed except the node, labelled `You are here: question node`, while it rests on that step, until Replay or a seek

#### Scenario: Spot target missing
- **WHEN** a `spot` step's target is not in the pane within its timeout
- **THEN** the pane stops with `Step n/N "say" failed:` and the selector, and the run counts as failed

#### Scenario: Highlights off
- **WHEN** the reviewer turns Highlights off while a spotlight is shown
- **THEN** the spotlight stays visible

#### Scenario: Step back past a spot
- **WHEN** a pane resting on its final `spot` step and the reviewer activates the previous step's segment
- **THEN** the pane remounts without the spotlight and shows the previous step's state

### Requirement: Deterministic time and play-once runs
A frame MAY declare `clockAt` (ISO-8601; default: page load time). A scripted pane's
clock SHALL start at `clockAt` on every run and advance in real time, except that it SHALL
stand still while the pane is held out of view or in a hidden tab (`mockup-site-player`). Every run and
replay SHALL remount the content with a fresh fixture instance. In the site a started
script SHALL play once (`mockup-site-player`); a headless run with a loop count SHALL
loop that many times. `loop: false` stays accepted. A replay SHALL count health only when a replayed step fails.

#### Scenario: Fixed relative time
- **WHEN** a fixture run started 18 minutes before the frame's `clockAt`
- **THEN** the component shows "18m ago" at the start of every run

#### Scenario: Replay resets state
- **WHEN** a run's script created a run through a stateful fixture and the reviewer activates Replay
- **THEN** the replay starts from the original fixture data

#### Scenario: Headless loops
- **WHEN** a frame is checked headlessly with 10 loops
- **THEN** the script runs 10 times, each from fresh fixture data

#### Scenario: Long error does not move the site
- **GIVEN** a scripted pane whose run fails with a long error message
- **WHEN** the error is shown in the bar
- **THEN** the bar stays one line high and the frames below do not move

#### Scenario: Step message from a foreign window
- **WHEN** a step or seek message reaches a pane from a window other than its `parent`, or fails the site's origin check
- **THEN** the pane ignores it

#### Scenario: Held pane keeps relative time
- **GIVEN** a pane started 18 minutes before `clockAt` showing "18m ago"
- **WHEN** it is held for 5 minutes and resumes
- **THEN** it still shows "18m ago"

### Requirement: Started scripted panes are measured fixed stages
A started scripted pane with a current thumbnail (`mockup-site-player`) SHALL use the
thumbnail height as its stage and SHALL NOT run a measuring run. Without one, it SHALL
first run its script once behind its loading cover, without counting health, take the
tallest height measured after mount and each step as its stage, then remount with fresh
fixture data and play visibly. Steps SHALL NOT change the stage except to grow when live
content is taller; it SHALL never shrink while the page is open.

#### Scenario: Site does not move while the script plays
- **GIVEN** a scripted pane whose content grows at one step and collapses at a later step
- **WHEN** the pane is started and plays
- **THEN** the pane's height equals the tallest step's content height from its first visible step on, and the frames below it do not move

#### Scenario: Loading cover while measuring
- **GIVEN** a scripted pane just started
- **WHEN** the pane is measuring
- **THEN** it shows its thumbnail, else a loading line, at the thumbnail height, else the last height seen for that pane in this browser session, else 240px, and no step is visible

#### Scenario: Edited mock re-measures
- **GIVEN** a scripted pane whose tallest step was made shorter in the mock
- **WHEN** the page is reloaded and the pane started
- **THEN** the pane's height is the new tallest content height

#### Scenario: Failing step during measurement
- **GIVEN** a script whose second step fails
- **WHEN** the pane measures
- **THEN** the pane appears at the tallest height measured before the failure, and the visible run shows the failure

#### Scenario: Live content taller than measured
- **GIVEN** a scripted pane whose live run renders taller than any measured step
- **WHEN** that step renders
- **THEN** the pane grows to fit and never shrinks afterwards

#### Scenario: Typed step is measured
- **GIVEN** a script whose step types into a field that opens a taller suggestion list
- **WHEN** the pane is started, measures and then plays
- **THEN** the stage includes the open list and the pane does not grow while it plays

#### Scenario: Measurement is bounded
- **GIVEN** a script whose steps together wait longer than the measuring budget
- **WHEN** the pane measures
- **THEN** the pane appears when the budget runs out, at the tallest height measured so far

#### Scenario: Thumbnail is the stage
- **GIVEN** a scripted pane with a current thumbnail 940px high
- **WHEN** the reviewer clicks Play
- **THEN** no measuring run happens and step 1 starts at once in a 940px pane

#### Scenario: Deep link to a ring in a scripted pane
- **WHEN** the site opens at a reference to a ring inside a scripted pane that has not been started
- **THEN** the top page scrolls to that pane and highlights the pane, without starting it
