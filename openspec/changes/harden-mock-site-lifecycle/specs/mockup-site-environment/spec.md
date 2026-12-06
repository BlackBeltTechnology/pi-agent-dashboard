## ADDED Requirements

### Requirement: Readiness is staged and progress-aware
Start SHALL report its stage (`preparing`, `spawned`, `listening`, `serving`, `warm`) through the progress update and end the wait on a stall (no stage advance or child output for the stall window, default 30 s, clamped 5-180 s) or a hard cap (default 180 s). `readyTimeoutMs` wins over env `MOCK_SITE_READY_STALL_MS`/`_MAX_MS`, then defaults; the cap is never below the window. A failure SHALL name the stage, elapsed time and load where reported; an abort SHALL stop the child.

#### Scenario: Slow but progressing start
- **WHEN** the launcher keeps printing output and advancing stages beyond 30 s in total
- **THEN** the start is not failed on the clock and returns the URL when ready

#### Scenario: Stalled start
- **WHEN** no stage advance or output occurs for the stall window
- **THEN** the tool kills the child and returns an error naming the stage, elapsed time and load

#### Scenario: Stage updates reported
- **WHEN** a start passes through its stages
- **THEN** each stage change is forwarded through the tool's progress update in order

#### Scenario: Abort stops the child
- **WHEN** the tool call is aborted while the site is starting
- **THEN** the child is killed, the port is released and the reservation signal is aborted

#### Scenario: Param wins over env
- **WHEN** `MOCK_SITE_READY_STALL_MS=10000` is set and `readyTimeoutMs: 60000` is passed
- **THEN** the stall window used is 60 s

#### Scenario: Stall window clamped
- **WHEN** `readyTimeoutMs` is below 5000 or above 180000
- **THEN** the window used is 5 s or 180 s respectively and the result does not fail on the value

### Requirement: Stale optimized dependencies are detected and recovered
When an optimizer cache existed before start, start SHALL probe the entry module and its optimized dependencies within 5 s. A `504` there SHALL restart a launcher with a forced re-optimize once; others are not restarted. At runtime the plugin SHALL force a re-optimize only when an `Outdated Optimize Dep` `504` carries the current `?v=` on one dependency twice, 2 s apart, at most once per minute and three per process; other `504`s mark the site `degraded`.

#### Scenario: Outdated dependency at start
- **WHEN** the warm probe receives a `504` on an optimized-dependency request
- **THEN** the launcher restarts once with a forced re-optimize and the second probe passes before the URL is returned

#### Scenario: Still failing after recovery
- **WHEN** the probe fails again after the forced restart
- **THEN** the tool returns an error naming the status and the cache directory, not a URL

#### Scenario: Other server errors do not restart
- **WHEN** the probe receives a `500` on a source module
- **THEN** the site is marked `degraded` with that status and the launcher is not restarted

#### Scenario: Restart rate limited
- **WHEN** outdated-dependency `504`s recur within a minute of a forced restart
- **THEN** no second restart happens, the site is `degraded` and `status` names the rate limit

#### Scenario: Stale tabs on a healthy site
- **WHEN** two open pages request dependencies with an old `?v=` and get `504` after a legitimate re-optimize
- **THEN** `recentOutdated` is true, no restart is triggered and the pages reload to the new hash

#### Scenario: Processing-error 504
- **WHEN** a dependency request answers `504` with `Optimize Deps Processing Error` or `Outdated Request`
- **THEN** the site is `degraded` naming that kind and no restart happens

#### Scenario: Current-hash 504 persists
- **WHEN** a dependency request carrying the current `?v=` answers `504` Outdated on two requests at least 2 s apart
- **THEN** the site restarts once with a forced re-optimize, subject to the rate limit

#### Scenario: Launcher without forced re-optimize
- **WHEN** a cache existed, the launcher is a declared script with no forced re-optimize flag and the probe sees a `504`
- **THEN** the probe still ran, the launcher is not restarted and the failure names the cache directory to delete

### Requirement: Optimizer cache is per project root
The optimizer cache directory SHALL be unique per project root, so projects sharing a `node_modules` do not re-bundle each other's dependencies.

#### Scenario: Two roots, shared node_modules
- **WHEN** two roots whose `node_modules` resolve to the same directory each run a mock site
- **THEN** each uses its own cache subdirectory

#### Scenario: Symlinked and real root agree
- **WHEN** one root is reached through a symlink and through its real path
- **THEN** both map to the same root identifier and the same cache subdirectory

