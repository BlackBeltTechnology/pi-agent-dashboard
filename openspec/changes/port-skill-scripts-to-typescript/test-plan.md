# Test Plan — port-skill-scripts-to-typescript

Stage: design   Generated: 2026-12-23

"Three install layouts" means: copied below a `node_modules/` folder, symlinked below one, and copied to a folder without a `package.json`.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | dashboard-plugin-skill: grep prelude | EP | L1 | automated | a `.ts` file `x` CR `ctx.ui.select(a)` CRLF `ctx.fork(1)` | run `grep-tui-surface.ts` in its folder | callsites are line 2 `tui-prompt` and line 3 `banned`; no `callsite` value contains CR |
| E2 | dashboard-plugin-skill: grep prelude | EP | L1 | automated | a symlink to a `.ts` file with `ctx.ui.input(`, and a symlink to a folder holding another such file | run the prelude | exactly one callsite, under the symlinked file's own path |
| E3 | dashboard-plugin-skill: grep prelude | EP | L1 | automated | a line `ctx.ui.select("é—")` | run the prelude twice | both outputs are byte-identical and contain `é—` unescaped |
| E4 | dashboard-plugin-skill: Mode `new` | decision table | L1 | automated | `package.json` with `workspaces: ["packages/a"]` and a description containing `—` | run `register-workspace.ts acme-plugin` | exit 0; `workspaces` is `["packages/a","packages/acme-plugin"]`; description and key order unchanged; no temp file left |
| E5 | dashboard-plugin-skill: Mode `new` | decision table | L1 | automated | `workspaces` holding `packages/*`, and separately `packages/acme-plugin` | run `register-workspace.ts acme-plugin` | exit 0 and `package.json` byte-identical in both cases |
| E6 | skap-skill: result line | EP | L1 | automated | a fake CLI printing `status: ok` and `1,234 tris`, exit 0 | run `check a.asset.js` | one `SKAP_RESULT` line with `ok` true, `status` `ok`, `tris` 1234; exit 0 |
| E7 | skap-skill: quality gates | BVA | L1 | automated | the same fake CLI with `--max-tris` 1233, 1234 and 1235 | run `check a.asset.js` | 1233 exits 1 with `tris 1234 > max 1233`; 1234 and 1235 exit 0; the fake CLI never receives `--max-tris` |
| E8 | skap-skill: quality gates | decision table | L1 | automated | a fake CLI exiting 0 with `status: broken`; with `not watertight`; with `open edges` | run `check`, `export` and `export`; also `check` with `open edges` | errors are `asset status broken`, `export not watertight`, `export not watertight`, each with exit 1; the last `check` exits 0 |
| E9 | skap-skill: lookup and working directory | EP | L1 | automated | asset `my dir/$(touch PWNED).asset.js`, and a symlink to an asset in another folder | run `render` with a relative path | the fake CLI's cwd is the real asset folder and its argument is the absolute path as one element; no `PWNED` file exists |
| E10 | skap-skill: result line | BVA | L1 | automated | a fake CLI writing 2 MB with CR progress updates and a `THREE.` warning, then `last` | run `render a.asset.js` | `ok` true; `lines` has 12 entries, ends with `last`, and has no `THREE.` entry |
| E11 | youtube-srt-skill: deterministic output | golden file | L1 | automated | the committed two-folder fixture and its expected output captured from the Python version | run the renderer twice into two empty folders | every generated file is byte-identical to the expected one in both runs |
| E12 | youtube-srt-skill: merge | EP | L1 | automated | two records of one model: the older with licence `MIT`, the newer without; an output folder holding `picks.md` | run the renderer | one model with licence `MIT` and two mentions; `picks.md` unchanged |
| E13 | youtube-srt-skill: tier rules | BVA | L1 | automated | local models with no hardware note and sizes `8 GB`, `9 GB`, `16 GB`, `17 GB` | run the renderer | tiers T1, T2, T2, T3, all marked as estimated |
| E14 | footage-redaction-skill: declarative spec | BVA | L1 | automated | the valid, invalid and wrong-container tables of `test_redact.py` (E31) | validate each spec against a 1920x1080 frame | valid rows pass; each invalid row is rejected naming the listed field, for example `blur_when[0].detect.min_ratio` for 1.5 |
| E15 | footage-redaction-skill: declarative spec | decision table | L1 | automated | trim 10-20, crop top 100, a delogo box at y=50 and one blur window 12-14 | build the graph | order is trim, delogo, blur, crop, speed, fps; it contains `between(t,2,4)` and `delogo=x=10:y=50` |
| E16 | footage-redaction-skill: declarative spec | BVA | L1 | automated | the numbers 1000.125, 1234567, 0.00001 and 30; the window edge 0.0625 | format each as a filter number; resolve the window | `1000.12`, `1.23457e+06`, `1e-05`, `30`; the window edge is 0.062 |
| E17 | footage-redaction-skill: conditional blur | state transition | L1 | automated | samples every 0.25 s, active from 2 s to 4 s, `pad_s` 0.25 | resolve windows | one window, 1.75 to 4.25 |
| E18 | footage-redaction-skill: never fails silently | BVA | L1 | automated | a fake ffmpeg emitting 24 raw frames of 400x200 (5.76 MB), only the last one matching | run with `--dry-run` | one blur window containing 5.75 s |
| E19 | footage-redaction-skill: safe invocation | EP | L1 | automated | input `a;touch PWNED $(id).mp4` | run with and without `--dry-run` | every ffmpeg and ffprobe call has the path as one argument; no `PWNED` file exists |
| E20 | footage-redaction-skill: dry run | EP | L1 | automated | a crop and an active detector | run with `--dry-run` | stdout is JSON with `windows["blur_when[0]"]` and a `graph` containing `boxblur`; no encode call and no output file |
| E21 | footage-redaction-skill: crop and conditional blur | end-to-end | L1 | automated | a generated 1920x1080 noise clip with a navy box from 2 s to 4 s; crop top 100, bottom 80 | run a real encode | output is 1920x900; variance in the target box at 3 s is below a quarter of that at 1 s and at 5 s; reports skipped without ffmpeg |
| E22 | affected-test-selection: every shard proves it | decision table | L1 | automated | a diff changing only `redact.ts` | run the selector | `footage-redaction.test.ts` is selected through the import graph and assigned to a unit shard |
| E23 | affected-test-selection: every shard proves it | decision table | L1 | automated | the `pool` step of `ci.yml` and `nightly-tests.yml` | read both workflows | the ffmpeg install depends on the `ffmpeg` output, which matches `footage-redaction.test.ts`, pytest wrappers and unenumerated runs; `setup-uv` still depends on `pytest` |

