# Tasks: sandbox-agent-bash

## 1. Settle open questions before the build

- [ ] 1.1 Turn the spike into an opt-in OS test suite: the 12 script routes and the service escapes, each with an unsandboxed control and a "command really ran" marker
- [ ] 1.2 Establish by test whether `codemode` calls and each sub-agent kind use the replaced `bash`; record the result in design.md
- [ ] 1.3 Find why `pnpm install` hangs on Linux when `/tmp` and `/run` are hidden and Unix sockets are allowed; choose the Linux socket profile and re-run the `tmux` escape against it
- [ ] 1.4 On an ordinary Ubuntu desktop or VM, test systemd (`systemd-run --user`), D-Bus and the AppArmor user-namespace limit
- [ ] 1.5 Verify the ask callback, private-range denial and published-name denial on both systems, including behind a parent proxy
- [ ] 1.6 Measure the Linux repository search on this repository with dependencies installed, and set its bound and time limit in the spec
- [ ] 1.7 Find how a sub-agent's starter can pass an explicit parent session id

## 2. Configuration and policy

- [ ] 2.1 Write failing tests, then add `agentBashSandbox` type, defaults, parser and env override in `packages/shared/src/config.ts`; malformed values fall back to off; extend the merge in `packages/server/src/config-api.ts` so saving one field keeps the others
- [ ] 2.2 Write failing tests, then add pure `bash-sandbox/policy.ts`: roots, grants, read-only roots, sensitive paths closed for reading and writing, skills inside the agent directory, home-as-workspace, revoked grants
- [ ] 2.3 Add the built-in tool folder list, including Git `include.path` resolution and `extraReadFolders`; prove a sensitive path cannot be added
- [ ] 2.4 Deny the shared temp folders and add the sandbox-only package cache; prove that jiti's cache and the sudo helper cannot be changed
- [ ] 2.5 Add bounded repository discovery and hook/config denial, including nested repositories, worktrees, submodules configured hook folders and editor task folders; refuse when the bound is hit; report hooks in repositories a command created
- [ ] 2.6 Test in `packages/shared/src/__tests__/agent-bash-sandbox-config.test.ts`, modelled on `packages/shared/src/__tests__/config.test.ts`. Input: setting absent, true, false, "yes", null; override absent, on, off, "x". Trigger: parse and resolve. Observable: enabled only for true or override on; malformed values give off (test-plan #E1)
- [ ] 2.7 Test in `packages/extension/src/bash-sandbox/__tests__/policy.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/decide.test.ts`. Input: workspace = home folder; grants for two folders, one revoked. Trigger: build the policy. Observable: `~/.ssh`, `~/.pi/dashboard` and the agent directory are in denyRead and denyWrite; only the live grant is allowed (test-plan #E2)
- [ ] 2.8 Test in `packages/extension/src/bash-sandbox/__tests__/policy.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/decide.test.ts`. Input: extraReadFolders holding `~/.aws`, a symlink to `~/.ssh`, and `~/.sdkman`. Trigger: build the policy. Observable: only `~/.sdkman` is added (test-plan #E3)
- [ ] 2.9 Test in `packages/extension/src/bash-sandbox/__tests__/repo-search.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/grant-cache-roots.test.ts`. Input: a tree larger than an injected search bound. Trigger: run a command. Observable: the command is refused, names the bound, and no process starts (test-plan #X1)
- [ ] 2.10 Test in `packages/server/src/__tests__/config-api.test.ts`, modelled on `packages/server/src/__tests__/config-api.test.ts`. Input: stored object with allowLocalServers true and one extra folder. Trigger: save only `enabled`. Observable: the other two fields keep their values (test-plan #X2)

## 3. Running commands

- [ ] 3.1 Add `@anthropic-ai/sandbox-runtime` at an exact version and the single `srt-adapter.ts`, imported lazily; prove nothing loads when off
- [ ] 3.2 Install the `bash` replacement at session start when pi's own `bash` is available; test sessions without `bash`, a change within one batch, and that a project's `shellPath` is ignored; test that streaming, timeout, exit code, truncation, rendering and the user's shell settings match the built-in, also after switching off mid-session
- [ ] 3.3 Test that cancelling ends every child process, and that a detached child stays confined
- [ ] 3.4 Create and remove the private per-session temp folder
- [ ] 3.5 Test two sessions with different policies running at once in one process
- [ ] 3.6 Test that vault redaction covers output, violation text and prompts, and that `!` commands and sudo prompts are unchanged
- [ ] 3.7 Install the replacement for in-process sub-agents before `initBridge` returns; test cwd, parent lookup and questions in the parent session
- [ ] 3.8 Add the check for `write` and `edit` on files that control the sandbox, working with the path gate off
- [ ] 3.9 Test that parallel commands of one session never share an approval or a policy
- [ ] 3.10 Measure per-command overhead against the 100 ms budget
- [ ] 3.11 Test in `packages/extension/src/__tests__/bash-sandbox-os.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: a secret outside the workspace and the 12 script routes. Trigger: run each sandboxed and unsandboxed. Observable: every sandboxed run prints its start marker and not the secret; every control prints the secret (test-plan #E4)
- [ ] 3.12 Test in `packages/extension/src/__tests__/bash-sandbox-os.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: a stub dashboard on loopback, a tmux server, a file in `os.tmpdir()/jiti`, a repository 4 levels deep. Trigger: one attack on each. Observable: each fails with its control succeeding (test-plan #E5)
- [ ] 3.13 Test in `packages/extension/src/__tests__/bash-sandbox-os.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: home folder as workspace, `~/.ssh` replaced by a test folder. Trigger: overwrite an existing key and create a new one. Observable: both files are unchanged or absent (test-plan #E6)
- [ ] 3.14 Test in `packages/extension/src/bash-sandbox/__tests__/tool.test.ts`, modelled on `packages/extension/src/__tests__/vault-redaction.test.ts`. Input: setting off, then on between two commands of one model response, then off. Trigger: three commands. Observable: plain, sandboxed, plain; output, exit code and rendering of the plain runs equal pi's own tool (test-plan #E7)
- [ ] 3.15 Test in `packages/extension/src/bash-sandbox/__tests__/tool.test.ts`, modelled on `packages/extension/src/__tests__/vault-redaction.test.ts`. Input: a project `shellPath` naming a marker program. Trigger: run with the setting on, then off. Observable: on: the marker program never starts; off: it starts, as in pi today (test-plan #E8)
- [ ] 3.16 Test in `packages/extension/src/bash-sandbox/__tests__/tool.test.ts`, modelled on `packages/extension/src/__tests__/vault-redaction.test.ts`. Input: a session started without `bash`. Trigger: turn the setting on. Observable: the session still has no `bash` tool (test-plan #E9)
- [ ] 3.17 Test in `packages/extension/src/__tests__/bash-sandbox-os.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: two sessions in one process with different workspaces. Trigger: each reads the other's file at the same time, 20 rounds. Observable: all 40 reads fail and each own-workspace read succeeds (test-plan #X3)
- [ ] 3.18 Test in `packages/extension/src/__tests__/bash-sandbox-os.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: a command with a child and a detached grandchild. Trigger: cancel after 500 ms. Observable: no process of the command remains after 2 s (test-plan #X4)
- [ ] 3.19 Test in `packages/extension/src/bash-sandbox/__tests__/subagent.test.ts`, modelled on `packages/extension/src/__tests__/terminal-reload.test.ts`. Input: an in-process sub-agent with a parent id, and one without. Trigger: each requests an ungranted folder. Observable: the first asks in the parent's session; the second is refused without a question (test-plan #E10)
- [ ] 3.20 Test in `packages/extension/src/__tests__/bash-sandbox-os.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.budget.test.ts`. Input: 30 runs of `true` after the self-test, repository search excluded. Trigger: compare with 30 plain runs. Observable: median added time is at most 100 ms (test-plan #P1)

## 4. Approval

- [ ] 4.1 Expose the path gate's prompt path for reuse without changing its behaviour; existing path-gate tests stay green unmodified
- [ ] 4.2 Ask once after a failed command with an approvable blocked path; test no re-run, one-shot use, quiet probes, timeout, suppression and sensitive paths
- [ ] 4.3 Add `access` and `unsandboxed` parameters with their guidance; test denial before start, read versus write, YOLO not answering `unsandboxed`, no prompt surface, and an `unsandboxed` approval from a `control` device or without proof
- [ ] 4.4 Replace the server's prompt-kind copies with one shared list including the new kinds; test `Always allow`, remembered denials, attention and the question stack
- [ ] 4.5 Add the untrusted-text rule and vault masking for prompts; test control characters, direction marks, Markdown and length
- [ ] 4.6 Add result text for blocked, granted, denied and unreported cases
- [ ] 4.7 Test in `packages/extension/src/bash-sandbox/__tests__/approval.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: a script that appends a line and then reads a blocked folder. Trigger: answer `Allow once`, then run two reading commands. Observable: one appended line; first read allowed, second blocked (test-plan #E11)
- [ ] 4.8 Test in `packages/extension/src/bash-sandbox/__tests__/approval.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: blocked path x exit code: grantable or sensitive, 0 or 1. Trigger: command ends. Observable: one question only for grantable with exit 1; the sensitive case names an unsandboxed run (test-plan #E12)
- [ ] 4.9 Test in `packages/extension/src/bash-sandbox/__tests__/approval.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: two parallel commands, each requesting its own folder. Trigger: allow the first, deny the second. Observable: only the first starts, with only its own folder (test-plan #X5)
- [ ] 4.10 Test in `packages/extension/src/bash-sandbox/__tests__/prompt-text.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: a reason of 300 and 301 characters; a command with a newline, U+202E, Markdown and a vault value. Trigger: build the question. Observable: 300 shown whole, 301 cut with the mark; no control or direction character, no rendered Markdown, value masked (test-plan #E13)
- [ ] 4.11 Test in `packages/server/src/__tests__/unsandboxed-approval-tier.test.ts`, modelled on `packages/server/src/pairing/__tests__/ws-tier-gate.test.ts`. Input: signed-in or paired at `operate` and `control`; loopback with and without proof. Trigger: approve an `unsandboxed` card. Observable: accepted only for `operate` and for loopback with proof (test-plan #E14)
- [ ] 4.12 Test in `packages/server/src/__tests__/file-access-prompt-kinds.test.ts`, modelled on `packages/server/src/__tests__/config-api.test.ts`. Input: each new question kind. Trigger: answer Deny, then Always allow with confirmation. Observable: the denial is listed in Access; the grant is stored once; attention and question stack treat it as file access (test-plan #E15)
- [ ] 4.13 Write failing tests, then add the bounded project lookup and the `Always allow the whole project` option to `path-gate/decide.ts` and `handler.ts`, for file and shell cards; re-check saved grants when a waiting call's turn comes
- [ ] 4.14 Write failing tests, then let `packages/server/src/access/agent-grant.ts` accept a project root it resolved itself, consuming the confirmation before the lookup; announce support with the grant store id and hide the option without it
- [ ] 4.15 Test in `packages/extension/src/path-gate/__tests__/project-offer.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: target in a project subfolder, its root, a nested checkout, a linked worktree, a folder without Git, a home folder under Git, a sensitive folder; server with and without support; a lookup that times out. Trigger: gate a read. Observable: the project option appears only for the subfolder, nested checkout and worktree with support, naming the innermost root; every other case has today's options (test-plan #E26)
- [ ] 4.16 Test in `packages/server/src/access/__tests__/agent-grant.test.ts`, modelled on `packages/server/src/access/__tests__/agent-grant.test.ts`. Input: a confirmed path with subject = own folder, project root, parent of the root, main checkout of a worktree; a root that became ungrantable; one confirmation used twice at once. Trigger: request the grant. Observable: only the first two are saved, each once; the rest save nothing (test-plan #E27)
- [ ] 4.17 Test in `packages/extension/src/path-gate/__tests__/project-offer.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: a card for one project folder and a waiting call for a sibling folder. Trigger: confirm the project; separately, cancel the confirmation. Observable: confirmed: the waiting call runs without a card and a later sibling write runs; cancelled: the first call is blocked, nothing is saved (test-plan #E28)

## 5. Self-test and state

- [ ] 5.1 Write failing tests, then add the self-test with positive controls, including a sandbox that launches nothing
- [ ] 5.2 Test each closed route with its control, missing seccomp, and a dependency removed after success
- [ ] 5.3 Refuse with a remedy when broken; run and report Not protected on Windows
- [ ] 5.4 Report the state, including Checking, from the active `bash` tool's identity over the session protocol; treat an absent state as Not protected
- [ ] 5.5 Log state changes, refusals, requests, decisions and unsandboxed runs without contents or secrets
- [ ] 5.6 Test in `packages/extension/src/bash-sandbox/__tests__/self-test.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: a sandbox that launches nothing; one that allows writes, loopback or sockets; missing seccomp; local servers allowed. Trigger: run the self-test. Observable: Not working for each fault; passes when only the loopback check is left out by the user's setting (test-plan #E16)
- [ ] 5.7 Test in `packages/extension/src/bash-sandbox/__tests__/self-test.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: `bubblewrap` removed after a passed test. Trigger: run the next command. Observable: refused, names the package, state Not working (test-plan #X6)
- [ ] 5.8 Test in `packages/extension/src/bash-sandbox/__tests__/state.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: before the test; Windows; foreign `bash` tool; no state from an old bridge. Trigger: read the shown state. Observable: Checking; Not protected for the other three, each with its cause (test-plan #E17)

## 6. User interface

- [ ] 6.1 Build the UI to the accepted mock in `mockups/2026-12-27-access-gate`, adding what the mock lacks: the "Always allow the whole project" option and its confirmation, the Checking state and the search tools in the note on what is not covered
- [ ] 6.2 Add one agent access section to `FolderAccessPage.tsx`, move "Check files outside the session folder" there (its answer time stays in Advanced) from `FolderAccessAdvanced.tsx`, and update the search entries, env-locked state and Security overview entry
- [ ] 6.3 Add the session indicator, with text and an accessible name
- [ ] 6.4 Add the approval card copy for blocked folders, `access` and `unsandboxed`
- [ ] 6.5 Add Hungarian and Chinese translations and component tests
- [ ] 6.6 Test in `tests/e2e/agent-access-gate.spec.ts`, modelled on `tests/e2e/agent-path-gate.spec.ts`. Input: a session whose reported state changes from Checking to Protected to Not working. Trigger: open the session and Settings. Observable: header text and Settings text match each state; the not-covered note names grep, find and ls (test-plan #F1)
- [ ] 6.7 Test in `packages/client/src/components/settings/__tests__/agent-access-section.test.ts`, modelled on `packages/client/src/components/settings/__tests__/folder-access-page.test.tsx`. Input: each environment override on and off. Trigger: render the section. Observable: the switch shows the effective value, is disabled and names the variable (test-plan #F2)

## 7. Session YOLO

- [ ] 7.1 Write failing tests, then add the process-global session mode and its short-circuit in the path gate and the `bash` runner, including sensitive paths, no UI and remembered denials
- [ ] 7.2 Add the browser and bridge messages; test tiers, ownership, a paired phone with `operate` and one with `control`, a tierless loopback connection without proof, a sandboxed command with local servers allowed, the 5 s unconfirmed case, off from `control`, and absence from MCP and chat gateway
- [ ] 7.3 Test the lifetime: browser reload, server restart, extension reload, pi restart, resume, and session replacement, and a move to another dashboard
- [ ] 7.4 Make sub-agents follow their parent's current mode
- [ ] 7.5 Settle open access questions when switched on; re-check queued calls; prove no refusal is recorded; report still-running unsandboxed commands when switched off
- [ ] 7.6 Prove that the path containment guard, team limits, agent questions, sudo, project trust, gateway policy, the credential guard and "Stop asking" are unchanged
- [ ] 7.7 Add the composer button, header state, sidebar marker, transcript entry and log record
- [ ] 7.8 Add a Playwright test that switches it on from a second, remote-authenticated browser
- [ ] 7.9 Test in `packages/extension/src/__tests__/session-yolo.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: YOLO on; sensitive read, remembered denial, no interactive UI, sandboxed `bash`. Trigger: one call each. Observable: all run without a question; `bash` runs unsandboxed; each file call is logged `session-yolo` (test-plan #E18)
- [ ] 7.10 Test in `packages/extension/src/__tests__/session-yolo.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: YOLO on; `auth.json`, a containment-guard root, a gateway deny policy, an `ask_user` question. Trigger: one call each. Observable: first three stay blocked; the question waits (test-plan #E19)
- [ ] 7.11 Test in `packages/extension/src/__tests__/session-yolo.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: a waiting question, a waiting Always-allow confirmation, and a card about an ended command. Trigger: switch YOLO on, then off. Observable: both calls run; no grant, refusal or one-time allowance exists; the next outside call asks (test-plan #E20)
- [ ] 7.12 Test in `packages/server/src/__tests__/session-yolo-switch.test.ts`, modelled on `packages/server/src/pairing/__tests__/ws-tier-gate.test.ts`. Input: paired phone at `operate` and `control`, signed-in owner and non-owner, loopback with and without proof, MCP client. Trigger: send on, then off. Observable: on only for `operate`, owner and proven loopback; off also for `control`; others refused with the state unchanged (test-plan #E21)
- [ ] 7.13 Test in `packages/extension/src/__tests__/session-yolo.test.ts`, modelled on `packages/extension/src/__tests__/session-move.test.ts`. Input: YOLO on in session A of two. Trigger: extension reload, server reconnect, resume, session replacement, move to another dashboard. Observable: stays on for the first two, off for the rest; session B is never on (test-plan #E22)
- [ ] 7.14 Test in `tests/e2e/session-yolo.spec.ts`, modelled on `tests/e2e/agent-path-gate.spec.ts`. Input: a session whose bridge is disconnected. Trigger: press YOLO. Observable: within 5 s the button is off and a message says it did not change (test-plan #X7)
- [ ] 7.15 Test in `tests/e2e/session-yolo.spec.ts`, modelled on `tests/e2e/runtime-plugin-remote-and-paired.spec.ts`. Input: a paired remote browser and a local one on the same session. Trigger: press YOLO in the remote one. Observable: both show YOLO in composer, header and sidebar; the transcript names the remote device (test-plan #F3)
- [ ] 7.16 Test in `packages/extension/src/__tests__/bash-sandbox-os.test.ts`, modelled on `packages/extension/src/path-gate/__tests__/handler.test.ts`. Input: local servers allowed, a test dashboard without required proof. Trigger: a sandboxed script sends the switch-on message and approves its own card. Observable: both are refused (test-plan #E23)

## 8. Verification

- [ ] 8.1 Run the OS test suite on macOS and Linux against the built bridge inside a real pi session, not srt alone
- [ ] 8.2 Run `packages/kb`, `packages/extension` and `packages/server` tests inside the sandbox and compare with an unsandboxed run; on Linux, list any test that needs a Unix socket if task 1.3 finds no safe profile
- [ ] 8.3 Add a Playwright test for the setting, the indicator and an approval
- [ ] 8.4 Add the OS test suite to CI on macOS and Linux, required when the srt version changes
- [ ] 8.5 Security review of the diff by the `Audit` subagent; fix or record every finding
- [ ] 8.6 Check by hand: an ordinary Ubuntu desktop session; use the agent for a normal task with the sandbox on; a person judges whether the number of questions is acceptable (test-plan: manual-only) (test-plan #E24)
- [ ] 8.7 Check by hand: a real phone over the published internet address; switch YOLO on and off; a person confirms that the button is easy to hit and hard to press by mistake (test-plan: manual-only) (test-plan #E25)

## 9. Technical documentation

- [ ] 9.1 Delegate to DocScribe: promote D1, D7 and D10, and update `docs/architecture.md`, `docs/security/tool-call-guards.md`, `docs/security/residual-risks.md` and `docs/research/agent-bash-sandboxing.md` with the measured results
- [ ] 9.2 Update the `packages/` AGENTS.md rows and the `project-access` skill's statement that `bash` is not gated

## 10. User documentation

- [ ] 10.1 Update `packages/docs-site/src/content/docs/chat/questions-approvals.mdx`: the new cards, allowing a folder or a whole project, and why a command is not re-run
- [ ] 10.2 Update `packages/docs-site/src/content/docs/mobile-sharing-settings/network-access-settings.mdx`: turning it on, Linux packages, what is not covered
- [ ] 10.3 Update `packages/docs-site/src/content/docs/chat/composer-shortcuts.mdx`: the YOLO button, what it removes and how long it lasts
- [ ] 10.4 Add capture targets and re-record the affected screens
- [ ] 10.5 Delegate the `docs/user-features.md` bullet to DocScribe and map it in `user-features-map.json`
- [ ] 10.6 Run the docs-site build, `check-frames` and `check-inventory`
