# Test Plan — implement-it

Stage: design (re-plan after ship-it hand-back)   Generated: 2026-12-08

Level note: every automated row is L1 and lives in `packages/extension/src/__tests__/implement-it-*.test.ts`
(the configured L1 glob, extension vitest project). The scripts under test are
in `packages/extension/.pi/skills/pi-dashboard/scripts/implement-it/` (re-plan cycle 2: moved from `.pi/skills/implement-it/scripts/`).
CLI rows run the real `dispatch.ts` through `tsx` against a stub dashboard.
Rows that need a git repo set the subprocess `cwd` to a temp repo.

Fixture conventions:
- REST error envelopes follow the route, not the spec prose:
  `{success:false, code:"<code>", error:"<human>"}`, and success is
  `{success:true, data:{path, branch}}` (`packages/server/src/routes/git-routes.ts:720-739`).
- Config reply: `{success:true, data:{spawnStrategy:"headless"}}`.
- Temp git repos set a git identity in the subprocess env (`GIT_AUTHOR_NAME`,
  `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL`), because the
  test `HOME` is fresh.
- Session statuses use registered values (`idle`, `streaming`, `ended`;
  `packages/shared/src/types.ts:73`).
- A stub bus `spawn_result` / `session_added` always echoes the observed
  `requestId` / `spawnRequestId`.
