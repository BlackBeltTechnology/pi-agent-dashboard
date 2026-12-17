# mockup-site-player Specification

## Purpose
TBD - created by archiving change redesign-settings-ux-and-onboarding. Update Purpose after archive.

## Requirements

### Requirement: Scripted panes load only on Play
A scripted pane (a frame side driven by its script, or the Locate pane) SHALL NOT load
its document until the reviewer starts it with the pane's Play overlay, the bar's
Play control, or a step segment. Before that the pane SHALL show a Play overlay at the
pane's size. Switching the Locate frame between Desktop and Phone SHALL unload the shown
pane and show the other walk's overlay.

#### Scenario: Page opens without loading animations
- **GIVEN** a mock page with a Locate frame and three scripted frames
- **WHEN** the page opens and the reviewer scrolls through it without clicking Play
- **THEN** no scripted pane document is loaded and every scripted pane shows a Play overlay

#### Scenario: Play starts one pane
- **WHEN** the reviewer clicks one pane's Play overlay
- **THEN** only that pane loads and its script starts

#### Scenario: Locate switch re-gates
- **GIVEN** the Desktop Locate walk playing
- **WHEN** the reviewer selects Phone
- **THEN** the desktop pane unloads, the phone walk shows its Play overlay, and its bar reads `0/N`

### Requirement: A started script plays once, visibly
In the site, a started script SHALL run each step once, visibly from step 1, and rest
on its last step; a measuring run (`mockup-site-scripted-interaction`) never counts as
the play. The Play control SHALL then read Replay; Replay SHALL start again from fresh
fixture data and clock. Headless checks with a loop count keep looping.

#### Scenario: Rest at the end
- **GIVEN** a 5-step script started with Play
- **WHEN** step 5 has run
- **THEN** the pane stays on the state after step 5, the label reads `5/5 <caption>`, and the control reads Replay

#### Scenario: Measuring does not use up the play
- **GIVEN** a scripted pane without a current thumbnail
- **WHEN** the reviewer clicks Play
- **THEN** after the hidden measuring run the reviewer sees steps 1 to N play

#### Scenario: Replay
- **WHEN** the reviewer activates Replay
- **THEN** the pane restarts from the original fixture data and plays through once

### Requirement: Step bar plays any one step
Under each scripted pane the site SHALL show a one-line bar: a Play / Pause / Replay
control, one segment per script step (caption on hover and in its accessible name;
done steps marked), a `k/N <caption>` label, and failure text. Activating segment `j`
SHALL bring the pane to the state after step `j-1` without animation, from fresh
fixture data, then run step `j` and hold. Bar state, label and error text SHALL NOT
change the height of the pane or the bar.

#### Scenario: Click a later step
- **GIVEN** a started 7-step script resting after step 2
- **WHEN** the reviewer activates segment 5
- **THEN** the pane silently reaches the state after step 4, runs step 5, holds, and the label reads `5/7 <caption>`

#### Scenario: Click a step before Play
- **GIVEN** a scripted pane that has not been started
- **WHEN** the reviewer activates segment 3
- **THEN** the pane loads, runs step 3 after silently replaying steps 1 and 2, and holds with the label `3/7 <caption>`

#### Scenario: Segment clicked while a step runs
- **GIVEN** a playing pane in the middle of step 2
- **WHEN** the reviewer activates segment 6
- **THEN** after step 2 ends the pane rewinds, runs step 6 and holds

#### Scenario: Pause and continue
- **GIVEN** a playing script
- **WHEN** the reviewer activates Pause, then Play
- **THEN** the pane stops after the current step and later continues to the end

#### Scenario: After a failed step
- **GIVEN** a pane whose step 3 failed and shows the failure in the bar
- **WHEN** the reviewer activates Replay or a segment
- **THEN** the pane reloads with fresh fixture data and plays or seeks as asked

#### Scenario: Bar keeps its height
- **WHEN** the label changes from `0/12` to `12/12 <a 200-character caption>` and an error appears
- **THEN** the bar stays one line high and the frames below do not move

