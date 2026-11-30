## MODIFIED Requirements

### Requirement: Numbered rings
The kit SHALL export `Issue` (red) and `Fix` (green) rings taking `n`, `tip`, and
optional `block`. The ring line SHALL be 2px wide, 2px outside the ringed part, follow
the ring's rounded corners, paint above the part's children and its neighbours, and
stay beneath the sticky top bar and the pointer, caption and spotlight. It SHALL NOT
change layout: every element box in a pane SHALL be the same as when the line is not
drawn, and, with layout at rest, every scroll container's scrollable size SHALL be too. Where a pane edge or an ancestor that clips its content would cut the
line, that side SHALL be drawn just inside the edge. The line SHALL move with its part
on scroll, transform and animation without trailing it, and SHALL NOT receive pointer
events. While a ring has keyboard focus its line SHALL be visibly emphasised, also with
Highlights off.
The number badge SHALL be a child of the ring at its top-left corner, moving with it
on scroll without script and rendering beneath the sticky top bar. The tip SHALL show on hover or focus above
all content and close on scroll. A tip over 40 characters SHALL show a `TIP > 40`
badge. A ring SHALL NOT wrap the items it encloses onto new lines, and in a phone
pane the badge SHALL sit above the ring rather than over the ringed content.
The top bar SHALL carry a `Highlights` switch (default on, persisted in
`localStorage` key `mk-rings`) that hides every ring's line, badge and tip in the
shell and in every isolated pane without a reload; rings keep their layout and DOM
ids so references still resolve.

#### Scenario: Scroll
- **WHEN** the page scrolls
- **THEN** every badge keeps its offset to its ring's top-left corner in every rendered frame, and passes under the sticky bar

#### Scenario: Hover tip
- **WHEN** the pointer enters a ring
- **THEN** its tip shows next to the ring, above any app header or dialog, and disappears when the pointer leaves or the page scrolls

#### Scenario: Badge inside a phone pane
- **WHEN** a ring touches the left or top edge of a phone pane
- **THEN** its badge is fully visible inside the iframe

#### Scenario: Badge does not cover ringed text in a phone pane
- **WHEN** a ring encloses a text pill in a phone pane
- **THEN** the badge's box does not overlap the ring's box

#### Scenario: Long tip
- **WHEN** a ring's tip has 41 characters
- **THEN** the ring shows a `TIP > 40` badge

#### Scenario: Highlights switched off
- **WHEN** the user unchecks `Highlights` in the top bar
- **THEN** no ring line, badge or tip is visible in the shell or in any phone iframe, no pane reloads, and the choice survives a page reload

#### Scenario: Ring never moves layout
- **WHEN** a pane renders a part wrapped in a `Fix`, and the same part unwrapped
- **THEN** every element box in the pane has the same position and size in both renders

#### Scenario: Full-width part at the pane edge
- **WHEN** a `block` ring wraps a part as wide as its 375px phone pane
- **THEN** all four sides of the ring line are visible inside the pane

#### Scenario: Part inside a scroll box
- **WHEN** a ring wraps a full-width card inside a scrolling list
- **THEN** the ring line's left and right sides are drawn inside the list's visible box

#### Scenario: Neighbours and positioned children
- **WHEN** the ringed part sits 4px from positioned sibling cards and contains a child with its own `z-index`
- **THEN** no sibling or child paints over any part of the ring line

#### Scenario: Ring follows its part
- **WHEN** a scripted step makes content above a ringed part grow, or the reviewer scrolls a list holding it
- **THEN** in every rendered frame the ring line encloses the part's current box

#### Scenario: Ring follows an animated slide
- **WHEN** a ringed part slides in with a CSS transform transition
- **THEN** in every rendered frame of the transition the ring line encloses the part's current box

#### Scenario: No scrollable overflow
- **WHEN** a ringed card is the last item in a scrolling list and touches the list's right edge
- **THEN** the list's scroll width and scroll height are the same as without the ring

#### Scenario: Part partly scrolled out
- **WHEN** a ringed card is scrolled half out of its list
- **THEN** the line is cut together with the card and its visible sides stay drawn

#### Scenario: Keyboard focus
- **WHEN** a ring receives focus from the keyboard
- **THEN** its line is drawn thicker in the accent colour and no browser default focus outline appears on the ringed part

### Requirement: Reference grammar
Every page, frame, side, ring and step SHALL be addressable as `#<id>`,
`#<id>/<frame>`, `#<id>/<frame>/<side>`, `#<id>/<frame>/<side>/<ring>`, and
`#<id>/<frame>/<side>/step-<k>`. Here `<frame>` is 1-based, or `locate` for the Locate
frame, or `locate-phone` for the phone Locate frame; `<side>` is `current|proposed`, a
Locate frame having only `proposed`; `<ring>` is the ring's `n`, and `<k>` is a 1-based
step. Each part SHALL carry DOM id `r-<ref>`. A ring `n` starting with `step-` SHALL be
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
- **THEN** they resolve to the Locate frame, the phone Locate pane, and step 2 of the Locate walk

