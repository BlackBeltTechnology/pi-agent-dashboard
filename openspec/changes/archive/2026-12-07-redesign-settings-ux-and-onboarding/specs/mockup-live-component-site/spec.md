## MODIFIED Requirements

### Requirement: Animated frame steps
A `steps` frame with `play: true` SHALL render its steps in one pane, stopped on the
first step behind a Play overlay, with a Play / Pause / Replay control and one control
per step. Once played it SHALL advance automatically, once, and rest on the last step.
Leaving it (`mockup-site-player`) SHALL stop it and show the overlay again. A phone
steps player SHALL load only the shown step's pane. When the user prefers reduced
motion the steps SHALL render side by side instead.

#### Scenario: Animated steps
- **WHEN** a frame has `steps` and `play: true` and the reviewer clicks Play
- **THEN** one pane shows one step at a time, advances without input, stops on the last step, and the control reads Replay

#### Scenario: Stopped until Play
- **WHEN** a page with a `play: true` steps frame opens
- **THEN** the first step shows behind a Play overlay and nothing advances

#### Scenario: Reduced motion
- **WHEN** a frame has `play: true` and the browser prefers reduced motion
- **THEN** the steps render side by side

### Requirement: Mock page overview and empty state
Each mock page SHALL begin with an overview listing one card per frame (frame
number, title, `why`, and whether it has Current / Proposed / steps) that links to
`#<id>/<frame>`. A declared Locate frame SHALL have one card before the frame cards,
labelled `Locate`, linking to `#<id>/locate`, and marked when a phone walk exists.
Current / Proposed pane labels SHALL render as neutral and green chips. When the
project has no mocks at all, the site SHALL show "No mocks yet" with the expected
`mockups/<yyyy-mm-dd-slug>/mock.tsx` path.

#### Scenario: Overview card links to its frame
- **WHEN** a mock with two frames is opened
- **THEN** two overview cards render, and activating the second opens `#<id>/2`

#### Scenario: No mocks
- **WHEN** no mock directory exists under any mock root
- **THEN** the site shows "No mocks yet" and the path pattern instead of "Nothing open"

#### Scenario: Locate card first
- **WHEN** a mock with a Locate frame, a phone walk and two frames is opened
- **THEN** the overview shows one `Locate` card first, marked as having a phone walk, then cards 1 and 2, and activating `Locate` opens `#<id>/locate`

### Requirement: Locate frame
A mock SHALL declare a Locate frame: a full app page built from real app components,
and a script from the app's landing view to the reviewed part, ending with a `spot`
step. The site SHALL render it first on the mock page as one frame labelled `Locate`
(`#<id>/locate`) holding one pane. The page lays out at its declared size (default
1100 x 640); a narrower review column scales the whole pane down instead of clipping or
re-flowing it. It is not one of the mock's frames: frame numbers, references and the
sidebar frame count stay unchanged. The Locate pane SHALL run with the
scripted-interaction and player behaviour. A mock with a phone frame SHALL also
declare a phone Locate walk; the Locate frame SHALL then offer a Desktop / Phone switch
showing one walk at a time, the phone walk in a real 375px pane. `#<id>/locate-phone`
SHALL open the Locate frame on Phone.

#### Scenario: Locate first
- **WHEN** a mock declares a Locate frame and three frames
- **THEN** the page shows `Locate` first, then frames 1, 2 and 3 with their existing references

#### Scenario: Walk to the part
- **WHEN** the reviewer plays the Locate pane
- **THEN** the pointer moves from the landing view along each step with its caption, and it ends with the page dimmed except the reviewed part and the label `You are here: <say>`

#### Scenario: Phone Locate
- **WHEN** a mock has a `phone: true` frame and declares a phone Locate walk
- **THEN** the single Locate frame shows a Desktop / Phone switch, and Phone shows the phone walk in a 375px pane

#### Scenario: Phone deep link
- **WHEN** `#<id>/locate-phone` is opened
- **THEN** the Locate frame is shown with Phone selected

#### Scenario: Reduced motion
- **WHEN** the reviewer's system asks for reduced motion
- **THEN** the Locate frame shows one pane behind its Play overlay and nothing moves until the reviewer plays it

