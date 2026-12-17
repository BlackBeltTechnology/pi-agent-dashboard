# Spec Delta

## MODIFIED Requirements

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
