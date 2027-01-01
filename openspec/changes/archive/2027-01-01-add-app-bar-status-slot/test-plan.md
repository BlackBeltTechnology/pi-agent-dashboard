# Test Plan — add-app-bar-status-slot

Stage: design   Generated: 2026-12-26

No open clarifications: every threshold comes from the design or the specs.

Single files run with `HOME=$(mktemp -d) npx vitest run <file>`. L3 runs against the docker harness on its derived port. OBS routes are stubbed with `page.route`; no real OBS in CI.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| E1 | slot definition | EP | L1 | automated | `SLOT_DEFINITIONS` | read `app-bar-status` | multiplicity `many`, tier `react-only`; `SlotPredicateInput<"app-bar-status">` is `never` (type assertion compiles) |
| E2 | gates rejected | decision table | L1 | automated | claim with `shouldRender`; with `predicate`; with neither | `validateManifest` | first two fail, naming claim index, `app-bar-status` and the field; third passes |
| E3 | order and empty output | EP | L1 | automated | claims with priorities 20 (`b`), 10 (`c`), 10 (`a`); then all rendering `null` | render `AppBarStatusSlot` | DOM order `a`, `c`, `b`; with all `null`, container has 0 child nodes |
| E4 | registry only, no session | EP | L1 | automated | one registry claim plus one IntentStore contribution for the slot | render `AppBarStatusSlot` | only the registry claim renders; its props have no `session`; its plugin context hook returns its own plugin id |
| E5 | single mount | static | L1 | automated | client source tree | scan for `<AppBarStatusSlot` | exactly 1 match, in `App.tsx` |
| E6 | AppBarChip contract | EP | L1 | automated | label `OBS: recording`, tone `active`, count 2, ref, `aria-haspopup`, `aria-expanded=true` | render `AppBarChip` | accessible name and title `OBS: recording`; dot and count `aria-hidden`; ref is the button; both ARIA attributes present; class equals `HEADER_ICON_BTN` recipe |
| E7 | host API surface | EP | L1 | automated | `AppBarChip` added to `public.ts` | host-API surface test | passes only with a minor `PLUGIN_HOST_API_VERSION` bump and refreshed snapshot |
| E8 | card-badge review list | decision table | L1 | automated | claim without row; row without claim; goal, automation, agent-teams each with a row | run the checklist function on each input | fails naming plugin, component and `app-bar-status`; fails naming the row; passes |
| E9 | no-start ensure result | decision table | L1 | automated | no instance with stored state `stopped` / `idle` / `failed` (retry in future) / `unavailable`; known healthy instance; blocked instance | `ensure({ noStart: true })` | `stopped` / `stopped` / `failed`+reason / `unavailable`+reason / `healthy`+lease / `blocked`; driver `start` called 0 times in every row |
| E10 | no-start adopts | state transition | L1 | automated | `attached` service running, stored state `stopped`; same with `failed` and `retryAt` 300 s ahead | `ensure({ noStart: true })` | `healthy` with a lease; `start` called 0 times |
| E11 | start in progress | state transition | L1 | automated | a start held open by a fake driver | no-start `ensure` and `status` while it is pending | both answer `starting` before the start is released |
| E12 | default unchanged | EP | L1 | automated | stopped service, no flag | `ensure()`; `exec` with an unknown lease | start command issued as before; payload is never `stopped` |
| E13 | no-start exec entry | decision table | L1 | automated | first ensure `stopped`, with and without `--json` | `service exec --no-start obs -- cmd` | child not spawned, exit non-zero, `stopped` on stderr / in the stdout payload |
| E14 | live finds a running OBS | decision table | L1 | automated | OBS running with stored state `healthy` / `idle` / `stopped`; OBS not running | operator `GET live` | first three: 200, `healthy`, `live` present; last: 200, state `stopped`, no `live`, no bridge left open, `bridge.restarts` unchanged |
| E15 | live authority | decision table | L1 | automated | observe bearer; trusted network without credential; operator; unknown service id | `GET live` | `insufficient_scope`; 403 `operate_required`; 200; 404. No bridge child in the first two and last |
| E16 | live rate limit | BVA | L1 | automated | 300 then 301 requests in one minute from loopback | `GET live` | request 300 is 200, request 301 is 429 and nothing is sent to OBS |
| E17 | route declaration | EP | L1 | automated | OBS plugin manifest | tier parity test and MCP manifest generation | `live` is `operate` in manifest and snapshot; no OBS route in the MCP tools |
| E18 | no secret | EP | L1 | automated | provisioned password `s3cret-pw` | `GET live` success and auth failure, log captured | `s3cret-pw` in no body and no log line |
| E19 | controls on an idle OBS | EP | L1 | automated | OBS running, stored state `idle`; OBS not running | operator `POST scene` | 200 and scene sent; 409 `not-healthy` |
| E20 | cue per state | decision table | L1 | automated | every row of the design D10 table | `obsCue(status)` | the cue named in that row |
| E21 | cue across instances | decision table | L1 | automated | `studio` stopped + `desk` recording; `studio` auth-failed + `desk` virtual camera on | render `ObsAppBarChip` | one chip; name contains `recording` and `desk`; name contains the virtual-camera cue and `desk` |
| E22 | no instance | EP | L1 | automated | `instances` returns [] | render `ObsAppBarChip` and `ObsContextGroup` | no DOM from either |
| E23 | observer chip | EP | L1 | automated | `live` → 403 `operate_required`; instance state `idle` | render chip, open popover | cue is running, no scene shown, controls disabled with a reason, no preview request |
| E24 | chat group instance | decision table | L1 | automated | `studio` and `desk` live, `desk` selected; then `desk` stops | toggle record in `ObsContextGroup` | record sent for `desk`; afterwards the group names `studio` and sends for `studio` |
| E25 | chat group visibility | decision table | L1 | automated | live data / stopped / observer; session streaming | render `ObsContextGroup` | `OBS` group with current scene / nothing / nothing; toggles enabled while streaming |
| E26 | badge target | decision table | L1 | automated | selected `S`; none selected but `S` was last; last session removed; none ever | open the badge menu, choose "Open in pane" | target `S`; target `S`; disabled + hint; disabled + hint. Menu names the target when there is one |
| E27 | last session recorded without badge | state transition | L1 | automated | badge unmounted, `BrowserRelayFeed` mounted | select `S`, deselect, mount the badge | menu names `S` |
| E28 | STATUS gate | decision table | L1 | automated | relay reports 1 tab; session without goal / with goal | render session card and composer | no `STATUS` / `STATUS` with only the goal chip |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|----|----|----|----|----|----|----|
| P1 | steady polling spawns nothing | count | L1 | automated | open bridge, 10 `live` requests | state-reader spawns = 0, bridge spawns = 1 | 10 requests |
| P2 | one request stream | count | L1 | automated | chip and chat group mounted, 1 running instance, operator | `live` requests ≤ 7, never 2 in flight | 30 s fake time |
| P3 | no OBS provisioned | count | L1 | automated | `instances` returns [] | only `instances` requests, ≤ 1 per 60 s | 180 s fake time |
| P4 | OBS not running | count | L1 | automated | 1 stopped instance, operator | `live` requests ≤ 5 | 60 s fake time |
| P5 | sidebar not re-rendered | count | L1 | automated | `SidebarSessionList` given the `appBarStatus` element of `App.tsx`, 20 parent re-renders with equal props | the element is the same reference every time and causes 0 extra `SessionList` renders | 20 re-renders |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|----|----|----|----|----|----|----|
| F1 | one chip for any session count | EP | L3 | automated | stubbed OBS routes (recording), 0 and 5 sessions, with and without a selection | load the dashboard, sidebar expanded | exactly 1 visible OBS chip, none on session cards; name contains "recording" |
| F2 | no chip leaves row 1 unchanged | BVA | L3 | automated | no relay tab, no OBS; widths 280 / 320 / 411 / 440 / 491 / 500 px | existing header-fit cases | row 1 is one line and nothing is clipped, as before the change |
| F3 | two chips never clip | BVA | L3 | automated | existing worst-case state + relay badge + OBS chip; widths 180 / 280 / 400 / 411 / 491 / 500 px | render sidebar | every control and both chips fully inside the bar at each width |
| F4 | chip size and contrast | EP | L3 | automated | OBS chip in dark, light and nord | measure | 28 × 28 px box, 18 px glyph, glyph contrast ≥ 3:1 |
| F5 | settings preview has no chips | EP | L1 | automated | slot claim rendering a chip | render `SessionCardsPreview` | no chip in the preview |
| F6 | popover keyboard | state transition | L3 | automated | OBS chip focused | Enter, then Escape | popover open with focus on its first control; closed with focus on the chip |
| F7 | scene switch converges | convergence | L3 | automated | scenes `Webcam` (current), `Desktop`; stub returns `Desktop` after the POST | choose `Desktop` | one POST `scene` with `Desktop`; popover converges to `Desktop` as current |
| F8 | open panel | EP | L1 | automated | popover open | choose "Open OBS panel" | navigates to `/obs/` |
| F9 | hidden tab stops polling | state transition | L1 | automated | polling active | `visibilityState` hidden for 60 s, then visible | 0 requests while hidden; polling resumes |
| F10 | remount reuses the list | BVA | L1 | automated | last `instances` read 10 s ago / 61 s ago | unmount all surfaces, mount one | 0 new requests / 1 new request |
| F11 | mutation re-reads | convergence | L1 | automated | operator, polling | record toggle succeeds | one `live` request at once, then the 5 s rhythm |
| F12 | browser badge in the app bar | EP | L3 | automated | 1 relay instance, 2 tabs, session `S` selected | open the badge, "Open in pane", then "Open all in pane" | 1 badge, none on cards; `S` stays selected; pane has each tab once, second active |
| F13 | phone list after leaving a session | state transition | L3 | automated | phone viewport, `S` opened then back | badge → "Open in pane" | menu names `S`; `S` opens with that tab active |
| F14 | relay snapshot freshness | state transition | L1 | automated | 0→1 tab; 1→0; reconnect with 0 tabs; reconnect with failed refresh; 1 tab while the badge is unmounted, then mount | relay messages | badge shows; hides; hides; hides; shows with no extra request |
| F15 | look of chips and popover | visual | — | manual-only | app bar with both chips, chat group, dark and light | human compares with the accepted mockup | [judgment: matches the mockup] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| X1 | failing contribution | fault injection | L1 | automated | one claim throws on render | render `AppBarStatusSlot` | the other claim renders |
| X2 | lease lost, service gone | fault injection | L1 | automated | heartbeat 404, no-start ensure → `stopped` | heartbeat tick | child gets SIGTERM, exit non-zero even if the child exits 0, `stopped` on stderr, no start |
| X3 | lease lost, not conclusive | decision table | L1 | automated | heartbeat 404, then ensure → `blocked` / `starting` / HTTP 500 / unreachable; then `healthy` | heartbeat ticks | child still running in all four; new lease used afterwards |
| X4 | OBS closes the socket | fault injection (abort) | L1 | automated | fake client emits `ConnectionClosed`, once idle and once with a call in flight | next request | in-flight call fails `unreachable` at once, not after 5 s; next request connects again and succeeds |
| X5 | OBS rejects a request | fault injection | L1 | automated | fake client rejects one call with an OBS code | next request | `failed` for the first; same connection used for the second |
| X6 | OBS quits under an open bridge | fault injection (abort) | L1 | automated | bridge request fails, state read → `stopped` | `GET live` | 200 with `stopped`, no `live`, bridge disposed |
| X7 | wrong password | fault injection | L1 | automated | bridge fails `auth-failed`, state `healthy` | `GET live` | 200, state `healthy`, `liveError: "auth-failed"` |
| X8 | backoff | state transition | L1 | automated | 3 × HTTP 502; 3 × `liveError` body; 3 × 401; then success | poller ticks | 4th request 20 s after the 3rd; after a success the interval is 5 s. A second instance keeps 5 s |
| X9 | 403 kinds | decision table | L1 | automated | 403 `insufficient_scope` / `operate_required` / `network_not_allowed` | poller ticks | first two: no more `live` until reconnect; third: treated as an error, retried |
| X10 | authority gained | state transition | L1 | automated | latched observer, then shell reconnects and `live` → 200 | reconnect event | `live` polling resumes, controls enabled |
| X11 | real OBS lifecycle | exploratory | — | manual-only | real OBS, operator tab visible | record; quit OBS; wait 90 s; open OBS by hand; restart the dashboard server | chip shows recording; not running and OBS stays closed; running within 15 s; running again after the restart |

## Coverage summary

- Requirements covered: every ADDED and MODIFIED requirement of the delta specs except the unchanged parts of copied MODIFIED blocks.
- Scenarios by class: edge 28 · perf 5 · frontend 15 · error 11
- Scenarios by level: L1 49 · L2 0 · L3 8
- Scenarios by disposition: automated 57 · manual-only 2

## New infra needed

- none
