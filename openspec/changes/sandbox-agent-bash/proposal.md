# One access gate for the agent: file tools, shell commands and session YOLO

## Why

The agent path gate asks before pi's `read`, `write` and `edit` leave the workspace, but it does
not cover `bash`. An agent that writes a script and runs it can read or change any file the user
can. Inspecting the command text cannot close this: the file access happens in child processes.

A spike (2026-12-27, `@anthropic-ai/sandbox-runtime` 0.0.84, "srt") showed that an OS sandbox around
the command does close it. Evidence:

| Check | macOS 26.7.3 | Linux (Debian 12, privileged container) |
|---|---|---|
| 12 script routes to a file outside the workspace (created script, `node -e`, Python, symlink, hardlink, npm script, encoded `eval`, background process, ...) | all blocked; all succeeded unsandboxed | same |
| OS-service escapes (`launchd`, `open`, `osascript`, Docker, `tmux`, SSH agent, preferences) / `/proc`, `unshare`, `tmux` | blocked | blocked |
| `packages/kb` and `packages/extension` tests | same result as unsandboxed, once configured | same, with Unix sockets allowed |
| Blocked path reported by the sandbox | yes, exact path | no; reads fail as "No such file" |
| `pnpm install` | fails (protected `.idea`, `.gitmodules` in packages) | works |

The spike also found three gaps this change must handle: macOS loopback access exposes the
dashboard's session data; Linux Unix sockets are all-or-nothing and reopen the `tmux` route; and srt
finds Git hooks to protect relative to its own process directory, so other repos' hooks stay writable.

The user also asked for one gate instead of two, and for a one-button YOLO mode per session, like T3
Code's Full access, that works from a remote device. Today's YOLO ("Stop asking") is dashboard-wide,
time-boxed, folder-scoped and does not cover `bash`.

## What Changes

- **One access gate, two enforcers.** The operator sees one gate: one settings section, one list of
  allowed folders, one kind of approval card and one YOLO button. The path gate keeps checking `read`,
  `write` and `edit` before they run; the sandbox confines `bash`. The sandbox does not replace the path
  gate: file tools run inside pi, and an OS sandbox can block but cannot pause and ask. The dashboard's
  Host, login, network and file-viewer checks are not part of this gate; they protect against other parties.
- **Session YOLO.** One press in the composer switches one session to no access questions and no
  sandbox; one press returns it. It lasts until switched off, the session ends or pi restarts. Any
  signed-in device with the `operate` access level may use it, remote devices included. It is separate
  from "Stop asking", which keeps its timer, folders and protected paths.
- **Opt-in bash sandbox.** New setting `agentBashSandbox.enabled` (default off). When on, every
  agent `bash` command and all its child processes run inside an OS sandbox on macOS and Linux.
- **One access policy.** The sandbox takes its folders from the path gate: workspace and checkout
  roots, built-in roots and the operator's saved folder grants. The home directory is otherwise
  unreadable, and nothing outside the allowed folders is writable.
- **Ask, then let the agent decide to re-run.** When a command fails because a folder was blocked,
  the operator is asked with the path gate's own card. Approval never re-runs the command by itself,
  because a half-finished script may repeat side effects.
- **Allow a whole project.** Today "Always allow" on the agent's card saves only the file's own folder, so every
  neighbouring folder asks again. When the file is in another Git project, the card also offers "Always
  allow the whole project", with the same second confirmation. It applies to file and shell cards.
- **Access requested up front.** The `bash` tool gains two optional parameters: `access` (folders the
  command needs) and `unsandboxed` (a reason to run this one command outside the sandbox). `access` asks unless the folder is
  already allowed or "Stop asking" covers it; `unsandboxed` always asks. `access` is what makes Linux usable, where blocked reads are not reported.
- **Closed by default.** Loopback, Unix sockets outside the command's private temp folder, Apple
  Events and writes to Git hooks and pi extension folders are blocked. Internet access stays open.
- **Never silently unprotected.** A self-test must prove that the sandbox both runs commands and
  blocks a test file. If it fails, `bash` is refused unless the operator approves an unsandboxed run.
