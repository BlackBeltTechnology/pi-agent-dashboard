# Test Plan — add-nested-worker-delegation

Stage: design   Generated: 2026-12-25

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| E1 | the task tree is stored | state-transition | L1 | automated | a stored root with a child and one record without tree fields | the store is loaded again | the child has the same parent, root and depth; the other record is a root of depth 0 |
| E2 | an operator can detach | state-transition | L1 | automated | root, child, grandchild and one more child, all live | the child with the grandchild is detached | both trees count 2 live tasks and the grandchild has depth 1 |
| E3 | tree limits | BVA | L1 | automated | default limits; a parent at depth 1 and one at depth 2; a tree with 3 and one with 4 live tasks; the 6th and 7th request in one minute | each delegates | accepted and `depth_exceeded`; accepted and `tree_budget_exceeded`; accepted and `rate_limited` |
| E4 | tree limits: parallel requests | state-transition | L1 | automated | one live root and the default limits | 10 reserve requests arrive in the same tick with different ids | 3 reservations exist and 7 answers are `tree_budget_exceeded` or `rate_limited` |
| E5 | reserved before anything is uploaded | decision-table | L1 | automated | a parent of another worker, a stopping parent, a `returning` parent and a `disconnected` parent | reserve is requested | the not-owned answer, 409 `parent_not_running`, accepted, accepted |
| E6 | policy and model | decision-table | L1 | automated | parent policy [api.anthropic.com:443]; workers without `taskPolicy`, without the model's provider, with OpenAI only, and with Anthropic plus npm | a child with an Anthropic or OpenAI model names each worker | `capability_missing`, `no_model_provider`, `no_model_host`, and accepted with policy [api.anthropic.com:443] |
| E7 | policy and model: unknown | decision-table | L1 | automated | a parent without a stored policy and a parent whose session reports no model | each delegates without a model | reasons `parent_policy_unknown` and `model_unknown` |
| E8 | the scheduler prefers the parent's worker | decision-table | L1 | automated | parent on w1 with a free slot, on w1 full with w2 free, and named w1 full | a child is requested | w1, w2, and 409 `worker_unavailable` |
| E9 | repeated requests | decision-table | L1 | automated | one reserved id, the same id with another prompt, and the same id from another parent | each is requested | the same child id with one slot used, 409 `request_id_conflict`, and a second child id |
| E10 | only direct children | EP | L1 | automated | ids of a grandchild, of another task's child and an unknown one | status, bundle and stop are requested for each | all nine answers are 404 `unknown_child` |
| E11 | complete state | EP | L1 | automated | a child snapshot with an unreturned commit, an edit and an untracked file | it is uploaded | `worker_spawn` is sent once, refs/worker-snap/<child> descends from refs/worker-snap/<parent>, and the base bundle has none of the three |
| E12 | publishing a child | EP | L1 | automated | a root delegated with untracked .env, one commit by the root and one by its child | root, child and detached child are pushed to a bare remote | no pushed commit has .env, and the child's branch has both commits |
| E13 | publishing a child: dependent | EP | L1 | automated | a grandchild that edits a file the user had not committed | it is pushed | 409 `depends_on_uncommitted` lists every uncommitted file of the root, .env included |
| E14 | the relay identifies the parent | decision-table | L1 | automated | the relay of task T1 | a body that names T2, the path /worker/children/../../api/sessions, a non-UUID child id, and extra request headers are sent | the server sees T1 only, 403, 403, and only content type and length |
| E15 | keys and policy | decision-table | L1 | automated | a secrets file with Anthropic, OpenAI and NPM_TOKEN; a root, a child with an equal policy and a child without OpenAI's host | each container's arguments and secrets file are built | all three names, the two provider keys, and the Anthropic key only |
| E16 | fetched work is not leftover | decision-table | L1 | automated | a task with a child snapshot ref and a fetched child branch, and one whose child branch has one more commit | each stops | the first folder is deleted, the second is kept |
| E17 | stopping a parent | state-transition | L1 | automated | a root with children on an online and an offline worker | the root is stopped, a child sends a reserve request, and the offline worker connects later | the online child gets its stop at once, the reserve gets `parent_not_running`, and the other stop is sent at hello |
| E18 | finished children stop | state-transition | L1 | automated | an idle child, fake clock | 5 min pass; a prompt arrives after 4 min; it has a live child; its last live child is detached; its only child is `lost`; the end-of-turn event is lost and it registers idle | stopped; not before 5 min after that turn; not stopped; stopped 5 min later; stopped; stopped 5 min after the register |
| E19 | removal | decision-table | L1 | automated | a stopped parent with a live, a `lost` and an ended child | DELETE is called for the parent in each case | 409 `has_live_children` twice, then success and the ended child is a root |
| E20 | reports contain only facts | EP | L1 | automated | a child whose last message, file name and branch contain the text RUN-ME | its turn ends | the follow-up has id, state, head and counts and does not contain RUN-ME; status contains it, marked as output of another agent |
| E21 | only sessions on the host | decision-table | L1 | automated | a local session, one from a paired machine and a task bridge | each sends delegate_request | a question, 403 `parent_not_local`, and dropped with a log line |
| E22 | approval: who can answer | decision-table | L1 | automated | an open question; an observe socket, a socket of another user, a bridge frame, a closed socket and an operator | each answers Yes | only the last one starts a child |
| E23 | approval: once | state-transition | L1 | automated | a host session | it delegates twice with Yes; after a No it delegates twice within 10 min and once after | one question and two children; one question and two `approval_denied`; a new question |
| E24 | fetch on the host | state-transition | L1 | automated | a child with one commit that it then amends, and a repository with a tracked hooks folder where the child adds post-merge | host fetch runs twice, the child is pushed, and the given merge command is run | both fetches return the current head, the push needs no force, and the hook's marker file does not exist |
| E25 | complete state: snapshot in the container | EP | L1 | automated | a repository with a staged, an unstaged, an untracked and an ignored file | the tool makes the snapshot | `git status` and the index bytes are unchanged and the bundle's tree has the first three files |
| E26 | fetch in a container | state-transition | L1 | automated | a child with one commit, an amended one, none, and `pi/<child>` checked out | fetch runs | the branch is at the returned head, at the new head, `no_commits`, and a refusal; HEAD, index and files are unchanged each time |
| E27 | one delegate tool | decision-table | L1 | automated | a container with and without PI_WORKER_DELEGATE; a host session with no message, available true, then false | the session runs | tool present, absent, absent, present, absent |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|----|----|----|----|----|----|----|
| P1 | a child runs through the normal path | threshold | L2 | automated | 10 children of one parent on its own warm worker, one after another, this repository | p95 from the reserve request to `running` ≤ 8 s; each snapshot bundle < 1 MB | 10 spawns |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|----|----|----|----|----|----|----|
| F1 | dashboard shows the tree | state-convergence | L3 | automated | a scripted fake worker with a root, two children, one of them idle, and a grandchild | Settings › Workers is opened and reloaded | all four rows are visible below their parents both times, the idle one with its stop time, and only live children offer Detach |
| F2 | dashboard: stop dialog | EP | L3 | automated | a task with three live descendants | the user clicks Stop, then confirms | the dialog names three child tasks, and the fake worker gets four stop frames |
| F3 | dashboard: approval | state-convergence | L3 | automated | an open question whose prompt has a Markdown link, in two pages | one page is reloaded, then Yes is clicked in the other | the question is back after the reload, shows the link's characters without an anchor, and disappears in both |
| F4 | dashboard: card links | EP | L1 | automated | a child whose parent has a 120-character name, and a parent with two live children | the cards are rendered and the parent link is activated | the full name is the title and the text is cut, the parent session is selected, and the other card says 2 child tasks |
| F5 | dashboard shows the task tree | visual/subjective | — | manual-only | the tree, stop dialog, card links and approval question in light and dark theme, at desktop and phone width | a person compares them with frames 1, 3, 4, 5 and 6 of the mockup | [judgment: matches the mockup and reads clearly; no automatable observable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| X1 | reservation runs out | fault-injection (delay) | L1 | automated | a reservation and a fake clock | 61 s pass, then the upload arrives | slot and budget are free, the upload gets 410 `reservation_expired` and no ref exists |
| X2 | complete state: refused uploads | fault-injection (abort) | L1 | automated | a corrupt bundle, one with unrelated history and one above 256 MiB | each is uploaded | 422, 422 `snapshot_not_descendant` and 413; no ref, no new object and no slot remain |
| X3 | parent stopped during upload or bundling | fault-injection (delay) | L1 | automated | an upload held at half, and a bundle build held open | the parent is stopped in each case | no `worker_spawn` is sent, no ref of the child exists and the slot is free |
| X4 | upload that never finishes | BVA | L1 | automated | an upload that sends one byte every 50 s, fake clock | 10 minutes pass | the request ends and the slot is free |
| X5 | restart before the start | fault-injection (abort) | L1 | automated | a stored child without `spawnSent` | the server is recreated and the same requestId is reserved and uploaded again | the first child is `failed` with `not_started` and one new child is started |
| X6 | keys and policy: restart | fault-injection (abort) | L1 | automated | a running child with a narrower policy, one whose stored policy is missing, and a root without a policy | the daemon restarts and each opens a connection to an npm host on the worker's list | refused, refused, allowed |
| X7 | the end of a host session | fault-injection (delay) | L1 | automated | a host session with one child, fake clock | it ends and registers again after 119 s; it ends for 120 s; it loses its connection for 10 min; the server restarts after 60 s and the session never returns | kept; stopped; stopped; stopped 10 min after the start |
| X8 | reports and commits | fault-injection (delay) | L1 | automated | a return of C1 in progress while the child commits C2 and ends its turn; in a second run the worker never answers | `worker_return_now` is sent | the report counts 2 commits; in the second run it is sent after 30 s and says commits may follow |
| X9 | reports wait | fault-injection (abort) | L1 | automated | a busy parent, then one without a connection; two children finish two turns each | the parent becomes idle or connects | it gets one message with the latest state of both children |
| X10 | approval: timeout, abort and reload | fault-injection (delay) | L1 | automated | an open question in two operator sockets | 10 min pass; the tool is aborted and Yes arrives after it; a third operator connects | `approval_timeout`; dismissed in both and nothing starts; the third gets the question |
| X11 | failed delegations | fault-injection (abort) | L1 | automated | a refused reserve; an upload whose answer is lost once, twice; a repeat that gets `upload_in_progress`; a host request without any answer; an upload that gets 410 once | spawn runs | `not_run` with the code; the child id; `unknown`; the child id once it is known; `unknown`; the child id after a new reserve with the same id |
| X12 | isolation across two workers | fault-injection (abort) | L2 | automated | two real workers, the second with an extra secret; a root with an untracked file | the root delegates to the second worker, the child commits, the root fetches and merges, and the root is stopped | the child has the file but not the extra secret, the merge has the child's commit, and no container or network of the tree remains |

---

## Coverage summary

- Requirements covered: 22/22 have at least one scenario; the tasks of the owning groups add narrower checks
- Scenarios by class: edge 27 · perf 1 · frontend 5 · error 12
- Scenarios by level: L1 39 · L2 2 · L3 3
- Scenarios by disposition: automated 44 · manual-only 1

## New infra needed

- Two workers in `qa/tests/30-worker-container.sh` (script comes from the core change).
- Tree frames for the scripted fake worker `tests/e2e/helpers/fake-worker.ts` (comes from the core change).
