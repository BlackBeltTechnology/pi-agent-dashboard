# Test Plan — redesign-sim-page-and-agent-checks

Stage: design   Generated: 2026-12-21

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Oracle outcome | decision-table | L1 | automated | pattern `npm run build && npm test` | runs: the same command; only `npm test`; the same plus `; echo done` | `run`; `no-match`; `ignored` |
| E2 | Oracle outcome | equivalence | L1 | automated | the two `&&` checks stored in this repository, one with `$(wc -l < file)` | each is run verbatim and succeeds | both classify as `run` with `ok: true` |
| E3 | Oracle outcome | decision-table | L1 | automated | pattern `RUN_E2E=1 npm test` | runs `npm test` and `RUN_E2E=1 npm test` | `no-match`; `run` |
| E4 | Oracle outcome | decision-table | L1 | automated | pattern `npm test` | run `npm test && npm run deploy`, once failing and once passing | `ignored`; `run` with `ok: true` |
| E5 | Oracle outcome | state-transition | L1 | automated | stored pending outcome of a 3-day-old `&&` check and a later passing run | observation runs without redo | stored result is `fixed` |
| E6 | Check sessions are not evidence | equivalence | L1 | automated | a check-session log that runs `npm test` successfully, a fork of it, and a 120-day-old one with a failure signature | observation runs | prediction stays `pending`; none of the three is in `nb` or `na` |
| E7 | Check sessions are not evidence | equivalence | L1 | automated | a retry-session log that runs `npm test` successfully | observation runs | outcome is `fixed` |
| E8 | A web-derived attempt can be kept from agents | state-transition | L1 | automated | web-derived attempt with events decline; approve then decline; decline then approve | problems are derived | not deliverable; not deliverable; deliverable |
| E9 | A web-derived attempt can be kept from agents | equivalence | L1 | automated | review event with decision `later` | store is read | event is counted as unreadable and the attempt is withheld |
| E10 | Fixes are grouped by next step | decision-table | L1 | automated | current attempt: undecided web; missed plus pending; pending; all fixed; declined; screened plus pending; latest reverted over a missed one; all reverted | group is computed | needs; needs; waiting; finished; finished; finished; needs; finished |
| E11 | Folder summary | boundary | L1 | automated | 1 undecided note and 4 drafts; 0 of both with 3 fixes; no records | list route is called and the tile renders | `5 need you`; `3 fixes`; no tile |
| E12 | Problem browser per scope | equivalence | L1 | automated | an unreviewed, a declined and a screened problem | list and detail routes are called | first two return their name; the third returns no name, text or command, only the reason |
| E13 | Notes from another computer need confirmation | decision-table | L1 | automated | attempt recorded here; pulled; recorded here then edited; from before this change | start without a hash | 202; 428; 428; 428 |
| E14 | Notes from another computer need confirmation | state-transition | L1 | automated | page shows content A; the file changes to B | start with A's hash, then with B's hash | 428 and no spawn; 202 |
| E15 | Agent check on request | boundary | L1 | automated | three-line command of exactly 1000 characters | `sim_job` read | returned command is byte-identical |
| E16 | Agent check on request | decision-table | L1 | automated | undecided, declined, screened, reverted and global attempts; an error prediction | check is requested | 422 each and no spawn |
| E17 | Agent check on request | equivalence | L1 | automated | `cwdRel` of `packages/kb`, `../other-repo`, `/tmp`, and a symlink that leaves the checkout | check is requested | first starts there; the others start in the checkout root |
| E18 | Another try by an agent | decision-table | L1 | automated | attempts with results fixed, reduced, inconclusive and missed | retry is requested | 422, 422, 422, 202 |
| E19 | Suggesting a result is limited to check sessions | state-transition | L1 | automated | an ordinary session; a second session with the same job id; the claimed session id in another process; a job that has ended | session starts | `sim_job` is not among the active tools in any of the four |
| E20 | Suggesting a result is limited to check sessions | equivalence | L1 | automated | reason with an API key; `next` with verdict `fixed`; a second suggestion | `suggest` is called | refused each time; stored suggestion is unchanged |
| E21 | Model-facing tool hidden until a harness edit | equivalence | L1 | automated | a check session with an active job | tools are listed | `sim_job` is active and `sim` is not |
| E22 | Another try by an agent | state-transition | L1 | automated | retry job for problem P; records with name `other name`, after a reload, then a second record | `sim record` is called | first attempt has P's id, also after the reload; the second uses its own name |
| E23 | Agent check on request | equivalence | L1 | automated | the plugin manifest | priority is read | at most 100, and `spawnSession` is not rejected by the real option check |
| E24 | Read access is observe-tier | equivalence | L1 | automated | the two new routes | route tiers are resolved | `operate` for both |
| E25 | Delivery only to harness-editing sessions | state-transition | L1 | automated | a scope with 3 notes; a check job for one of them; the same session resumed after the job ended | `sim_job` read; then a project harness edit in the resumed session | only the checked note is returned; the resumed session gets the normal delivery and the `sim` tool |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | Observation performance | threshold | L1 | automated | existing incremental budget corpus plus one check-session log, signal cache version 3 | second run reads 0 files and stays within the existing budget | one run |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | List and details stay readable | boundary | L3 | automated | problem with a 60-character name without spaces | page opens at 768 and 1440 px | bounding boxes of list and details do not intersect; no horizontal scroll |
| F2 | List and details stay readable | state-transition | L3 | automated | two problems at 375 px | select one, then use "All fixes" | only the note is visible, then only the list |
| F3 | Withheld attempt review | state-transition | L3 | automated | an undecided web-derived problem | choose "Don't share", reload, open it, share it | under "Finished" after the reload; offers sharing; then under "Did these work?" |
| F4 | The user decides on a suggestion | state-transition | L3 | automated | a stored suggestion `fixed` for a pending check | save the result, reload | result "Worked" with source manual; no suggestion |
| F5 | The user decides on a suggestion | state-transition | L3 | automated | a stored suggestion whose session has already ended | ignore it, reload | still "Not checked yet"; no suggestion |
| F6 | Manual outcome marking and revert | decision-table | L1 | automated | a pending prediction | each of the four answers, then "Change" | `fixed`, `reduced`, `missed`, `inconclusive` are sent; the answers are offered again |
| F7 | The user decides on a suggestion | decision-table | L1 | automated | suggestions missed with next, missed without next, fixed, outdated | page renders | main button: "Let an agent fix it"; "Just save the result"; "Just save the result"; "Mark as undone" |
| F8 | Attempt timeline | state-transition | L1 | automated | a failed first attempt and a reverted second one; an undecided first attempt under a newer one | problem opens | the first attempt is shown in full; the undecided one is open with its decision |
| F9 | Unlinked draft review | equivalence | L1 | automated | existing problem `stale-worktree-modules`, shown as a sentence | pick it in the note form and save | request holds its problem id |
| F10 | Settings | equivalence | L1 | automated | project and user-wide scope | settings open | "Read later sessions now" in both; path patterns only for the project |
| F11 | Fixes are grouped by next step | visual/subjective | — | manual-only | the page with this repository's records | a person looks at dark, light and one other palette | [judgment: next step is clear and the note is easy to read] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Agent check on request | fault-injection (abort) | L1 | automated | `spawnSession` returns failure or throws | check is requested | 502 with the reason; an immediate second start is accepted |
| X2 | Agent check on request | fault-injection (delay) | L1 | automated | no session for 60 s; session without a claim for 10 s; tool removed by a folder policy | fake clock advances | no prompt sent; run stopped; reason in the details; lock free |
| X3 | Agent check on request | state-transition | L1 | automated | a running check | a second start for the problem, also after merging it into another problem | 409 with the running session id |
| X4 | Agent check on request | fault-injection (restart) | L1 | automated | restart with one streaming session and one that finished during the restart | start at 30 s; both again at 61 s; then the finished one streams again | 409 for both; 409 and 202; the finished job stays ended |
| X5 | Agent check on request | state-transition | L1 | automated | a running check | the user answers; the user declines sharing | event stored, session shut down, a late `suggest` is refused |
| X6 | Another try by an agent | state-transition | L1 | automated | a running retry | the user marks the first attempt as undone | retry keeps running; another start gives 409 until it ends |
| X7 | Another try by an agent | fault-injection (abort) | L1 | automated | saving "didn't work" succeeds and the start fails | "Let an agent fix it" is clicked | result stays saved, the error is shown and the button is still offered |
| X8 | Another try by an agent | state-transition | L1 | automated | retry ends without a record | session settles | details say it stopped and that files may have changed; first result unchanged |
| X9 | Another try by an agent | state-transition | L1 | automated | a `missed` suggestion that the user has accepted | retry starts | job file holds that reason |
| X10 | Suggesting a result is limited to check sessions | fault-injection (corrupt) | L1 | automated | `suggestion.json` with a wrong shape or a secret in its reason | details route is called | suggestion is not returned and the secret is not in the response |
| X11 | Unlinked draft review | fault-injection (abort) | L1 | automated | the save is refused with 400 | note form is submitted | typed text is still in the form and the reason is shown |
| X12 | Agent check on request | real model | — | manual-only | an isolated instance with a real model | one check and one retry are run | [judgment: the suggestion is sensible; `git status` is unchanged after the check] |

---

## Coverage summary

- Requirements covered: 20/20 added or modified requirements, plus the unchanged "Observation performance" (P1)
- Scenarios by class: edge 25 · perf 1 · frontend 11 · error 12
- Scenarios by level: L1 42 · L2 0 · L3 5 · manual 2
- Scenarios by disposition: automated 47 · manual-only 2

## New infra needed

- none