### Requirement: Leaving a pane holds it in place
A started pane SHALL hold while fully out of view or while the tab is hidden: it keeps its document and current step, starts no further script step and its pane time stands still. It SHALL resume from that step when in view and the tab is visible. Reviewer input SHALL NOT matter, and the site SHALL NOT scroll the page to bring a pane back. Opening another mock SHALL unload it. At most 3 scripted pane documents held out of view SHALL stay loaded per page: when another becomes held out of view, the one held longest SHALL unload and show its Play overlay. A held pane counts in any state (playing, paused, finished). Holds caused only by a hidden tab, panes in view, and every pane while another pane is fullscreen SHALL never count toward or be unloaded by this limit. A hot update that changes a started pane's script SHALL unload that pane.

#### Scenario: Scroll away
- **WHEN** the reviewer scrolls a playing pane out of view with the mouse wheel
- **THEN** the pane holds on its current step, and when scrolled back it resumes from that step without reloading

#### Scenario: Wheel over another pane
- **GIVEN** a playing pane and the pointer over a different pane
- **WHEN** the reviewer's wheel scrolls the page until the playing pane is out of view
- **THEN** the playing pane holds and its document stays loaded

#### Scenario: Scrollbar drag
- **WHEN** the reviewer drags the page scrollbar until a playing pane is out of view
- **THEN** the pane holds

#### Scenario: Reference link
- **WHEN** the reviewer activates an overview card that scrolls a playing pane out of view
- **THEN** the pane holds and resumes when scrolled back

#### Scenario: Panes above grow
- **GIVEN** a playing pane and, above it, panes still loading
- **WHEN** they grow and push the playing pane out of view without reviewer input
- **THEN** the page scroll position is not changed by the site, the pane holds while out of view, and it resumes when in view again

#### Scenario: Clicks never stop a pane
- **GIVEN** a playing pane in view
- **WHEN** the reviewer clicks Pause and Play on another pane, a theme button, or a step segment of another pane
- **THEN** the first pane keeps playing

#### Scenario: Pane time stands still while held
- **GIVEN** a pane whose content shows the pane clock's time, playing
- **WHEN** it is held for 60 s and then resumes
- **THEN** the shown time continues from the value it had when it was held

#### Scenario: Held while measuring
- **GIVEN** a scripted pane without a current thumbnail, started and still measuring its stage
- **WHEN** it goes out of view
- **THEN** it starts no further measuring step until it is in view again

#### Scenario: Open another mock
- **WHEN** the reviewer opens another mock from the sidebar while a pane plays
- **THEN** the pane unloads

#### Scenario: Tab hidden
- **WHEN** the browser tab with a playing pane is hidden and later shown again
- **THEN** the pane holds while hidden and resumes from the same step when shown

#### Scenario: Fourth held pane
- **GIVEN** three started panes held out of view and a fourth started pane playing in view
- **WHEN** the reviewer scrolls so the fourth pane is out of view
- **THEN** the pane held longest unloads and, when scrolled back, shows its Play overlay with a line saying it was unloaded while off screen and starts from step 1, and the other three keep their state

#### Scenario: Panes in view are never evicted
- **GIVEN** five started panes all in view (fullscreen off, wide screen)
- **WHEN** they play
- **THEN** none of them unloads

#### Scenario: Fullscreen does not evict
- **GIVEN** five started panes
- **WHEN** the reviewer shows one of them fullscreen and leaves it after 30 s
- **THEN** all five keep their state

#### Scenario: Hidden tab with many started panes
- **GIVEN** five started panes all in view
- **WHEN** the tab is hidden and shown again
- **THEN** all five resume from their own steps and none shows a Play overlay

#### Scenario: Script changed by a hot update
- **GIVEN** a started pane on step 3 of 6
- **WHEN** an edit changes that frame's script to 4 steps
- **THEN** the pane unloads and shows its Play overlay with a 4-segment step bar

#### Scenario: Script target changed, captions kept
- **GIVEN** a started pane
- **WHEN** an edit changes one step's target but no caption
- **THEN** the pane unloads and shows its Play overlay

### Requirement: Thumbnail command
The package SHALL provide a thumbnail command that, against a running mock site,
renders each scripted pane of a mock at its frame width once per concrete theme and
stores its stage height, an image of its first state, and the files the pane loaded,
in the project's build cache, never in a mock directory. A passing mock check by mock
id SHALL run it unless told not to, within a total time budget.