- Marker strings are pinned: own clipping appends `"\n… [truncated]"` (use the literal's length),
  and a server-truncated event without payload renders as
  `"[edit] (payload truncated by server)"`.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Orchestrator dispatch — invalid name | EP | L1 | automated | change names `""`, `-x`, `--force`, `a/b`, `../x`, `A B`, `x;rm`, plus `implement-it`, `fix-2fa-flow` | `isChangeName(name)` | `false` for the first seven, `true` for the last two |
| E2 | Orchestrator dispatch — invalid name | EP | L1 | automated | stub dashboard; `dispatch.ts create --change ../x` | CLI run | stdout `{"ok":false,"code":"bad_change",…}`, exit 1, stub received no request |
| E3 | Worktree creation via REST | decision-table | L1 | automated | replies: 200 `{success:true,data:{path:"/r/.worktrees/os-c",branch:"os/c"}}` · 200 `{success:true,data:{}}` · 409 `code:path_exists, orphanLikely:false` · 409 `code:path_exists, orphanLikely:true` · 409 `code:branch_exists` · 400 `code:base_not_found` · 400 `code:not_a_repo` · 409 `code:branch_in_use` · 500 `code:git_failed` · 502 non-JSON | `classifyCreate(status, json)` | `created` (path, branch) · `fatal no_path` · `registered` · `orphan` · `branch_exists` · `fatal base_not_found` · `fatal not_a_repo` · `fatal branch_in_use` · `fatal git_failed` · `fatal http_502` |
| E4 | Registered worktree reused only on expected branch | decision-table | L1 | automated | porcelain listing `/repo/.worktrees/os-c` on `refs/heads/os/c` | `reuseCheck` for (os-c, os/c) · (os-x, os/x) · (os-c, os/other) | `{reusable:true}` · `reusable:false` with "not a registered worktree" · `reason:"worktree /repo/.worktrees/os-c is on os/c, expected os/other"` |
| E5 | Worktree creation via REST — body | decision-table | L1 | automated | mainRoot `/repo`, change `c`, base `origin/develop`, existingBranch false / true | `createBody` | `{cwd:/repo, base:origin/develop, newBranch:os/c, path:/repo/.worktrees/os-c}` · `{cwd:/repo, base:os/c, path:/repo/.worktrees/os-c}` |
| E6 | Free-form prompt verbatim | EP | L1 | automated | fixture strings: no trailing newline · a `PROMPT` and an `EOF` line · quotes, `$HOME`, backticks, trailing blank lines; each written to a file | `readPrompt(file)` | returned string `===` the original fixture string |
| E7 | Free-form prompt verbatim | EP | L1 | automated | prompt `"/ship-it\nHints: A — no trailing newline"` in a file from `dispatch.ts prompt-file` | real `dispatch.ts spawn --change c --cwd <wt> --prompt-file <f> --delete-prompt-file` against a stub bus | stub's `spawn_session.initialPrompt` `===` the input; file no longer exists |
| E8 | Free-form prompt verbatim — private file | EP | L1 | automated | two `newPromptFile(dir, "c")` calls | create both | distinct paths, both mode `0600` |
| E9 | Session spawn — live session refused | state-transition | L1 | automated | `liveSessionsIn("/w", [a:/w idle, b:/w ended, c:/other streaming, d:/link-to-w streaming], canon /link-to-w→/w)` | call | `["a","d"]` |
| E10 | Session spawn — live session refused | state-transition | L1 | automated | stub bus snapshot holds a `streaming` session whose cwd is the worktree path plus a trailing `/`; valid prompt file | real `dispatch.ts spawn --change c --cwd <wt> --prompt-file <f>` | stdout `code:"session_live"` naming that id; stub received no `spawn_session` |
| E11 | Session spawn — dispatch context | EP | L1 | automated | valid prompt file; `spawn --change c --cwd <wt> --base origin/feat --prompt-file <f>` | real CLI vs stub bus | stub `spawn_session` has `cwd` = realpath(wt), `gitWorktreeBase:"origin/feat"`, `attachProposal:"c"` |
| E12 | Report bounded (no per-file cap, 60000 total) | BVA | L1 | automated | (a) one file, 60000-char patch · (b) one file, 60001-char patch · (c) two files, 40000 chars each · (d) three files, 40000 chars each | `summarizeSessionDiff(json)` | (a) diff `===` patch, `truncated:false` · (b) diff length 60000, ends with `"\n… [truncated]"`, `truncated:true` · (c) first diff whole, sum of diff lengths 60000, second ends with the marker, `truncated:true` · (d) sum of diff lengths ≤ 60000, third diff `""`, `truncated:true` |
| E13 | Report renders every changed file | decision-table | L1 | automated | files: patch only · write event `content:"export const x = 1;"` no patch · edit event `edits:[{oldText:"1",newText:"2"}]` no patch | `summarizeSessionDiff` | patch text · `"[write]\nexport const x = 1;"` · `"[edit]\n- 1\n+ 2"`; `serverTruncated` absent on all three |
| E18 | Report flags server truncation | decision-table | L1 | automated | files: edit event `truncated:true` without `edits` · write event `truncated:true`, `content:"abc…[truncated]"` · patch-bearing file with an edit event `truncated:true` | `summarizeSessionDiff` | `"[edit] (payload truncated by server)"`, `serverTruncated:true` · diff contains `abc…[truncated]`, `serverTruncated:true` · diff `===` patch, `serverTruncated:true` |
| E14 | Preflight — non-headless refused | decision-table | L1 | automated | health 200 `{ok:true}` + config `spawnStrategy` `headless` / `tmux` / missing; health 503 | `preflightDecision` | `{ok:true}` · `code:"unsupported_spawn_strategy"`, message names `"tmux"` / `undefined` · `code:"unhealthy"` |
| E15 | Preflight — port override | EP | L1 | automated | stub dashboard on a random port; `DASHBOARD_PORT=<that port>` | real `dispatch.ts health` | stdout `{"ok":true,…,"port":<that port>}`; stub received `GET /api/health` and `GET /api/config` |
| E16 | Monitor — wait mode reports the session only | EP | L1 | automated | stub `/api/session-diff` | real `dispatch.ts report --change implement-it --session sess-123` | stub saw exactly `/api/session-diff?sessionId=sess-123`; stdout lists the stub's files |
| E17 | Base without the change refused | decision-table | L1 | automated | temp git repo (subprocess `cwd`) where `HEAD` contains `openspec/changes/c/proposal.md` and branch `os/c` points at an earlier commit lacking it; stub dashboard | real `dispatch.ts create --change c --base HEAD~1` · `create --change c --base HEAD --existing-branch` | both: stdout `code:"change_not_in_base"`, exit 1; stub received no `POST /api/git/worktree` |
| E19 | Unknown base ref refused | EP | L1 | automated | temp git repo (subprocess `cwd`); stub dashboard | real `dispatch.ts create --change c --base no-such-ref` | stdout `code:"base_not_found"`, exit 1; stub received no `POST /api/git/worktree` |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Worktree creation rejected | fault-injection (abort) | L1 | automated | temp repo (subprocess `cwd`) whose `HEAD` contains `openspec/changes/c/proposal.md`; stub `POST /api/git/worktree` → 400 `{success:false, code:"base_not_found", error:"base ref not found: x"}` | real `dispatch.ts create --change c --base HEAD` | stdout `kind:"fatal", code:"base_not_found"`, exit 1 |
| X2 | Refused spawn surfaced | fault-injection (abort) | L1 | automated | stub replies `spawn_result {requestId:<echoed>, success:false, message:"no slot"}` | real `dispatch.ts spawn --change c --cwd <wt> --prompt-file <f>` | stdout `code:"spawn_failed"`, message contains `no slot`, exit 1 |
| X3 | Unconfirmed spawn surfaced | fault-injection (delay) | L1 | automated | stub receives `spawn_session` and never answers | real `dispatch.ts spawn --change c --cwd <wt> --prompt-file <f> --spawn-timeout 800` | stub received exactly one `spawn_session`; within 10 s stdout holds exactly one JSON line with `code:"spawn_unconfirmed"`, exit 1 |
| X4 | Large report delivered whole | fault-injection (size over pipe buffer) | L1 | automated | stub diff of 8 files, each patch `"+line\n".repeat(1200)` (7200 chars) | real `dispatch.ts report --change implement-it --session s` via `execFile` pipe | `Buffer.byteLength(stdout) > 65536`; stdout parses as one JSON object whose last file is the 8th |
| X5 | Failed diff is not an empty diff | fault-injection (abort) | L1 | automated | `{success:false,error:"nope"}` · `null` · `{success:true,data:{files:[null]}}` · `{success:true,data:{files:[{}]}}` | `summarizeSessionDiff` | `{ok:false,message:"nope"}` · `{ok:false,message:"session diff unavailable"}` ×3 |
| X8 | Failed diff is not an empty diff | fault-injection (abort) | L1 | automated | stub `/api/session-diff` → HTTP 500 with a success-shaped body `{success:true,data:{files:[{path:"a.ts",changes:[]}]}}` | real `dispatch.ts report --change implement-it --session s` | stdout `ok:false`, `diff:{ok:false,message:"session diff unavailable (HTTP 500)"}`, exit 1 |
| X6 | One dispatcher per worktree — limit stated | inspection | L1 | automated | `.pi/skills/implement-it/SKILL.md` | read the text from the `spawn_unconfirmed` bullet to the next `###` heading | that section contains `one dispatcher per worktree`, `may still register` and `necessary but not sufficient`; the whole file contains neither `reconcile` nor `.lock` |
| X7 | Orchestrator dispatch (end to end) | live run | — | manual-only | real dashboard on :8000, a throwaway change pushed to `origin/develop` | run matrix, each case from a reset fixture (no orphan dir or `os/<change>` branch unless the case sets one): (1) `implement-it <change>`, fire-and-forget, prompt `/ship-it`; (2) a fresh dispatch whose child is then ended from the dashboard with its worktree kept, then the same change again with wait-until-idle and the prompt `reply done`; (3) no argument with two candidate changes; (4) a leftover orphan dir at the path; (5) branch `os/<change>` without a worktree; (6) a newer local re-plan than `origin/develop` | [judgment: (1) change taken from the argument, the gate batch precedes any mutation, worktree on `os/<change>`, child visible with the change attached and starts the intended skill, id returned; (2) reuse reported, status + session diff reported; (3)–(5) each an `ask_user` before any mutation; (6) the gate text tells the operator the base must hold the intended revision — needs a real LLM session] |

---

## Coverage summary

- Requirements covered: 7/7 (the procedure-only scenarios such as change
  resolution, gate, orphan/branch decisions and monitor modes are covered by X7)
- Scenarios by class: edge 19 · perf 0 · frontend 0 · error 8
- Scenarios by level: L1 26 · L2 0 · L3 0 · manual 1
- Scenarios by disposition: automated 26 · manual-only 1

## New infra needed

- Stub dashboard for CLI tests: HTTP (`/api/health`, `/api/config`,
  `/api/ws-ticket`, `/api/git/worktree`, `/api/session-diff`) plus a `ws` bus
  on `/ws`. It extends the existing `report-cli.test.ts` / `spawn-cli.test.ts`
  stubs; no new level.
