# auto-canvas Specification

## Purpose
TBD - created by archiving change auto-canvas. Update Purpose after archive.

## Requirements

### Requirement: Shared renderability table

The extension→`RendererKind` mapping SHALL live in `packages/shared` (as `RENDERER_BY_EXT`),
consumed by BOTH the client `dispatchPreview` and the server-side canvas detector. `shared`
SHALL NOT import client code. Adding a renderer extension SHALL make it canvas-eligible without
editing the detector.

#### Scenario: Client and detector agree on renderability
- **WHEN** a file extension maps to a non-`fallback` `RendererKind`
- **THEN** both `dispatchPreview` (client) and the canvas detector (server) classify it via the
  same shared `RENDERER_BY_EXT` entry
- **AND** neither package imports the other to obtain it

#### Scenario: Non-renderable extension is not a candidate
- **WHEN** a tool writes a support file (`.css`, `.json`, `.lock`, `.ts`)
- **THEN** the detector's renderability gate returns no candidate for it

### Requirement: Detect classifier is a pure shared function taking cwd

The dashboard SHALL provide `detectCanvasIntent(toolName, args, cwd) → CanvasCandidate | null`,
a pure function. It SHALL classify `write`/`edit` calls by `args.path` and SHALL NOT parse
`bash` command strings for file paths. `cwd` SHALL be supplied from server session state, never
from model-supplied input.

#### Scenario: Write of a renderable file yields a candidate
- **GIVEN** a session whose `cwd` is `/home/u/proj`
- **WHEN** the agent runs `Write` with `path = "report.md"`
- **THEN** `detectCanvasIntent` returns a DOC candidate resolving to
  `{ kind: "file", cwd: "/home/u/proj", path: "report.md" }`

#### Scenario: Bash command string is not path-parsed
- **WHEN** the agent runs `bash` with `command = "pandoc in.md -o out.pdf"`
- **THEN** `detectCanvasIntent` returns `null` (bash/skill outputs reach the canvas only via the `canvas()` declare-tool)

### Requirement: Per-turn accumulation with unconditional buffer reset

The server SHALL accumulate canvas candidates per session per turn at the same event-wiring call
site as `detectOpenSpecActivity`, mirroring its `replayingSessions` skip and `queue_state` skip.
At `agent_end` it SHALL flush via `selectCanvasTarget` and then reset the candidate buffer. The
buffer reset SHALL occur on every turn boundary — `agent_end` AND abort/termination — and SHALL
NOT be tied to the guarded OpenSpec-state clear (which is skipped on turns without OpenSpec
activity), so candidates never leak across turns.

#### Scenario: Replayed events do not drive the live canvas
- **GIVEN** a session whose events are being replayed (`replayingSessions.has(sessionId)`)
- **WHEN** a replayed `write` event passes through event-wiring
- **THEN** no canvas candidate is accumulated and no canvas opens

#### Scenario: Buffer resets on a non-OpenSpec turn
- **GIVEN** a turn that writes `report.md` (no OpenSpec activity, so the guarded OpenSpec clear is skipped)
- **WHEN** the turn ends at `agent_end`
- **THEN** the candidate buffer is reset regardless
- **AND** the next turn does not inherit stale candidates

#### Scenario: Aborted turn does not leak candidates
- **GIVEN** a turn that writes `draft.md` and is then aborted
- **WHEN** the abort/termination fires (no `agent_end` settle)
- **THEN** the candidate buffer is reset without settling
- **AND** a subsequent write-less turn does not adopt `draft.md` as its canvas

### Requirement: Target selection priority

`selectCanvasTarget(candidates)` SHALL choose by priority `DECLARE > DOC`, breaking DOC ties by
recency (newest file). Server targets arrive only as DECLARE (servers are declare-only). When a
DECLARE candidate is present it SHALL be used and all detected DOC candidates and the type
registry SHALL be ignored.

#### Scenario: Declare overrides detection
- **GIVEN** a turn that writes `a.md`, `b.svg`, and calls `canvas({ target: { kind:"file", path:"report.md" } })`
- **WHEN** `selectCanvasTarget` runs at turn end
- **THEN** the canvas target is `report.md`, ignoring `a.md` and `b.svg` and the registry

