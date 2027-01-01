# Test Plan — add-mid-turn-tool-oauth

Stage: design   Generated: 2027-01-01

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| E1 | Supported tools | equivalence | L1 | automated | fake program as `gh`, `gcloud`, `gcloud-adc`, `npm`, `rclone`, `wrangler`; then `aws` and `gh; rm` | request each, approve | six times `signed_in`; the last two refused and 0 processes started |
| E2 | More GitHub access | decision-table | L1 | automated | gh holds `repo, admin:org`; requests `read:org`, `workflow`, `admin:everything` | request each | `already_signed_in`; a code step naming `workflow`; refused with 0 processes |
| E3 | Extra arguments | equivalence | L1 | automated | account `--configuration=a@b.com`, account `dana@northwind.dev`, remote `-v`, remote `missing`, remote of type `s3` | request each | only the second starts a login; the others are refused with 0 processes |
| E4 | Sign-in only when needed | decision-table | L1 | automated | working login; `GH_TOKEN` set; `GOOGLE_APPLICATION_CREDENTIALS` set for `gcloud-adc`; program absent; gh signed out with exit 0 | request | `already_signed_in`; `token_in_environment` twice; `tool_missing`; a login starts |
| E5 | Google Cloud default stays | state-transition | L1 | automated | active configuration on `a@x.dev`; then an active configuration without an account | sign in `b@x.dev` | result names `b@x.dev`; first case still `a@x.dev`, second case `b@x.dev`; no `pi-cli-signin-` configuration left; a user's own `pi-cli-signin-mine` untouched |
| E6 | Pasted address | boundary + equivalence | L1 | automated | the right address on `localhost`, `127.0.0.1`, `[::1]`; then https, other host, `localhost.evil.test`, user info, other port, other path, wrong state, missing state, two states, empty text | paste each | exactly the first three give one GET each to a loopback literal; all others give 0 requests |
| E7 | Redirects are not followed | fault-injection | L1 | automated | local listener that answers with a redirect to a second test server; listener on `[::1]` only | send the pasted address | second server gets 0 requests; the `[::1]` listener gets one |
| E8 | Only the provider's links | decision-table | L1 | automated | each tool with its own host, another tool's host, http, a port, user info, `github.com/login/device/x`, a Dropbox link for a remote of type `drive` | check each | true only for the tool's own https link; each expected value written beside its row |
| E9 | Project files cannot redirect | fault-injection | L1 | automated | project folder with a hostile `.npmrc`, `node_modules/.bin/wrangler` first on `PATH`; environment with `npm_config_registry`, `NODE_OPTIONS`, `GH_HOST`, `RCLONE_CONFIG_PASS` | start `npm` and `wrangler` logins | fake program reports the pinned registry, an empty working folder, none of the first three variables, the kept fourth, and a path outside the project |
| E10 | One sign-in at a time | state-transition | L1 | automated | two bridge processes; same tool; then different tools | both request while the first waits | one waits, the other returns `in_progress`; different tools both wait |
| E11 | Card only for those who may answer | decision-table | L1 | automated | control-tier browser, observe-tier browser, browser of another owner, older client, no browser, untrusted remote bridge | bridge sends `open` | `ready` only for the first; `refused` for the rest, after 2 s on a fake clock where a browser is silent; no login starts |
| E12 | Message permissions | decision-table | L1 | automated | every browser-to-server `cli_sign_in_*` message from observe, control, operate and another owner | send each | dropped, passed, passed, dropped |
| E13 | Older server | equivalence | L1 | automated | server identity without the `cli-sign-in` feature | agent calls the tool | `unanswerable` at once, 0 messages sent, 0 processes started |

### Performance

