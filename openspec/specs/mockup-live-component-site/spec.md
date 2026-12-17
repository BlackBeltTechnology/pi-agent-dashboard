# mockup-live-component-site Specification

## Purpose
A generic, English-only mock site that renders a project's real components in
Current / Proposed frames, marks changed elements with numbered rings, shows the
page-level decisions the agent records in git with the decide CLI (read-only in the
site), and makes every part addressable by a stable reference link.

## Requirements

### Requirement: Mock directory layout and discovery
Each directory `<root>/<id>/` holding `mock.tsx` SHALL be one mock, `<root>` being
`mockups/` or `openspec/changes/<change>/mockups/` (never under
`openspec/changes/archive/`, and never under a dependency directory such as
`node_modules/`). `<id>` SHALL equal the directory name and match
`^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$`. Mocks SHALL list newest first; adding or
removing another mock directory SHALL update the open page in place, without a page
reload, keeping the shown mock, its scroll position and its running panes, except when
the site must re-bundle dependencies for a newly imported package (then the page reloads
and keeps its place); removing the shown mock SHALL show the next listed mock. Editing a
mock file SHALL update the open page without a restart. Invalid or duplicate ids SHALL be
reported, not listed.

#### Scenario: Mock in root mockups
- **WHEN** `mockups/2026-11-03-session-pills/mock.tsx` exists
- **THEN** the sidebar lists it under its category and `#2026-11-03-session-pills` opens it

#### Scenario: Mock adopted into a change
- **WHEN** the mock directory is moved to `openspec/changes/<name>/mockups/2026-11-03-session-pills/`
- **THEN** the site still lists it with the same id and decision

#### Scenario: Archived change excluded
- **WHEN** a mock exists only under `openspec/changes/archive/<date>-<name>/mockups/`
- **THEN** the site does not list it

#### Scenario: Invalid id or duplicate
- **WHEN** a directory name does not match the id pattern, or two roots hold the same id
- **THEN** the site shows an error naming the offending path(s) and does not list the invalid/duplicate entry

#### Scenario: Dependency directory excluded
- **WHEN** a directory matching the mock layout exists under `node_modules/`
- **THEN** the site does not list it

#### Scenario: Another mock added while reviewing
- **GIVEN** the reviewer scrolled halfway down mock `A` with one pane playing
- **WHEN** a new mock `B` is added under any mock root
- **THEN** within 5 s the sidebar lists `B`, the page still shows `A` at the same scroll position, and the pane keeps playing without reloading

#### Scenario: Added mock needs a new dependency bundle
- **GIVEN** the reviewer scrolled halfway down mock `A`
- **WHEN** a new mock imports a package no open mock imported before and the site re-bundles dependencies
- **THEN** the page reloads showing `A` at the same scroll position, and started panes show their Play overlay

#### Scenario: Shown mock removed
- **GIVEN** a tab showing mock `A`, listed above mock `C`
- **WHEN** `A`'s directory is deleted
- **THEN** the tab shows `C` without a page reload

#### Scenario: Shown mock moved into a change
- **GIVEN** a tab showing mock `A` scrolled down
- **WHEN** `A`'s directory is moved from `mockups/` to `openspec/changes/<name>/mockups/`
- **THEN** the tab keeps showing `A` at the same scroll position, without a page reload

### Requirement: Frames render real components
Each frame SHALL render its `current` and `proposed` nodes, mounted through the
project's component-framework adapter, inside the project's real CSS and `Providers`.
A frame without `current` SHALL label its only pane `New`. A frame with `phone: true`
SHALL render each side in an iframe whose content viewport is exactly 375px wide and
renders only that pane, so the app's `@media` rules apply. A pane iframe's height SHALL
follow its content, except for a scripted pane, whose height follows the "Scripted panes
are pre-measured fixed stages" requirement of `mockup-site-scripted-interaction`. Until the iframe
reports its first height (for a scripted pane, its measured stage), it SHALL show a loading line at the last height seen for that
pane in this browser session, else 240px. A frame MAY carry a one-line `why`; it SHALL
render under the frame title, and a `why` over 120 characters SHALL show a
`WHY > 120` badge.

#### Scenario: Desktop frame
- **WHEN** a frame has `current`, `proposed`, `width: 1040`
- **THEN** two panes labelled `Current` and `Proposed` render side by side at 1040px each

#### Scenario: Phone frame
- **WHEN** a frame without a script has `phone: true`
- **THEN** each side is an iframe whose `window.innerWidth` is 375, whose height equals its content height, and whose layout uses the app's mobile breakpoints

#### Scenario: Phone frame before its first height
- **WHEN** a phone pane is first shown and its iframe has not reported a height
- **THEN** the pane is at least 240px tall and shows a loading line, which disappears when the height arrives

#### Scenario: New part
- **WHEN** a frame omits `current`
- **THEN** a single pane labelled `New` renders

#### Scenario: Frame reason
- **WHEN** a frame has `why: "Missing folder wins"`
- **THEN** that text renders under the frame title and in the page overview

### Requirement: Pane styling and containment
Each pane SHALL style app components with the project's real stylesheet,
including Tailwind utilities used only in app sources or only in mock files, and
SHALL contain its content's layout and painting so app parts cannot escape it.

