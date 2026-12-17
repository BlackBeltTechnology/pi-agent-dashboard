# Test Plan — desktop-tape-replayer

Stage: design   Generated: 2026-12-15

Seams (design.md "Seams under test"): **loader** = `loadTape(yaml)`; **executor** = `executor.run(tape)` over the fake backend; **backend-contract** = agent-desktop backend against recorded envelopes and a stub CLI; **runner** = the `desktop-tape` command; **package surface** = the `exports` map and module import graph; **manual** = scratch app with real permissions.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Tape rejection | EP | L1 | automated | tape whose step 5 has kind `drag` | `loadTape` (loader) | rejected; error names step 5; fake backend records 0 calls |
| E2 | Tape rejection | EP | L1 | automated | tapes containing a `focus`, `key-down`, `clipboard_set` step (one each) | `loadTape` (loader) | each rejected as unknown step kind, step named |
| E3 | Tape rejection | EP | L1 | automated | tape with `version: 99` | `loadTape` (loader) | rejected naming the version |
| E4 | Step arguments | decision-table | L1 | automated | `wait` steps: `{ms:500}`, `{window:"A"}`, `{text:"x"}`, `{ms:500, window:"A"}`, `{}` | `loadTape` (loader) | first three accepted; last two rejected naming the step |
| E5 | Step arguments | EP | L1 | automated | `press` values `return`, `a`, `7`, `f12`, `cmd+s`, `lcmd+s`, `+`, `-`, `A`, `backspace` | `loadTape` (loader) | `return`, `a`, `7`, `f12` accepted; the other six rejected naming the step |
| E6 | Step arguments | EP | L1 | automated | `screenshot` step with `path: /tmp/x.png` | `loadTape` (loader) | rejected |
| E7 | Step order | decision-table | L1 | automated | tapes: `close_app` without `launch`; `launch` as step 2 after `click`; `close_app` not last; `launch … close_app` last | `loadTape` (loader) | first three rejected naming the step; last accepted |
| E8 | Selector matching | EP | L1 | automated | selectors `{}`, `{label:"Save"}`, `{label:"Save", role:"button"}` | `loadTape` (loader) | `{}` rejected; others accepted |
| E9 | Selector matching | EP | L1 | automated | snapshot node `label:"save"`; selector `label:"Save"` | `click` step (executor) | step fails "no match"; 0 click calls |
| E10 | Selectors resolve at replay time | EP | L1 | automated | selector values `@s2:e11`, `@abc:e0`, `@user:org`, `s2:e11` | `loadTape` (loader) | first two rejected as ref-shaped; last two accepted |
| E11 | Selectors resolve at replay time | BVA | L1 | automated | selector matches 2 nodes; once without `nth`, once with `nth: 1`, once with `nth: 2` | `click` step (executor) | no `nth`: fails listing both matches, 0 clicks; `nth: 1`: clicks the second node; `nth: 2`: fails "no match" |
| E12 | Selectors resolve at replay time | state-transition | L1 | automated | tape recorded against snapshot A; replay where node ids differ (snapshot B, same labels) | run (executor) | click issued with the ref from snapshot B; no ref from A appears in any call |
| E13 | Incomplete snapshots | decision-table | L1 | automated | snapshot flagged incomplete with exactly one match; separate cases for selector, implicit type target, `expect present`, `expect absent` | step (executor) | all four fail "snapshot incomplete"; 0 mutating calls |
| E14 | Window title (Tape structure) | EP | L1 | automated | app with windows "Doc A" and "Doc A copy"; tape window title `Doc A` | `click` step (executor) | acts on window "Doc A" only (exact match); the snapshot call carries its window id |
| E15 | Window title (Tape structure) | EP | L1 | automated | app with two windows both titled "Untitled" | first window-scoped step (executor) | step fails listing both; 0 mutating calls |
| E16 | Window title (Tape structure) | EP | L1 | automated | app with two windows; tape has no window title | first window-scoped step (executor) | step fails asking for a window title; 0 mutating calls |
| E17 | Implicit element targets | BVA | L1 | automated | `type` without element; focused text elements: 0, 1, 2 | `type` step (executor) | 0 → fails "no focused text element"; 1 → typed into it; 2 → fails; 0 type calls in the failing cases |
| E18 | Implicit element targets | BVA | L1 | automated | `scroll` without element; scroll areas in window: 0, 1, 2 | `scroll` step (executor) | 1 → scrolls it; 0 and 2 → fail asking for a selector, 0 scroll calls |
| E19 | Secret references | BVA | L1 | automated | permitted secret `PIN` set to `abc`, `abcd` | run (executor) | `abc` (3 chars) → refused before any backend call; `abcd` → run proceeds |
| E20 | Secret references | EP | L1 | automated | `${secret:PASSWORD}` inside a `caption`; inside an `expect` text; as part of `type: "pw ${secret:PASSWORD}"` | `loadTape` (loader) | all three rejected naming the step |
| E21 | Secret references | EP | L1 | automated | `type` step with `secret: true` and literal text `hunter22` | `loadTape` (loader) | rejected |
| E22 | Secret references | EP | L1 | automated | `${secret:AWS_SECRET_ACCESS_KEY}`, name not in config `secrets`; env var set | run (executor) | refused at preflight; a spy on env access shows the variable was never read; 0 backend calls |
| E23 | Secret references | EP | L1 | automated | `${secret:bad-name}` | `loadTape` (loader) | rejected as invalid secret name |
| E24 | Run-level preflight | BVA | L1 | automated | `type` text of 10,000 bytes, 10,001 bytes, and 3,334 three-byte characters (10,002 bytes) against a backend limit of 10,000 bytes | run (executor) | 10,000 → proceeds; 10,001 and 10,002 → refused before any backend call |
| E25 | App identity matching | EP | L1 | automated | target apps `Notes`, `TextEdit 2`, `/Applications/Notes.app`, `-x`, `..`, `.hidden`, `com.apple.Notes`, `node.js` | run (executor) | `Notes`, `TextEdit 2`, `node.js` pass name rules; the other five refused at preflight, 0 backend calls |
| E26 | App allowlist | EP | L1 | automated | allowlist `["notes"]`; target `Notes`; target `TextEdit` | run (executor) | `Notes` allowed (case-insensitive); `TextEdit` refused at preflight and the refusal is in the audit log |
| E27 | App allowlist | EP | L1 | automated | config with no `allowlist` key; config with `allowlist: []` | run (executor) | both refused; error explains how to configure an allowlist |
| E28 | Launch and ownership | decision-table | L1 | automated | `launch` tape with app already running; no-`launch` tape with 0, 1, 2 instances running | run (executor) | launch → step fails, 0 calls to the running instance; no-launch: 0 → refused, 1 → proceeds, 2 → refused |
| E29 | Launch and ownership | EP | L1 | automated | `launch` tape on a backend reporting no close capability | run (executor) | refused at preflight naming the close capability |
| E30 | Required and optional operations | EP | L1 | automated | tape with `screenshot` on a backend not reporting screenshot | run (executor) | refused before any backend call, naming the step and capability |
| E31 | Key presses in multi-window apps | state-transition | L1 | automated | app with windows A (pinned) and B; focused window B; then focused window A | `press return` (executor) | B focused → fails, 0 press calls; A focused → 1 press call |
| E32 | Target pinning | state-transition | L1 | automated | another app becomes frontmost between step 1 and step 2 | step 2 `type` (executor) | the type call targets the tape's app and window |
| E33 | Step verification | state-transition | L1 | automated | `expect present` that becomes true on poll 3; `expect` that never becomes true; timeout 5 s, interval 500 ms (fake clock) | run (executor) | first passes after 3 polls; second fails at 5 s, run stops, later steps issue 0 calls |
| E34 | Step verification | EP | L1 | automated | `type` step without `expect`; `click` step with `expect` that passes | run (executor) | report marks the type step "unverified" and the click step "verified" |
| E35 | Caption step | EP | L1 | automated | `click`, `caption: "Saving"`, `click` | run (executor) | 2 mutating calls; report and audit log show the caption between the two clicks |
| E36 | Zero model calls during replay | invariant | L1 | automated | valid 6-step tape, same fixtures twice | run twice (executor) | identical mutating-action sequences; model/network spy records 0 calls |
| E37 | Explicit delivery report | decision-table | L1 | automated | `type` results: `ok:true` delivered; `ok:true` delivered_unverified; `ok:true` not_delivered; `ok:true` with no disposition; `ok:true` unknown string; `ok:false` | `type` step (executor) | first two pass (second marked unverified unless `expect`); last four fail and stop the run |
| E38 | Explicit delivery report | EP | L1 | automated | `screenshot` result with no disposition | `screenshot` step (executor) | step passes |
| E39 | Screenshots | EP | L1 | automated | `screenshot` step; backend returns base64 image data | run (executor) | file created in the screenshot directory with mode 0600 and an executor-chosen name; audit log holds the file name only, no base64 |
| E40 | Audit log | EP | L1 | automated | 3-step tape | run (executor) | one JSONL file named by run id; each mutating call has an intent entry before and an outcome entry after; preflight `status` entry has no step index |
| E41 | Secret masking | EP | L1 | automated | secrets `pass1234` and `pass12345678` (one a prefix of the other); one containing `"`; backend error envelope echoing each | run (executor) | audit log, errors and report contain no raw or JSON-escaped secret; longer secret fully masked, no suffix left |
| E42 | Child process isolation | EP | L1 | automated | host env with `AWS_SECRET_ACCESS_KEY=x`, `PATH`, `HOME` | `type` of `${secret:PIN}` (backend-contract) | stub CLI receives only `PATH`, `HOME`, `TMPDIR`, `USER`, `LANG` and tool settings; argv contains no secret; stdin carries the text |
| E43 | User configuration | decision-table | L1 | automated | config file: 0600 regular; 0664; symlink to a 0600 file; owned by another uid (mocked stat) | run (executor) | only the first allows the run; the others refuse naming the path |
| E44 | Private directories | EP | L1 | automated | configured state dir missing; existing 0700; existing 0755; a symlink | run (executor) | missing → created 0700, run proceeds; 0700 → proceeds; 0755 and symlink → refused naming the directory |
| E45 | Run-level preflight | invariant | L1 | automated | tape for a non-allowlisted app | run (executor) | 0 backend calls, 0 env reads of secrets; refusal in the audit log |
| E46 | Run-level preflight | EP | L1 | automated | step 1 `launch`, step 2 `screenshot`; Screen Recording denied | run (executor) | refused naming Screen Recording; launch never called |
| E47 | One run per app | state-transition | L1 | automated | two processes start runs for `Notes` and `notes` at the same moment | run (executor, two child processes) | exactly one acquires the lock; the other is refused before any action and names the holder |
| E48 | One run per app | state-transition | L1 | automated | runs for `Notes` and `TextEdit` overlap | both runs (executor) | both proceed; ending one leaves the other's lock and per-run home intact |
| E49 | Stale locks | state-transition | L1 | automated | lock owner pid confirmed dead | new run, then `desktop-tape unlock Notes` (runner) | run refused saying holder not running and naming the unlock command; unlock removes the lock; next run proceeds |
| E50 | Stale locks | EP | L1 | automated | lock owner pid alive with same start; pid alive with probe returning null; pid `0`; pid `-1` | `desktop-tape unlock Notes` (runner) | all four refuse and leave the lock in place; no signal sent to pid 0 or -1 |
| E51 | One run per app | invariant | L1 | automated | lock path for app `Notes` | lock acquisition (executor) | lock directory name is the sha256 of `notes`; it contains `owner.json` from the moment it exists |
| E52 | No tool-side traces | state-transition | L1 | automated | run that types a secret; one ending in success, one in a failed `expect` | run (executor) | per-run home under `stateDir/runs/` removed in both cases; no file outside `stateDir` deleted (fs spy) |
| E53 | Test isolation | invariant | L1 | automated | two vitest workers running executor tests | parallel test run | each worker's `HOME` differs; no lock or state collision; real home untouched (tripwire passes) |
| E55 | Backend protocol | invariant | L1 | automated | 5-step tape over the fake backend; executor module source | run (executor) and an import-graph check (package surface) | every mutating effect appears as a fake-backend protocol call matching the tape; executor modules import no process-spawning module |
| E56 | Normalised snapshots | EP | L1 | automated | recorded `agent-desktop snapshot` envelope with a button named "Save", a text field with value "hi" and `complete:false` | backend snapshot (backend-contract) | returned tree has a node `role:button, label:Save`, a node with `text:hi`, and the snapshot flag incomplete |
| E54 | Executor-only access | EP | L1 | automated | import of every package export | module import (package surface) | no export returns a backend instance; importing a backend path is not allowed by `exports` |

