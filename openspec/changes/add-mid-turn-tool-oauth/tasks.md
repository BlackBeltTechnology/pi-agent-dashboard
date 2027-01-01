# Tasks

## 1. Spike gate

Blocked by: none

- [ ] 1.1 With test accounts and throwaway config folders, complete one login per tool and let one expire; include `gh auth refresh`, the account name after a gcloud login under a temporary configuration, and a pasted address for rclone and wrangler; record exit codes and output in design.md; verify only Windows, Linux and Box stay under "Not tested" and D3, D5 and D6 still hold
- [ ] 1.2 Repeat the start of each login on Linux (docker harness) and Windows (VM); verify the results are in design.md and a tool that fails there returns a clear outcome

## 2. Sign-in in the bridge

Blocked by: 1

- [ ] 2.1 One fake login program that plays all five tools (code, link, pasted code, local listener, refused, silent, wrong link, child that ignores the first signal); verify a smoke test drives each mode
- [ ] 2.2 Failing tests, then the runner: own process group, empty folder, cleaned environment and `PATH`, program lookup, first step, limits, next step after an error (D2, D5); verify a hostile project folder and environment change nothing
- [ ] 2.3 Failing tests, then the endings of D7 incl. session shutdown, reload and a lost server; verify with a fake clock that no process of the group is left after any of them
- [ ] 2.4 Failing tests, then the per-tool record (D6); verify with two bridge processes, two that take over the same dead holder at once, a reload in the same process, a leftover gcloud configuration, and a reused process id that is not killed
- [ ] 2.5 Failing tests, then `checkPastedAddress` and the loopback request (D3); verify a table with other hosts, ports, paths, states, user info and encoded forms makes no request, a redirect is not followed, and a listener on `[::1]` only is reached
- [ ] 2.6 Failing tests, then the `gh` entry incl. the access list and access covered by broader access; verify they pass
- [ ] 2.7 Failing tests, then the `gcloud` and `gcloud-adc` entries incl. a refused code, a named account, `GOOGLE_APPLICATION_CREDENTIALS`, the temporary configuration and its removal; verify they pass
- [ ] 2.8 Failing tests, then the `npm` entry incl. the pinned registry; verify they pass
- [ ] 2.9 Failing tests, then the `rclone` entry incl. its local link; verify they pass
- [ ] 2.10 Failing tests, then the `wrangler` entry incl. the `npx` fallback; verify they pass
- [ ] 2.11 Outcome log with tool and duration; verify a log-capture test at debug level finds no code, address, token or raw output
- [ ] 2.12 Test in `packages/extension/src/__tests__/cli-sign-in-tools.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-gate.test.ts`: fake program as `gh`, `gcloud`, `gcloud-adc`, `npm`, `rclone`, `wrangler`; then `aws` and `gh; rm` · request each, approve · six times `signed_in`; the last two refused and 0 processes started (test-plan #E1)
- [ ] 2.13 Test in `packages/extension/src/__tests__/cli-sign-in-tools.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-gate.test.ts`: gh holds `repo, admin:org`; requests `read:org`, `workflow`, `admin:everything` · request each · `already_signed_in`; a code step naming `workflow`; refused with 0 processes (test-plan #E2)
- [ ] 2.14 Test in `packages/extension/src/__tests__/cli-sign-in-tools.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-input-limits.test.ts`: account `--configuration=a@b.com`, account `dana@northwind.dev`, remote `-v`, remote `missing`, remote of type `s3` · request each · only the second starts a login; the others are refused with 0 processes (test-plan #E3)
- [ ] 2.15 Test in `packages/extension/src/__tests__/cli-sign-in-tools.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-gate.test.ts`: working login; `GH_TOKEN` set; `GOOGLE_APPLICATION_CREDENTIALS` set for `gcloud-adc`; program absent; gh signed out with exit 0 · request · `already_signed_in`; `token_in_environment` twice; `tool_missing`; a login starts (test-plan #E4)
- [ ] 2.16 Test in `packages/extension/src/__tests__/cli-sign-in-tools.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-gate.test.ts`: active configuration on `a@x.dev`; then an active configuration without an account · sign in `b@x.dev` · result names `b@x.dev`; first case still `a@x.dev`, second case `b@x.dev`; no `pi-cli-signin-` configuration left; a user's own `pi-cli-signin-mine` untouched (test-plan #E5)
- [ ] 2.17 Test in `packages/extension/src/__tests__/cli-sign-in-address.test.ts` through `checkPastedAddress` and the loopback request, modelled on `packages/extension/src/__tests__/sudo-askpass-input-limits.test.ts`: the right address on `localhost`, `127.0.0.1`, `[::1]`; then https, other host, `localhost.evil.test`, user info, other port, other path, wrong state, missing state, two states, empty text · paste each · exactly the first three give one GET each to a loopback literal; all others give 0 requests (test-plan #E6)
- [ ] 2.18 Test in `packages/extension/src/__tests__/cli-sign-in-address.test.ts` through `checkPastedAddress` and the loopback request, modelled on `packages/extension/src/__tests__/sudo-askpass-helper.test.ts`: local listener that answers with a redirect to a second test server; listener on `[::1]` only · send the pasted address · second server gets 0 requests; the `[::1]` listener gets one (test-plan #E7)
- [ ] 2.19 Test in `packages/shared/src/__tests__/cli-sign-in-links.test.ts` through `isAllowedSignInLink`, modelled on `packages/shared/src/__tests__/sudo-credential-config.test.ts`: each tool with its own host, another tool's host, http, a port, user info, `github.com/login/device/x`, a Dropbox link for a remote of type `drive` · check each · true only for the tool's own https link; each expected value written beside its row (test-plan #E8)
- [ ] 2.20 Test in `packages/extension/src/__tests__/cli-sign-in-runner.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-helper.test.ts`: project folder with a hostile `.npmrc`, `node_modules/.bin/wrangler` first on `PATH`; environment with `npm_config_registry`, `NODE_OPTIONS`, `GH_HOST`, `RCLONE_CONFIG_PASS` · start `npm` and `wrangler` logins · fake program reports the pinned registry, an empty working folder, none of the first three variables, the kept fourth, and a path outside the project (test-plan #E9)
- [ ] 2.21 Test in `packages/extension/src/__tests__/cli-sign-in-runner.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-helper.test.ts`: two bridge processes; same tool; then different tools · both request while the first waits · one waits, the other returns `in_progress`; different tools both wait (test-plan #E10)
- [ ] 2.22 Test in `packages/extension/src/__tests__/cli-sign-in-runner.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-helper.test.ts`: fake program with a child that ignores the first signal · cancel, abort, 15 min limit, session shutdown, extension reload, server away for 60 s (fake clock) · each ends with its own outcome, and no process of the group is alive; shutdown and reload finish within 2 s (test-plan #X1)
- [ ] 2.23 Test in `packages/extension/src/__tests__/cli-sign-in-runner.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-helper.test.ts`: silent program, wrong host in the link, output without a code, exit before the first step · start · `start_timeout` at 15 s (60 s with `npx`), `unexpected_output`, `unexpected_output`, `failed`; 0 steps sent; the program's text is in no result (test-plan #X2)
- [ ] 2.24 Test in `packages/extension/src/__tests__/cli-sign-in-runner.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-helper.test.ts`: records of a killed bridge: login still running; process id reused by another program; start time unreadable; older instance id of this process; two bridges taking over at once · request the same tool · login stopped; other program alive twice; taken over; exactly one of the two waits; the recorded gcloud configuration is gone (test-plan #X3)
- [ ] 2.25 Test in `packages/extension/src/__tests__/cli-sign-in-tools.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-gate.test.ts`: fake gcloud that refuses the first code; then with a named account · paste a code, then a good one · second step has a new link and the error, `another account` only when one was named; ends `signed_in`; the end time never moved (test-plan #X4)
- [ ] 2.26 Test in `packages/extension/src/__tests__/cli-sign-in-tools.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-gate.test.ts`: fake rclone that ends on a wrong state · paste a wrong address, then the right one · same process throughout; ends `signed_in` (test-plan #X5)
- [ ] 2.27 Test in `packages/extension/src/__tests__/cli-sign-in-runner.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-redaction.test.ts`: code `4/0SECRET-CODE`, an address, and a program that prints a token; success and failure · capture debug logs, tool result and the record file · none of the three appears anywhere; logs hold event, request id, tool, outcome and duration only (test-plan #X6)

## 3. Messages and tool

Blocked by: 2

- [ ] 3.1 `cli_sign_in_*` messages, the shared link table (D5) and the server feature flag (D4); verify type check
- [ ] 3.2 Outbox exemption, immediate lane, session-owner and tier tables (D4); verify tests that a response sent while disconnected is never delivered and one from another owner or a lower tier is dropped
- [ ] 3.3 Failing tests, then the server relay: audience and trust before a login starts, resume without an audience check, link check per remote type, one answer per step, current step and outcome for later browsers, an answer that cannot be delivered, a session that never returns, no pasted value kept; share code with the sudo relay where it is the same; verify both relays' tests pass
- [ ] 3.4 Register `cli_sign_in` at session start; its guideline says to use it instead of running a login in the shell; verify a registration test and that other tools are refused
- [ ] 3.5 Test in `packages/server/src/__tests__/cli-sign-in-relay.test.ts` through the server relay, modelled on `packages/server/src/__tests__/sudo-credential-gateway.test.ts`: control-tier browser, observe-tier browser, browser of another owner, older client, no browser, untrusted remote bridge · bridge sends `open` · `ready` only for the first; `refused` for the rest, after 2 s on a fake clock where a browser is silent; no login starts (test-plan #E11)
- [ ] 3.6 Test in `packages/server/src/identity/__tests__/cli-sign-in-tiers.test.ts` through the message tier and owner tables, modelled on `packages/server/src/identity/__tests__/sudo-credential-tiers.test.ts`: every browser-to-server `cli_sign_in_*` message from observe, control, operate and another owner · send each · dropped, passed, passed, dropped (test-plan #E12)
- [ ] 3.7 Test in `packages/extension/src/__tests__/cli-sign-in-bridge.test.ts` through `runCliSignIn`, modelled on `packages/extension/src/__tests__/sudo-askpass-immediate-lane.test.ts`: server identity without the `cli-sign-in` feature · agent calls the tool · `unanswerable` at once, 0 messages sent, 0 processes started (test-plan #E13)
- [ ] 3.8 Test in `packages/server/src/__tests__/cli-sign-in-relay.test.ts` through the server relay, modelled on `packages/server/src/__tests__/sudo-credential-wiring.test.ts`: a pasted code `4/0SECRET-CODE` · answer, then inspect logs, event store, stored questions and a browser that connects later · the code is in none of them (test-plan #X7)
- [ ] 3.9 Test in `packages/server/src/__tests__/cli-sign-in-relay.test.ts` through the server relay, modelled on `packages/server/src/__tests__/sudo-credential-gateway.test.ts`: waiting sign-in; bridge away 59 s and 61 s; last browser gone; sign-in ends while the bridge is away · reconnect (fake clock) · same step again without an audience check; card ends as failed; login keeps waiting; the outcome arrives after the reconnect (test-plan #X8)
- [ ] 3.10 Test in `packages/server/src/__tests__/cli-sign-in-relay.test.ts` through the server relay, modelled on `packages/server/src/__tests__/sudo-credential-gateway.test.ts`: bridge socket closed when the answer arrives; then two browsers answering one step · answer · browser told it was not sent and the step is open again; of two answers exactly one reaches the bridge (test-plan #X9)
- [ ] 3.11 Test in `packages/client/src/hooks/__tests__/useWebSocket-cli-sign-in-outbox.test.ts` through the client's send function, modelled on `packages/client/src/hooks/__tests__/useWebSocket-sudo-outbox.test.ts`: browser offline · submit a code, then reconnect · the send is refused at once; 0 `cli_sign_in_*` frames after the reconnect (test-plan #X10)
- [ ] 3.12 Test in `packages/server/src/__tests__/cli-sign-in-relay.test.ts` through the server relay, modelled on `packages/server/src/__tests__/sudo-credential-gateway.test.ts`: sign-in ended; browser returns after 14 min and after 16 min (fake clock) · subscribe · outcome shown; nothing shown (test-plan #X11)

## 4. Chat card

Blocked by: 3

- [ ] 4.1 Failing component tests, then the card per the accepted mockup and `mockups/ui-plan.md`: four kinds, every state, refused copy, keyboard use and labels, countdown not announced each second; share the countdown with `OAuthFlowView`; verify they pass
- [ ] 4.2 Session card and attention indicators count the waiting sign-in like a question; verify tests
- [ ] 4.3 Strings in every client language; verify `npm run i18n:parity`
- [ ] 4.4 Browser E2E on the docker harness with the fake program: one sign-in per kind from a non-local address, reload while waiting, cancel; verify the spec passes
- [ ] 4.5 Test in `packages/client/src/components/__tests__/CliSignInCard.test.tsx` through the card component, modelled on `packages/client/src/components/__tests__/SudoCredentialDialog.test.tsx`: a step of each kind; one with `workflow`; one for `gcloud-adc` · render, open the page · code with copy; link only; code field; address field with its explanation; access named; shared-login warning shown; fields appear only after opening (test-plan #F1)
- [ ] 4.6 Test in `packages/client/src/components/__tests__/CliSignInCard.test.tsx` through the card component, modelled on `packages/client/src/components/__tests__/SudoCredentialDialog.test.tsx`: clipboard that rejects · choose "Copy code and open GitHub" · text says to type the code; "Code copied" never appears; the page still opens (test-plan #F2)
- [ ] 4.7 Test in `packages/client/src/components/__tests__/CliSignInCard.test.tsx` through the card component, modelled on `packages/client/src/components/__tests__/SudoCredentialDialog.test.tsx`: refused code, named account, wrong address, answer not sent · next step arrives with the error · message linked to the field by `aria-describedby`, field empty and enabled; the first two offer a new link (test-plan #F3)
- [ ] 4.8 Test in `packages/client/src/components/__tests__/CliSignInCard.test.tsx` through the card component, modelled on `packages/client/src/components/__tests__/SudoCredentialDialog.test.tsx`: `signed_in` with and without an account, `cancelled`, `expired`, `failed` · settle · one line each with the computer's name; 0 buttons and 0 fields (test-plan #F4)
- [ ] 4.9 Test in `packages/client/src/components/__tests__/CliSignInCard.test.tsx` through the card component, modelled on `packages/client/src/components/__tests__/SudoCredentialDialog.test.tsx`: end time 121 s, 119 s and 0 s away (fake clock) · time passes · normal, then warning style; never below 0:00; the live region does not change while only the time does (test-plan #F5)
- [ ] 4.10 Test in `tests/e2e/cli-sign-in.spec.ts` through the browser, modelled on `tests/e2e/copy-insecure-context.spec.ts`: fake program, browser on a non-local address, one sign-in per kind · complete each in the card · each card ends with the account line, the agent's next message appears, and the host opened 0 browsers (test-plan #F6)
- [ ] 4.11 Test in `tests/e2e/cli-sign-in.spec.ts` through the browser, modelled on `tests/e2e/reload-during-run.spec.ts`: `gcloud` step with text typed in the field · reload the page · same link and end time, empty field; the sign-in still completes (test-plan #F7)
- [ ] 4.12 Test in `tests/e2e/cli-sign-in.spec.ts` through the browser, modelled on `tests/e2e/copy-insecure-context.spec.ts`: the same session open in two browsers · submit in one · both show the same outcome line; a second submit has no effect (test-plan #F8)
- [ ] 4.13 Manual check: all states in Base dark, Base light and one more palette at 375, 768 and 1440 px · a person compares with the mockup · [judgment: matches the mockup, nothing clipped] (test-plan: manual-only) (test-plan #F9)

## 5. Records and user documentation

Blocked by: 4

- [ ] 5.1 AGENTS.md rows for the new and touched files; verify `kb agents` lists them
- [ ] 5.2 Via DocScribe: `docs/security/credentials-and-secrets.md` entry and the durable decisions D1 and D7 in `docs/architecture.md`; verify they exist
- [ ] 5.3 `packages/docs-site/src/content/docs/tools/connected-apps.mdx`: signing in command-line tools from chat; verify the docs-site build
- [ ] 5.4 Capture target for the card; verify `check-frames` and `check-inventory`
- [ ] 5.5 `docs/user-features.md` bullet via DocScribe and its entry in `packages/docs-site/src/user-features-map.json`; verify the docs-site build

## 6. Validate

Blocked by: 5

- [ ] 6.1 Manual check: test accounts for all supported tools, a phone on a remote address · sign each tool in for real, switching to the provider's page on the phone · [a person confirms each tool works in the session; the dashboard's logs, stores and the session file hold no code or token] (test-plan: manual-only) (test-plan #X12)
