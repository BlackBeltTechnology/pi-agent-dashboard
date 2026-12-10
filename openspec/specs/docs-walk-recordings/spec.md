# docs-walk-recordings Specification

## Purpose
Recorded, animated end-user walkthroughs for the docs at `pi-dashboard.dev/docs/`. Steps captured from a seeded sample dashboard are played back as script-free HTML frames with a pointer, captions and a target ring. Walks stay readable without JavaScript or motion.

## Requirements

### Requirement: Registry entries may declare a captioned walk
A `view` capture target SHALL be able to declare a walk: an ordered list of steps plus a required outcome caption. Each step carries a non-empty end-user caption, a target element, and the interactions that perform the step. A target without a walk SHALL be recorded as a single still frame. Walk declarations SHALL be validated by the registry test.

#### Scenario: Walk without captions is rejected
- **WHEN** the registry test runs on a walk step that has no caption, or whose caption is empty
- **THEN** the test SHALL fail naming the target and the step index

#### Scenario: Target without a walk becomes a still
- **WHEN** capture runs on a target that declares no walk
- **THEN** exactly one frame SHALL be recorded for it per theme and viewport

#### Scenario: Walk on a cutout target is rejected
- **WHEN** the registry test runs on a `component` or `dialog` target that declares a walk
- **THEN** the test SHALL fail naming the target

#### Scenario: Walk without outcome caption is rejected
- **WHEN** the registry test runs on a walk whose outcome caption is missing or empty
- **THEN** the test SHALL fail naming the target

#### Scenario: Walk that changes the dashboard theme is rejected
- **WHEN** the registry test runs on a walk containing an interaction with the dashboard's theme control
- **THEN** the test SHALL fail naming the target and the step

### Requirement: Walk targets exist in the client source
Every test id a registry target, step or walk uses, in any locator form, SHALL exist in non-test dashboard client or plugin source (the docs package excluded) as a `data-testid` or `testId` value, literal or a template's fixed prefix. Targets of plugins absent from the workspace are skipped. The check SHALL run in the default test lane, so a renamed or deleted test id fails CI without running capture.

#### Scenario: Removed test id fails the default test lane
- **GIVEN** a walk step targets test id `prompt-input`
- **WHEN** `prompt-input` no longer appears in the client source and the default test lane runs
- **THEN** the test SHALL fail naming the registry target, the step and the missing test id

#### Scenario: Registry text does not satisfy the check
- **GIVEN** the registry itself contains the selector text `[data-testid=git-branch-btn]`
- **WHEN** `git-branch-btn` no longer appears in client or plugin source and the default test lane runs
- **THEN** the test SHALL fail naming that target and the test id

#### Scenario: Target of an absent plugin is skipped
- **WHEN** the default test lane runs in a workspace where a plugin package referenced by a target is absent
- **THEN** that target's test ids SHALL not be checked and the test SHALL not fail for them

#### Scenario: Test id inside a CSS selector is checked
- **GIVEN** a target locates `[data-testid=git-branch-btn] >> nth=0`
- **WHEN** `git-branch-btn` no longer appears in the client source and the default test lane runs
- **THEN** the test SHALL fail naming that target and the test id

### Requirement: Each walk is recorded from a freshly seeded state
Capture SHALL run each walk on a freshly started harness seeded with the walk's seed profile, so no walk observes state left by another walk or target. Per step it SHALL wait for the target, record the state before acting, then act. After the last step it SHALL record an outcome frame. Dark and light frames of a step SHALL come from the same application state.

#### Scenario: Walk produces one frame per step per theme plus outcome
- **WHEN** capture runs a desktop walk with 4 steps
- **THEN** 5 dark and 5 light frames SHALL be written: one per step, each with its caption and target box, plus the outcome frame

#### Scenario: Walks do not see each other's state
- **GIVEN** walk A creates a project and walk B lists projects
- **WHEN** capture runs A, then B
- **THEN** B's frame paths, captions and target boxes SHALL be identical to those of a run of B alone

#### Scenario: Theme pair shares one state
- **WHEN** a step's dark and light frames are recorded
- **THEN** both SHALL show the same application state, with theme-dependent content (for example code highlighting) rendered for each theme

#### Scenario: Unreachable walk step fails the run
- **WHEN** a walk step's target never becomes visible
- **THEN** no frames SHALL be written for that walk, the coverage report SHALL list it MISSING, and capture SHALL exit non-zero

#### Scenario: Recorded frames are deterministic
- **WHEN** capture runs twice with no code or fixture change
- **THEN** both runs SHALL write the identical set of frame paths with identical captions and target boxes

