# Test Plan — guard-task-ticks

Stage: design   Generated: 2026-12-23

Commands with several variants in one row are one table-driven test; every variant is asserted.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| E1 | File edits | BVA (2) | L1 | automated | block mode; `tasks.md` with open 1.1, 1.2, 1.3 | `edit` ticks 1.1 and 1.2 | blocked; reason contains `1.1` and `1.2` but not `1.3`; file bytes unchanged |
| E2 | Only real ticks | BVA (1) | L1 | automated | same file | `edit` ticks 1.1 and rewords open 1.2 | not blocked |
| E3 | Only real ticks | EP | L1 | automated | same file | `edit` ticks 1.1 and 1.2 and appends "(verified)" to both | blocked; reason contains `1.1` and `1.2` |
| E4 | Only real ticks | EP | L1 | automated | open 1.1, 1.2; done 1.3, 1.4, all texts different | `edit` removes the open ones and renumbers the done ones to 1.1, 1.2 | not blocked |
| E5 | Only real ticks | BVA (0) | L1 | automated | four tasks without ids and with one text: two open, then two done | `edit` deletes the two open ones | not blocked |
| E6 | Only real ticks | decision table | L1 | automated | (a) no file; (b) three done tasks | (a) `write` creates a file with three done tasks; (b) `edit` unticks all three | neither is blocked |
| E7 | Guard active / modes | decision table | L1 | automated | `tasks.tickGuard` absent, `block`, `warn`, `off`, and no config file | `edit` ticks two tasks | absent and `block`: blocked; `warn`: runs, result ends with a notice naming both; `off` and no config: runs, result unchanged |
| E8 | Guard active / File edits | decision table | L1 | automated | session in the main checkout; two-task tick each time | path is (a) `.worktrees/os-x/openspec/changes/x/tasks.md`, (b) `@openspec/changes/x/tasks.md`, (c) an archived change, (d) a fixture project without a config | (a) and (b) blocked; (c) and (d) not blocked |
| E9 | Shell bulk ticks | decision table | L1 | automated | five open tasks, target resolves to a watched file | `bash` with (a) the 12-id loop of 2026-12-22, (b) four chained `sed -i`, (c) `s/- \[ \]/- [x]/` on every line | all three blocked before running; (a) and (b) name the ids |
| E10 | Shell bulk ticks | decision table | L1 | automated | same file | `bash` with (a) a loop over `2.3` only, (b) BSD form `\|\|` GNU form for 2.3, (c) a date change by `sed -i`, (d) a heredoc containing a bulk loop, (e) two `[x]` writes to `README.md`, (f) `cd` to a directory without a config, then a bulk tick by the same relative path | none blocked |
| E11 | Tick and commit | decision table | L1 | automated | one open task 3.8 | `bash` with (a) tick and `git commit`, (b) tick and `git -C .worktrees/os-x commit`, (c) tick of a task whose text contains "git commit", (d) `git commit -m "explain sed -i and [x]"`, (e) `git add openspec && git commit` after an earlier tick | (a) and (b) blocked; (c), (d) and (e) not blocked |
| E12 | Shell bulk ticks | decision table | L1 | automated | open 2.4 and 2.5 | (a) `ctx_execute` language `shell` with a loop over both, (b) `ctx_batch` with one tick in each of two commands, (c) `ctx_execute` language `python` | (a) and (b) blocked; (c) not blocked before running |
| E13 | Bulk ticks reported | EP | L1 | automated | four open tasks; result has text and `structuredContent` | a script named in a `bash` call that also names `tasks.md` ticks all four | original text first, then a notice with the four ids; `structuredContent` deep-equal to the original; file as the script left it |
| E14 | Bulk ticks reported | EP | L1 | automated | task lines with typographic quotes | `edit` with straight quotes ticks two tasks through fuzzy matching | not blocked; result carries a notice with both ids |
| E15 | Not reported | decision table | L1 | automated | a watched file gains several done tasks during the call | (a) `git merge`, (b) `git -C dir pull`, (c) `manifest defer --tasks T --write`, (d) an `Agent` call naming the file, (e) a `read` call, (f) two overlapping `bash` calls | every result is unchanged |
| E16 | Not reported | decision table | L1 | automated | one deferrable open task | one `bash` call runs `manifest defer --write` and then `git commit` | result carries a notice |
| E17 | File edits | state-transition | L1 | automated | open 1.1 and 1.2 | two `edit` calls in one message tick one task each; both `tool_call` events fire before either result | both run; no notice |
| E18 | Deferral command | decision table | L1 | automated | three open tasks, all manual-only in `test-plan.md`, one of them indented | `manifest defer --write` | exit 0; exactly three lines differ, each `[ ]` to `[x]` |
| E19 | Deferral command | decision table | L1 | automated | three open tasks, one mapped to an automated row | `manifest defer --write` | exit 1; file bytes unchanged |
| E20 | Deferral keywords | EP | L1 | automated | no `test-plan.md`; keywords `["field trial"]`; open task "Run the field trial" | `manifest defer --write` from the project and from an unrelated directory | exit 0 and the task is done, both times |
| E21 | Config trust | EP | L1 | automated | a config without `tasks`, and the same config with each `tickGuard` value | `commandsHash` is computed | every hash equals one literal recorded with the version before this change |
| E22 | Config keys | EP | L1 | automated | `tasks.tickGuard` set to `strict` | `config --json` | exit 1; stderr names `tasks.tickGuard` and `block`, `warn`, `off` |
| E23 | Deferral command | EP | L1 | automated | `ship-change` and `ship-it` skill texts, long and short versions | the skill text test reads them | each names `manifest defer` with `--write`; none tells the agent to flip boxes by hand |
| E24 | Package | EP | L1 | automated | the packed tarball installed in an empty temp project | the file in `pi.extensions` is loaded and called with a fake `pi` | it loads and registers `tool_call`, `tool_result` and `tool_execution_end` |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| X1 | Never breaks a session | fault injection | L1 | automated | `tasks.md` is a directory | `edit` on that path | not blocked, handler does not throw |
| X2 | Never breaks a session | fault injection | L1 | automated | `.pi/openspec-pipeline.json` contains `{` | `edit` ticks two tasks | not blocked, result unchanged |
| X3 | Bulk ticks reported | fault injection (abort) | L1 | automated | a watched `bash` call gets only `tool_execution_end`, no `tool_result` | a later script ticks three tasks | the later result carries a notice with the three ids |
| X4 | Deferral keywords | fault injection | L1 | automated | config contains `{` | `manifest defer --write` | exit 2; file bytes unchanged |
| X5 | Never breaks a session | fault injection | L1 | automated | events with missing, null and numeric `input` fields | all three handlers run | none throws, none blocks |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| M1 | File edits | exploratory | — | manual-only | pi reloaded with the new extension, scratch change with two open tasks | a real session and a subagent each tick both in one edit | [judgment: both are rejected; note any subagent type that does not load the extension] |
| M2 | all | exploratory | — | manual-only | same scratch change | one tick per call, then a commit, then `manifest defer --write` | [judgment: nothing is rejected or reported and the messages read clearly] |

## Coverage summary

- Requirements covered: 13/13 (ten in `openspec-task-tick-guard`, two in `openspec-pipeline-config`, one in `openspec-pipeline-package`)
- Scenarios by class: edge 24 · perf 0 · frontend 0 · error 5 · manual 2
- Scenarios by level: L1 29 · L2 0 · L3 0
- Scenarios by disposition: automated 29 · manual-only 2
- No performance scenario: the specs state no latency requirement.

## New infra needed

- none (E24 extends `pack-install.test.ts`, which runs under the package's `vitest.l2.config.ts`)