#### Scenario: Locate has no Current side
- **WHEN** `#<id>/locate/current` is parsed
- **THEN** parsing fails with an error naming the `current` side

### Requirement: Mock page overview and empty state
Each mock page SHALL begin with an overview listing one card per frame (frame
number, title, `why`, and whether it has Current / Proposed / steps) that links to
`#<id>/<frame>`. A declared Locate frame and phone Locate frame SHALL each have a card
before the frame cards, labelled `Locate` and `Locate (phone)`, linking to
`#<id>/locate` and `#<id>/locate-phone`. Current / Proposed pane labels SHALL render as
neutral and green chips. When the project has no mocks at all, the site SHALL show
"No mocks yet" with the expected `mockups/<yyyy-mm-dd-slug>/mock.tsx` path.

#### Scenario: Overview card links to its frame
- **WHEN** a mock with two frames is opened
- **THEN** two overview cards render, and activating the second opens `#<id>/2`

#### Scenario: No mocks
- **WHEN** no mock directory exists under any mock root
- **THEN** the site shows "No mocks yet" and the path pattern instead of "Nothing open"

#### Scenario: Locate card first
- **WHEN** a mock with a Locate frame and two frames is opened
- **THEN** the overview shows the `Locate` card first, then cards 1 and 2, and activating `Locate` opens `#<id>/locate`

## ADDED Requirements

### Requirement: Locate frame
A mock SHALL declare a Locate frame: a full app page built from real app components,
and a script from the app's landing view to the reviewed part, ending with a `spot`
step. The site SHALL render it first on the mock page as one pane labelled `Locate`
(`#<id>/locate`). The page lays out at its declared size (default 1100 x 640); a
narrower review column scales the whole pane down instead of clipping or re-flowing
it. It is not one of the
mock's frames: frame numbers, references and the sidebar frame count stay unchanged.
The Locate pane SHALL run with the scripted-interaction behaviour. A mock with a phone
frame SHALL also declare a phone Locate frame, shown second in a real 375px pane
(`#<id>/locate-phone`).

#### Scenario: Locate first
- **WHEN** a mock declares a Locate frame and three frames
- **THEN** the page shows `Locate` first, then frames 1, 2 and 3 with their existing references

#### Scenario: Walk to the part
- **WHEN** the Locate pane plays
- **THEN** the pointer moves from the landing view along each step with its caption, and the loop ends with the page dimmed except the reviewed part and the label `You are here: <say>`

#### Scenario: Phone Locate
- **WHEN** a mock has a `phone: true` frame and declares a phone Locate frame
- **THEN** a second Locate pane runs the phone walk in a 375px pane, referenced as `#<id>/locate-phone`

#### Scenario: Reduced motion
- **WHEN** the reviewer's system asks for reduced motion
- **THEN** the Locate frame shows each step as a paused live pane at the Locate page size, the last one showing the spotlight

#### Scenario: Narrow review window
- **WHEN** the review column is 900px wide and the Locate page is 1100px
- **THEN** the Locate pane shows the full page scaled down, laid out at 1100px

#### Scenario: Frame count unchanged
- **WHEN** a mock with a Locate frame and two frames is listed in the sidebar
- **THEN** its entry shows 2 frames

### Requirement: Missing Locate is reported
A mock without a Locate frame SHALL get a `NO LOCATE` problem, shown in the site's
problem list, on its sidebar entry and on its page title row. Likewise `NO PHONE
LOCATE` (a phone frame and no phone Locate frame), `LOCATE WITHOUT SPOT` (the Locate
script's last step is not `spot`) and `SPOT WITH UNLESS` (a `spot` step with `unless`
in the Locate script). The mock SHALL still render all its frames.

#### Scenario: Old mock without Locate
- **WHEN** a mock written before this change is opened
- **THEN** its page and sidebar entry show `NO LOCATE` and every frame still renders

#### Scenario: Phone frame without phone Locate
- **WHEN** a mock has a Locate frame and a `phone: true` frame but no phone Locate frame
- **THEN** the page shows `NO PHONE LOCATE`

#### Scenario: Locate without spot
- **WHEN** a Locate script's last step is not a `spot` step
- **THEN** the page shows `LOCATE WITHOUT SPOT`

#### Scenario: Spot with unless in the Locate walk
- **WHEN** the Locate script's last step is `spot` with an `unless`
- **THEN** the page shows `SPOT WITH UNLESS`