#### Scenario: App and mock utility classes are generated
- **WHEN** a Tailwind class is used only in an app component source, and another only in a `mock.tsx`
- **THEN** both classes have computed styles in the rendered pane

#### Scenario: Fixed-position app part stays in its pane
- **WHEN** a pane renders a non-portaled app component with `position: fixed` and a high `z-index`
- **THEN** it is positioned and clipped within its pane and does not cover the sticky top bar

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

### Requirement: Page-level accept and reject
Decisions SHALL apply to a whole mock page, never one frame. The site SHALL show a
page's decision status read-only (open, `accepted by <by>`, `rejected by <by>` with the
note) and SHALL offer no control that writes a decision. A decision SHALL be stored in
`<mockDir>/decision.json` as `{ status, by, note?, at }` and written only by the
agent decision CLI; reopen SHALL delete it. Only open mocks SHALL list unless
`Show accepted / rejected` is checked; a decided mock is closed and SHALL be listed there by id,
status and note only, without frames. A reference to a closed mock SHALL open its closed entry
(id, status, note, and the `mock-decide reopen <id>` hint), never another mock. "No mocks yet"
SHALL show only when there are neither open nor closed mocks. Open tabs SHALL reflect any
`decision.json` change without a manual reload and without a page reload.

#### Scenario: Agent records the user's approval
- **WHEN** the user approves a mock page in conversation
- **THEN** the agent records it with `mock-decide accept`; the page shows `accepted by agent` read-only and the mock is no longer in the default sidebar list

#### Scenario: Closed mock listing
- **WHEN** `Show accepted / rejected` is checked
- **THEN** each decided mock is listed by id, status and note, with no frames

#### Scenario: Reference to a closed mock
- **WHEN** the site opens `#<id>/1/proposed/2` for an accepted mock
- **THEN** it shows that mock's closed entry with status, note and the reopen hint, and no other mock

#### Scenario: Every mock decided
- **WHEN** all mocks are decided
- **THEN** the site shows "Nothing open", not "No mocks yet"

#### Scenario: Reopen
- **WHEN** the agent runs `mock-decide reopen` on a decided mock
- **THEN** `decision.json` is deleted and the mock is listed as open and renders its frames

#### Scenario: No decision controls in the site
- **WHEN** any mock page is shown, open or decided, on loopback or LAN
- **THEN** the page offers no Accept, Reject or Reopen control and sends no decision write

#### Scenario: Malformed decision file
- **WHEN** a mock's `decision.json` is not valid JSON or has an unknown `status`
- **THEN** the mock is treated as open and the site shows a warning naming the file

#### Scenario: Agent decision reaches open tabs
- **WHEN** the agent CLI rejects a mock (creating its `decision.json`) while a tab shows it
- **THEN** the tab, without reloading, shows the mock's closed entry `rejected by agent` with the note

#### Scenario: Reopen from the CLI reaches open tabs
- **WHEN** the agent CLI reopens a decided mock (deleting its `decision.json`)
- **THEN** every open tab shows the mock as open without a manual reload

#### Scenario: Legacy user decision still read
- **WHEN** a mock's `decision.json` was written earlier by the removed UI with `by: "user"`
- **THEN** the site shows `accepted by user` (or rejected) read-only and adoption honours it

### Requirement: Agent decision CLI
The package SHALL ship a `mock-decide` CLI with `list`, `accept <ref> [note]`,
`reject <ref> <note>`, and `reopen <ref>`, the only writers of `decision.json`, writing
`by: "agent"`. Its adoption helpers SHALL never write `decision.json`. It SHALL write
only `decision.json` inside a discovered mock directory looked up by id, and SHALL
never follow a symlink. `<ref>` SHALL accept a mock id, any reference from the
reference grammar, or a full site URL, reduced to its mock id. `accept` SHALL require the mock's
load record at `<projectRoot>/node_modules/.vite-mock-site/<rootId>/load/<id>.json` to be a
regular file (with no symlink at `.vite-mock-site`, `<rootId>`, `load`, or `<id>.json`) with
`pass: true` whose hash matches the current content of the files in the mock directory.
Each of these SHALL exit non-zero with a one-line message and write nothing:
- `reject` without a note
- a note over 500 characters
- an unknown id
- a refused write
- `accept` without a current passing load record (the message names `mock-check <id>`)

The CLI SHALL work without the site running.

#### Scenario: Reject needs a reason
- **WHEN** the agent runs `mock-decide reject 2026-11-03-session-pills`
- **THEN** it exits non-zero and no file is written

#### Scenario: Deep reference accepted
- **GIVEN** the mock has a current passing load record at `<projectRoot>/node_modules/.vite-mock-site/<rootId>/load/2026-11-03-session-pills.json`
- **WHEN** the agent runs `mock-decide accept "http://localhost:5299/#2026-11-03-session-pills/1/proposed/2"`
- **THEN** the page `2026-11-03-session-pills` is accepted

#### Scenario: Unknown id
- **WHEN** the ref names no discovered mock
- **THEN** the CLI exits non-zero naming the id and writes nothing

#### Scenario: Symlinked decision file
- **WHEN** a mock's `decision.json` is a symlink
- **THEN** the CLI exits non-zero with a one-line message and the link target is untouched

