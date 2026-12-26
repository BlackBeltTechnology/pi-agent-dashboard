# Test Plan — centralize-notification-center

Stage: design   Generated: 2026-12-23

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| E1 | Toasts are recorded in Recent | decision-table | L1 | automated | one banner per variant: error, warning, success, info, neutral, and a sticky one with record off | each is pushed | 4 records; none for neutral or record off |
| E2 | Recent is ordered and limited | BVA | L1 | automated | 49, 50 and 51 success banners "m1" to "m51" | the last one is pushed | 49, 50 and 50 records; "m51" first, "m1" gone |
| E3 | Recent is ordered and limited | BVA | L1 | automated | error texts of 1,999, 2,000 and 2,001 characters | each is pushed | stored lengths 1,999, 2,000 and 2,000 |
| E4 | One banner makes one record | state-transition | L1 | automated | a seen record of keyed toast "Saving settings" (info) and a newer record | the key is pushed as "Settings failed" (error) | 2 records; "Settings failed" is first, error, unseen |
| E5 | One banner makes one record | EP | L1 | automated | two unkeyed success banners "Done" | both are pushed | 2 records |
| E6 | Toasts are recorded in Recent | state-transition | L1 | automated | a recorded banner | it times out, is dismissed, or its owner is removed | the record is still listed in all three cases |
| E7 | History lasts as long as the browser tab | decision-table | L1 | automated | history stored for server A and user u1 | it is read for A/u1, B/u1, A/u2 and A/anonymous | 2 records for A/u1; 0 for the other three, and the stored value is gone |
| E8 | History lasts as long as the browser tab | state-transition | L1 | automated | 2 stored seen records for A/anonymous | the store starts again for A/anonymous | 2 records, 0 unseen |
| E9 | History lasts as long as the browser tab | state-transition | L1 | automated | 1 stored record; 1 new warning pushed before server and user are known | both become known and match | 2 records, newest first, 1 unseen; no unseen mark before that moment |
| E10 | One banner makes one record | state-transition | L1 | automated | a seen record of plugin toast s1/build "Build finished" | the store and slot start again and the same toast arrives before the user is known | 1 record, 0 unseen |
| E11 | One banner makes one record | state-transition | L1 | automated | plugin toast s1/build "Build finished", then Clear all | store and slot start again and the toast arrives | the banner shows; 0 records |
| E12 | One banner makes one record | EP | L1 | automated | plugin toast s1/build "Build started" | its text changes to "Build finished" under the same id without a remount | a banner "Build finished" shows; 2 records |
| E13 | History lasts as long as the browser tab | decision-table | L1 | automated | /auth/status answers: principal.sub "u1"; user.email "a@b.c"; {authenticated:false}; authEnabled false | the hook resolves | "u1"; "a@b.c"; anonymous; anonymous |
| E14 | The pill shows one count and announces arrivals | decision-table | L1 | automated | questions/reviews 0/0, 1/0, 0/3, 2/5 | the control renders | no number; 1 needs-you colour; 3 unread colour; 7 needs-you colour; the name states both non-zero counts |
| E15 | The bell marks unseen records | decision-table | L1 | automated | unseen records: none, 2 success, 2 success and 1 error | the control renders | no dot; a dot; an error-coloured dot and "3 new" in the name; no arrival ring in any |
| E16 | The bell marks unseen records | state-transition | L1 | automated | 3 unseen records | the panel opens, then a 4th record arrives while it is open | no dot after opening and none after the 4th |
| E17 | One center for every notification | EP | L1 | automated | no entries of any kind | the control is activated | the panel shows "Nothing new" and no section heading |
| E18 | The panel holds both sections in one bounded scroll area | state-transition | L1 | automated | an open panel with 1 question only | the question leaves the store | the panel is still open with "Nothing new" |
| E19 | Recent entries are text only | EP | L1 | automated | a record of text "<img src=x onerror=alert(1)>" pushed with a Retry action | the panel opens | the literal text shows; no img element and no Retry button |
| E20 | Recent entries are text only | BVA | L1 | automated | records with 4 and 5 lines of text | the panel opens and Show more is activated | Show more only on the 5-line record; afterwards all 5 lines are visible |
| E21 | Recent entries are text only | state-transition | L1 | automated | 3 records and nothing else, focus on Clear all | Clear all is activated | no Recent section; focus is inside the panel; the floating banner stays |
| E22 | Concurrent runs surface together | state-transition | L1 | automated | a running run for /repo/wt-a | the socket event and the request result both report a failure | 1 error toast containing "wt-a" |
| E23 | Concurrent runs surface together | state-transition | L1 | automated | a running run for /repo/wt-a | only the request fails, with no socket event | 1 error toast containing "wt-a" |
| E24 | Concurrent runs surface together | BVA | L1 | automated | a listed running run started 1 s and 60 s ago | a reconnect snapshot reports it as failed | 1 toast in both cases |
| E25 | Concurrent runs surface together | state-transition | L1 | automated | an empty store | the boot snapshot holds a failed run | the run is listed; 0 toasts |
| E26 | Concurrent runs surface together | decision-table | L1 | automated | runs: 1 running; 2 running and 1 failed; 1 failed | control and panel render | progress glyph, glyph, no glyph; one row per folder and the matching summary; Dismiss only on failed rows |
| E27 | Cached access is visible and can be ended | state-transition | L1 | automated | a cached password of session "deploy" until 18:28 | Forget is activated, then the server reports the cache as gone | sudo_credential_forget sent once for that session; entry and key stay until the report, then both go |
| E28 | Focus mode keeps the center | state-transition | L1 | automated | hideWaiting on, 2 questions, 1 unseen record | the control renders, a question arrives, then hideWaiting goes off | first: dot, no number, no count in the name, no first two sections, no ring; after: 3 and both sections, no ring |
| E29 | Concurrent runs surface together | decision-table | L1 | automated | a refused and an unconfirmed approval for two folders | the panel renders | one row each: "Script not approved", "Approval not confirmed", shield glyph, Dismiss; no failure code |
| E30 | Concurrent runs surface together | decision-table | L1 | automated | an empty store | `markApprovalFailed` with `refused`, then `unconfirmed` | the run is listed; 0 toasts |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| F1 | App banners show in both layouts | state-transition | L3 | automated | desktop viewport 1280 x 800 | the app raises an error toast (`archive_session_error`; same mount as a failed server switch) | the text is in notification-stack within the toast time |
| F2 | App banners show in both layouts | state-transition | L3 | automated | desktop viewport, a sticky spawn error for a folder that is not on screen | the window shrinks to 375 px wide and back to 1280 | exactly 1 banner after each resize |
| F3 | App banners show in both layouts | state-transition | L3 | automated | a sticky plugin toast while session A is open | the user opens session B | exactly 1 banner with its text |
| F4 | Two-row header layout | BVA | L3 | automated | at rest; no update at 280 px, one update at 306 px; and the worst case with 2 questions at 411 px | the header renders | one line in all three; every control inside the bar |
| F5 | The stack stays usable on small screens | EP | L3 | automated | a 375 x 760 viewport at rest | the header renders | the control is at least 44 x 44 px and named "Notifications" |
| F6 | Cached access is visible and can be ended | state-transition | L3 | automated | a session whose sudo password was just remembered | the user opens the center and activates Forget, then the session runs sudo again | the key glyph goes and the password dialog shows |
| F7 | The center is reachable without the sidebar | state-transition | L3 | automated | a collapsed sidebar and an open question in session B, after session A was revealed earlier | the question is opened from the rail, then the sidebar is expanded | session B is open before and after expanding; 1 control on screen each time |
| F8 | The center is reachable without the sidebar | BVA | L3 | automated | a collapsed sidebar in an 800 x 600 window (lower windows use the phone layout, which has no rail) | the control is activated | the panel is at least 320 px wide and fully inside the window; the Sessions tab is centred and clickable |
| F9 | The center is reachable without the sidebar | decision-table | L3 | automated | /session/<id>?embed=1 at 1280 and 375 px, and /?embed=1 | the page renders and the control is activated | 1 control on screen beside embed-exit; the panel is inside the window; the composer attach button is clickable once it closes |
| F10 | Two-row header layout | decision-table | L3 | automated | the worst case plus running setup, cached password and unseen record | the sidebar is 180, 280, 411, 500 and 800 px wide (viewport at least 1600 px) | every control and mark is fully visible at each width |
| F11 | One center for every notification | state-transition | L3 | automated | a question, a review entry, a running setup, a cached password and a recorded toast | the panel opens | 5 sections in the specified order; nothing fixed at the bottom left or bottom right |
| F12 | One center for every notification | visual/subjective | — | manual-only | the center in Base dark, Base light and one other palette, desktop and phone | a person looks at it | [judgment: matches the accepted mock and reads calmly; no automatable observable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| X1 | History lasts as long as the browser tab | fault-injection (abort) | L1 | automated | /auth/status rejects once, then answers principal.sub "u1" | the connection returns | no user after the first call, "u1" after the second |
| X2 | History lasts as long as the browser tab | fault-injection (abort) | L1 | automated | sessionStorage whose setItem and getItem throw | 3 success banners are pushed | 3 records in memory and no thrown error |
| X3 | History lasts as long as the browser tab | EP | L1 | automated | stored values "{", "[]" and a record without text | the store starts | 0 records and no thrown error for each |
| X4 | Concurrent runs surface together | fault-injection (delay) | L1 | automated | a running run started on server A | the server switches, then the request of A fails | 0 runs and 0 toasts |
| X5 | Cached access is visible and can be ended | fault-injection (abort) | L1 | automated | a cached entry and a lost connection | the panel opens | Forget is disabled and nothing is sent |

## Coverage summary

- Requirements with a scenario: 16. Carried over unchanged in behaviour and covered by existing tests: the `theme-system` rules (literal scan), question listing and routing, and review entries.
- Scenarios by class: edge 30, performance 0 (no latency requirement in the spec), frontend 12, error 5
- Scenarios by level: L1 35, L2 0, L3 11
- Scenarios by disposition: automated 46, manual-only 1

## New infra needed

- none
