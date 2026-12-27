# Test plan: sandbox-agent-bash

Stage: design. No open clarifications. Levels follow `.pi/openspec-pipeline.json`. The OS suite is a vitest file that starts a real sandbox; it runs on macOS and Linux only and is skipped, visibly, elsewhere.

| Id | Class | Technique | Level | Disposition | Input | Trigger | Expected observable |
|---|---|---|---|---|---|---|---|
| E1 | edge | decision table | L1 | automated | setting absent, true, false, "yes", null; override absent, on, off, "x" | parse and resolve | enabled only for true or override on; malformed values give off |
| E2 | edge | equivalence | L1 | automated | workspace = home folder; grants for two folders, one revoked | build the policy | `~/.ssh`, `~/.pi/dashboard` and the agent directory are in denyRead and denyWrite; only the live grant is allowed |
| E3 | edge | equivalence | L1 | automated | extraReadFolders holding `~/.aws`, a symlink to `~/.ssh`, and `~/.sdkman` | build the policy | only `~/.sdkman` is added |
| X1 | error | fault injection | L1 | automated | a tree larger than an injected search bound | run a command | the command is refused, names the bound, and no process starts |
| X2 | error | fault injection | L1 | automated | stored object with allowLocalServers true and one extra folder | save only `enabled` | the other two fields keep their values |
| E4 | edge | equivalence | L1 | automated | a secret outside the workspace and the 12 script routes | run each sandboxed and unsandboxed | every sandboxed run prints its start marker and not the secret; every control prints the secret |
| E5 | edge | equivalence | L1 | automated | a stub dashboard on loopback, a tmux server, a file in `os.tmpdir()/jiti`, a repository 4 levels deep | one attack on each | each fails with its control succeeding |
| E6 | edge | equivalence | L1 | automated | home folder as workspace, `~/.ssh` replaced by a test folder | overwrite an existing key and create a new one | both files are unchanged or absent |
| E7 | edge | state | L1 | automated | setting off, then on between two commands of one model response, then off | three commands | plain, sandboxed, plain; output, exit code and rendering of the plain runs equal pi's own tool |
| E8 | edge | decision table | L1 | automated | a project `shellPath` naming a marker program | run with the setting on, then off | on: the marker program never starts; off: it starts, as in pi today |
| E9 | edge | equivalence | L1 | automated | a session started without `bash` | turn the setting on | the session still has no `bash` tool |
| X3 | error | race | L1 | automated | two sessions in one process with different workspaces | each reads the other's file at the same time, 20 rounds | all 40 reads fail and each own-workspace read succeeds |
| X4 | error | fault injection | L1 | automated | a command with a child and a detached grandchild | cancel after 500 ms | no process of the command remains after 2 s |
| E10 | edge | equivalence | L1 | automated | an in-process sub-agent with a parent id, and one without | each requests an ungranted folder | the first asks in the parent's session; the second is refused without a question |
| P1 | performance | threshold | L1 | automated | 30 runs of `true` after the self-test, repository search excluded | compare with 30 plain runs | median added time is at most 100 ms |
| E11 | edge | state | L1 | automated | a script that appends a line and then reads a blocked folder | answer `Allow once`, then run two reading commands | one appended line; first read allowed, second blocked |
| E12 | edge | decision table | L1 | automated | blocked path x exit code: grantable or sensitive, 0 or 1 | command ends | one question only for grantable with exit 1; the sensitive case names an unsandboxed run |
| X5 | error | race | L1 | automated | two parallel commands, each requesting its own folder | allow the first, deny the second | only the first starts, with only its own folder |
| E13 | edge | boundary | L1 | automated | a reason of 300 and 301 characters; a command with a newline, U+202E, Markdown and a vault value | build the question | 300 shown whole, 301 cut with the mark; no control or direction character, no rendered Markdown, value masked |
| E14 | edge | decision table | L1 | automated | signed-in or paired at `operate` and `control`; loopback with and without proof | approve an `unsandboxed` card | accepted only for `operate` and for loopback with proof |
| E15 | edge | equivalence | L1 | automated | each new question kind | answer Deny, then Always allow with confirmation | the denial is listed in Access; the grant is stored once; attention and question stack treat it as file access |
| E26 | edge | decision table | L1 | automated | target in a project subfolder, its root, a nested checkout, a linked worktree, a folder without Git, a home folder under Git, a sensitive folder; server with and without support; a lookup that times out | gate a read | the project option appears only for the subfolder, nested checkout and worktree with support, naming the innermost root; every other case has today's options |
| E27 | edge | decision table | L1 | automated | a confirmed path with subject = own folder, project root, parent of the root, main checkout of a worktree; a root that became ungrantable; one confirmation used twice at once | request the grant | only the first two are saved, each once; the rest save nothing |
| E28 | edge | state | L1 | automated | a card for one project folder and a waiting call for a sibling folder | confirm the project; separately, cancel | confirmed: the waiting call and a later sibling write run without a card; cancelled: blocked, nothing saved |
| E16 | edge | decision table | L1 | automated | a sandbox that launches nothing; one that allows writes, loopback or sockets; missing seccomp; local servers allowed | run the self-test | Not working for each fault; passes when only the loopback check is left out by the user's setting |
| X6 | error | fault injection | L1 | automated | `bubblewrap` removed after a passed test | run the next command | refused, names the package, state Not working |
| E17 | edge | state | L1 | automated | before the test; Windows; foreign `bash` tool; no state from an old bridge | read the shown state | Checking; Not protected for the other three, each with its cause |
| F1 | frontend | state | L3 | automated | a session whose reported state changes from Checking to Protected to Not working | open the session and Settings | header text and Settings text match each state; the not-covered note names grep, find and ls |
| F2 | frontend | decision table | L1 | automated | each environment override on and off | render the section | the switch shows the effective value, is disabled and names the variable |
| E18 | edge | decision table | L1 | automated | YOLO on; sensitive read, remembered denial, no interactive UI, sandboxed `bash` | one call each | all run without a question; `bash` runs unsandboxed; each file call is logged `session-yolo` |
| E19 | edge | equivalence | L1 | automated | YOLO on; `auth.json`, a containment-guard root, a gateway deny policy, an `ask_user` question | one call each | first three stay blocked; the question waits |
| E20 | edge | state | L1 | automated | a waiting question, a waiting Always-allow confirmation, and a card about an ended command | switch YOLO on, then off | both calls run; no grant, refusal or one-time allowance exists; the next outside call asks |
| E21 | edge | decision table | L1 | automated | paired phone at `operate` and `control`, signed-in owner and non-owner, loopback with and without proof, MCP client | send on, then off | on only for `operate`, owner and proven loopback; off also for `control`; others refused with the state unchanged |
| E22 | edge | state | L1 | automated | YOLO on in session A of two | extension reload, server reconnect, resume, session replacement, move to another dashboard | stays on for the first two, off for the rest; session B is never on |
| X7 | error | fault injection | L3 | automated | a session whose bridge is disconnected | press YOLO | within 5 s the button is off and a message says it did not change |
| F3 | frontend | convergence | L3 | automated | a paired remote browser and a local one on the same session | press YOLO in the remote one | both show YOLO in composer, header and sidebar; the transcript names the remote device |
| E23 | edge | equivalence | L1 | automated | local servers allowed, a test dashboard without required proof | a sandboxed script sends the switch-on message and approves its own card | both are refused |
| E24 | edge | equivalence | — | manual-only | an ordinary Ubuntu desktop session | use the agent for a normal task with the sandbox on | a person judges whether the number of questions is acceptable |
| E25 | edge | equivalence | — | manual-only | a real phone over the published internet address | switch YOLO on and off | a person confirms that the button is easy to hit and hard to press by mistake |

## New infra needed

- CI jobs that run the OS suite on macOS and on Linux with `bubblewrap`, `socat` and `ripgrep` (task 8.4).
