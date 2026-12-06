# mockup-loop-preview-and-capture Specification

## Purpose

Provide a zero-dependency static-HTTP preview of a mockup directory reachable from localhost and, with `lan:true`, the LAN (for phone-based responsive review), and a Playwright-backed multi-width screenshot capture that returns file paths plus a scoring rubric, degrading gracefully to install guidance when Playwright is absent.

## Requirements

### Requirement: Serve a mockup directory over static HTTP

The `serve_mockup` tool SHALL serve the files of a directory over HTTP bound to `127.0.0.1`, or to `0.0.0.0` only when called with `lan: true`. `dir` SHALL resolve, through its real path, to the session working directory or below. Every returned URL SHALL carry a random per-server path token. Its result text SHALL tell the agent to show the local URL to the user, name no host-specific tool, and state that the server is loopback-only unless `lan: true`. The capability Purpose's LAN reachability holds only with `lan: true`.

#### Scenario: Start a server on an ephemeral port

- **WHEN** `serve_mockup` is called with `dir` and no `port`
- **THEN** it resolves the directory, binds an HTTP server on host `127.0.0.1` on a free ephemeral port
- **AND** it returns `local: http://localhost:<port>/<token>/` using the actual bound port and no LAN URL
- **AND** it registers the running server keyed by that port so it can be stopped later

#### Scenario: Start a server on a fixed port

- **WHEN** `serve_mockup` is called with `dir` and a `port`
- **THEN** it binds the HTTP server on host `127.0.0.1` on that port and returns the localhost URL for it

#### Scenario: Result says to show the localhost URL to the user

- **WHEN** `serve_mockup` starts a server
- **THEN** its result text says to show the local URL to the user, and names no host-specific tool

#### Scenario: No LAN IPv4 address is available

- **WHEN** `serve_mockup` is called with `lan: true` and no non-internal IPv4 network interface is found
- **THEN** the LAN URL is reported as `(no LAN IPv4 detected)` while the localhost URL is still returned

#### Scenario: Start requested without a directory

- **WHEN** `serve_mockup` is called without `stop` and without `dir`
- **THEN** it returns an error stating a directory is required to start a server

#### Scenario: Directory does not exist or is not a directory

- **WHEN** `serve_mockup` is called with a `dir` that does not exist or is not a directory
- **THEN** it returns an error naming the resolved path and does not start a server

#### Scenario: LAN exposure is an explicit opt-in

- **WHEN** `serve_mockup` is called with `dir` and `lan: true`
- **THEN** it binds `0.0.0.0` and returns both the localhost URL and a LAN URL, each carrying the token

#### Scenario: Directory outside the session working directory

- **WHEN** `serve_mockup` is called with a `dir` whose real path is outside the session working directory, including through a symlink
- **THEN** it returns an error naming the working directory and does not start a server

### Requirement: Static file resolution and safety

The static server SHALL serve only requests whose path begins with its token segment, resolve request paths within the served root, serve `index.html` for directories, set content types by extension, disable caching, and reject traversal escapes, dotfile segments and symlinks whose real target is outside the real root. After the token check, a loopback-bound server SHALL answer `421` to any `Host` other than `localhost`, `127.0.0.1` or `[::1]` (host part case-insensitive) with its own port. A malformed request path SHALL be `400`.

#### Scenario: Request resolves to a directory

- **WHEN** a request path resolves to a directory inside the root
- **THEN** the server serves `index.html` from that directory

#### Scenario: Requested file is missing

- **WHEN** a request resolves to a path that does not exist
- **THEN** the server responds `404` with a not-found message for the requested path

#### Scenario: Path traversal escape attempt

- **WHEN** a request path resolves outside the served root
- **THEN** the server responds `403 Forbidden` and does not serve the file

#### Scenario: Serve a known file type

- **WHEN** a request resolves to an existing file
- **THEN** the server responds `200` with a `content-type` chosen by the file extension (defaulting to `application/octet-stream` for unknown types) and a `cache-control: no-store` header, then streams the file body

#### Scenario: Missing or wrong token

- **WHEN** a request path does not begin with `/<token>/`
- **THEN** the server responds `404` and serves nothing
- **AND** a root-relative asset reference such as `/style.css` is such a request, so mockups SHALL use relative links

#### Scenario: Dotfile segment

- **WHEN** a request path has a segment starting with `.`
- **THEN** the server responds `404` and does not serve the file

#### Scenario: Symlink escaping the root

- **GIVEN** a symlink inside the root whose real target is outside the real root
- **WHEN** it is requested
- **THEN** the server responds `403 Forbidden` and does not serve the target

#### Scenario: Dot-dot segment

- **WHEN** a request path contains a `..` segment that escapes the served root
- **THEN** the server responds `403 Forbidden`
- **AND** a `..` that stays inside the root, like any other segment starting with `.`, is answered `404`

#### Scenario: Malformed request path

- **WHEN** a request path decodes to a NUL byte or contains an invalid percent escape (`%zz`, a lone `%`)
- **THEN** the server responds `400` with no internal error text and serves nothing

#### Scenario: Unresolvable symlink target

- **WHEN** a request resolves through a symlink loop or a dangling link
- **THEN** the server responds `404`
- **AND** when the real path cannot be read (for example `EACCES`) it responds `403 Forbidden`