#### Scenario: Note too long
- **WHEN** the agent runs `mock-decide accept <ref>` with a 501-character note
- **THEN** it exits non-zero and no file is written

#### Scenario: Accept without a passing load check
- **WHEN** the agent accepts a mock whose cached load record is missing, stale, symlinked (at `.vite-mock-site`, `<rootId>`, `load`, or `<id>.json`), or has `pass: false`
- **THEN** it exits non-zero naming `mock-check <id>`, and no file is written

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
briefly highlight it; a page reference SHALL scroll to the top; a reload whose place is
restored ("A reload keeps the reviewer's place") SHALL scroll to that place instead. Opening a step
reference SHALL NOT start the pane. A `locate-phone` reference SHALL first select the
Locate frame's Phone view. A reference to a closed (decided) mock SHALL open that mock's closed
entry instead. The site SHALL scroll for a reference only while navigating to it (including
bringing a lazy pane near so its ring can be found), and SHALL stop once the target is reached,
the reviewer scrolls (also over a pane), or the target cannot be found. A reference SHALL never start a scripted pane. Data arriving later (thumbnails, decisions, pane heights)
SHALL NOT scroll the page.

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

#### Scenario: Reference to a closed mock
- **WHEN** the site opens at a ring reference of an accepted mock
- **THEN** it shows that mock's closed entry and no other mock

#### Scenario: Late thumbnails do not scroll
- **GIVEN** the site opened at `#<id>` and the reviewer scrolled down before the thumbnail index arrived
- **WHEN** the thumbnail index arrives
- **THEN** the scroll position does not change

### Requirement: Themes follow the project's default
The site SHALL read an ordered theme list from the project config, default to
the first entry, persist the choice, and apply it to every pane including phone
iframes. A `system` entry SHALL resolve dark or light from
`prefers-color-scheme` and SHALL re-apply when the OS preference changes. The
top bar SHALL use the same background colour as the page body under every theme.

#### Scenario: System default
- **WHEN** a browser with light colour scheme opens the site for the first time and the first theme is `system`
- **THEN** the light theme applies and `System` shows as selected

#### Scenario: OS switches
- **WHEN** the OS switches to dark while `System` is selected
- **THEN** the site and all phone iframes switch to dark without reload

#### Scenario: Top bar matches page
- **WHEN** the app's own stylesheet sets a `body` background
- **THEN** the computed background of `body` and of the sticky bar are equal

### Requirement: Serve tool
The extension SHALL register `serve_mock_site` taking optional `dir` (project root,
default the session cwd; a relative `dir` resolves against the session cwd), `port` (default 5299), `base`, `lan`, `stop`, `status` and `readyTimeoutMs`. It SHALL start the mock site
through the project's own launcher with the inherited build shape (see
`mockup-site-environment`), applying the project's mock options when present. It
SHALL refuse port 8000. It SHALL fail with an
actionable message when the build tool or framework has no adapter, the build tool is
missing, or an explicit `port` is held by a foreign process (the message SHALL name the owner when known). `base` is an optional URL path prefix (for example
`/some/prefix/`) under which the site is served. It SHALL match the allowlist `^/([A-Za-z0-9._~-]+/)+$`,
be at most 256 characters and contain no `.` or `..` segment (so `?`, `#`, `\`, `%`, `//`,
control characters and non-ASCII are all refused). An explicit `base` of `/` means "no base":
the site starts at the root and no reservation event is emitted. The tool SHALL refuse any other value with an actionable
message that shows the expected shape and starts nothing. When the project's launcher cannot apply a
base, the tool SHALL refuse an explicit `base` with an actionable message and start nothing, and
without `base` SHALL NOT emit the reservation event. When `base` is given, the tool SHALL start the site
under it (see `mockup-site-environment`, "Site runs under a base path") and the URL it
returns SHALL include the base. When `base` is not given, the tool SHALL emit the package event
`mock-site:base-reservation` with `{port, pending, signal}` (`pending` is a promise slot
that a listener may resolve to `{base}` or `null`; `signal` is an `AbortSignal`), and SHALL
wait a bounded 2 seconds for it. On timeout or a malformed answer the tool SHALL abort `signal`. The host
decides whether a reservation is offered; when the host answers with a valid base the tool
SHALL use it as if it had been passed. The same base check applies to a host-answered base. When several listeners answer, the first to set `pending` wins: a later listener SHALL NOT overwrite it (it checks `pending === undefined`), and a losing listener that already reserved a base releases its own reservation. The tool SHALL check that the port is free before emitting the event, and on any later failure (spawn error, crash, stall, readiness timeout, abort, failed forced restart) SHALL abort `signal` so the host releases the reservation. A reused or adopted site SHALL emit no reservation event, and a restart of an owned site SHALL keep its resolved base and emit none. A `null` answer, no listener, a timeout
or a malformed answer (one failing that check) SHALL leave the site at the root. The base SHALL appear
in the result only inside the returned URL. The tool SHALL
NOT name or depend on any specific host. It SHALL return the local URL (and the LAN URL only when
`lan` is true) and stop the server it started when called with `stop: true` and its
port. Its description and result text SHALL tell the agent to show the URL to the user
and to record decisions with the decide CLI.

