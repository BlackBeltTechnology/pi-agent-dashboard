# Test Plan — add-worker-session-broker

Stage: design   Generated: 2026-12-27

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| E1 | Streams are admitted once, for the owning worker | decision-table | L1 | automated | stream ids that are used, 11 s old, unknown, of another worker and of an ended task; a loopback caller with a login cookie; a browser ticket | each opens /ws/worker/stream/:streamId | every upgrade is refused with the same status and body, and a fresh id with the right ticket is accepted |
| E2 | Streams are admitted once, for the owning worker | state-transition | L1 | automated | a worker with an open terminal and an open preview stream | the operator revokes the worker | both sockets are closed and a new operation answers `worker_offline` |
| E3 | Operations are bounded | BVA | L1 | automated | 8 open short operations of one task and a free second task, fake clock | a 9th operation is requested for the first task and one for the second | the second task is served at once; the 9th waits and gets `worker_busy` after 5 s |
| E4 | Session operations run inside the task container | decision-table | L1 | automated | frames with the operations `read`, `term`, `exec` and an empty name | the daemon receives each | `read` and `term` start the helper with only their name as argument; the others answer `worker_unsupported` and start nothing |
| E5 | The viewer stays inside the task folder | decision-table | L1 | automated | a temporary task folder with a link to an outside file, a link to an outside folder, a named pipe, a device link and a regular file | the helper reads each, relative and as absolute path | only the regular file is returned, both ways; the pipe is refused without waiting for a writer |
| E6 | Other folder features refuse delegated sessions | decision-table | L1 | automated | cwd `worker:w1/<task>` in a query, a nested body field `worktreePath`, an array, a path parameter, a plugin route and a route registered in the test | each is requested | all answer `worker_unsupported`, no handler runs and an fs spy sees no call |
| E7 | Other folder features refuse delegated sessions | EP | L1 | automated | a search for the text `worker:w1/t1` in a local folder, and a prompt with that text | both are sent | both reach their normal handler with the text unchanged |
| E8 | Other folder features refuse delegated sessions | decision-table | L1 | automated | a browser socket and a delegated session | it sends `watch_files`, `openspec_refresh`, `openspec_bulk_archive`, `spawn_session`, `create_terminal` and `open_inline_terminal` with the cwd of that session | the first four are answered with `worker_unsupported`; the last two reach the terminal handler |
| E9 | Only the task's owner reaches its container | decision-table | L1 | automated | user A owns the task; user B with tier `operate`; login enforced | B requests a file, a search, the changes, a terminal, a preview, continue and force kill | each answer equals the one for an unknown folder or session and the fake worker receives no frame |
| E10 | Session operations are logged without content | EP | L1 | automated | a log capture | a user opens `secret-name.txt`, searches for `needle77` and types `echo typed88` in a terminal | three lines with operation, outcome, duration and bytes; none contains the three texts |
| E11 | Files of a delegated session open in the existing viewers | decision-table | L1 | automated | the same small project once as a local folder and once behind a scripted worker | file, raw, digest, exists, tree and both mention routes are requested for each | status, body shape and content headers are equal; the container copy also has the sandbox header |
| E12 | Files of a delegated session open in the existing viewers | EP | L1 | automated | a task with `cwdRel` `packages/a` | `src/x.ts`, `../b/y.ts` and the absolute container path of both are opened, and the tree is listed | the files of `packages/a/src` and `packages/b` are returned and the tree starts at `packages/a` |
| E13 | Files of a delegated session open in the existing viewers | BVA | L1 | automated | a scripted worker that sends 100 MiB and a client that stops reading for two minutes, fake clock | the client goes on | all bytes arrive, and the server never holds more than 2 MiB |
| E14 | Files of a delegated session are read-only | decision-table | L1 | automated | write, rename, delete and create requests with tier `control` for a delegated session | each is sent | each answers `worker_unsupported` and neither the host folder nor the worker gets a call |
| E15 | Server SHALL provide a content-search endpoint | decision-table | L1 | automated | a delegated session with a `.ripgreprc`, a link to an outside folder, and a container without `rg` | a plain search, the pattern `(` and a search without `rg` run | matches only below the session folder; 400 `invalid_pattern`; `worker_unsupported`; no host search in any case |
| E16 | Optional git diff enrichment | EP | L1 | automated | a delegated session with a changed, an untracked and a binary file, and a host folder that has the same path as `taskDir` | /api/session-diff is requested | counts and text come from the scripted worker, and a spy sees no git and no fs call on the host |
| E17 | Session-diff result cache and single-flight | state-transition | L1 | automated | a running delegated session, fake clock | the changes are requested twice in 4 s, after a new edit event, and 6 s later | the worker is asked once, again, and again |
| E18 | Session operations run inside the task container | EP | L1 | automated | a temporary repository with an external diff, a textconv, a pager and a `core.fsmonitor` command that each write a marker file | the helper runs `changes` | the diff is returned and no marker file exists |
| E19 | Terminals of delegated sessions run in the task container | decision-table | L1 | automated | a running, an ended and an offline task, and a client with tier `control` | a terminal tab and an inline terminal are opened for each | the running one gets a stream-backed terminal; the others `terminal_error` with their reason; no host pty is created |
| E20 | Terminals of delegated sessions run in the task container | EP | L1 | automated | `process.platform` set to win32 and an open task terminal | the user closes the tab | the stream is closed and `killProcess` is not called |
| E21 | Operations are bounded | BVA | L1 | automated | a shell that writes 200 MiB and a browser that does not read | the output runs | the waiting data of that terminal stays below 2 MiB and another terminal still echoes |
| E22 | Targets SHALL be loopback-only and allowlisted (SSRF guard) | decision-table | L1 | automated | port 5173 on the host and in two tasks, port 8000 of the dashboard in a task, and `10.0.0.5:80` for a task | each preview is started | three different targets, port 8000 of the container, and a refusal; the persisted allowlist is unchanged |
| E23 | Targets SHALL be loopback-only and allowlisted (SSRF guard) | EP | L1 | automated | a listener on host port 5173 that counts connections and a task preview of port 5173 | a page and a WebSocket are opened through each of the three proxy entries | the scripted worker serves both and the host listener counts 0 |
| E24 | The conversation of a delegated session is kept on the server | state-transition | L1 | automated | a scripted bridge and the real transcript store | two turns end, the server restarts, a third turn ends, and the file is rewritten | each entry is stored exactly once after every step |
| E25 | The conversation of a delegated session is kept on the server | EP | L1 | automated | a task bridge that sends `transcript_chunk` without a request, and a remote session that is not delegated | both register | the stored content is unchanged and the other session gets no request |
| E26 | Delegated sessions continue as a new task | decision-table | L1 | automated | a task with and without returned commits, running, `lost`, removed, without a transcript, and with an `entryId` | continue and fork are requested for each | start at the returned commit or the snapshot; `resume.task_not_ended` for continue only; `resume.no_history`; `worker_unsupported` |
| E27 | Delegated sessions continue as a new task | state-transition | L1 | automated | a continued task whose agent amends the last commit of the source task | the return is ingested and the task is continued again | the return is accepted, the old head is kept under `refs/worker-prev`, and the third task starts at the amended commit |
| E28 | Delegated sessions continue as a new task | EP | L1 | automated | a pushed task that is continued, and the same task forked | each gets a new commit and is pushed | the continue fast-forwards the same branch; the fork pushes to a branch with another name |
| E29 | Delegated sessions continue as a new task | state-transition | L1 | automated | one ended session and two browsers | both send continue in the same tick, then one sends a prompt | one task starts, the other request gets `resume.in_progress`, and the prompt is not delivered twice |
| E30 | Continuing passes the checks of a new delegation | decision-table | L1 | automated | a folder policy added after the first delegation, and no free slot | continue is requested | `cwd_policy_restricted` and `worker_unavailable`; no ref and no slot remain |
| E31 | Another worker is used only when the user chooses it | decision-table | L1 | automated | the source worker is offline and another one is free | continue is sent without and with `anyWorker` | `worker_unavailable` without a frame to the other worker; then a start on it |
| E32 | Continuing keeps the limits of the source task | state-transition | L1 | automated | a restricted child with one allowed host, a detached one, and workers with and without `taskPolicy` | each is continued twice, the second time with `anyWorker` | every new task has `restricted` and the same host; with only the worker without `taskPolicy` free the answer is `policy_not_satisfiable` |
| E33 | Continuing keeps private files private | EP | L1 | automated | a task delegated with an untracked `.env`, then continued | the continued task commits and is pushed to a bare remote | no pushed commit has `.env` and the commits of both tasks are there |
| E34 | Work left on the worker is named before continuing | decision-table | L1 | automated | no leftover, two files, a failed return, an unchecked `lost` task, an incomplete transcript, and a running task with an edit outside the session folder | continue or fork is sent without, with a wrong and with the right `acceptLeftover` | only the first starts at once; the others answer `resume.leftover_unconfirmed` with names, `unknown` or `historyIncomplete`, and start with the right digest only |
| E35 | A worker downloads the history of its own task only | decision-table | L1 | automated | the history of an own continued task, an ordinary, an ended and a foreign one, and a removed source session | the worker requests each | 200 with the copied transcript for the first and the last; 404 with the same body for the others |
| E36 | Resume session (continue) | EP | L1 | automated | a local session with a `sessionFile` and a delegated one | both are continued | `pi --session` is spawned once for the local one with an unchanged id; the delegated one spawns nothing on the host |
| E37 | Resume/fork protocol messages | EP | L1 | automated | a client with a `requestId` | it continues a delegated session and the new bridge registers | the client gets the new session id through the same message as for a local fork |
| E38 | Fork session | EP | L1 | automated | a running delegated session | it is forked | `worker_spawn` is sent, no process starts on the host and the source keeps running |
| E39 | Fork on empty session silently degrades to a fresh spawn | EP | L1 | automated | a delegated session without any turn | it is forked | `resume.no_history` is answered and no pi starts on the host |
| E40 | Server creates branched session for entry-specific fork | EP | L1 | automated | a delegated session and an `entryId` | a fork is requested | `worker_unsupported`, and `createBranchedSessionFile` is not called |
| E41 | Auto-resume on prompt to ended session | decision-table | L1 | automated | an ended delegated session, once clean and once with unreturned files | a prompt is sent | the new task gets the prompt exactly once; in the second case nothing starts and the browser gets the list |
| E42 | Auto-resume tags front intent so card surfaces | EP | L1 | automated | an ended delegated session in the middle of its group | a prompt continues it | the new session is first in the order |
| E43 | `resume_session` browser message carries optional `requestId` | EP | L1 | automated | a local session | `resume_session` with `anyWorker` and `acceptLeftover` is sent | it resumes as without the fields |
| E44 | `resume_result` echoes `requestId` and includes `newSessionId` for fork mode | EP | L1 | automated | a continue of a local and one of a delegated session | both succeed | the first result has no `newSessionId`; the second session id reaches the browser with the same `requestId` |
| E45 | Force kill process escalation | decision-table | L1 | automated | a delegated session with an online worker, an offline one and one that never confirms, fake clock | force kill is sent by message and by REST | success only after the task ended; `worker_offline` with a stored stop; `stop_not_confirmed`; no signal on the host |
| E46 | Session marked ended after force kill | state-transition | L1 | automated | a delegated session whose stop is not confirmed | the task ends 40 s later | the session is not ended before and is ended after that |
| E47 | Bridge WebSocket force-closed after kill | state-transition | L1 | automated | a delegated session with unreturned commits | force kill is sent | the bridge socket stays open until the final return was acknowledged |
| E48 | Unattended reclamation SHALL terminate the session process for every spawn strategy | decision-table | L1 | automated | a delegated session | the idle reaper, a session cap and an automation stop end it; in a last run the server shuts down | `worker_stop` is sent three times and the slot is freed; no stop at the shutdown |
| E49 | Ending a session SHALL terminate its process for every spawn strategy | EP | L1 | automated | a running delegated session | it is ended with `shutdown` by message and by REST | the task gets one stop, commits are returned, and nothing is signalled on the host |