### Requirement: Walks are animated on desktop only
Walks SHALL be recorded for the desktop viewport. A target that lists the mobile viewport SHALL get a still frame for it, even when it declares a walk, recorded in the walk's seed profile.

#### Scenario: Mobile target is a still
- **WHEN** a target lists the mobile viewport and declares a walk
- **THEN** the mobile viewport SHALL get one still frame per theme and no animated walk

### Requirement: Frames preserve the visible page state
A frame SHALL show the page as rendered at recording time, including text input and text area values and checkbox/radio state. A canvas SHALL keep its content only when its target declares the canvas safe to publish; otherwise it SHALL be replaced by a neutral placeholder of the same size.

#### Scenario: Typed text is visible in the frame
- **GIVEN** a walk step fills the prompt input with "Summarize this repo"
- **WHEN** the next frame is recorded
- **THEN** the frame SHALL show "Summarize this repo" in the prompt input

#### Scenario: Scrolled container kept
- **GIVEN** the chat transcript is scrolled to its newest message when a frame is recorded
- **WHEN** the frame is shown
- **THEN** the newest message SHALL be visible at the same position, and the step's target box SHALL match it

#### Scenario: Unsafe canvas replaced
- **WHEN** a frame is recorded while a canvas shows a pairing QR code and the target does not declare the canvas safe
- **THEN** the frame SHALL show a neutral placeholder of the canvas's size instead of the QR code

#### Scenario: Safe canvas kept
- **WHEN** a frame is recorded while a canvas the target declares safe shows a chart
- **THEN** the frame SHALL show the same image without any script

### Requirement: Frames render as recorded in any reader's browser
A frame SHALL render the same layout in a reader's browser as at recording time. Text SHALL use fonts shipped with the frames, applied both while recording and when shown. Media conditions on input capabilities (hover, pointer) and on color scheme SHALL be resolved to their recording-time values.

#### Scenario: Fonts are pinned
- **WHEN** a frame recorded in the Linux harness is shown on a reader's macOS or Windows browser
- **THEN** its text SHALL render with the fonts shipped in the frames directory, not the reader's system fonts

#### Scenario: Touch-only styles stay as recorded
- **WHEN** a mobile still recorded with touch emulation is shown in a desktop browser with a mouse
- **THEN** rules conditioned on `hover: none` or `pointer: coarse` SHALL apply as they did at recording time

### Requirement: Recorded frames contain no active content
A published frame SHALL contain no scripts, `on*` attributes, iframes, object or embed elements, `javascript:` URLs, form actions or `formaction`s. Its only head links SHALL be frames-directory stylesheets; other resources SHALL be `data:` URLs or frames-directory files. Each frame SHALL declare its own CSP that permits no script.

#### Scenario: Active content removed from a frame
- **WHEN** the recorded page contains a `<script>`, an `onclick` attribute, a `javascript:` link or a `<link rel="modulepreload">`
- **THEN** the written frame SHALL contain none of them

#### Scenario: Frame declares a script-free CSP
- **WHEN** the frame check runs
- **THEN** it SHALL exit non-zero for any frame whose Content-Security-Policy meta is missing or permits scripts

#### Scenario: Frame references stay inside the frames directory
- **WHEN** the frame check runs
- **THEN** it SHALL exit non-zero for any frame resource URL that is neither a `data:` URL nor a file present in the frames directory

### Requirement: Recorded frames are scrubbed of harness values
Harness values in a frame (container and host paths, ports, session ids, tokens, faux-provider scenario markers) SHALL be replaced with fixed placeholders. A frame check SHALL fail when a denylisted pattern survives.

#### Scenario: Placeholder text is not a secret
- **WHEN** a frame shows the input placeholder `sk-... or $ENV_VAR_NAME`
- **THEN** the frame check SHALL not report it

#### Scenario: Container path replaced
- **WHEN** the recorded page shows a path under the harness home directory or a harness fixture directory
- **THEN** the written frame SHALL show the placeholder path instead

#### Scenario: Surviving secret-shaped value fails the check
- **WHEN** a frame contains a value matching the denylist (for example a JWT, a full-length `sk-` key, a `/Users/`, `/home/`, `/fixtures/` or `/tmp/` path, a host-and-port URL of the harness, an unscrubbed session UUID, a harness proxy key, or a `[[faux:` marker)
- **THEN** the frame check SHALL exit non-zero naming the frame and the pattern

### Requirement: Frames are shown inert at the recorded layout
Docs pages SHALL embed frames in script-less sandboxed iframes named by the capture's `alt` text, with frame content neither focusable nor clickable. A frame SHALL keep its recorded layout width, scaled (cutouts: cropped) to the docs column, also without JS, so recorded boxes stay valid. Frames SHALL be excluded from docs search and declare `noindex`.