#### Scenario: Start
- **WHEN** `serve_mock_site{}` runs in a project with a supported build tool
- **THEN** the result contains `http://localhost:5299` and the URL serves the site

#### Scenario: Missing config
- **WHEN** the project has no mock options file
- **THEN** the site starts with the inherited build shape and default themes

#### Scenario: Port busy
- **WHEN** an explicit `port` (for example 5299) is passed and is already in use by another HTTP server
- **THEN** the tool returns an error naming the port and the owning process when known, does not report the other server as the mock site, and leaves it alone

#### Scenario: Relative dir resolves against the session cwd
- **WHEN** `serve_mock_site{dir:"app"}` runs in a session whose cwd differs from the server process's cwd
- **THEN** the site's root is `<session cwd>/app`

#### Scenario: Installed from a tarball
- **WHEN** the package is installed from its packed tarball into a fresh project with a supported build tool and framework and one mock
- **THEN** `serve_mock_site` starts and the mock renders with its rings

#### Scenario: Forbidden port
- **WHEN** `port: 8000` is passed
- **THEN** the tool refuses and starts nothing

#### Scenario: Stop
- **WHEN** `serve_mock_site{stop:true, port:5299}` runs after a start
- **THEN** the server child exits and the port is free

#### Scenario: Session ends
- **WHEN** the pi session shuts down with a mock site running
- **THEN** the server child is terminated

#### Scenario: Explicit base
- **WHEN** `serve_mock_site{base:"/some/prefix/"}` runs
- **THEN** the site is served under `/some/prefix/` and the result URL ends with `/some/prefix/`

#### Scenario: Invalid base refused
- **WHEN** `serve_mock_site{base:"some/prefix"}` runs (no leading or trailing `/`)
- **THEN** the tool returns an error that states `base` must start and end with `/`, gives an example such as `/some/prefix/`, and starts nothing

#### Scenario: Protocol-relative base refused
- **WHEN** `serve_mock_site{base:"//evil.example/"}` runs
- **THEN** the tool returns an error showing the expected shape and starts nothing

#### Scenario: Unsafe base refused
- **WHEN** `serve_mock_site{base:"/a/../b/"}` runs, or a base contains `?`, `#`, `\`, `%2f` or `%2E`, or is longer than 256 characters
- **THEN** the tool returns an error and starts nothing

#### Scenario: Launcher without base support refuses base
- **WHEN** `serve_mock_site{base:"/some/prefix/"}` runs in a project whose launcher cannot apply a base
- **THEN** the tool returns an error that names the missing base support and how to proceed, and starts nothing
- **AND** `serve_mock_site{}` in that project emits no `mock-site:base-reservation` event and starts at the root

#### Scenario: Host-provided reservation used
- **WHEN** `serve_mock_site{}` runs without `base` and a listener of `mock-site:base-reservation` resolves `{base:"/some/prefix/"}` for the port
- **THEN** the site is served under `/some/prefix/` and the result URL includes it

#### Scenario: Explicit base wins over reservation
- **WHEN** `serve_mock_site{base:"/some/prefix/"}` runs and a listener would also offer a base
- **THEN** the site is served under `/some/prefix/` and no reservation event is emitted

#### Scenario: No reservation offered
- **WHEN** `serve_mock_site{}` runs without `base` and no listener answers, or a listener answers `null`
- **THEN** the site is served at the root and the result contains `http://localhost:5299`

#### Scenario: Reservation times out
- **WHEN** a listener of `mock-site:base-reservation` does not settle within the bounded wait
- **THEN** the tool aborts the probe signal, starts the site at the root and the result says the base reservation was unavailable

#### Scenario: Late reservation after timeout is released, never adopted
- **WHEN** the wait times out, the tool aborts the signal, and the listener's reservation resolves afterwards
- **THEN** the site stays at the root and the tool does not use the late base

#### Scenario: Malformed reservation ignored
- **WHEN** a listener resolves a base that does not start and end with `/`, or rejects
- **THEN** the tool aborts the probe signal, starts the site at the root, and the result says the base reservation was unavailable and why

#### Scenario: Host-answered base is validated
- **WHEN** a listener resolves `{base:"//evil.example/"}`
- **THEN** the tool starts the site at the root and does not use that base

#### Scenario: Allowlist refuses odd bases
- **WHEN** `serve_mock_site` runs with `base` `/a//b/`, `/a%5Cb/`, `/a%252F/`, `/café/`, `/a\nb/` (control character) or a 257-character base
- **THEN** the tool returns an error showing the expected shape and starts nothing
- **AND** `/a.b/`, `/a_b~c-d/` and `/a/b/` are accepted

#### Scenario: Explicit slash means no base
- **WHEN** `serve_mock_site{base:"/"}` runs
- **THEN** the site is served at the root, the result URL has no base segment, and no `mock-site:base-reservation` event is emitted

#### Scenario: First answering listener wins
- **GIVEN** two listeners of `mock-site:base-reservation`, A first and B second, both reserving
- **WHEN** A sets `pending` to `{base:"/a/"}` and B then finds `pending !== undefined`
- **THEN** the site is served under `/a/`, B does not overwrite `pending`, and B releases its own reservation