#### Scenario: No declare uses newest DOC
- **GIVEN** a turn that writes `intro.md` then `report.md`, no `canvas()` call
- **WHEN** `selectCanvasTarget` runs
- **THEN** the DOC candidate `report.md` (newest) wins

### Requirement: Detection reads write/edit paths only; other outputs need declare

Auto-detection SHALL read `args.path` from `write`/`edit` tool calls only. It SHALL NOT perform a
filesystem scan, SHALL NOT parse `bash` command strings, SHALL NOT scrape tool result text for
paths, and SHALL NOT consult `.gitignore`. Renderable outputs produced by bash- or skill-driven
tools (`nano-banana`/imagegen, `pandoc`, converters, `serve_mockup`) SHALL reach the canvas via
the `canvas()` declare-tool, not detection.

#### Scenario: Directly-written gitignored deliverable is detected
- **WHEN** a `write` call has `path = "dist/report.pdf"` and `dist/` is gitignored
- **THEN** it becomes a DOC candidate (gitignore not consulted)

#### Scenario: Concurrent sibling session is not misattributed
- **GIVEN** two sessions sharing a `cwd`
- **WHEN** session B writes `b.pdf`
- **THEN** session A (reading only A's own tool args) does not surface `b.pdf`

#### Scenario: Bash-produced file is not auto-detected
- **WHEN** a bash call runs `pandoc in.md -o out.pdf`
- **THEN** detection surfaces no candidate; the deliverable reaches the canvas only if the agent calls `canvas()`

### Requirement: canvas() declare-tool normalizes into a real ViewTarget

The dashboard SHALL expose a `canvas({ target, mode?, title?, section? })` tool **registered in
the bridge extension (`packages/extension`, the `pi.registerTool` surface)** — not server-side —
so pi can call it and its call forwards on the tool-event stream the server observes. It SHALL
return a trivial `{ ok: true }` ack; the result SHALL NOT be relied upon to be stripped from pi's
history. The `target` input is a convenience shape normalized server-side into a real
`ViewTarget`: `file.path` + server-supplied session `cwd` → `{ kind:"file", cwd, path }`;
a non-loopback `url` passes through as a `ViewTarget`. A `server.port` target, and a `url` whose host
is loopback, SHALL NOT be converted to a `ViewTarget`; each SHALL route directly to the server
chip path (a URL keeps its path for the open after the tap), bypassing `selectCanvasTarget`. A model-supplied `cwd` or traversal path, or a rejected declare,
SHALL return an error result — NOT `{ ok: true }`; the ack SHALL claim success only when the
dashboard accepted the declare.

#### Scenario: Tool registers in the bridge extension
- **WHEN** the dashboard bridge extension loads
- **THEN** it registers a `canvas` tool via `pi.registerTool` so the agent can call it
- **AND** the server drives the canvas by observing the forwarded `canvas` tool call, not by registering the tool itself

#### Scenario: File target gets server cwd
- **WHEN** the agent calls `canvas({ target: { kind:"file", path:"report.md" } })` in a session with `cwd=/home/u/proj`
- **THEN** the normalized target is `{ kind:"file", cwd:"/home/u/proj", path:"report.md" }`

#### Scenario: Traversal path rejected with an error ack
- **WHEN** the agent calls `canvas({ target: { kind:"file", path:"../../etc/passwd" } })`
- **THEN** the server rejects it, no canvas opens outside the session cwd
- **AND** the tool returns an error result, not `{ ok: true }`

#### Scenario: Server target is dashboard-probed for loopback
- **WHEN** the agent calls `canvas({ target: { kind:"server", port: 5173 } })`
- **THEN** the dashboard itself probes `127.0.0.1:5173` (never trusting an announced host) and routes through the confirm-chip path, not an auto-open

#### Scenario: Last declare wins within a turn
- **WHEN** the agent calls `canvas()` twice in one turn with different targets
- **THEN** both the eager-open and the turn-end settle resolve to the last declared target

#### Scenario: Loopback URL declare routes to the chip
- **WHEN** the agent calls `canvas({ target: { kind:"url", url:"http://127.0.0.1:5173/app" } })`
- **THEN** no auto-open occurs and a confirm chip carrying port 5173 and path `/app` surfaces

### Requirement: Canvas-type registry gates DETECT only, default all-on

The dashboard SHALL define `canvasTypes: Record<RendererKind, boolean>` over the 8 non-`fallback`
kinds, defaulting every kind to `true`. Effective value SHALL be
`{ ...DEFAULT, ...global.canvasTypes, ...project.canvasTypes }` read from
`~/.pi/agent/settings.json#dashboard.canvasTypes` (global) and `<cwd>/.pi/settings.json#dashboard.canvasTypes`
(project). The registry SHALL gate DETECT candidates only; `canvas()` and manual `/view`/click
SHALL bypass it. There SHALL be no separate server toggle (servers are declare-only; declares bypass the registry).

#### Scenario: Absent config auto-canvases every renderable kind
- **GIVEN** no `canvasTypes` in either settings file
- **WHEN** the agent writes a renderable file
- **THEN** it auto-canvases (all kinds default on)

#### Scenario: Project disables a kind for detection only
- **GIVEN** project settings `{ canvasTypes: { image: false } }`
- **WHEN** the agent writes `chart.png`
- **THEN** no auto-canvas fires
- **AND** the user can still open `chart.png` manually via `/view` or a link click

#### Scenario: Declare bypasses the registry
- **GIVEN** project settings `{ canvasTypes: { image: false } }`
- **WHEN** the agent calls `canvas({ target: { kind:"file", path:"chart.png" } })`
- **THEN** the canvas opens `chart.png` despite the registry disabling image detection

### Requirement: Auto-opened file documents carry a restrictive CSP

The dashboard SHALL apply a restrictive Content-Security-Policy (blocking external subresources)
to any auto-opened agent-authored file-kind document (svg, md, pdf opened via the
DOC-detect path without a user click), so auto-open egress does not exceed the existing manual
click-to-open flow, and it SHALL ship with auto-open rather than later. An auto-opened `.html`
document SHALL instead be served as a live-server static target under the restricted
preview-egress policy: external origins are blocked unless granted for that preview or its
project, and scripts run only while the dashboard is reachable from this machine alone. The CSP SHALL NOT apply to `canvas()` URL or youtube declares, which render a live
URL and are egress-equal to a manual URL open.

#### Scenario: Auto-opened HTML cannot beacon out
- **GIVEN** an agent-written `.html` containing `<img src="http://attacker/beacon">`
- **WHEN** the canvas auto-opens it
- **THEN** the external subresource is blocked by the preview's content security policy

#### Scenario: Auto-opened HTML loads a granted CDN
- **GIVEN** `https://cdn.tailwindcss.com` is granted for the session's project
- **WHEN** the canvas auto-opens an agent-written `.html` that loads it
- **THEN** the CDN loads and the page renders styled

#### Scenario: URL declare renders normally
- **WHEN** the agent calls `canvas({ target: { kind:"url", url:"https://youtu.be/abc" } })`
- **THEN** the URL renders without the document CSP (egress-equal to a manual URL open)

### Requirement: Auto-open drives the split-workspace surface without disrupting the reader

On desktop/tablet the auto-canvas driver SHALL open the winning target through the
existing split-workspace openers (`openInSplit` for non-HTML file targets, a static live-server
target for `.html` file targets, `openUrlTarget` for generic non-loopback urls). Loopback urls never
auto-open; they surface the confirm chip. The auto-open SHALL be
**non-disruptive**: it SHALL reveal `split` only when the current mode is `closed`;
when the editor is already shown (`split` or `full`) it SHALL leave the mode
unchanged, add the target's tab **without** changing the active tab, mark it
**unread**, and play a one-time highlight — for all target kinds. When the target's tab is
already open and only the canvas version changed, the driver SHALL NOT open another tab: a
background tab SHALL reload, and the active tab SHALL keep its content and offer a reload. On mobile the
driver SHALL NEVER yank chat; it SHALL surface a tap-to-open chip. A target withheld by
the mobile gate SHALL NOT count as delivered: when the viewport later grows to
desktop/tablet, the driver SHALL auto-open that same pending target (same version)
without requiring a new canvas write. The chip tap is a
**user** action and SHALL be **foreground** (activates the tab), even though the
auto-open path that shares its handler is background.

#### Scenario: Auto-open from closed reveals the split
- **GIVEN** `closed` mode (chat only) on desktop
- **WHEN** the session's canvas target changes to a renderable file
- **THEN** the mode becomes `split` and the file opens as the active tab

#### Scenario: Auto-open while reading is silent
- **GIVEN** `split` or `full` mode on desktop with a tab being read
- **WHEN** the session's canvas target changes to a different file
- **THEN** the mode is unchanged
- **AND** the active tab is unchanged
- **AND** the canvas target's tab is added, marked unread, with a one-time highlight

#### Scenario: HTML file target opens as a served page
- **GIVEN** desktop and an agent-written `mockups/a/index.html` linking `./style.css`
- **WHEN** the canvas target changes to that file
- **THEN** it opens in a live-server tab with the stylesheet applied

#### Scenario: Second file under the same root gets its own tab
- **GIVEN** `split` mode with `mockups/a/index.html` open and active
- **WHEN** the canvas target changes to `mockups/a/settings.html`
- **THEN** a new tab is added for `settings.html` and the active tab still shows `index.html`

#### Scenario: Version bump reloads a background tab
- **GIVEN** a canvas target open in a tab that is not active
- **WHEN** the same target is declared again with a higher version
- **THEN** that tab's content reloads and no second tab is opened

#### Scenario: Version bump does not disturb the reader
- **GIVEN** the user is viewing the canvas target's tab
- **WHEN** the same target is declared again with a higher version
- **THEN** the content is unchanged and a reload is offered

#### Scenario: Mobile still surfaces a chip
- **GIVEN** a mobile viewport (`<768w` OR `<600h`)
- **WHEN** the canvas target changes
- **THEN** no pane is yanked and a tap-to-open chip is shown

#### Scenario: Target withheld on mobile opens when the viewport grows
- **GIVEN** a canvas target delivered while the viewport is mobile (chip shown, nothing opened)
- **WHEN** the viewport grows to desktop or tablet with the same target and version
- **THEN** the driver auto-opens that target (background semantics) without a new canvas write
- **AND** an already-opened target is not re-opened by unrelated re-renders

#### Scenario: Tapping the chip activates (foreground), not silent
- **GIVEN** the mobile tap-to-open chip is shown
- **WHEN** the user taps it
- **THEN** the target opens and becomes the active tab (foreground)
- **AND** it is not left unread — the shared `useOpenTarget` handler passes
  foreground intent for the chip tap while the auto-open effect passes background

### Requirement: Canvas chip tray sits in the chat column above the composer dock

The canvas chip tray (server chip and mobile tap-to-open chip) SHALL render in a content-height slot inside the live session's chat column, directly above the composer dock (or directly above the composer card when no dock renders). The slot SHALL take no height while no chip exists. A chip appearing, changing or disappearing SHALL NOT move the header, toolbar, dock or composer; the transcript's viewport height MAY change by the chip's own height, and a transcript the user has scrolled away from the bottom SHALL keep its scroll position while a chip appears or disappears. The tray SHALL stay within the composer's horizontal extent (the dock's, or the composer card's when no dock renders), SHALL NOT overlap the transcript, its scrollbar, the editor pane, the dock or the dock's Hide handle, and SHALL truncate long labels rather than widen. The slot's chips SHALL be reachable by assistive technology (the slot SHALL NOT be hidden from the accessibility tree). A frozen (overlay-underlay) session view SHALL NOT provide the slot. When no live composer is mounted, or the chat pane is hidden because the editor is in full-width mode, the tray SHALL rest as a fixed overlay at the viewport's bottom-right inset, clear of the device safe-area inset, never wider than the viewport minus its inset, stacked below composer popovers, dialogs and toasts, with only the chips receiving pointer input and the tray's empty area letting pointer events through to the content beneath.

#### Scenario: Chip appearing does not move the toolbar
- **GIVEN** a desktop session view with no canvas chip
- **WHEN** the session's canvas state gains a server chip
- **THEN** the header and toolbar bounding boxes are unchanged
- **AND** the chip is visible directly above the composer dock

#### Scenario: Tray follows a growing composer stack
- **GIVEN** a server chip is shown above the composer stack
- **WHEN** the stack grows (multi-line draft or a queued follow-up row)
- **THEN** the chip's bottom edge stays above the stack's top edge

#### Scenario: A frozen underlay never anchors the tray
- **GIVEN** a server chip is shown for a session
- **WHEN** a route-backed overlay dialog is open over a frozen copy of that session view
- **THEN** the tray is not placed in the frozen copy's composer column
- **AND** the dialog paints above the tray

#### Scenario: Tray does not flash before it is positioned
- **GIVEN** a live composer stack is mounted
- **WHEN** a chip first appears
- **THEN** the tray is never visible at a position that overlaps the composer stack

#### Scenario: Tray stays above the soft keyboard
- **GIVEN** a mobile viewport with a chip shown
- **WHEN** the soft keyboard opens and shrinks the visual viewport
- **THEN** the chip stays visible above the composer stack

#### Scenario: Composer popover paints above the tray
- **GIVEN** a server chip is shown
- **WHEN** the user opens the composer's model selector
- **THEN** the popover is painted above the chip

#### Scenario: Tray clears the dock's Hide handle
- **GIVEN** a server chip is shown above a dock that offers a Hide handle
- **WHEN** the layout settles
- **THEN** the tray's bounding box does not intersect the Hide handle's bounding box

#### Scenario: Slot chips are reachable by role
- **GIVEN** a server chip is shown in the slot
- **WHEN** the accessibility tree is read
- **THEN** the chip's link or button is exposed by role and name, not hidden

#### Scenario: Fallback overlay stacks below toasts
- **GIVEN** a chip is shown in the no-live-composer fallback overlay
- **WHEN** a toast is shown
- **THEN** the toast is painted above the tray

#### Scenario: Empty tray area does not block clicks
- **GIVEN** a chip is shown in the no-live-composer fallback overlay
- **WHEN** the user clicks content beneath the tray's empty area
- **THEN** the click reaches that content

#### Scenario: Tray stays inside the chat column with the editor open
- **GIVEN** a desktop session with the editor pane open beside the chat and a server chip shown
- **WHEN** the layout settles
- **THEN** the tray's bounding box lies within the chat column and does not intersect the editor pane

#### Scenario: Tray does not cover the transcript or scrollbar
- **GIVEN** a server chip is shown and the chat is pinned to the bottom
- **WHEN** the layout settles
- **THEN** the tray's bounding box does not intersect the transcript's last rendered row nor the chat scrollbar
- **AND** the tray's horizontal extent lies within the composer's horizontal extent

#### Scenario: Newest message stays readable above the chip on mobile
- **GIVEN** a mobile viewport with a chip shown and the chat pinned to the bottom
- **WHEN** the layout settles
- **THEN** the last message's bottom edge is above the tray's top edge

#### Scenario: Long label truncates instead of widening
- **GIVEN** a server chip whose title plus URL is longer than the dock width
- **WHEN** the chip renders
- **THEN** the label is truncated and the chip is no wider than the dock

#### Scenario: Long server path truncates instead of overflowing
- **GIVEN** a server chip whose declared path makes its address longer than the dock width
- **WHEN** the chip renders
- **THEN** the address is truncated and the chip is no wider than the dock

#### Scenario: Chip stays reachable in full-editor mode
- **GIVEN** a server chip is shown and the editor is in full-width mode (chat pane hidden)
- **WHEN** the layout settles
- **THEN** the chip is visible as the fixed bottom-right overlay
- **AND** returning to split mode places it in the slot above the dock again

#### Scenario: Mobile tap-to-open chip floats too
- **GIVEN** a mobile viewport with a pending canvas file target
- **WHEN** the tap-to-open chip is shown
- **THEN** it appears in the slot above the composer without covering the transcript or shifting the header
- **AND** tapping it still opens the target in the foreground

#### Scenario: Chip appearing does not yank a scrolled-up transcript
- **GIVEN** a transcript the user has scrolled up away from the bottom
- **WHEN** a server chip appears or disappears
- **THEN** the transcript's scroll position is unchanged

#### Scenario: Composer stays fully visible on a short pane with two chips
- **GIVEN** a 375×320 viewport with both the mobile tap-to-open chip and the server chip shown
- **WHEN** the layout settles
- **THEN** the composer card's bounding box lies within the chat pane's bounding box
- **AND** the transcript MAY shrink to its minimum bound to make room

### Requirement: canvas() guidance steers local servers to loopback URLs

The `canvas` tool's model-facing guidance SHALL instruct the agent to declare a local server by its localhost URL (`http://localhost:<port>/…`) and never by a LAN or IP address, and to declare a local HTML file as a file target. It SHALL also instruct the agent to declare a loopback server it started, and not to rely on a pasted `localhost` link when the user may be viewing remotely. The dashboard's loopback-only routing SHALL be unchanged.

#### Scenario: Guidance present in the tool definition
- **WHEN** the bridge registers the `canvas` tool
- **THEN** its guidelines state that local servers are declared by localhost URL, not LAN or IP URLs
- **AND** that a local HTML file is declared with `kind:'file'`
- **AND** that a started loopback server is declared instead of pasting a `localhost` link for a remote user

### Requirement: Server chip label is capped and the in-column tray aligns to the dock inset

The server chip's label SHALL be capped to at most 32ch with an ellipsis, and the address SHALL render as secondary text `127.0.0.1:<port><path>`. In the in-column slot the tray SHALL align to the slot's left edge (the dock's `mx-5` inset); the fixed no-composer fallback SHALL stay bottom-right.

#### Scenario: Long page title is capped
- **GIVEN** a server chip titled "Saját jóváhagyó csoportok — A + C — a very long page title" on port 57783
- **WHEN** the chip renders in the slot
- **THEN** the label text SHALL be truncated at no more than 32ch
- **AND** the address `127.0.0.1:57783` SHALL remain fully visible
- **AND** the full title SHALL be available in the chip's tooltip and accessible name

#### Scenario: Chip aligns to the dock inset
- **GIVEN** a server chip in the in-column slot above the dock
- **THEN** the chip's left edge SHALL equal the slot's left edge (the dock's left inset)
- **AND** the chip SHALL NOT be right-aligned

#### Scenario: Fallback overlay stays bottom-right
- **GIVEN** a server chip with no live composer slot
- **THEN** the chip SHALL render in the fixed bottom-right safe-area overlay
#### Scenario: Root or absent path is omitted from the address
- **GIVEN** a server chip on port 57783 whose path is `/` or absent
- **THEN** the visible address SHALL be `127.0.0.1:57783` with no trailing `/`
- **AND** the tooltip and accessible name SHALL end at the same address (`<title> — 127.0.0.1:57783` followed by the probe hint)

#### Scenario: Address never truncates, accessible name carries the title
- **GIVEN** a server chip with a long title and path
- **THEN** the `127.0.0.1:<port>` part SHALL NOT shrink and only the path (then the label) SHALL truncate
- **AND** the tooltip and accessible name SHALL be `<title> — 127.0.0.1:<port><path>` followed by the existing probe hint ("Tap to probe 127.0.0.1 and open a restricted preview")

### Requirement: A bridge announcement SHALL surface the server chip

The bridge MAY send `canvas_server_declare {requestId, port, path?, title?}` for a server a serve tool started. The server SHALL take the session from the connection, re-validate `port` and `path`, refuse a dashboard-own or pool port, surface the same confirm chip as a `canvas` server declare without any probe, and answer `canvas_server_declare_result {requestId, ok}`.

#### Scenario: Announcement surfaces a chip
- **WHEN** the bridge sends `canvas_server_declare` for port 5299 with path `/`
- **THEN** a chip for port 5299 surfaces, no fetch or probe is made, and the result is `ok: true`

#### Scenario: Refused port
- **WHEN** the announced port is the dashboard's own or a pool port
- **THEN** no chip surfaces and the result is `ok: false`

### Requirement: A repeated or late announcement SHALL be harmless

A repeated `canvas_server_declare` for the same session and port SHALL keep one chip, refresh its `path` and `title`, and answer `ok: true`. The bridge SHALL wait at most 1500 ms for the result and ignore a later one.

#### Scenario: Re-announce refreshes the existing chip
- **GIVEN** a chip for port 5299 already surfaced for the session
- **WHEN** the bridge sends `canvas_server_declare` again for port 5299 with a different `path` or `title`
- **THEN** exactly one chip for port 5299 remains, carrying the new `path` and `title`, and the result is `ok: true`

#### Scenario: Late result is ignored
- **GIVEN** the server answers `canvas_server_declare_result` after 1500 ms
- **WHEN** the bridge's wait has already ended
- **THEN** the announcement is treated as unanswered and the late result changes nothing in the tool result