### Performance

| id | requirement | technique | level | disposition | workload | trigger | metric + threshold |
|----|----|----|----|----|----|----|----|
| P1 | Session operations are fast enough to work with | threshold | L2 | automated | a real container on the reference machine, this repository | 20 file opens of 256 KiB, 20 key presses and 20 searches | p50 at most 400 ms, 100 ms and 1 s |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|----|----|----|----|----|----|----|
| F1 | Diff viewer Preview mode | EP | L1 | automated | a changed image, a text and an untracked file of a delegated session | Preview is opened for each | each viewer mounts without an error and requests the relative path |
| F2 | Files of a delegated session open in the existing viewers | state-convergence | L1 | automated | an open file whose digest changes, once with the tab hidden | the agent edits the file | the new text is shown within 10 s; while hidden no request is sent; `watch_files` is never sent |
| F3 | Unavailable features say why | decision-table | L1 | automated | the codes `worker_offline`, `task_not_running`, `worker_unsupported`, `worker_busy`, `worker_timeout` and `worker_bad_reply` | the tree, a file tab and the preview render each | each shows its own sentence, retry only where it can help, Continue for an ended session, and no generic error |
| F4 | Open in browser uses the real local address for local operators | EP | L1 | automated | a local operator and a preview of the typed port 3000 in a delegated session | open is activated | the proxied address opens and no `http://localhost:3000` appears in the page |
| F5 | Resume affordance in desktop session content header | decision-table | L1 | automated | ended delegated sessions with and without the server flag, and a local one without `sessionFile` | the header renders | both buttons only for the first |
| F6 | Fork button in message toolbar | EP | L1 | automated | a message with an `entryId` in a local and in a delegated session | the toolbar renders | the fork button is there only in the local one |
| F7 | Work left on the worker is named before continuing | state-convergence | L3 | automated | the scripted fake worker with an ended task and two unreturned files | the user clicks Continue, cancels, clicks again and confirms | the dialog names both files, nothing starts after the cancel, and the new session opens with the earlier conversation |
| F8 | Files of a delegated session open in the existing viewers | state-convergence | L3 | automated | the scripted fake worker with a running task | the user opens a file, a terminal and a preview, and reloads the page | each shows the content of the fake worker, and no visible text contains `worker:` |
| F9 | Unavailable features say why | visual/subjective | — | manual-only | the panels, dialogs and states in light and dark theme, at desktop and phone width | a person compares them with the mockup | [judgment: matches the mockup and reads clearly; no automatable observable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| X1 | Operations are bounded | fault-injection (delay) | L1 | automated | a worker that never opens the stream, one that opens and stays silent, and one that sends a broken head line, fake clock | a file and a search are requested | a file ends with `worker_timeout` within 20 s and a search with 504 within 10 s, waiting time included; `worker_bad_reply`; all places are free again |
| X2 | Operations are bounded | fault-injection (abort) | L1 | automated | a file whose content does not end after the announced size | it is read | the client gets exactly the announced size and the exec is ended |
| X3 | Terminals of delegated sessions run in the task container | fault-injection (abort) | L1 | automated | an open inline terminal | the worker connection drops | the terminal ends, its text is kept, and the daemon ends the shell |
| X4 | The conversation of a delegated session is kept on the server | fault-injection (abort) | L1 | automated | 20 MB stored; after a server restart the transfer starts again | the worker disappears after the first 256 KiB | the 20 MB are still stored and marked incomplete |
| X5 | Session operations run inside the task container | fault-injection (abort) | L2 | automated | a real container with a planted link to a host folder and an open file, shell and preview | the daemon is killed and started again | no helper process and no exec remains, and no content of the worker machine was returned |

---

## Coverage summary

- Requirements covered: 42/42
- Scenarios by class: edge 49 · perf 1 · frontend 9 · error 5
- Scenarios by level: L1 59 · L2 2 · L3 2
- Scenarios by disposition: automated 63 · manual-only 1

## New infra needed

- Session stream frames for the scripted fake worker `tests/e2e/helpers/fake-worker.ts` (comes from the core change).
- `qa/tests/30-worker-container.sh` comes from the core change.