#### Scenario: Port busy is detected before the probe
- **WHEN** `serve_mock_site{port:5299}` runs without `base` and port 5299 is busy
- **THEN** the tool returns the port-busy error and emits no `mock-site:base-reservation` event

#### Scenario: Start failure after a reservation aborts the signal
- **GIVEN** a host-answered base `/some/prefix/` was accepted
- **WHEN** the server child fails to spawn, crashes, stalls, or does not become ready before the readiness timeout
- **THEN** the tool aborts `signal` so the host releases the reservation, and returns the failure

#### Scenario: Reserved base appears only inside the returned URL
- **WHEN** the site starts under a host-provided base
- **THEN** the result text contains the base only as part of the returned URL, never separately

### Requirement: Frame steps show state changes without interaction
A frame MAY declare `steps` (each with a `label` and a `proposed` node) instead of
`current`/`proposed`. By default the steps SHALL render side by side in order,
each step labelled `<frame><letter> <label>` (`2a`, `2b`, …) and addressable as
`<id>/<frame>/proposed/step-<k>`. The kit SHALL export `Tap`, which marks the
element whose click leads to the next step. A frame declaring both `steps` and
`current`/`proposed` SHALL be reported as a problem and render its steps.

#### Scenario: Steps side by side
- **WHEN** a frame has three `steps` and no `play`
- **THEN** three step cards labelled `<n>a`, `<n>b`, `<n>c` render in order, each with a ref id `<id>/<n>/proposed/step-1` … `step-3`

#### Scenario: Deep link to a step
- **WHEN** the site opens at `#<id>/<n>/proposed/step-2`
- **THEN** step 2 scrolls into view and is highlighted

#### Scenario: Steps with panes
- **WHEN** a frame has both `steps` and `current`
- **THEN** the problems list names the mock and frame, and the steps render

### Requirement: Animated frame steps
A `steps` frame with `play: true` SHALL render its steps in one pane, stopped on the
first step behind a Play overlay, with a Play / Pause / Replay control and one control
per step. Once played it SHALL advance automatically, once, and rest on the last step.
Leaving it (`mockup-site-player`) SHALL hold it on its current step and resume when it
is in view again; the site SHALL NOT scroll the page to bring it back. A phone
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

#### Scenario: Scrolled away mid-play
- **GIVEN** a steps player on step 2 of 4, playing
- **WHEN** the reviewer scrolls it out of view and back after 10 s
- **THEN** it shows step 2 while away and continues from step 2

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

### Requirement: Example mock ships outside the mock roots
The package's example mock SHALL live under `packages/mockup-loop/examples/`,
which is not a mock root, so a project's mock site never lists it by default.

#### Scenario: Fresh checkout
- **WHEN** the dashboard repository's mock site starts on a clean checkout
- **THEN** it does not list `2026-11-03-session-pills`

### Requirement: A pane never scrolls the reviewer's page
In an embedded pane, `focus()`, `scrollIntoView()` and `scrollIntoViewIfNeeded()` called
inside the pane SHALL NOT change the hosting page's scroll position, whether the script
runner or the mocked component calls them. Focus SHALL still land on its target, and the pane's own scroll
containers SHALL still reveal it. A top-level pane document SHALL keep native scrolling.

#### Scenario: Runner click on an off-screen target in a partly visible pane
- **GIVEN** a scripted pane whose top part, including a click target, is above the viewport
- **WHEN** the click step runs
- **THEN** the hosting page's scroll position is unchanged and the target is the pane document's `activeElement`

#### Scenario: Component focuses an element on open
- **GIVEN** a pane whose component calls `scrollIntoView()` and then `focus()` on an element when it opens, and the hosting page is scrolled so that element is off-screen
- **WHEN** the component opens on every loop
- **THEN** the hosting page's scroll position is unchanged and the element is the pane document's `activeElement`

#### Scenario: Inner scroll container still reveals its row
- **GIVEN** a pane whose component has its own scrollable list with an off-screen row
- **WHEN** the component calls `scrollIntoView()` on that row, or moves focus to it
- **THEN** the list's own scroll position changes to reveal the row, and the hosting page's scroll position is unchanged

#### Scenario: Guard runs before app setup
- **GIVEN** a project whose app module, setup or providers call `focus()` while the pane document boots
- **WHEN** an embedded pane loads
- **THEN** the hosting page's scroll position is unchanged

#### Scenario: Top-level pane keeps native scrolling
- **GIVEN** a pane document opened as a top-level page, as the headless video export does
- **WHEN** a step focuses an off-screen element
- **THEN** the pane document scrolls to reveal it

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

### Requirement: Serve is idempotent per project root
`serve_mock_site` SHALL return a live same-root site's URL, marked reused, when its `lan` covers the request and its base equals an explicit `base` (none matches any). Overlapping starts of one root, also across processes, SHALL yield one site. With `port` omitted it SHALL look for such a site first, else use the first free port in 5299-5319 and say so; if all are foreign-held it SHALL start nothing and fail naming each owner.

#### Scenario: Repeat start reuses
- **WHEN** `serve_mock_site{}` runs twice for one project while the first site is up
- **THEN** the second result carries the first site's URL and `reused: true`, and no second process starts

