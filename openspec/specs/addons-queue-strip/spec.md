# addons-queue-strip Specification

## Purpose
TBD - created by archiving change addons-queue-strip-and-result-banners. Update Purpose after archive.

## Requirements

### Requirement: Add-ons strip shows the package queue
The Add-ons page of Settings and of Folder settings SHALL show a 28 px strip at the bottom of the Settings content, on every Add-ons tab, while a package run is open: running, or ended and not yet answered or dismissed. The content area SHALL shrink by the strip's height. With no open run, the strip SHALL be absent and take no space. Other Settings pages SHALL NOT show the queue line. The strip SHALL be a `role="status"` region.

#### Scenario: Run in progress
- **GIVEN** pi-flows installs, with pi-web-access and pi-image-fit queued
- **WHEN** the user opens any Add-ons tab
- **THEN** the strip reads "Installing pi-flows · 1 of 3 · 2 queued" and does not overlap the page content

#### Scenario: Last job running
- **WHEN** the third of three jobs, an update of pi-image-fit, runs
- **THEN** the strip reads "Updating pi-image-fit · 3 of 3" with no queued part

#### Scenario: Between the last job and the end
- **GIVEN** the last of three jobs finished less than 1 second ago
- **THEN** the strip reads "Finishing · 3 of 3"

#### Scenario: Idle queue
- **WHEN** no run is open
- **THEN** no strip renders and the content area keeps its full height

#### Scenario: Other Settings pages
- **GIVEN** a run is open
- **WHEN** the user opens `/settings/chat`
- **THEN** no queue line shows there

#### Scenario: Only non-package jobs ran
- **WHEN** only a settings cleanup and an add-on toggle ran
- **THEN** no strip renders

#### Scenario: Cancelled job
- **GIVEN** three installs were queued and the third was cancelled before it started
- **WHEN** the second runs
- **THEN** the strip reads "Installing <second> · 2 of 2"

### Requirement: Strip reports failures with a way to the failed row
When a job in the run fails, the strip SHALL add "N failed · Show" in the error tone while the run goes on. Show SHALL open the Add-ons tab holding the failed row: Browse for an install, Updates for an update, Installed for a remove, move, reset or pi update. A cancelled job SHALL NOT count as failed.

#### Scenario: Install fails mid-run
- **GIVEN** pi-web-access failed and pi-image-fit is updating
- **THEN** the strip reads "Updating pi-image-fit · 3 of 3" and "1 failed · Show"

#### Scenario: Show opens the failed row's tab
- **WHEN** the user presses Show for a failed install
- **THEN** the Browse tab opens

#### Scenario: Failed move
- **WHEN** the user presses Show for a failed move
- **THEN** the Installed tab opens

### Requirement: Strip asks to reload when the run ends
When the run ends with at least one success, the strip SHALL read "<succeeded> done · Reload all sessions?" with a **Reload** button and an × named "Don't reload", and SHALL keep "N failed · Show" when the run had failures. Reload SHALL answer the run with reload, and × SHALL answer it with drop. When the run is answered in any browser, the strip SHALL disappear. A run whose jobs all failed SHALL show "N failed · Show" with an × named "Dismiss" that closes the run for every browser.

#### Scenario: Clean run ends
- **WHEN** three installs succeed
- **THEN** the strip reads "3 done · Reload all sessions?" with Reload and ×

#### Scenario: Run with a failure ends
- **WHEN** two installs succeed and one fails
- **THEN** the strip reads "2 done · 1 failed · Show · Reload all sessions?" with Reload and ×

#### Scenario: Reload from the strip
- **WHEN** the user presses Reload
- **THEN** the client sends `POST /api/packages/queue/reload` with the run's end id and `reload: true`
- **AND** the strip disappears

#### Scenario: Answered in another browser
- **GIVEN** two browsers show the question
- **WHEN** the user presses × in one
- **THEN** the strip disappears in both

#### Scenario: Late Reload
- **GIVEN** browser A pressed × first
- **WHEN** browser B presses Reload
- **THEN** B shows the info banner "This question is no longer open." and its strip disappears; no session reloads

#### Scenario: Reload after the question changed
- **GIVEN** browser B still shows "2 done · Reload all sessions?"
- **WHEN** a new install withdraws that question and B presses Reload before its state updates
- **THEN** the server answers `409`, B re-reads state and shows the running line, with no extra banner

#### Scenario: Failure-only run dismissed
- **GIVEN** every job in the run failed
- **WHEN** the user presses × on the strip
- **THEN** the run closes and the strip stays gone after a page reload

### Requirement: One result banner per run outside Settings
Outside Settings the client SHALL NOT show a banner while a run only runs. The first failure SHALL raise the run's banner (key `pkg-run`, error, sticky, no action), naming the failed add-on. When the run ends with an offer, the same banner SHALL change in place (or, if the user hid the running banner, appear at the end of the stack) to the result plus "Reload all sessions?" with **Reload** and ×. Its verb SHALL be Installed, Updated or Removed when every succeeded job shares that action (a pi update counts as Updated), else "Changed". Its tone SHALL be success without failures and error with them. When the run is closed in any browser, the banner SHALL be removed. The banner SHALL render from queue state, so a browser that connects later shows it. On the Add-ons page it SHALL NOT also dock, because the strip shows it.

#### Scenario: Run without failures
- **GIVEN** Settings is closed
- **WHEN** three installs run
- **THEN** no banner shows until the last one ends
- **AND** then one success banner reads "Installed 3 add-ons. Reload all sessions?" with Reload and ×

#### Scenario: Failure, then the end of the run
- **GIVEN** pi-web-access failed while pi-image-fit was queued
- **THEN** an error banner reads "pi-web-access failed to install."
- **WHEN** the run ends with the other two succeeded
- **THEN** that banner, still first in the stack, reads "Installed 2 of 3 add-ons. pi-web-access failed. Reload all sessions?" with Reload and ×
- **AND** a banner that arrived meanwhile stays under it

#### Scenario: Mixed actions
- **WHEN** one install and one update succeed
- **THEN** the banner reads "Changed 2 add-ons. Reload all sessions?"

#### Scenario: Running error banner hidden
- **GIVEN** the user pressed × on the running error banner
- **WHEN** the run ends
- **THEN** the result banner appears at the end of the stack

#### Scenario: Every job failed
- **WHEN** every job in the run fails
- **THEN** the error banner stays with × and no reload question, and × closes the run for every browser

#### Scenario: Browser connects after the run ended
- **GIVEN** a run ended with an open question
- **WHEN** a browser opens the dashboard
- **THEN** it shows the result banner with the question

#### Scenario: No duplicate on the Add-ons page
- **GIVEN** a reload question is open
- **WHEN** the user opens `/settings/add-ons`
- **THEN** the question shows in the strip only, not also as a docked line

### Requirement: A run ends after the queue stays clear
A run SHALL end only after no package job or pi update has been running or queued for 1 second, so jobs enqueued one request at a time do not open and withdraw a question in between.

#### Scenario: One-at-a-time enqueue
- **WHEN** "Install all missing" enqueues 5 installs as 5 requests, each sent within 300 ms of the job before it finishing
- **THEN** no reload question appears until the fifth install has finished and 1 second has passed
