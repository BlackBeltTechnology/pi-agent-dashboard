# Test Plan — add-worker-agent-home-sync

Stage: design   Generated: 2026-12-27

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| E1 | Access is granted per worker by an operator | decision-table | L1 | automated | a row without grants, `history:read` without `confirm`, `memory:propose` without `memory:read`, an unknown name, a worker bearer, and a stored unknown name | the list is read or changed | `home:read` only; 400 `confirmation_required`; refused; refused; refused; the unknown stored name has no effect |
| E2 | The server checks grants on every request | decision-table | L1 | automated | task policy with and without each grant, a worker row with and without it, a live and an ended task, own and foreign | home, memory, plan, file and upload routes are called | allowed only when both lists have the grant and the own task is live |
| E3 | The server checks grants on every request | decision-table | L1 | automated | a parent with `memory:read` and one without it, and a worker with it | each delegates a child; a user with tier `control` delegates a root | the first child gets memory; the second child and the root do not |
| E4 | The delegation approval names memory and history | state-transition | L1 | automated | a host session that was approved for a worker without grants | it delegates to that worker again, to a worker with `memory:read`, and to the first one after `history:read` was added | no question, a new question that names memory, a new question that names history; nothing is sent before the answer |
| E5 | Instructions and config go down only | EP | L1 | automated | a host with `CLAUDE.md` as global file, an `AGENTS.md` two folders above the repository, one subagent, one prompt, and `STANDING.md` in a configured memory folder | the bundle is built | one `AGENTS.md` with both texts, the outer folder under its host path, and the three other files |
| E6 | Only named files are sent | decision-table | L1 | automated | sentinel values in `auth.json`, `mcp-auth.json`, `providers.json.old`, a recovery copy and a database; links in `prompts/` to `auth.json`, `MEMORY.md`, a session file, `/etc/passwd` and to another prompt | the bundle is built | no sentinel is in it; only the last link is followed; the others are named `link_outside` or left out |
| E7 | Config is sent without credentials | decision-table | L1 | automated | servers and providers with a literal key, header and env value, `--api-key` with a value in `args`, a token in the URL path, `!command`, user info in the URL, and `${DOCS_TOKEN}` | the config is cleaned | all but the last are left out by name with `literal_secret`, and no value is in the answer; the last is unchanged |
| E8 | MCP servers that cannot work are left out | decision-table | L1 | automated | servers with OAuth, with a loopback URL, with a host that is not in the egress list, with a command given as a path, and a working one | the config is cleaned | `oauth_not_supported`, `host_only`, `not_reachable`, `not_installed`, and the last is kept |
| E9 | Dashboard state is never served to an unproven caller | EP | L1 | automated | a browser client and a granted worker task | each asks for `models.json` | the browser is refused as before; the task gets the cleaned copy without any credential |
| E10 | Memory of the task's project goes down | decision-table | L1 | automated | memory of the projects `shop` and `bank`, a `failures.md` of 4 MB with entries of both and one with a token; tasks from a checkout, a linked worktree and a subfolder of `shop` | the memory part is built | `shop` and entries without a project, for all three; nothing of `bank`; only the entry with the token is missing |
| E11 | Returned memory changes the host only after a person accepted it | state-transition | L1 | automated | a task that saved a note with three lines, changed one host note and deleted another | it uploads twice, the note is accepted, and it uploads again | one proposal, never a second one; the host file has the note once and all its other bytes are unchanged; the two others are counted |
| E12 | Returned memory changes the host only after a person accepted it | EP | L1 | automated | a task with `memory:read` only, and a memory file that comes back empty | each uploads | the first is refused; the second gives no proposal and the host file is unchanged |
| E13 | All notes at once, skills one at a time | decision-table | L1 | automated | 3 open notes, 1 blocked note and 2 skills | all notes are saved; two skills are accepted in one request; one skill is accepted | 3 are saved; refused and nothing is written; one skill is written |
| E14 | Returned memory cannot hide content | decision-table | L1 | automated | notes with an HTML comment, a separator line, a zero-width and a bidirectional character, a tab and a line feed; a skill with a zero-width character and one with an HTML comment | each is accepted | the first four and the first skill are refused; the others are written |
| E15 | Returned memory cannot hide content | state-transition | L1 | automated | a skill that is shown in the review | the agent uploads another text with the same name and the operator accepts the shown one | 409 `proposal_changed` and nothing is written |
| E16 | Returned memory stays in its folder | BVA | L1 | automated | uploads with the name `../../AGENTS.md`, with exactly 32 MiB of short lines, and with a file above its cap | each is sent | refused and nothing is written; accepted; accepted without that file and with `memory_too_large` |
| E17 | Session history of all projects can be used on a worker | decision-table | L1 | automated | sessions of two projects, of an excluded folder, of a folder with a policy, one in `worker--x`, and one without a header | the index is built | the sessions of the two projects only |
| E18 | Only new history bytes are transferred | decision-table | L1 | automated | a file that grew by 40 KiB, a rewritten, an unchanged, a deleted one, and one whose last line has no end | the plan is made and carried out | 40 KiB, the whole file, nothing, a deletion, and all but the last line; the copy equals the source up to there |
| E19 | Only new history bytes are transferred | BVA | L1 | automated | a plan request with 20,000 and one with 50,001 files, and a path that is not in the plan | each is sent | accepted; refused; refused |
| E20 | A task's session returns to the host's session folder | decision-table | L1 | automated | a task delegated from a subfolder, a worker header with foreign paths, a second header in the middle and a line that is not JSON | the task ends | the file is in `worker--<taskId>` of `resolvePiSessionsDir()`, its header has the host path and both ids and no foreign path, the two bad lines are missing and the others are unchanged |
| E21 | A task's session returns to the host's session folder | state-transition | L1 | automated | a returned session; in one run it is unchanged, in one a user added a turn on the host, in one another file has its name | the `lost` task comes back and ends | replaced; a second file with `-2` and the user's file unchanged; the same for the third |
| E22 | A task's session returns to the host's session folder | EP | L1 | automated | a returned session and the installed pi and hermes | pi looks for the newest session of the project and hermes lists the sessions to index | neither chooses the returned one |
| E23 | A task's session returns to the host's session folder | decision-table | L1 | automated | no hermes, hermes without a config file, with one, and with one that cannot be written | `history:return` is granted | nothing is written; created with one entry; the entry added and all else unchanged; the grant is refused with `hermes_config_unwritable` |