- **Visible state.** Settings and each session show Protected, Not protected or Not working. Windows
  shows Not protected.

**Not covered** (stated in the UI and docs): the user's own `!` commands, pi's `grep`, `find` and `ls`, custom tools, MCP servers,
extension code, sessions with a disabled dashboard bridge, Windows, and files outside the home directory that the OS lets everyone read. Files
changed inside the workspace, such as `package.json`, still run unprotected if the user later runs
them. This is protection against scripts and mistakes, not a boundary for hostile code; use a
container or VM for that.

Mockup: mockups/2026-12-27-access-gate (in this change)

**Out of scope:** the Supervised mode of `add-supervised-tool-approval`, Windows sandboxing, per-host internet rules, sandboxing pi itself, pausing a command
while the operator decides, and copy-on-write or undo.

## Capabilities

### New Capabilities

- `agent-bash-sandbox`: OS-level confinement of agent `bash` commands: policy source, defaults,
  operator approval, self-test, unsupported platforms and visible state.

- `agent-session-yolo`: a per-session, one-press mode that removes the agent access gate, who may switch
  it, from where, and how long it lasts.

### Modified Capabilities

- `agent-path-confinement`: session YOLO is a further way an out-of-root call may run without asking; the
  card may offer one parent folder, the root of the file's Git project, which was forbidden until now.
- `path-anchor-grants`: a confirmed agent card may save the project folder the server itself determines.
- `access-settings-tab`: the path check leaves Advanced for the new section "What the agent can use", which
  also holds the shell switch.
- `access-grant-yolo`: its rules are stated to govern "Stop asking" only, because its time limit and its
  ban on "until I stop it" would otherwise forbid session YOLO.

`credential-file-guard` and `path-containment-guard` are unchanged and still block under YOLO.

## Impact

- **Extension:** new `packages/extension/src/bash-sandbox/`; wiring in `bridge.ts`; root and grant
  readers in `path-gate/` are reused.
- **Shared:** config type, parser and `PI_DASHBOARD_AGENT_BASH_SANDBOX` override in `config.ts`; a
  sandbox state field on the session protocol.
- **Server:** `config-api.ts` merge for the new object; env-override and state pass-through, next to `agentPathGateEnvOverride`; the new prompt kinds
  in the confirmation registry, attention flag and question store.
- **Project grants:** `path-gate/` handler and options; `access/agent-grant.ts` determines the project itself; the
  server announces support, so an older server or bridge keeps today's options.
- **Protocol:** a browser message to switch session YOLO, a bridge message, and the mode in session state.
- **Client:** composer YOLO button, Folder access page, Security overview, settings search index, session indicator,
  approval card copy. Translations: `i18n-hu.ts`, `i18n-zh-CN.ts`.
- **Dependency:** `@anthropic-ai/sandbox-runtime`, exact version (Apache-2.0, about 12 MB unpacked,
  pre-1.0). Linux also needs `bubblewrap`, `socat` and `ripgrep` installed by the user.
- **Existing features:** sudo prompts cannot reach a sandboxed command, so `sudo` needs an approved
  unsandboxed run. Vault redaction must keep working on sandboxed output.
- **Compatibility and rollback:** default off, no data migration; older configs parse unchanged.
  Turning the setting off, or `PI_DASHBOARD_AGENT_BASH_SANDBOX=off`, restores pi's `bash` from the next
  command. Grants stay valid because their format does not change.
- Docs: packages/docs-site/src/content/docs/chat/questions-approvals.mdx
- Docs: packages/docs-site/src/content/docs/chat/composer-shortcuts.mdx
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/network-access-settings.mdx
- Docs: screens
- Docs: catalog

## Discipline Skills

- `security-hardening`: this is a boundary for untrusted scripts.
- `doubt-driven-review`: policy defaults and the approval flow, before implementation.
- `systematic-debugging`: the Linux socket and install conflict (task 1.3).
- `performance-optimization`: per-command overhead budget.
- `observability-instrumentation`: sandbox state, refusals and unsandboxed runs must be logged.
- `review-code`: before commit.