#### Scenario: Repeat bare start reuses a site running under a host base
- **WHEN** a site of the root runs under a host-reserved base `/preview/123/` and `serve_mock_site{}` runs without `base`
- **THEN** the result is that site's URL with `reused: true` and the reservation caveat, no restart happens and no second process starts

#### Scenario: Overlapping starts
- **WHEN** two `serve_mock_site{}` calls for one root overlap before the site is ready
- **THEN** both return the same URL and one launcher child exists

#### Scenario: Default port held by a foreign process
- **WHEN** `serve_mock_site{}` runs with `port` omitted and a foreign server holds 5299
- **THEN** the site starts on the next free port, the result names that port and the owner of 5299, and the foreign server is untouched

#### Scenario: Port range exhausted
- **WHEN** `serve_mock_site{}` runs with `port` omitted and every port in 5299-5319 is held by a foreign process
- **THEN** the tool returns an error "no free port in 5299-5319" listing each port's owner or "owner unknown" and suggesting an explicit `port` or freeing one, starts nothing, and emits no `mock-site:base-reservation` event

#### Scenario: Site of this root on another port is found
- **WHEN** `serve_mock_site{}` runs with `port` omitted, a foreign server holds 5299 and a site of the same root, started by another process, runs on 5301 and has a proof file
- **THEN** the result is that site's URL marked not owned and no second site starts

#### Scenario: Port taken between check and spawn
- **WHEN** with `port` omitted the chosen port is taken by another process after the free check and the launcher exits because the port is in use
- **THEN** the tool re-runs discovery, retries the next candidate port and succeeds, aborting the failed port's reservation signal and requesting a reservation for the new port

#### Scenario: Two processes start one root concurrently
- **WHEN** two processes call `serve_mock_site{}` for the same root at the same moment
- **THEN** one site starts and the other process adopts it, or fails with "start in progress", and no second server shares the cache

#### Scenario: Loopback request reuses a LAN site
- **WHEN** a site of the root runs with `lan: true` and `serve_mock_site{}` runs without `lan`
- **THEN** the result is the running site's URL and the LAN site is not restarted

#### Scenario: Explicit port differs from the running site
- **WHEN** a site of the root runs on 5299 and `serve_mock_site{port:5400}` runs
- **THEN** the tool returns an error naming the running port and starts nothing

#### Scenario: Owned site restarts on mismatch
- **WHEN** an owned site runs without `lan` and `serve_mock_site{lan:true}` runs, or its base differs from an explicit `base`
- **THEN** the tool stops that site once, starts it with the requested `lan` or `base`, and returns the new URL

#### Scenario: Adopted site refused on mismatch
- **WHEN** an adopted site does not match the requested `lan` or explicit `base`
- **THEN** the tool returns an error naming the mismatch and the owning process, and leaves the site running

#### Scenario: Adopted site is not stopped
- **WHEN** `serve_mock_site{}` finds a mock site of the same root started by another process, then `stop:true` is passed for it
- **THEN** the start returns that site's URL marked not owned, and the stop is refused naming the owning process

### Requirement: Adoption requires proof of identity
A mock site SHALL be adopted only when the proof file its plugin wrote for that root and port names a live process, and a direct loopback request at the file's recorded base returns this project's root identifier, that process id and that port. Discovery SHALL use the proof files, not a port sweep at an assumed base. Any other answer, including the old marker without health, SHALL make the port foreign, never adopted and never stopped.

#### Scenario: Spoofed identifier
- **WHEN** a foreign server on a busy port returns this root's identifier but no matching proof file entry exists
- **THEN** the tool treats the port as foreign and reports the owner instead of returning its URL

#### Scenario: Site under a host base is found
- **WHEN** a same-root site started by another process runs under base `/preview/123/` on 5301 with a proof file recording that base
- **THEN** the tool probes health at that base, adopts the site and returns its URL including the base, marked not owned

#### Scenario: Old site without health
- **WHEN** a busy port answers the decisions marker but has no health endpoint
- **THEN** the tool treats it as foreign

### Requirement: Reservation continuity for reused and restarted sites
Reuse and adoption SHALL request no base reservation. A restart of an owned site SHALL pass its resolved base explicitly and request none. A reused or adopted site with a host-reserved base SHALL be reported with the caveat that the reservation is held by the starting session and is not re-verified.

#### Scenario: Restart keeps the base
- **WHEN** an owned site started under a host-answered base is restarted by a mismatch, a heartbeat or a forced re-optimize
- **THEN** it serves under the same base, no reservation event is emitted and the signal is not aborted

#### Scenario: Adopted site with a base
- **WHEN** an adopted site runs under a base reserved by another process
- **THEN** the result and `status` carry the caveat that this process does not hold the reservation

### Requirement: Mock site status query
`serve_mock_site{status:true}` SHALL report, for each known site and each same-root site with a proof file: URL, root, owned or adopted, stage, uptime, a live health probe, optimizer state, the last three page errors and a current LAN URL, ending in one verdict (`starting`, `healthy`, `degraded: <reason>` or `down`). It SHALL start and stop nothing; `port` and `dir` only filter.

#### Scenario: Healthy site
- **WHEN** a site is up and `serve_mock_site{status:true}` runs
- **THEN** the result lists its URL and ends with `healthy`