None: one sign-in per session, and the spec sets no speed target beyond the limits tested in X1, X2 and E11.

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|---|---|---|---|---|---|---|---|
| F1 | Card shows the step | decision-table | L1 | automated | a step of each kind; one with `workflow`; one for `gcloud-adc` | render, open the page | code with copy; link only; code field; address field with its explanation; access named; shared-login warning shown; fields appear only after opening |
| F2 | Copying is refused | fault-injection | L1 | automated | clipboard that rejects | choose "Copy code and open GitHub" | text says to type the code; "Code copied" never appears; the page still opens |
| F3 | Wrong input | state-transition | L1 | automated | refused code, named account, wrong address, answer not sent | next step arrives with the error | message linked to the field by `aria-describedby`, field empty and enabled; the first two offer a new link |
| F4 | How it ended | decision-table | L1 | automated | `signed_in` with and without an account, `cancelled`, `expired`, `failed` | settle | one line each with the computer's name; 0 fields; 0 buttons, except "Try again" on `expired` |
| F10 | Retry after time ran out | state-transition | L1 | automated | a `timed out` step; then an `expired` outcome | choose "Get a new link"; choose "Try again" twice | one renew message with the step number; one chat message naming tool and computer, without link or code |
| F5 | Remaining time | boundary | L1 | automated | end time 121 s, 119 s and 0 s away (fake clock) | time passes | normal, then warning style; never below 0:00; the live region does not change while only the time does |
| F6 | Remote browser, whole flow | state-transition | L3 | automated | fake program, browser on a non-local address, one sign-in per kind | complete each in the card | each card ends with the account line, the agent's next message appears, and the host opened 0 browsers |
| F7 | Reload while waiting | state-convergence | L3 | automated | `gcloud` step with text typed in the field | reload the page | same link and end time, empty field; the sign-in still completes |
| F8 | Two browsers | state-convergence | L3 | automated | the same session open in two browsers | submit in one | both show the same outcome line; a second submit has no effect |
| F9 | Look and feel | visual | — | manual-only | all states in Base dark, Base light and one more palette at 375, 768 and 1440 px | a person compares with the mockup | [judgment: matches the mockup, nothing clipped] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| X1 | Every ending cleans up | fault-injection | L1 | automated | fake program with a child that ignores the first signal | cancel, abort, 15 min limit, session shutdown, extension reload, server away for 60 s (fake clock) | each ends with its own outcome, and no process of the group is alive; shutdown and reload finish within 2 s |
| X2 | Unexpected output | fault-injection | L1 | automated | silent program, wrong host in the link, output without a code, exit before the first step | start | `start_timeout` at 15 s (60 s with `npx`), `unexpected_output`, `unexpected_output`, `failed`; 0 steps sent; the program's text is in no result |
| X3 | Dead bridge | fault-injection | L1 | automated | records of a killed bridge: login still running; process id reused by another program; start time unreadable; older instance id of this process; two bridges taking over at once | request the same tool | login stopped; other program alive twice; taken over; exactly one of the two waits; the recorded gcloud configuration is gone |
| X4 | Refused code and wrong account | state-transition | L1 | automated | fake gcloud that refuses the first code; then with a named account | paste a code, then a good one | second step has a new link and the error, `another account` only when one was named; ends `signed_in`; the end time never moved |
| X5 | Wrong address keeps waiting | state-transition | L1 | automated | fake rclone that ends on a wrong state | paste a wrong address, then the right one | same process throughout; ends `signed_in` |
| X6 | No secret left behind | fault-injection | L1 | automated | code `4/0SECRET-CODE`, an address, and a program that prints a token; success and failure | capture debug logs, tool result and the record file | none of the three appears anywhere; logs hold event, request id, tool, outcome and duration only |
| X7 | No secret kept by the server | fault-injection | L1 | automated | a pasted code `4/0SECRET-CODE` | answer, then inspect logs, event store, stored questions and a browser that connects later | the code is in none of them |
| X8 | Lost connections | state-transition | L1 | automated | waiting sign-in; bridge away 59 s and 61 s; last browser gone; sign-in ends while the bridge is away | reconnect (fake clock) | same step again without an audience check; card ends as failed; login keeps waiting; the outcome arrives after the reconnect |
| X9 | Answer not delivered | fault-injection | L1 | automated | bridge socket closed when the answer arrives; then two browsers answering one step | answer | browser told it was not sent and the step is open again; of two answers exactly one reaches the bridge |
| X10 | Nothing sent late | fault-injection | L1 | automated | browser offline | submit a code, then reconnect | the send is refused at once; 0 `cli_sign_in_*` frames after the reconnect |
| X11 | Late return | state-convergence | L1 | automated | sign-in ended; browser returns after 14 min and after 16 min (fake clock) | subscribe | outcome shown; nothing shown |
| X13 | Retry after time ran out | state-transition | L1 | automated | fake wrangler that gives up; fake gh that gives up at the limit | wait, ask for a new link, approve; wait | no login runs until the renew; then a new link, the end of the 15 min unchanged, `signed_in`; gh ends `expired` |
| X12 | Real providers | manual | — | manual-only | test accounts for all supported tools, a phone on a remote address | sign each tool in for real, switching to the provider's page on the phone | [a person confirms each tool works in the session; the dashboard's logs, stores and the session file hold no code or token] |

---

## Coverage summary

- Requirements covered: 12/12
- Scenarios by class: edge 13 · perf 0 · frontend 10 · error 13
- Scenarios by level: L1 31 · L2 0 · L3 3
- Scenarios by disposition: automated 34 · manual-only 2

## New infra needed

- One fake login program that plays all supported tools (task 2.1), also available inside the docker harness for F6 to F8.