### Performance

| id | requirement | technique | level | disposition | workload | trigger | metric + threshold |
|----|----|----|----|----|----|----|----|
| P1 | Sync stays within its time budget | threshold | L2 | automated | 5 GB in 5,000 generated session files and a real container | the first start, and 10 later starts | running after at most 60 s more; the median of the later starts is at most 2 s longer than without sync |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|----|----|----|----|----|----|----|
| F1 | The dashboard shows what a worker may get and what came back | decision-table | L1 | automated | workers with default grants, with memory, and with all grants | Settings and "Run on" render, and a grant is switched on | each worker names what it gets; the confirmation names unredacted history and the change of the hermes setting; other grants are kept |
| F2 | The dashboard shows what a worker may get and what came back | state-convergence | L3 | automated | the scripted fake worker that returns two notes and one skill | the user opens the review from the session card, saves all notes, accepts the skill and reloads | the number goes from 3 to 1 to none and stays there; the host files have the two notes and the skill |
| F3 | Returned memory changes the host only after a person accepted it | EP | L1 | automated | a task with 3 open proposals | the user removes it | the question names 3 proposals |
| F4 | The dashboard shows what a worker may get and what came back | visual/subjective | — | manual-only | access settings, "Run on", the review dialog and the card in light and dark theme, at desktop and phone width | a person compares them with the mockup | [judgment: matches the mockup and reads clearly; no automatable observable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| X1 | A failed sync never stops a task | fault-injection (abort) | L1 | automated | a home route that answers 500 three times, one that answers 404, and a history transfer that breaks off | a task starts | it starts each time with `home_unavailable`, without a notice, and with `history_unavailable`; the next sync goes on from the old length |
| X2 | Accepted memory respects hermes | fault-injection (delay) | L1 | automated | a lease held for 6 s by the installed hermes, a lock table with another column, a skill changed on the host, and a hermes writer at the same time | an entry is accepted in each case | 409 `memory_busy`, `memory_store_unsupported`, `host_changed`, and both entries are in the file; every refused proposal stays open |
| X3 | The server checks grants on every request | fault-injection (abort) | L1 | automated | a running history transfer | the operator removes `history:read` | the next range request is refused and the daemon deletes its history folder |
| X4 | Returned memory stays in its folder | fault-injection (abort) | L2 | automated | a real container whose agent replaces the skill folder with a link to a folder of the worker machine and writes to `AGENTS.md` and to a host session | the task runs and stops | both writes fail, and no file of the worker machine is uploaded |

---

## Coverage summary

- Requirements covered: 20/20
- Scenarios by class: edge 23 · perf 1 · frontend 4 · error 4
- Scenarios by level: L1 28 · L2 2 · L3 1
- Scenarios by disposition: automated 31 · manual-only 1

## New infra needed

- Home, memory and history routes for the scripted fake worker `tests/e2e/helpers/fake-worker.ts` (comes from the core change).
- A generator for 5 GB of session files for `qa/tests/30-worker-container.sh`.