#### Scenario: Frame cannot run script or take focus
- **WHEN** a docs page embeds a frame
- **THEN** the iframe SHALL carry a `sandbox` attribute without `allow-scripts` and SHALL expose the `alt` text as its accessible name
- **AND** no element inside the frame SHALL be focusable or respond to pointer input
- **AND** pressing Tab from the preceding page content SHALL move focus past the frame without entering it

#### Scenario: Frame scales instead of reflowing
- **WHEN** a desktop frame recorded at 1440 px wide is shown in a narrower docs column
- **THEN** it SHALL render the 1440 px layout scaled down to the column width, not a reflowed narrow layout

#### Scenario: Cutout fits without JavaScript
- **WHEN** a dialog cutout wider than the docs column is shown with JavaScript disabled
- **THEN** only the dialog's region SHALL be visible, scaled to fit the column

#### Scenario: Frames are not search results
- **WHEN** a reader searches the docs, or a crawler fetches a frame document
- **THEN** no frame document SHALL appear as a docs search result, and each frame SHALL declare `noindex`

### Requirement: Frame size and integrity stay bounded
Frames, frame stylesheets and frame assets SHALL be stored through Git LFS and listed in the frame manifest with their sha256. A frame check SHALL enforce per-frame, per-walk and total budgets, verify every listed file, reject LFS pointers and unlisted files, and run at the end of capture and in the deploy workflow before the docs build.

#### Scenario: Oversized frame fails
- **WHEN** a frame or a walk exceeds its budget
- **THEN** the frame check SHALL exit non-zero naming the offenders

#### Scenario: LFS pointer is not published as a frame
- **WHEN** a frame, frame stylesheet or frame asset listed in the frame manifest is an LFS pointer or its sha256 differs from the manifest
- **THEN** the frame check SHALL exit non-zero naming the file

#### Scenario: Frames are LFS-tracked
- **WHEN** `git check-attr filter` runs on a frame under the docs frames directory
- **THEN** it SHALL report `lfs`

### Requirement: Player animates walks over the recorded frames
A docs page showing a walk SHALL show its first frame, its captions as an ordered HTML list, and controls. When JavaScript runs, a player loaded from the docs origin SHALL animate the frames in order. For each step it SHALL move a pointer to the recorded target box, show the step's numbered caption and ring the target. It SHALL offer Pause/Play, step back, step forward, and loop at the end.

#### Scenario: Player advances through steps
- **WHEN** a walk page loads with JavaScript enabled and motion allowed
- **THEN** the player SHALL show each frame in order with the matching numbered caption and pointer position, holding each step for 2.5 s and the outcome frame for 4 s, then loop

#### Scenario: Pointer lands on the target at any column width
- **WHEN** the player shows a step in a docs column narrower than the recorded width
- **THEN** the pointer tip and ring edges SHALL be within 2 CSS px of the target's scaled box

#### Scenario: Pause and step
- **WHEN** the reader activates Pause, then step forward
- **THEN** playback SHALL stop and advance exactly one step, showing that step's frame and caption

#### Scenario: Controls are keyboard operable
- **WHEN** the reader tabs to the player controls
- **THEN** Pause/Play, step back and step forward SHALL be focusable buttons with accessible names and SHALL activate with Enter and Space

#### Scenario: Player follows the docs theme
- **WHEN** the reader switches the docs theme during playback
- **THEN** the player SHALL continue at the same step using the frames of the new theme

### Requirement: Walks degrade without motion, JavaScript or width
Without JavaScript, a walk SHALL show its first frame in the docs theme (or the reader's system theme when none is set) and the full caption list. Under reduced motion the player SHALL start paused, without pointer travel, stepping only on reader action. On narrow screens a walk SHALL show the mobile still when one exists, otherwise its scaled desktop frames.

#### Scenario: No JavaScript
- **WHEN** a walk page is rendered with JavaScript disabled
- **THEN** the first frame matching the active docs theme and every step caption SHALL be visible as HTML

#### Scenario: Reduced motion
- **WHEN** the reader's system requests reduced motion
- **THEN** the walk SHALL start paused, show no pointer animation, and change steps only when the reader uses step back or forward

#### Scenario: Narrow screen
- **WHEN** a walk whose target also lists the mobile viewport is shown on a narrow screen
- **THEN** the mobile still frame and the caption list SHALL be shown in place of the desktop player

#### Scenario: Narrow screen without a mobile still
- **WHEN** a desktop-only walk is shown on a narrow screen
- **THEN** its desktop frames SHALL be shown scaled to the column, together with the caption list

#### Scenario: Captions are searchable
- **WHEN** a reader searches the docs for words that appear only in a walk caption
- **THEN** the page containing that walk SHALL be returned