#### Scenario: Host spellings on a loopback server

- **WHEN** a loopback-bound server receives a valid-token request with `Host: LOCALHOST:<port>`
- **THEN** it serves the file
- **AND** a missing `Host`, `localhost` without a port, `localhost.:<port>` or `127.0.0.2:<port>` is answered `421`

#### Scenario: Wrong token and wrong Host

- **WHEN** a loopback-bound server receives a request with a wrong token and `Host: evil.example:<port>`
- **THEN** the server responds `404`, not `421`

#### Scenario: Rebound Host header on a loopback server

- **WHEN** a loopback-bound server receives a request with `Host: evil.example:<port>`
- **THEN** the server responds `421` and serves nothing

### Requirement: Stop a running preview server

The `serve_mockup` tool SHALL stop a previously started server identified by its port when called with `stop: true`.

#### Scenario: Stop an existing server

- **WHEN** `serve_mockup` is called with `stop: true` and a `port` that maps to a running server
- **THEN** it closes that server, removes it from the registry, and reports it was stopped on that port

#### Scenario: Stop without a port

- **WHEN** `serve_mockup` is called with `stop: true` and no `port`
- **THEN** it returns an error stating a port is required to stop a server

#### Scenario: Stop a port with no running server

- **WHEN** `serve_mockup` is called with `stop: true` and a `port` that has no registered server
- **THEN** it reports that no mockup server is running on that port

### Requirement: Capture multi-width screenshots with a scoring rubric

The `score_mockup` tool SHALL capture full-page screenshots of a running mockup URL at multiple viewport widths using Playwright and return the file paths together with a scoring rubric.

#### Scenario: Capture at default widths

- **WHEN** `score_mockup` is called with a `url` and no `widths`
- **THEN** it captures screenshots at the default widths `375`, `768`, and `1440`

#### Scenario: Capture at custom widths

- **WHEN** `score_mockup` is called with a non-empty `widths` array
- **THEN** it captures screenshots at exactly those widths instead of the defaults

#### Scenario: Screenshots are written and paths returned

- **WHEN** Playwright is available and capture runs
- **THEN** it launches Chromium, and for each width opens a context with that viewport width and height `900`, navigates to the URL, and writes a full-page PNG named `mockup-<width>.png`
- **AND** the PNGs are written to the provided `outDir` or to a freshly created temp directory when none is given
- **AND** it returns the list of written file paths appended with the scoring rubric

#### Scenario: Generic vs design-system rubric

- **WHEN** `score_mockup` is called without a `system`
- **THEN** the returned rubric is the generic checklist (contrast, responsive, hierarchy, spacing, token fidelity, anti-slop, console)
- **AND WHEN** a valid `system` preset id is supplied, the returned rubric is that preset's PASS/FAIL boolean checklist instead

#### Scenario: Capture failure during screenshotting

- **WHEN** Playwright is available but the capture throws an error
- **THEN** it returns the capture error message together with the scoring rubric

### Requirement: Graceful fallback when Playwright is absent

When the headless browser library cannot be loaded, `score_mockup` SHALL return install guidance and manual-capture instructions instead of failing, including the rubric and the widths to capture. When the library loads but its pinned browser build is not installed, `score_mockup` (and scripted-frame video export) SHALL try the browser builds present in the library's browser cache, newest first, until one launches. It SHALL report which build it used, and return install guidance only when no cached build launches.

#### Scenario: Playwright not installed

- **WHEN** `score_mockup` runs and the headless browser library (or its browser entry) cannot be imported
- **THEN** it returns text instructing the user to install the library and its browser, suggests capturing manually at the requested widths, and includes the scoring rubric
- **AND** it does not attempt to launch a browser

#### Scenario: Pinned browser build missing, another build installed

- **WHEN** the library loads, its pinned browser build is absent, and another build in the browser cache launches
- **THEN** `score_mockup` captures the screenshots with that build and names it in its result

#### Scenario: No cached build launches

- **WHEN** the library loads and every cached browser build fails to launch, or none exists
- **THEN** it returns the install guidance and rubric, naming the builds it tried

### Requirement: The serve tool SHALL announce a started server to the host

The `serve_mockup` tool SHALL emit the package event `mockup:served` with `{kind:"mockup", port, path, pending?, signal}` once the server is listening and wait at most 2 seconds for a listener's `pending` answer. It SHALL name no host. The result SHALL give `localhost` only as "this machine only" when a host answered, and otherwise say that `localhost` is machine-local, the LAN URL depends on the current address, and a remote viewer needs the host's own preview facility.

#### Scenario: Host answers
- **GIVEN** a listener sets `pending` to `{shown:"canvas"}`
- **WHEN** `serve_mockup` starts a server
- **THEN** the result says the page is shown by the host and labels the localhost URL "this machine only"

#### Scenario: First listener wins and silence does not wait
- **GIVEN** two listeners, the second sees `pending` already set
- **WHEN** the event is emitted
- **THEN** the first answer is used; with no listener the tool does not wait; a malformed answer counts as unanswered

#### Scenario: No host answers
- **WHEN** `serve_mockup` starts a server and no listener answers
- **THEN** the result says the URL is local to this machine and a remote viewer needs the host's preview facility
- **AND** it names no host-specific tool