#### Scenario: Degraded site
- **WHEN** the site's page reported a load error or optimizer 504s
- **THEN** the verdict line is `degraded:` with the reason and the next step

#### Scenario: Nothing running
- **WHEN** no site is known
- **THEN** the result says so and names no URL

#### Scenario: Status wins over stop
- **WHEN** `serve_mock_site{status:true, stop:true, port:5299}` runs
- **THEN** the result is the status report and nothing is stopped

#### Scenario: Filter by port
- **WHEN** two sites are known and `serve_mock_site{status:true, port:5300}` runs
- **THEN** only the site on 5300 is listed

#### Scenario: Adopted and orphaned sites listed
- **WHEN** a same-root site started by another process or by a session that has since ended answers on 5301 and has a proof file naming a live process
- **THEN** it is listed, marked not owned, with its health verdict

#### Scenario: Proof file with a dead process is ignored
- **WHEN** a same-root proof file names a process that is no longer alive (left by a killed session)
- **THEN** `status` does not list it, and the file is deleted best-effort

#### Scenario: Status during start
- **WHEN** a site is still starting and `serve_mock_site{status:true}` runs
- **THEN** it lists the stage and ends with verdict `starting`, never `down`

#### Scenario: Down site
- **WHEN** an owned site's child has exited or its probe fails twice
- **THEN** the verdict line is `down`

### Requirement: Mock site survives suspend
The extension SHALL detect a suspend (a heartbeat gap above 20 s), probe every owned site, restart one failing two consecutive probes once (the second probe one heartbeat after the first), and re-resolve the LAN address. A restart SHALL wait for port release, be capped at three per site, and on failure abort the reservation signal and report `down`. A stale LAN URL SHALL be reported by `status` with the fresh one.

#### Scenario: Site dead after resume
- **WHEN** the launcher child died during a suspend
- **THEN** the second consecutive failed probe restarts it once and `status` reports the restart

#### Scenario: Single failed probe does not restart
- **WHEN** a heartbeat gap above 20 s occurs, the first probe fails and the probe on the following tick passes
- **THEN** the site is not restarted and its failure count is reset

#### Scenario: Healthy site not restarted
- **WHEN** a heartbeat gap above 20 s occurs and the site answers its probes
- **THEN** it is not restarted

#### Scenario: Restart fails
- **WHEN** the restarted launcher cannot bind because the old process still holds the port
- **THEN** the site is reported `down` naming the holder and the reservation signal is aborted

#### Scenario: LAN address changed
- **WHEN** the machine's LAN address differs after resume
- **THEN** `status` marks the old LAN URL stale and returns the current one

### Requirement: The serve tool SHALL announce a started site to the host

The `serve_mock_site` tool SHALL emit the package event `mockup:served` with `{kind:"mock-site", port, path, pending?, signal}` once the site is ready and wait at most 2 seconds for a listener's `pending` answer. It SHALL name no host. The result SHALL give `localhost` only as "this machine only" when a host answered, and otherwise say that `localhost` is machine-local and a remote viewer needs the host's own preview facility.

#### Scenario: Host answers
- **GIVEN** a listener sets `pending` to `{shown:"canvas"}`
- **WHEN** `serve_mock_site{}` succeeds
- **THEN** the result says the site is shown by the host and labels the localhost URL "this machine only"

#### Scenario: First listener wins and silence does not wait
- **GIVEN** two listeners, the second sees `pending` already set
- **WHEN** the event is emitted
- **THEN** the first answer is used and the second does not overwrite it; with no listener the tool does not wait; a malformed answer counts as unanswered

#### Scenario: No host answers
- **WHEN** `serve_mock_site{}` succeeds and no listener answers
- **THEN** the result does not wait and says the localhost URL is local to this machine and names no host-specific tool

### Requirement: The mock site SHALL never take a tier-3 pool port

`serve_mock_site` SHALL refuse any port in the effective tier-3 range: the configured `portPool`, or the built-in default `18600-18699` when none is configured; none when it is `"off"` or invalid (tier 3 is then disabled server-side).

#### Scenario: Default pool port refused
- **GIVEN** the config has no `portPool`
- **WHEN** `serve_mock_site{port:18650}` runs
- **THEN** it fails with a reserved-port message and starts nothing

#### Scenario: Pool switched off frees the range
- **GIVEN** `portPool` is `"off"`
- **WHEN** `serve_mock_site{port:18650}` runs
- **THEN** the port is not refused as reserved

### Requirement: A failing mock part never blanks the page
A render error in one pane, frame or mock section SHALL replace only that part with an error panel naming the mock id, the frame (or pane reference) and the error message, plus a Retry control. Every other part SHALL stay rendered, and the scroll position SHALL not change. A hot update of the failing code SHALL retry the part without a page reload.

#### Scenario: One frame throws
- **GIVEN** a mock with three frames whose second frame's component throws while rendering
- **WHEN** the page opens
- **THEN** frames 1 and 3 render, frame 2 shows an error panel with the mock id, `2` and the message, and the sidebar stays usable

#### Scenario: Error during a hot update
- **GIVEN** the reviewer scrolled to frame 5 of a mock
- **WHEN** an edit to a component used by frame 5 makes it throw
- **THEN** only frame 5 shows the error panel and the scroll position is unchanged