### Requirement: Load failures are visible in the page
When the module graph fails to load (script or preload failure, import error, or an error before the first mount) the page SHALL show an error panel with message, status and a reload action, not stay blank, and reload once for an outdated dependency, remembered in the URL. It SHALL report errors best-effort to the site (last 20, never rendered as HTML) and the first successful mount, which clears them.

#### Scenario: Dependency 504
- **WHEN** a module import fails and the site reports a recent outdated-dependency `504` (or its report cannot be read)
- **THEN** the page reloads once and, if it still fails, shows a panel that includes the status when the browser exposes it

#### Scenario: Error reaches status
- **WHEN** the panel is shown in a frame that can reach the site
- **THEN** `serve_mock_site{status:true}` lists that error

#### Scenario: Opaque frame
- **WHEN** the failure happens in a sandboxed frame without `allow-same-origin` and the report is blocked
- **THEN** the panel is still shown, no exception escapes, and a persistent failure reloads the page at most once

#### Scenario: Broken image is not a load failure
- **WHEN** a mock renders an `<img>` whose source 404s after the first mount
- **THEN** no panel is shown and no error is recorded

#### Scenario: Slow load is not an error
- **WHEN** the first load takes over 10 s while the entry request is still pending
- **THEN** no panel is shown until that request fails or settles without mounting

#### Scenario: Errors age out
- **WHEN** a page mounts successfully, sending its mount beacon, after an earlier reported error
- **THEN** the earlier errors no longer make the verdict `degraded`

### Requirement: Site endpoints honour the base
The health, client-error and boot-guard endpoints SHALL be served only at `<base>__mock/health`, `<base>__mock/client-error` and `<base>__mock/boot-guard.js` (base-relative references), never at `/` when a base is set. Health SHALL expose a root identifier, never a path; error detail and the process id go only to loopback peers, paths removed. Client-error answers `204` (accepted or dropped by the rate limit), `413` over 2 KB, `404` outside the base.

#### Scenario: Endpoints under the base
- **WHEN** the site runs under base `/some/prefix/`
- **THEN** `GET /some/prefix/__mock/health` and `/some/prefix/__mock/boot-guard.js` answer 200 and the page loads the script from that URL

#### Scenario: Not answered at the root
- **WHEN** the site runs under base `/some/prefix/` and `GET /__mock/health` or `POST /__mock/client-error` arrives
- **THEN** the plugin does not answer them

#### Scenario: Non-loopback peer sees less
- **WHEN** a LAN peer requests health
- **THEN** the response has the root identifier and counters but no page-error messages and no process id

#### Scenario: Request via the dashboard proxy
- **WHEN** a request reaches the site from `127.0.0.1` carrying `X-Forwarded-For`
- **THEN** it is treated as a non-loopback peer: reduced health, and the rate limit keys on the first forwarded address, with a site-wide cap

#### Scenario: Client-error response codes
- **WHEN** a client posts a 2048-byte body, a 2049-byte body, a report beyond the rate limit, and a report to `/__mock/client-error` under a base
- **THEN** the responses are `204`, `413`, `204` (ring unchanged) and `404`, none with a body

#### Scenario: Client error cannot change state
- **WHEN** any client posts to the client-error endpoint, including bodies claiming an outdated dependency
- **THEN** only the bounded ring changes and no restart is triggered

### Requirement: Edited and added mocks reach the page
Editing a `mock.tsx`, or adding one with new imports, under `mockups/` or `openspec/changes/*/mockups/` SHALL show in an open page within 5 s without restarting the site.

#### Scenario: Edit
- **WHEN** a mock's `mock.tsx` under `openspec/changes/<c>/mockups/` is edited while its page is open
- **THEN** the page shows the edit within 5 s

#### Scenario: New mock with a new import
- **WHEN** a mock is added that imports a package no existing mock imports
- **THEN** the mock renders without a manual restart and without a blank page

## MODIFIED Requirements

### Requirement: Startup budget
On this repository, `serve_mock_site` SHALL return a ready URL within 10 s at the 95th
percentile over 5 cold starts, counting every start stage including `warm`. The one-time
re-optimize after the optimizer cache directory moves is excluded.

#### Scenario: Cold starts within budget
- **WHEN** `serve_mock_site` is started and stopped 5 times on this repository
- **THEN** the 95th-percentile time from call to a URL serving the site is under 10 s
