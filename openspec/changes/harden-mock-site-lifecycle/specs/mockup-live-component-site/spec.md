## MODIFIED Requirements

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

## ADDED Requirements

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