#### Scenario: Fixed by the next edit
- **GIVEN** a frame showing an error panel
- **WHEN** the next edit fixes the component
- **THEN** the frame renders again without a page reload

#### Scenario: Pane document throws
- **WHEN** an isolated pane's content throws while rendering
- **THEN** the pane shows the error panel inside its own frame and the shell around it is unaffected

#### Scenario: Mock check reports a failing part
- **GIVEN** a mock whose frame 2 throws while rendering
- **WHEN** `mock-check <id>` runs
- **THEN** it exits non-zero naming frame 2 and the error message

### Requirement: A reload keeps the reviewer's place
After a full page reload of the shell in the same tab within 10 minutes, the site SHALL show the same mock and restore the scroll position it had, once that mock's section has rendered, instead of scrolling to the reference in the address. When no reference is in the address, the site SHALL record the shown mock's page reference in it without adding a history entry. Where browser storage is unavailable, the site SHALL skip restoring without failing.

#### Scenario: Reload restores scroll
- **GIVEN** the reviewer at scroll position 2400 on mock `A`
- **WHEN** the page reloads
- **THEN** it shows mock `A` at scroll position 2400

#### Scenario: Default mock pinned
- **GIVEN** the site opened without a reference, showing the newest mock `A`
- **WHEN** a newer mock `B` is added and the page then reloads
- **THEN** the address ends in `#A` and the page shows `A`

#### Scenario: Reload at a deep reference
- **GIVEN** the address is `#A/3/proposed/2` and the reviewer scrolled 1500 px below that ring
- **WHEN** the page reloads
- **THEN** the page is at the scroll position it had, not at the ring

#### Scenario: Reload after a dependency re-bundle retry
- **GIVEN** the reviewer at scroll position 1800 on mock `A`
- **WHEN** the site's load-failure recovery reloads the page with its retry marker
- **THEN** the page shows `A` at scroll position 1800

#### Scenario: Default pin is followed
- **GIVEN** the site opened without a reference, showing the newest mock `A`
- **WHEN** a newer mock `B` is added in place, without reload
- **THEN** the page keeps showing `A`

### Requirement: Pane runtime starts once per document
A pane document SHALL run at most one script runner and one fixture/clock installation for its whole life, including across hot updates of the mock or the site shell and a Retry of the pane's content after a render error; the pane SHALL keep responding to its controls throughout.

#### Scenario: Mock edited while a pane plays
- **GIVEN** a scripted pane playing step 3 of 6
- **WHEN** the mock's `mock.tsx` is edited and hot-updated
- **THEN** the pane shows the edited content with exactly one pointer and one caption, and its step bar still answers Pause, Replay and step segments

#### Scenario: Retry after a pane render error
- **GIVEN** a scripted pane whose content threw and shows the error panel
- **WHEN** the reviewer fixes the component and activates Retry, then activates Replay
- **THEN** the content renders and the script replays from step 1 with one pointer

### Requirement: Pane work is bounded
The site SHALL not do periodic or per-frame work while nothing changes: no timer polling of pane heights, no per-frame spotlight tracking once its target has stopped moving or while its pane is held, and at most one batched ring-line measurement per animation frame per document. Lazy pane documents SHALL mount one at a time in idle periods, nearest to the viewport first, except a non-scripted pane a reference navigates to, which mounts at once.

#### Scenario: Idle spotlight at rest
- **GIVEN** a pane resting on its final `spot` step with nothing moving
- **WHEN** 5 s pass
- **THEN** the spotlight reports that it is not tracking and still marks its target

#### Scenario: Spotlight follows a moving target
- **WHEN** a panel slides the spotlight's target to a new place
- **THEN** the spotlight follows it and stops tracking once it settles

#### Scenario: Target moved by a sibling
- **WHEN** text inserted above the spotlight's target moves it down without resizing the pane
- **THEN** the spotlight follows the target to its new place

#### Scenario: Section stays mounted on an update
- **GIVEN** mock `A` shown with a pane playing
- **WHEN** another mock is added and `A`'s thumbnail index is refetched
- **THEN** `A`'s section never unmounts and the pane keeps playing

#### Scenario: Pane height follows a CSS transition
- **WHEN** a panel inside a pane expands over a 300 ms height transition
- **THEN** the shell's pane frame ends at the expanded height without a scrollbar inside the pane

#### Scenario: Pane height follows text changes
- **WHEN** text inside an absolutely positioned element of a pane grows so the pane content gets taller
- **THEN** the shell's pane frame grows to the new height without a scrollbar inside the pane

#### Scenario: Animated canvas with rings
- **GIVEN** a canvas with 6 rings whose content changes class on every animation frame
- **WHEN** the animation runs for 1 s
- **THEN** ring lines are measured at most once per frame for all 6 rings together

#### Scenario: Scrolling past many lazy panes
- **WHEN** the reviewer scrolls so that 6 lazy pane documents come near the viewport at once
- **THEN** they mount one after another, the one nearest the viewport first

#### Scenario: Deep link into a lazy pane
- **WHEN** the site opens at a reference to a ring inside a lazy non-scripted pane far below the viewport
- **THEN** that pane mounts before other queued panes and the ring is scrolled into view and highlighted