### Performance

None. The change sets no latency or throughput requirement.

### Frontend-quirk

None. The change has no user interface.

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | dashboard-plugin-skill: Mode `new` | fault injection | L1 | automated | a folder tree with no `openspec/` above it | run `register-workspace.ts acme-plugin` | exit 1, a message on stderr, no file created or changed |
| X2 | dashboard-plugin-skill: grep prelude | EP | L1 | automated | both scripts copied below `node_modules/`, symlinked below `node_modules/`, and copied to a folder without `package.json`; no `python3` on `PATH` | run each with tsx | exit 0 and the expected non-empty output in all six runs |
| X3 | skap-skill: lookup | fault injection | L1 | automated | no `SKAP_BIN`, no skap on `PATH`, an empty home folder | run `check a.asset.js` | `ok` false, `error` contains `setup_skap.sh`, exit 1 |
| X4 | skap-skill: result line | fault injection (abort) | L1 | automated | a fake CLI printing 1,000 characters and exiting 2 | run `check a.asset.js` | `error` is the last 600 characters, exit 1 |
| X5 | skap-skill: result line | fault injection (delay) | L1 | automated | `SKAP_CLI_TIMEOUT=1` and a fake CLI that starts a 30 s grandchild sharing its stdout | run `check a.asset.js` | a result line with `ok` false and non-empty `error` within 10 s, exit 1 |
| X6 | skap-skill: quality gates | EP | L1 | automated | `--max-tris` as the last argument, and `--max-tris abc` | run `check a.asset.js` | `error` names `--max-tris`, exit 1, the fake CLI was not started |
| X7 | skap-skill: result line | fault injection | L1 | automated | an asset path that does not exist, in an existing folder | run `check missing.asset.js` | the fake CLI is started in that folder and a result line is printed |
| X8 | skap-skill: no Python | EP | L1 | automated | `skap_run.ts` in the three install layouts, no `python3` on `PATH` | run `check a.asset.js` with the fake CLI | a result line and exit 0 in all three |
| X9 | youtube-srt-skill: catalog rendered | BVA | L1 | automated | a single path argument | run the renderer | exit 2 and no file written |
| X10 | youtube-srt-skill: no Python | EP | L1 | automated | `build-catalog.ts` in the three install layouts, no `python3` on `PATH` | run it on the fixture | exit 0 and `models.jsonl` written in all three |
| X11 | footage-redaction-skill: never fails silently | decision table | L1 | automated | a detector that never matches | run with and without `--strict` | with: exit 3, stderr names `blur_when[0]`, no output; without: exit 0 and a warning naming `blur_when[0]` |
| X12 | footage-redaction-skill: never fails silently | fault injection (abort) | L1 | automated | ffmpeg writes the temporary file, then exits 1 | run an encode | exit 1; neither the output nor the `.partial` file exists |
| X13 | footage-redaction-skill: declarative spec | decision table | L1 | automated | a missing input; a spec that is not JSON; no `--spec`; `--crf abc` | run each | exit codes 1, 2, 2, 2 and no output file |
| X14 | footage-redaction-skill: never fails silently | fault injection (abort) | L1 | automated | a fake ffmpeg that ignores SIGTERM, once during detection and once during encoding | send SIGINT, then in a second run SIGTERM, to the tsx process | exit 130 and 143 within 15 s; the fake ffmpeg has exited; no output and no `.partial` file |
| X15 | footage-redaction-skill: never fails silently | fault injection (delay) | L1 | automated | a child that ignores SIGTERM and a 500 ms limit passed to the process runner | run it | an error naming the timeout within 5 s; the child has exited |
| X16 | footage-redaction-skill: declarative spec | EP | L1 | automated | `redact.ts` in the three install layouts with a fake ffmpeg, no `python3` on `PATH` | run an encode | exit 0 and the output file exists in all three |
| X17 | affected-test-selection: every shard proves it | fault injection | L1 | automated | a vitest report in which `footage-redaction.test.ts` ran and its real-encode case was skipped | check the report against the assigned files | the check fails naming the suite |

## Coverage summary

- Requirements covered: 15/16. "Visual verification is mandatory" (footage-redaction-skill) is unchanged and is not retested.
- Scenarios by class: edge 23 · perf 0 · frontend 0 · error 17
- Scenarios by level: L1 40 · L2 0 · L3 0
- Scenarios by disposition: automated 40 · manual-only 0

## New infra needed

- A vitest project for `packages/skap`, which has none today.