#### Scenario: Narrow review window
- **WHEN** the review column is 900px wide and the Locate page is 1100px
- **THEN** the Locate pane shows the full page scaled down, laid out at 1100px

#### Scenario: Frame count unchanged
- **WHEN** a mock with a Locate frame and two frames is listed in the sidebar
- **THEN** its entry shows 2 frames

### Requirement: Reference grammar
Every page, frame, side, ring and step SHALL be addressable as `#<id>`,
`#<id>/<frame>`, `#<id>/<frame>/<side>`, `#<id>/<frame>/<side>/<ring>`, and
`#<id>/<frame>/<side>/step-<k>`. Here `<frame>` is 1-based, or `locate` for the Locate
frame, or `locate-phone` for the Locate frame's Phone view; `<side>` is
`current|proposed`, a Locate frame having only `proposed`; `<ring>` is the ring's `n`,
and `<k>` is a 1-based step. Each part SHALL carry DOM id `r-<ref>`: a scripted pane's
step id SHALL be on its step-bar segment, and the Phone Locate pane SHALL carry the
`locate-phone` ids while Phone is selected. A ring `n` starting with `step-` SHALL be
reported like an invalid `n`, so ring and step references never collide.

#### Scenario: Every part has an id
- **WHEN** a mock with one desktop frame and two rings per side renders
- **THEN** the DOM holds `r-<id>/1`, `r-<id>/1/current`, `r-<id>/1/proposed`, and `r-<id>/1/<side>/<n>` for each ring

#### Scenario: Step reference parses as a step
- **WHEN** `#<id>/1/proposed/step-3` is parsed
- **THEN** it resolves to step 3 of the proposed side of frame 1, not to a ring

#### Scenario: Ring named like a step
- **WHEN** a mock declares a ring with `n="step-1"`
- **THEN** the ring shows the invalid-`n` badge

#### Scenario: Locate references
- **WHEN** `#<id>/locate`, `#<id>/locate-phone/proposed` and `#<id>/locate/proposed/step-2` are parsed
- **THEN** they resolve to the Locate frame, the Locate frame's Phone pane, and step 2 of the Locate walk

#### Scenario: Locate has no Current side
- **WHEN** `#<id>/locate/current` is parsed
- **THEN** parsing fails with an error naming the `current` side

#### Scenario: Step of a scripted pane has an id
- **WHEN** a scripted frame with 4 steps renders
- **THEN** its bar segments carry `r-<id>/<frame>/<side>/step-1` to `step-4`

### Requirement: Reference links and deep-link navigation
Page title, frame number and title, side label, and ring badge SHALL be links to
their reference. Activating one SHALL copy the full URL and navigate the
top-level page, also from inside a phone iframe. Opening a reference SHALL scroll
to the deepest existing part (ring, else step segment, else side, else frame) and
briefly highlight it; a page reference SHALL scroll to the top. Opening a step
reference SHALL NOT start the pane. A `locate-phone` reference SHALL first select the
Locate frame's Phone view.

#### Scenario: Deep link to a ring
- **WHEN** the site opens at `#2026-11-03-session-pills/1/proposed/2`
- **THEN** ring 2 of frame 1's Proposed pane is scrolled into view and highlighted

#### Scenario: Ring inside a phone iframe
- **WHEN** the user clicks a ring badge inside a phone frame
- **THEN** the top page hash becomes that ring's reference, the top page scrolls to that ring, and the ring is highlighted

#### Scenario: Deep link to a ring inside a phone frame
- **WHEN** the site opens at a reference to a ring inside a phone frame
- **THEN** the top page scrolls so that ring is in view and the ring is highlighted

#### Scenario: Copy link
- **WHEN** the user clicks a frame's `#ref`
- **THEN** the clipboard holds the full site URL ending in that reference

#### Scenario: Deep link to a step of a scripted pane
- **WHEN** the site opens at `#<id>/2/proposed/step-3`
- **THEN** step 3's bar segment is scrolled into view and highlighted, and the pane is not started

#### Scenario: Deep link to the phone Locate step
- **WHEN** the site opens at `#<id>/locate-phone/proposed/step-2` while Desktop would be the default
- **THEN** the Locate frame shows Phone, and step 2's segment of the phone walk is scrolled into view and highlighted
