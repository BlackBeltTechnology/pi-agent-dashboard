# Test Plan — add-remote-worker-delegation

Stage: design   Generated: 2026-12-25

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| E1 | worker-daemon: hello | BVA | L1 | automated | hello frames with 64 and 65 heads for one repo key, and with 256 and 257 repo keys | parseWorkerFrame() | 64 and 256 are kept whole; 65 is cut to 64; 257 keys are rejected |
| E2 | worker-daemon: prepare task | EP | L1 | automated | worker_spawn frames with taskId `../x`, cwdRel `../../etc`, tool `py;rm` and model `--extension=x` | parseWorkerFrame() | each frame is rejected and the error names the field |
| E3 | bearer-device-auth: idle expiry | BVA | L1 | automated | a device last used at T0, fake clock | the bearer is presented at T0+30d-1s and, on a second device, at T0+30d | the first gets 200, the second 401 `device_expired` |
| E4 | bearer-device-auth: idle expiry | EP | L1 | automated | rows whose deadline is missing, "x", 0 and -1 | the bearer is presented | each gets 401 `device_expired` |
| E5 | bearer-device-auth: separate registry | decision-table | L1 | automated | one valid worker bearer; server without login, with login, and with enforced identity; caller on loopback and on a trusted network | GET /api/sessions, POST /api/session/spawn, POST /api/ws-ticket, POST /api/device-session and POST /mcp | all answer 403 `worker_route_not_allowed` and no session is spawned |
| E6 | bearer-device-auth: worker routes | decision-table | L1 | automated | no credential, an operate device bearer, a login cookie, the local token, a loopback peer | POST /api/worker/ticket | each is refused with 401; an active worker bearer gets 200 |
| E7 | bearer-device-auth: worker routes | EP | L1 | automated | a worker bearer and the raw path /live/x/../../api/worker/ticket | the request is sent | the /live/ handler is not called and the answer is a refusal |
| E8 | bearer-device-auth: worker routes | decision-table | L1 | automated | enforced identity with a recording resolver plugin | POST /api/worker/challenge without a bearer, then POST /api/worker/ticket with one | both answer 200 and the resolver records no call that contains `pi_worker_` |
| E9 | bearer-device-auth: renewal | state-transition | L1 | automated | an open control socket and an unused ticket, both from token A | an operator renews the token to B | the socket closes, the ticket and token A are refused, B connects with the same device id |
| E10 | trusted-networks: worker channel | decision-table | L1 | automated | trust mode `legacy`, a peer in the trusted network, no ticket | upgrade to /ws/worker | the upgrade is refused |
| E11 | bearer-device-auth: downgrade | state-transition | L1 | automated | a state folder with one active and one revoked worker | PairedDeviceRegistry loads that folder | its active and revoked lists contain no worker |
| E12 | remote-worker-delegation: ticket decides | EP | L1 | automated | worker w1 connected, task T2 assigned to w2 | w1 sends worker_task_status `failed` for T2 | T2 stays `running` and one log line records the drop |
| E13 | remote-worker-delegation: task ownership | decision-table | L1 | automated | enforced identity, a task of user A, a browser of user B | the task changes to `running` | B's socket receives the worker name, state and slot counts and no task id, folder or branch |
| E14 | worker heartbeat keeps pairing | state-transition | L1 | automated | one open control socket and a fake clock | 45 days pass with heartbeats only | the bearer is still accepted and the device file was written at most 46 times |
| E15 | remote-worker-delegation: snapshot | EP | L1 | automated | a repository with one staged, one unstaged, one untracked and one ignored file | a snapshot is taken | the first three are in the snapshot tree, the ignored one is not, and the index file bytes are unchanged |
| E16 | remote-worker-delegation: bundles | EP | L1 | automated | an untracked `.env` with content SECRET=xyz | a second repository unpacks only the base bundle | `git cat-file -e` for the `.env` blob fails there |
| E17 | remote-worker-delegation: bundles | decision-table | L1 | automated | worker heads empty, containing the base, and containing the `baseRef` commit | bundles are built | base and snapshot; snapshot only; none |
| E18 | session-spawn: worker target | EP | L1 | automated | baseRef `--upload-pack=x`, a repository without commits, and a shallow clone | a delegation is requested | `invalid_base_ref`, `no_commits` and `shallow_repository`, and refs/worker-snap/ is empty |
| E19 | remote-worker-delegation: returns verified | EP | L1 | automated | a valid return bundle that also holds tag v9 and branch evil | it is posted | refs/worker/<id> moves; tag v9 and branch evil do not exist in the host repository |
| E20 | remote-worker-delegation: return size | BVA | L1 | automated | a limit of 1 MiB; chunked bodies of 1 MiB and 1 MiB + 1 byte without Content-Length | each is posted | the first is read in full; the second gets 413 and no scratch folder remains |
| E21 | remote-worker-delegation: reconcile | state-transition | L1 | automated | tasks in the states running, disconnected, lost and stopped | the worker's hello reports all four ids | the first three show the reported phase; the stopped one gets worker_stop |
| E22 | remote-worker-delegation: slow stop | BVA | L1 | automated | a stop timeout of 30 s and progress reports every 10 s | the final return takes 5 minutes; in a second run no progress comes for 30 s | the first ends `stopped`, the second `lost` |
| E23 | remote-worker-delegation: removing a task | state-transition | L1 | automated | a running task and an ended task whose worker is offline | DELETE is called for both | 409 `task_active` for the first; for the second a discard is sent at every hello until worker_discarded |
| E24 | remote-worker-delegation: last slot | state-transition | L1 | automated | one worker with one free slot | two any-worker spawns start in the same tick | one task exists, the other fails with `no_worker_available`, and one snapshot ref exists |
| E25 | host-cwd-policy: not delegated | decision-table | L1 | automated | a policy on the repository root, on its parent, on repo/secrets, and on another linked worktree | a worker-targeted spawn from repo/app | each fails with `cwd_policy_restricted` and no snapshot ref exists |
| E26 | session-spawn: state folders | EP | L1 | automated | a home folder kept in git that contains .pi/dashboard | a worker-targeted spawn there | `repo_contains_dashboard_state` and no snapshot ref exists |
| E27 | session-spawn: local path bypassed | decision-table | L1 | automated | a host without pi and tmux | browser spawn_session with target any-worker, then a local register in the same cwd | the delegation is accepted; the local session gets no delegated prompt and source is not `dashboard` |
| E28 | session-spawn: role model | EP | L1 | automated | host role planning = anthropic/claude-x | a spawn with model `@planning` targets a worker | worker_spawn carries `anthropic/claude-x` |
| E29 | pi-gateway-auth: reconnect | state-transition | L1 | automated | a registered task bridge | the server is recreated and the bridge registers without a spawn token | the session is on the same task and has the same owner |
| E30 | pi-gateway-auth: before register | state-transition | L1 | automated | a new task bridge socket | an event_forward frame arrives before session_register | no session is created and the following register is accepted |
| E31 | pi-gateway-auth: host actions | decision-table | L1 | automated | a registered task bridge | it sends spawn_new_session, sessions_list, vault_sync_request with certValidation `enforced`, sudo_credential_request and canvas_server_declare | no process starts, no session or vault value changes, and five refusals are logged |
| E32 | pi-gateway-auth: reported paths | EP | L1 | automated | a register with cwd = a pinned host folder, sessionFile = a file in a temp host folder and pid = a live host process | the register is handled and the session is force-killed | the session cwd is `worker:<workerId>/<taskId>`, the temp folder is unchanged and the process is alive |
| E33 | pi-gateway-auth: session ids | EP | L1 | automated | the id of an archived host session and the id of another task's session on the same worker | a task bridge registers with each | both are refused, the archive entry stays archived and the other session is unchanged |
| E34 | remote-worker-delegation: publishing | EP | L1 | automated | a task delegated with an untracked `.env`, and one agent commit to a tracked file | the task is pushed to a bare remote | no commit on the remote branch contains `.env` and the agent commit is there |
| E35 | remote-worker-delegation: publishing | decision-table | L1 | automated | an agent commit that edits a file that was uncommitted at delegation | push without a digest, with a wrong digest, and with the returned digest | 409 with every uncommitted file, 409, and success with the full history |
| E36 | remote-worker-delegation: published twice | state-transition | L1 | automated | a pushed task that returns one more commit | push again; then rewrite the first commit and push | a fast-forward with each commit once; then 409 `history_rewritten` |
| E37 | remote-worker-delegation: merge target | decision-table | L1 | automated | a task from branch feature; checkout on main, checkout on feature but dirty, and checkout on feature and clean | merge is requested | `branch_not_checked_out`, `dirty_main`, and a merge commit on feature; main never moves |
| E38 | design D11: hooks off | EP | L1 | automated | core.hooksPath set to a tracked .husky folder and an agent commit that adds post-merge writing a marker file | the task is merged | the marker file does not exist |
| E39 | worker-daemon: pairing | decision-table | L1 | automated | origins http://dash.example.com, http://127.0.0.1 and http://100.64.0.5, and NODE_TLS_REJECT_UNAUTHORIZED=0 with https | pair runs with a matching --fingerprint | `insecure_origin`, success, success, `tls_verification_disabled`; the fake server saw no bearer in the refused cases |
| E40 | worker-daemon: provider hosts | EP | L1 | automated | secrets files with ANTHROPIC_API_KEY, with only FOO_KEY, and FOO_KEY plus --allow-egress foo.example:443 | start computes the allowlist | api.anthropic.com:443; exit `no_provider_host` that names FOO_KEY; foo.example:443 |
| E41 | worker-daemon: cache | EP | L1 | automated | two simultaneous cold tasks of one repository | both are prepared | both succeed, one cache exists, and it holds no object that is only in a snapshot |
| E42 | worker-daemon: container profile | decision-table | L1 | automated | docker and podman adapters and one task | the run arguments are built | they contain --cap-drop ALL, --pids-limit, --workdir and the /ws/bridge relay URL, and no worker bearer or provider key |
| E43 | worker-daemon: egress | EP | L1 | automated | names that resolve to 127.0.0.1, 10.0.0.1, 169.254.169.254, 100.64.0.1, ::ffff:127.0.0.1 and fc00::1, and the literal 1.1.1.1, all on the allowlist | CONNECT is sent to the proxy | each gets 403 and the host is logged |
| E44 | worker-daemon: relay | decision-table | L1 | automated | a relay on a loopback port | GET /api/sessions, POST /api/ws-ticket for scope browser, the same for scope bridge, and a connection without the task key | 403, 403, 200 without any server request, and a closed connection |
| E45 | worker-daemon: isolation | EP | L2 | automated | a real task container | it dials the worker's address, its gateway, 1.1.1.1 and another task's relay | all four fail and its own relay answers |
| E46 | worker-daemon: leftover work | decision-table | L1 | automated | task repositories with an uncommitted file, a stash, a commit on another branch, a detached head, a new LFS file, a broken .git, and a clean one | the task stops | the first six keep the folder and report leftover; the clean one is deleted after the ack |
| E47 | worker-daemon: one daemon | state-transition | L1 | automated | a running daemon | start runs again with the same worker home | exit code is not 0, the output has `already_running`, and the server saw one hello |
| E48 | remote-worker-delegation: liveness | BVA | L1 | automated | a heartbeat timeout of 45 s and a fake clock | no frame arrives for 44 s and, on a second worker, for 46 s | the first is still online; the second is offline, its socket is closed and the scheduler skips it |
| E49 | remote-worker-delegation: scheduler | decision-table | L1 | automated | workers A and B with free slots: only B has the base; neither has it and A is 1/2 used; the image is allowed only on B; all are full | an any-worker target is scheduled | B, B, B, and `no_worker_available` |
| E50 | remote-worker-delegation: bundle store | state-transition | L1 | automated | bundles of a task that reported `starting`, of an ended task, and an unconfirmed one older than the 1 h limit | the cleanup runs | no bundle file of the three remains and a fresh unconfirmed bundle does |
| E51 | remote-worker-delegation: observable | EP | L1 | automated | a worker that connects, gets a task, returns and stops, with captured logs | the run ends | each event has one line with worker and task id; no line contains the bearer, the ticket or the prompt |
| E52 | remote-worker-delegation: project image | decision-table | L1 | automated | an observe client, an operate client, and a repository file that names an image | each tries to set the image for a repository | 403, stored, and no effect on the stored value |
| E53 | worker-daemon: project image | decision-table | L1 | automated | an image that is not allowed, one without pi, and one without python3 for a task that needs it | the task is started through the adapter stub | `image_not_allowed` with 0 pulls, `image_incompatible`, and `toolchain_missing` that names python3 |
| E54 | worker-daemon: CLI and runtimes | decision-table | L1 | automated | only podman installed, no runtime installed, and a stopped daemon with stored state | the hello is built, and status runs | runtimes [podman]; 0 slots with a reason; exit 0 with connection `stopped` and the stored fingerprint |
| E55 | bearer-device-auth: issuing | decision-table | L1 | automated | a login session, a paired operate bearer and a worker bearer | POST /api/worker-devices with label m2 | the session gets a token once and GET lists m2 without it; the other two are refused and create nothing |
| E56 | pi-gateway-auth: own path | decision-table | L1 | automated | worker w1 with tickets, an own running task, an own stopped task, a task of w2 and an unknown id | w1 opens each bridge path over plain HTTP with an X-Forwarded-For header | the first is admitted; the other three get the same refusal |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|----|----|----|----|----|----|----|
| P1 | remote-worker-delegation: ingest budget | threshold | L1 | automated | a 2 MB return bundle on a full clone of this repository (skipped when shallow) | p95 of ingest ≤ 200 ms | 20 runs |
| P2 | worker-daemon: warm spawn budget | threshold | L2 | automated | 10 warm spawns of this repository on one worker | p95 from worker_spawn to running ≤ 5 s; each snapshot bundle < 1 MB | 10 spawns |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|----|----|----|----|----|----|----|
| F1 | worktree-spawn-dialog: Run on | state-transition | L3 | automated | no worker, then one online worker with 1 of 2 slots free | the worktree dialog is opened in both states | no selector; then Local, the worker with 1/2 free, and Any worker, with Local selected |
| F2 | worktree-spawn-dialog: modes | decision-table | L3 | automated | a host worktree folder named like the new branch and a remembered ACP agent | the user picks Any worker, then the pull-request mode | create is enabled and the agent is pi; in pull-request mode worker targets are disabled and Local is selected |
| F3 | remote-worker-delegation: card | state-convergence | L3 | automated | a delegated session of folder F from a scripted fake worker | it registers and the page is reloaded | the card is under F with the worker badge both times and no /api/git/status request was sent for it |
| F4 | remote-worker-delegation: publishing | state-convergence | L3 | automated | a returned task whose commits depend on uncommitted files a.ts and .env | the user clicks Push in Settings › Workers | both file names are shown before a button that includes them can be clicked |
| F5 | session-spawn: late failure | state-convergence | L3 | automated | a scripted fake worker that reports toolchain_missing for python3 after the spawn was answered | the user delegates from the dialog | the spawn error banner names python3 |
| F6 | remote-worker-delegation: the dashboard shows workers | visual/subjective | — | manual-only | the Run on selector, the Workers settings page and the worker badge in light and dark theme, at desktop and phone width | a person compares them with the change's mockup | [judgment: matches the mockup and reads clearly; no automatable observable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| X1 | bearer-device-auth: revoke | fault-injection (abort) | L1 | automated | a worker with an open control socket and one running task | the operator revokes it | the socket closes, the task is `lost`, and no worker_spawn is sent afterwards |
| X2 | remote-worker-delegation: returns verified | fault-injection (abort) | L1 | automated | a corrupt bundle and a bundle with unrelated history | each is posted as a return | 422 `bundle_verify_failed` and 422 `return_not_descendant`; the ref and the host object count are unchanged |
| X3 | bearer-device-auth: revoked during a return | fault-injection (abort) | L1 | automated | a return upload that has sent half its bytes | the worker is revoked | the request is aborted and refs/worker/<id> does not move |
| X4 | remote-worker-delegation: stop | fault-injection (delay) | L1 | automated | a stop requested while the worker is offline | the server restarts and the worker connects 10 minutes later | worker_stop is sent at that hello and the task ends `stopped` |
| X5 | spawn-correlation: never registers | fault-injection (abort) | L1 | automated | a register timeout of 30 s and a task in `starting` | the server restarts and 30 s pass without a register | REGISTER_TIMEOUT is reported with the request id and worker_stop is sent |
| X6 | spawn-correlation: prepare timeout | fault-injection (delay) | L1 | automated | a prepare timeout of 120 s | a transfer reports bytes every 10 s for 10 minutes; in a second run reports stop | the first is not stopped; the second fails with WORKER_PREPARE_TIMEOUT after 120 s |
| X7 | worker-daemon: redirects | fault-injection (abort) | L1 | automated | a server that answers 307 to a second server | challenge, ticket, bundle and return are requested | each reports `redirect_refused` and the second server received 0 requests |
| X8 | worker-daemon: refusals | decision-table | L1 | automated | a running task and a server that answers device_revoked, device_expired, or 401 without a code | the ticket mint runs | containers are stopped only for device_revoked; the last case reports `server_refused` and retries after 5 minutes |
| X9 | worker-daemon: cache corrupted | fault-injection (abort) | L1 | automated | a running task that borrows a cache whose newest pack is truncated | a new task for that repository arrives | `cache_corrupt` is reported, a new generation is made, and the old cache folder still exists while the task runs |
| X10 | worker-daemon: no agent code on the worker | fault-injection (abort) | L2 | automated | a task whose repository has a post-checkout hook, a core.fsmonitor command and a symlink to a folder outside, each writing or exposing a marker | return, stop and cleanup run with a real container | no marker file exists on the worker machine and the linked folder is unchanged |
| X11 | worker-daemon: agent crash | fault-injection (abort) | L2 | automated | a running task container | the pi process is killed | the container exits within 10 s and the task ends `failed` with `container_exited` |
| X12 | worker-daemon: connection flood | BVA | L1 | automated | a limit of 64 proxy connections per task and two tasks | task A opens 65 connections | the 65th is refused and task B can still open one |
| X13 | worker-daemon: relay after restart | fault-injection (abort) | L2 | automated | a running task on a Linux worker | the daemon is killed and started again | the bridge is registered again within 60 s and the task container has the same id |
| X14 | worker-daemon: server unreachable at stop | fault-injection (abort) | L1 | automated | a task with one unreturned commit | the container exits while the server is down for 5 minutes | the folder exists until worker_return_ack arrives and the server then has the commit |
| X15 | worker-daemon: endless output | fault-injection (delay) | L1 | automated | an adapter whose git call writes without end, and one that never returns | the branch watcher runs | the calls end at 1 MiB and at 30 s, and a second task's return is uploaded |
| X16 | round trip | state-transition | L3 | automated | the docker harness with one real worker | delegate from the dialog, commit in the container, restart the server, commit again, stop | refs/worker/<id> holds both commits, the task is `stopped` and the slot count is back to full |
| X17 | worker-daemon: folder and secrets access | fault-injection (abort) | L2 | automated | a worker home below a folder of mode 0700 owned by another user, and a 0600 secrets file the container user cannot read | start runs in each case | exit is not 0, with `worker_home_not_writable` and `secrets_not_readable` |
| X18 | worker-daemon: folder limit | BVA | L1 | automated | a folder limit of 20 GiB and a free-space floor of 10 GiB, with stubbed sizes | a task folder reports 20 GiB + 1 byte; free space reports 9.9 GiB | the task ends with `disk_limit` after its return; the next hello offers 0 slots |

---

## Coverage summary

- Requirements covered: 62/62 have at least one scenario; the tasks of the owning groups add narrower checks
- Scenarios by class: edge 56 · perf 2 · frontend 6 · error 18
- Scenarios by level: L1 69 · L2 6 · L3 6
- Scenarios by disposition: automated 81 · manual-only 1

## New infra needed

- `qa/tests/30-worker-container.sh`: needs Docker or podman and the worker image; not part of `npm test`. The OS coverage of `qa/` does not apply to it: run it on Linux and on macOS with OrbStack.
- A scripted fake worker for Playwright (`tests/e2e/helpers/fake-worker.ts`): connects over `/ws/worker` with a real worker token and plays frames; no container.
- A second OS user on the L2 machine for the folder access row X17.
