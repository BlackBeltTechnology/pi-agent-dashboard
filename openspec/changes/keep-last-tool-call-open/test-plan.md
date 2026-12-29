# Test Plan — keep-last-tool-call-open

Stage: design   Generated: 2026-12-29

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Tool-call open-state display preferences | decision-table | L1 | automated | the four combinations of `toolGroupDefaultCollapsed` / `keepLastToolGroupOpen` | `toolGroupMode(prefs)` | F/F `auto`, F/T `keep`, T/F `folded`, T/T `folded` |
| E2 | Tool-call open-state display preferences | EP | L1 | automated | a preferences file with `toolGroupDefaultCollapsed: true` and without the new fields | the store loads it | both new fields are `false`, `toolGroupDefaultCollapsed` is still `true` |
| E3 | Tool-call open-state display preferences | EP | L1 | automated | stored `keepLastToolGroupOpen: true`, `openLastToolCall: true` | `setDisplayPrefs({ reasoning: true })`, then flush and reload | both are still `true` in the return value and after reload |
| E4 | The newest tool group can stay open | BVA | L1 | automated | Keep last on, streaming, newest group with 8 finished calls; then 9 | render | 8: body present; 9: no body, header reads `9 tool calls` |
| E5 | The newest tool group can stay open | EP | L1 | automated | Keep last on, streaming, mobile viewport, finished group | render | no group body |
| E6 | A display preference controls the tool-group default collapse state | EP | L1 | automated | global `read: true`, session A override `read: false`; group of 2 Read + 1 Bash | render the group for A and for session B | A shows 1 row (Bash); B shows 3 rows |
| E7 | A display preference controls the tool-group default collapse state | decision-table | L1 | automated | both booleans true, group running then finished | render both states | no group body in either |
| E8 | The last finished call can show its output | EP | L1 | automated | expanded group with members: complete, `elided`; and complete, `running` | render with `openLastToolCall` | the complete member's output is the only output shown |
| E9 | The last finished call can show its output | EP | L1 | automated | expanded groups whose newest finished member is an `ask_user` row, or sits in a nested `×3` | render | no direct row is opened by the rule |
| E10 | The last finished call can show its output | EP | L1 | automated | `openLastToolCall: true`, `toolResults: false` | render an expanded group | no output shown |
| E11 | View menu grouped under headings | decision-table | L1 | automated | Files off; reasoning off; Results off | open the menu | Outside disabled; Keep open and Full height disabled; Open last disabled and its stored value unchanged in the next sent override |
| E12 | View menu grouped under headings | EP | L1 | automated | shipped groups plus one with an 80-character label | open the menu | all control names are unique; the long label's cell has the full text as `title` |
| E13 | View popover footer | EP | L1 | automated | global Auto; override Keep last; then global Folded with override Folded | open the menu | first `1 changed` and Reset enabled; second no change count and Reset disabled |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | The newest tool group can stay open | state-transition | L1 | automated | ChatView, Keep last on, group with a running call | call finishes; assistant text arrives; turn settles | body present, present, absent |
| F2 | The newest tool group can stay open | state-transition | L1 | automated | ChatView, Keep last on, streaming | a call is first rendered already finished | its group body is present |
| F3 | The newest tool group can stay open | state-transition | L1 | automated | held group | text, then a newer Bash group starts | first group has no body, second has one |
| F4 | The newest tool group can stay open | state-transition | L1 | automated | idle session, last group folded | events `agent_start`, then the user `message_start`, asserting after each | the old group has no body after either event |
| F5 | The newest tool group can stay open | state-transition | L1 | automated | held group | a steering `user` row is added | no body |
| F6 | The newest tool group can stay open | state-transition | L1 | automated | held Read group, Bash hidden for the session | a Bash call runs after text | the Read group keeps its body |
| F7 | The newest tool group can stay open | state-transition | L1 | automated | held group | an `ask_user` call starts and its question card appears | the group keeps its body after both events |
| F8 | The newest tool group can stay open | state-transition | L1 | automated | running turn with `runId` R | a synthetic `agent_start` arrives | `runId` is still R and the group keeps its body |
| F9 | The newest tool group can stay open | state-transition | L1 | automated | two runs in history, older one spliced in by backfill with repeated message ids | render while the newer run streams without a tool call yet | no group has a body |
| F10 | The newest tool group can stay open | state-transition | L1 | automated | Keep last on, group with a running call | user folds it; row unmounts and remounts; another call joins | no body at each step |
| F26 | The newest tool group can stay open | state-transition | L1 | automated | held group | `sessionEnded` becomes true while the chat state still says streaming | no body |
| F27 | The newest tool group can stay open | state-transition | L1 | automated | group folded by the user in a running turn | ChatView unmounts and mounts again; then a new run without a user row adds a call to that group | no body; then the body is present |
| F28 | The newest tool group can stay open | decision-table | L1 | automated | rows and state with run ids known/unknown: state T1 + row T1, state T2 + row T1, state T2 + row unknown, state unknown + row T1 | render while streaming, no user row after the group | held, not held, not held, held |
| F11 | The newest tool group can stay open | EP | L1 | automated | mid-turn session state with the newest call finished | first render of ChatView | the group body is present |
| F12 | The newest tool group can stay open | state-transition | L1 | automated | two identical finished calls in a held group | a third identical call finishes | one `×3` row, folded |
| F13 | The last finished call can show its output | state-transition | L1 | automated | expanded running group, call 1 finished | call 2 starts; call 2 finishes | output 1; then only output 2 |
| F14 | The last finished call can show its output | state-transition | L1 | automated | row opened by the rule | one click on its header; then row unmounts and remounts | output hidden after the first click and after the remount |
| F29 | The last finished call can show its output | state-transition | L1 | automated | row opened by the rule, folded and reopened by the user | the row remounts; a newer call finishes | that row's output is still shown |
| F15 | The last finished call can show its output | EP | L1 | automated | folded group of 3 finished calls from an earlier turn | user expands it | output 3 is shown, outputs 1 and 2 are not |
| F16 | The last finished call can show its output | regression | L1 | automated | both settings off; a row the user folded while running | late images arrive; a claim stop is used | the row opens, as today |
| F17 | Reasoning inside a held group | state-transition | L1 | automated | `keepReasoningOpenUntilTurnEnds` on, live reasoning in a held group | the group's call finishes; the turn ends | reasoning body present; group folded |
| F18 | Help control opens on the first tap | state-transition | L1 | automated | closed help | pointerdown, focus, click (one tap); the same again | open; closed |
| F19 | Help control opens on the first tap | state-transition | L1 | automated | help opened by hover inside the View menu, focus elsewhere | Escape; Escape | help closed and menu open; menu closed |
| F20 | Help control opens on the first tap | state-transition | L1 | automated | help opened by keyboard focus | Enter | closed |
| F21 | Tool-group choice on the Chat page | state-transition | L1 | automated | stored folded | open the page; pick "Keep last open"; Save | Folded selected and page clean; page dirty with no request; PATCH carries `toolGroupDefaultCollapsed: false`, `keepLastToolGroupOpen: true` |
| F22 | Tool-group choice on the Chat page | EP | L1 | automated | settings search index | search "folded" | the "Tool groups" row is a result |
| F23 | Keep last, end to end | state-convergence | L3 | automated | a session in the docker harness, both settings picked in the View menu | a prompt whose turn runs a tool call, then streams text, then ends | while text streams the group body and the call's output are visible; after the turn the group converges to folded |
| F24 | View menu grouped under headings | geometry | L3 | automated | View menu at 1280x800, 1280x420 and at 375x720 with touch | open the help of each of the seven headings by tap or focus | each tip lies inside the menu's visible list, or can be scrolled fully into it when it is taller than the list; the list has no horizontal scroll; phone cells and picker segments are at least 44 px high |
| F25 | View menu grouped under headings | visual | — | manual-only | View menu in dark, light and one other palette | a person looks | [judgment: labels are understood without the help, the grid looks even] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | The last finished call can show its output | EP | L1 | automated | the newest call ends with status `error` | render the expanded group | the error output is shown |
| X2 | View popover footer | fault-injection (abort) | L1 | automated | `PATCH /api/preferences/display` answers 500 | Set as global with a Keep last override | inline error, no clearing message sent, picker still shows Keep last |

---

## Coverage summary

- Requirements covered: 11/11 (the auto-flip requirement keeps its existing tests; only its wording changes)
- Scenarios by class: edge 13 · perf 0 · frontend 29 · error 2
- Scenarios by level: L1 41 · L2 0 · L3 2
- Scenarios by disposition: automated 43 · manual-only 1

## New infra needed

- none