#### Scenario: Generate thumbnails
- **WHEN** the thumbnail command runs for a mock with a Locate walk and two scripted frames on a site with dark and light themes
- **THEN** two images and size records per scripted pane are written to the build cache and listed one line per pane

#### Scenario: Site not running
- **WHEN** the thumbnail command runs and no mock site answers at its URL
- **THEN** it exits non-zero naming the URL

#### Scenario: Check without thumbnails
- **WHEN** the mock check runs by mock id with the no-thumbnails option
- **THEN** it runs no thumbnail rendering

#### Scenario: Same height as the live pane
- **WHEN** a thumbnail is generated for a pane whose tallest step is taller than its first state
- **THEN** the recorded height equals the height the live embedded pane takes as its stage

#### Scenario: Site under a base path
- **WHEN** the thumbnail command runs against a site served under `/mocks/`
- **THEN** it records the pane's loaded project files and its thumbnails are current

### Requirement: Play placeholders show the first state at final size
The site SHALL know a mock's current thumbnails before it first paints that mock. A
thumbnail is current when its pane's loaded files are unchanged and it matches the pane
width and selected theme. A pane with one SHALL show it under its Play overlay at the
thumbnail height, which is its stage; a pane without one SHALL be marked `NO THUMBNAIL`.

#### Scenario: No resize on Play
- **GIVEN** a scripted pane with a current thumbnail
- **WHEN** the reviewer clicks Play
- **THEN** the pane box keeps the same width and height before Play, while loading, and after every step, unless live content is taller than the stage

#### Scenario: No jump on page open
- **WHEN** a mock page with current thumbnails opens
- **THEN** every scripted pane appears at its thumbnail height in the first paint

#### Scenario: Imported module edited
- **GIVEN** thumbnails generated before a component the pane imports changed
- **WHEN** the page opens
- **THEN** that pane shows no image and is marked `NO THUMBNAIL` until the thumbnails are regenerated

#### Scenario: Theme switch
- **WHEN** the reviewer switches from dark to light
- **THEN** each pane shows its light thumbnail

#### Scenario: System theme
- **GIVEN** the System theme and an operating system in dark mode
- **WHEN** the page opens
- **THEN** each pane shows its dark thumbnail

### Requirement: Thumbnail files are served safely
The site SHALL serve a thumbnail image only for a single decoded path segment matching
the thumbnail file-name pattern that resolves to a regular file inside the thumbnail
directory; everything else SHALL get 404 without reading a file. Thumbnail images SHALL
be cacheable as immutable, their URLs carrying the version, and SHALL load only for
panes near the viewport. Distinct panes SHALL never share a thumbnail file name.

#### Scenario: Unsafe thumbnail name
- **WHEN** the site is asked for a thumbnail named with `..`, a slash, a backslash or an encoded separator
- **THEN** it answers 404 and reads no file

#### Scenario: Malformed escape
- **WHEN** the site is asked for a thumbnail named `%E0%A4%A`
- **THEN** it answers 404

#### Scenario: Symlink in the thumbnail directory
- **WHEN** a thumbnail file name is a symlink to a file outside the directory
- **THEN** the site answers 404

### Requirement: Fullscreen pane
When the browser supports fullscreen for page elements, the bar SHALL offer a control
that shows the pane and its bar fullscreen, the pane scaled to fit the screen at its own
layout width, and a control to leave fullscreen. Otherwise the control SHALL be hidden.

#### Scenario: Enter and leave fullscreen
- **WHEN** the reviewer activates fullscreen on a 1100px-wide pane on a 1440x900 screen
- **THEN** the pane fills the screen scaled to fit, still laid out at 1100px, and Escape or the control returns it to the page

#### Scenario: Narrow column
- **GIVEN** a Locate pane scaled down to a 700px column
- **WHEN** the reviewer enters fullscreen
- **THEN** the pane's scale comes from the screen, not from the column

#### Scenario: Unsupported
- **WHEN** the browser has no element fullscreen
- **THEN** no fullscreen control is shown
