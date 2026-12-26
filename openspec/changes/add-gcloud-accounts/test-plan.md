# Test Plan — add-gcloud-accounts

Stage: design   Generated: 2026-12-27

Seams confirmed by the user. Levels: L1 = vitest, L3 = Playwright on the docker harness.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| E1 | Google Cloud accounts list | equivalence partitioning | L1 | automated | gcloud folder with configurations `prod` and `staging` on one user account, `ci` on a service account, one signed-in account without a configuration | read the list | 4 rows: `prod`, `staging`, `ci` without actions, one with a suggested name; no file in the folder changed |
| E2 | Google Cloud accounts list | state transition | L1 | automated | `prod` and `staging` share an account, `staging` active | make a third account's row the default | both rows keep name and project; `active_config` names the third |
| E3 | Name, project and default | boundary values | L1 | automated | names `a`, `work-2`, `My Work`, `2work`, empty, an existing name; project IDs `rackinspect-prod`, `x%PATH%`, `a&b` | save each | `a`, `work-2`, `rackinspect-prod` accepted; the others refused with a code and the fake gcloud is not started |
| E4 | Several accounts at once | state transition | L1 | automated | no default account, then `work` as default | save a first account, then a second without "Make this the default account" | the first becomes active; after the second `active_config` is unchanged |
| E5 | Sign out | decision table | L1 | automated | account in a dashboard-made and in a user-made configuration; also as the only account with no `default` configuration | sign it out | dashboard-made configuration gone; user-made file byte-identical and listed as `Sign in again`; `default` exists and is active in the only-account case |
| E6 | Sign-in from any browser | state transition | L1 | automated | a new account; then the same account again, listed in two rows | complete the sign-in flow with an accepted code | result names the email; new account adds one row, renewed account adds none; default unchanged; no `pi-signin-` configuration left; no host browser opened |
| E7 | Sign-in secrets stay private | decision table | L1 | automated | callers at tier observe, control, operate | every `/api/plugins/google/cloud/*` route | refused, refused, allowed, the same as `/api/plugins/google/accounts` |
| E8 | Agents can choose an account | decision table | L1 | automated | session on the host; session on another computer | call `gcloud_accounts` | names, emails, projects, status, default and the per-command hint, no credential; refused with `origin_denied` |
| E9 | Changes ask first | decision table | L1 | automated | at least 100 command lines: every one in the spec and every form named in design D3, bash and PowerShell | classify each | the literal expected value `none`, `read` or `ask` written beside each line |
| E10 | Credentials are not read-only | equivalence partitioning | L1 | automated | the shipped group tree and every `list` / `describe` path whose words name a secret, token, key, password or OAuth | classify each path | `ask`, except the paths written out as harmless in the test |
| E11 | The question and its answers | decision table | L1 | automated | `gcloud run deploy api --source .` allowed for the session | run it for `web`; with `--configuration=northwind`; run `gcloud run services delete web` | 0, 1 and 1 new questions; the delete question has no session option |
| E12 | Changes ask first | pairwise | L1 | automated | `bash`, `powershell`, `ctx_execute` with a shell language, `ctx_batch`, an in-process subagent | each runs `gcloud projects delete p` | each asks before anything runs |
| E13 | Host detection for provider setup | decision table | L1 | automated | temp gcloud folders: POSIX, `CLOUDSDK_CONFIG`, `%APPDATA%`; two accounts, one without a configuration, one service account | detect `google-vertex` | both user accounts with name, email, project and default; no service account; no value from any credentials file |
| E14 | Missing fields are explained | decision table | L1 | automated | file path of a user account with `/` and with `\`, of a service account, and an ordinary key file | detect the method | `adc`, `adc`, `service-account`, `service-account` |

### Performance

| id | requirement | technique | level | disposition | workload | trigger | metric + threshold |
|---|---|---|---|---|---|---|---|
| P1 | The list appears before its checks | threshold | L1 | automated | 10 accounts, fake gcloud that takes 30 s per call | request the list | answer below 5,000 ms with 10 rows in state `checking`; at most 3 gcloud processes at once |

### Frontend and manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| F1 | Sign-in from any browser | state transition | L1 | automated | dialog waiting for a code, then a refused code | submit with Enter | error linked to the field by `aria-describedby`, a new link offered, the field empty |
| F2 | Sign-in from any browser | equivalence partitioning | L1 | automated | 273 projects; a project list that failed | type `gemini`; type an ID by hand | only matching projects listed; the typed ID can be saved, and saving without one works |
| F3 | Sign out | state transition | L1 | automated | three accounts, the default used by two configurations | choose Sign out on the default | dialog names both configurations and says sessions and terminals lose it; confirm is disabled until a new default is chosen |
| F4 | Google Cloud accounts list | visual/subjective | — | manual-only | the section and dialog in Base dark, Base light and one more palette at 375, 768 and 1440 px | a person compares with the mockup | [judgment: matches the mockup, nothing clipped] |
| F5 | `provider-setup-action` slot | state transition | L1 | automated | a claim for `google-vertex`; none; the plugin turned off while open; a component that throws; a claim without `providerId` | render the pane; validate the manifest | component; fallback three times; the manifest is refused |
| F6 | Values come from the host where possible | decision table | L1 | automated | new setup with `work` and `northwind`; a stored default-credentials setup with `work` signed in | choose `northwind` and save; edit only the region and save | body holds `northwind`'s file, project and region; body holds only the region |
| F7 | Sign-in from any browser | state convergence | L3 | automated | docker harness with the fake gcloud on its PATH, browser at a non-loopback address | sign in `work`, add `northwind`, make `northwind` the default, reload | both listed after the reload, `northwind` marked as default, no browser started in the container |
| F8 | Changes ask first | state convergence | L3 | automated | harness session with the faux model running `gcloud projects list`, then `gcloud projects delete p` twice | refuse the first question, allow the second | no question for the list; the fake gcloud's call log holds exactly one delete |
| M1 | Sign-in from any browser | real service | — | manual-only | a real Google account on macOS, Linux and Windows hosts | sign in from another computer, run one Vertex request with an account that is not the default | [judgment: real Google pages and accounts, not automatable] |
| M2 | Sign out | real service | — | manual-only | one real test account signed in to gcloud on two machines | sign it out in the dashboard | [judgment: whether the other machine loses its login; the dialog text is corrected to match] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| X1 | Problems say what to do | fault injection (abort) | L1 | automated | fake gcloud silent; showing a link but never ending; child process ignoring the first signal | 15 s without a link, 10 min without a code, cancel (fake clock) | each ends with its own code; no process of the group is alive; accounts unchanged |
| X2 | Problems say what to do | fault injection (missing dependency) | L1 | automated | gcloud absent; present only on the login shell path; Windows with `gcloud.cmd` | availability check | `missing`; found; found and started through `cmd.exe` with the arguments intact |
| X3 | Expired sign-in is visible | decision table | L1 | automated | fake answers: ok, `invalid_grant`, reauth error, no credential, network error, timeout | status check | `Connected`, `Sign in again` three times, `could not check` twice |
| X4 | Sign-in from any browser | fault injection (abort) | L1 | automated | fake gcloud refusing the code; the server restarted in the middle of a sign-in; a user configuration named `pi-signin-mine` | paste the code; start the server | outcome `code_rejected` and the next flow has a different link; only the recorded temporary configuration is removed |
| X5 | Sign-in secrets stay private | invariant | L1 | automated | code `4/0SECRET-CODE`, a link and an email, sign-in succeeding and failing | capture logs at debug level, all API answers and the flow status | the code appears nowhere; the link only in the pending flow status; no email in info logs |
| X6 | No one to ask | fault injection (delay) | L1 | automated | a question nobody answers; a session without a user interface; a refusal (fake clock) | run `gcloud run deploy api --source .` | blocked at 5 min and at once, both naming the setting; the refusal says the user declined |
| X7 | The setting | fault injection (abort) | L1 | automated | setting off; setting unreadable; setting changed between two commands | run `gcloud run deploy api --source .` | 0 questions; 1 question; the second command follows the new value |
| X8 | Readiness is pi's verdict | state transition | L1 | automated | a ready Vertex setup using an account's file | delete the file, read the status; restore it, read again | `piReady` true, false, true without a credential write; the row text says to sign the account in again |

## Coverage summary

- Requirements covered: 25/25 (The list reads and warns, nothing more: through E1; Provider setup action reports its result: through F6; Provider setup action falls back: through F5; Provider settings catalogue: through E14; Row summary: through X8)
- Scenarios by class: edge 14 · perf 1 · frontend and manual 10 · error 8
- Scenarios by level: L1 28 · L2 0 · L3 2
- Scenarios by disposition: automated 30 · manual-only 3

## New infra needed

- A fake `gcloud` script (task 2.1) shared by the L1 tests and the docker harness, with a call log.