### Performance

None: the specs state no latency or throughput thresholds.

### Frontend-quirk

None: the change has no rendered UI.

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Headless replay | fault-injection (abort) | L1 | automated | backend returns a headless-policy refusal | `click` step (executor) | step fails as unsupported; exactly one click call (no headed retry) |
| X2 | Uncertain delivery stops the run | fault-injection (abort) | L1 | automated | `type` returns delivery uncertain | `type` step (executor) | step fails, run stops, report says delivery uncertain; no retry |
| X3 | Backend call timeout | fault-injection (delay) | L1 | automated | stub CLI that never exits and spawns a child | any call (backend-contract) | after the timeout the stub and its child are gone (process-group kill); step fails; outcome logged |
| X4 | Backend call timeout | fault-injection (delay) | L1 | automated | `launch` taking 20 s within a 30 s tool deadline (fake clock) | `launch` step (backend-contract) | call not cut off before 30 s; the call carries `--timeout` |
| X5 | Backend call timeout | EP | L1 | automated | `type` of 10 and of 9,000 characters | `type` call (backend-contract) | `--timeout-ms` grows with text length; executor timeout above it |
| X6 | Backend call timeout | EP | L1 | automated | `wait` 1500 ms duration | `wait` call (backend-contract) | call has no `--app`/`--timeout`; executor timeout above 1500 ms |
| X7 | agent-desktop backend | fault-injection (abort) | L1 | automated | envelope `ok:false` with an error message containing the secret | call (backend-contract) | failure names the command; message masked |
| X8 | agent-desktop background key presses | fault-injection (abort) | L1 | automated | `press` refused for a background app | `press` step (backend-contract) | step fails with the CLI's error; one press call, no `--headed` anywhere |
| X9 | Permission preflight | decision-table | L1 | automated | `status`: accessibility denied; screen locked; no console; automation unknown | run (backend-contract) | first three stop before any state-changing call naming the cause; unknown proceeds |
| X10 | Private state location check | fault-injection (abort) | L1 | automated | `status` reports `state_root` = `~/.agent-desktop`; reports per-run home via a symlinked path; reports `state_root_privacy.ok:false` | run (backend-contract) | first and third stop before `session start`; second proceeds (realpath equal) |
| X11 | agent-desktop backend | invariant | L1 | automated | 4-step tape | run (backend-contract) | call order: `status`, `list-apps`, `session start --no-trace`, then actions; every post-start call carries `--session` and the per-run `AGENT_DESKTOP_HOME`; no call has `--headed` or `--force` |
| X12 | Post-launch identity check | fault-injection (abort) | L1 | automated | after `launch`, app listing reports no `Notes` | next step (executor) | run stops before the next action |
| X13 | Launch and ownership | fault-injection (delay) | L1 | automated | launched app shows no window within the launch timeout | `launch` step (executor) | step fails; next step issues 0 calls |
| X14 | Cleanup after launch | fault-injection (abort) | L1 | automated | step 3 `expect` fails after a successful `launch` | run (executor) | a `close-app` call for the owned window id is issued before the run ends |
| X15 | Cleanup after launch | fault-injection (abort) | L1 | automated | cleanup close returns `modal_pending` | run end (executor) | report says the launched app was left open; run exits failed |
| X16 | Cleanup after launch | fault-injection (abort) | L1 | automated | audit log becomes unwritable after `launch`, then a step fails | run (executor) | no further mutating action except the cleanup close, which is still attempted |
| X17 | Audit log | fault-injection (abort) | L1 | automated | audit directory not writable before the first action | run (executor) | 0 mutating calls; run reports the log failure |
| X18 | Command-line runner | fault-injection (abort) | L1 | automated | tape whose `expect` fails | `desktop-tape run tape.yaml` (runner) | report names the step; exit code non-zero |
| X19 | Command-line runner | fault-injection (abort) | L1 | automated | SIGINT delivered during step 2 of a tape that launched the app | `desktop-tape run` (runner) | no step after 2 runs; close issued for the owned instance; lock released; per-run home removed; exit non-zero |
| X20 | Permission preflight | manual smoke | — | manual-only | real macOS with Accessibility granted to the launching process | `desktop-tape run` on a scratch app (launch, type, press, expect, close) | [judgment: real UI and permissions — tape passes, audit log lists every call, no per-run home remains] |

---

## Coverage summary

- Requirements covered: 43/43 (every requirement in both spec deltas has at least one row)
- Scenarios by class: edge 56 · perf 0 · frontend 0 · error 20
- Scenarios by level: L1 75 · L2 0 · L3 0 · manual 1
- Scenarios by disposition: automated 75 · manual-only 1

## New infra needed

- A stub `agent-desktop` CLI for backend-contract tests (a small script recording argv, env and stdin and replaying recorded envelopes), inside the package's test fixtures.
