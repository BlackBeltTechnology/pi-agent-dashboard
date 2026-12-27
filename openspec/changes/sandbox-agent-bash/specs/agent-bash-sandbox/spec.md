# agent-bash-sandbox

## ADDED Requirements

### Requirement: Agent bash commands run confined when the sandbox is on

When `agentBashSandbox.enabled` is true on a supported platform (macOS, Linux), the system SHALL, unless session YOLO is on for that session, run every agent `bash` tool command inside an OS-enforced sandbox that also binds every process the command starts, including background processes. This SHALL hold for sub-agents that use pi's `bash` tool, in the same pi process or in their own. The setting SHALL default to off, SHALL be read from the user's dashboard configuration only, and SHALL be overridable per process by `PI_DASHBOARD_AGENT_BASH_SANDBOX=on|off`. A project file SHALL NOT enable, disable or weaken it, nor choose the program that starts the sandbox. While the setting is on and session YOLO is off, `write` and `edit` on files that control the sandbox (the dashboard's configuration and grant store, and pi's user settings and extensions) SHALL ask the operator, even inside the workspace and with the path gate off. A change SHALL apply from the next command, including later commands of the same model response. A session that does not offer `bash` SHALL NOT gain it. When it is off, `bash` SHALL behave as pi's built-in tool does, including the user's shell path and command prefix settings. Commands the user types with `!` SHALL NOT be sandboxed.

#### Scenario: A script the agent wrote cannot read outside the workspace

- **GIVEN** the sandbox is on, the workspace is `/h/repo` and `/h/other` is not granted
- **WHEN** the agent runs a script in the workspace that reads `/h/other/secret.txt`
- **THEN** the read SHALL fail and the file's content SHALL NOT appear in the output

#### Scenario: A background child stays confined

- **WHEN** a command starts a detached process and exits
- **THEN** that process SHALL still be unable to read `/h/other/secret.txt`

#### Scenario: A sub-agent is confined too

- **WHEN** a sub-agent of the session runs the same script with `bash`
- **THEN** the read SHALL fail

#### Scenario: A project cannot switch it off

- **GIVEN** a project file that sets `agentBashSandbox.enabled` to false
- **WHEN** the agent runs a command in that project
- **THEN** the command SHALL still run in the sandbox

#### Scenario: Off means unchanged

- **GIVEN** the setting is off
- **WHEN** the agent runs a command
- **THEN** no sandbox process SHALL start, and the tool's parameters, output and rendering SHALL match pi's built-in `bash`

### Requirement: The sandbox uses the path gate's folders

The allowed folders of a command SHALL be derived, when the command starts, from the roots and saved folder grants the agent path gate uses. The workspace, its checkout root, a private temporary folder of the session and granted folders SHALL be readable and writable, as they are for the file tools; loaded skills, pi's documentation and context files SHALL be readable only. The system's shared temporary folders SHALL NOT be writable, because other programs, pi included, run code cached there. The rest of the home directory, and the folders where other volumes are mounted, SHALL NOT be readable. No other path SHALL be writable. Paths the path-grant store treats as sensitive, the dashboard's own data directory and pi's agent directory SHALL stay unreadable and unwritable even inside an allowed folder, except for loaded skills, documentation and context files. That covers credentials, `models.json`, `mcp.json` and every session transcript, wherever the agent directory is configured to be. Turning the path gate off SHALL NOT widen the sandbox. Tool folders needed for ordinary development (language runtimes, package caches, Git configuration and the files it includes) SHALL be readable through a documented built-in list that the user can extend; that list SHALL NOT admit a sensitive path. Package managers SHALL use a sandbox-only writable cache; the user's own caches SHALL NOT be writable.

#### Scenario: A saved grant admits a command

- **GIVEN** `/h/other` is a saved folder grant
- **WHEN** the agent runs `cat /h/other/a.txt`
- **THEN** the command SHALL succeed

#### Scenario: A revoked grant stops admitting

- **GIVEN** the operator revokes `/h/other`
- **WHEN** the agent runs the command again
- **THEN** the read SHALL fail

#### Scenario: Secrets stay hidden in a wide workspace

- **GIVEN** the session's working directory is the home directory
- **WHEN** a command reads `~/.ssh/id_rsa` or a file in `~/.pi/dashboard`, or writes `~/.ssh/authorized_keys`
- **THEN** each SHALL fail

#### Scenario: Git works with an included configuration file

- **GIVEN** `~/.gitconfig` includes `~/.gitconfig-work`
- **WHEN** the agent runs `git status` and `git commit`
- **THEN** both SHALL succeed

### Requirement: Routes around the sandbox are closed by default

A sandboxed command SHALL NOT be able to reach loopback services of the host, or the dashboard by any public address the dashboard knows it is published at; connect to Unix sockets outside a private socket folder of its pi process; ask another application or system service to run something for it; or write files that other programs later execute without the user choosing to run them: Git hooks and repository configuration, editor task folders, and the project's `.pi` folder. Git protection SHALL cover every repository, including submodules, worktrees and configured hook folders, that exists inside an allowed writable folder when the command starts, wherever the pi process was started. When protection cannot be established for one, the command SHALL be refused. A repository that a command creates is workspace content, like a script it writes: if the command also leaves hooks in it, the result SHALL say so. The sandbox's own code and pi's temporary helper files SHALL NOT be writable from inside it. Internet access SHALL stay available to programs that honour proxy settings; private network addresses SHALL be blocked, judged behind a parent proxy by the address the name resolves to on this computer. Dashboard credentials SHALL be removed from the command's environment. A setting MAY allow host loopback; its description SHALL say that commands can then read dashboard sessions.

#### Scenario: The dashboard is not reachable

- **WHEN** a sandboxed command requests `http://127.0.0.1:<dashboard port>/api/sessions`
- **THEN** it SHALL NOT receive a response from the dashboard

#### Scenario: A nested repository's hook is protected

- **GIVEN** an existing repository four levels below the workspace, and a pi process started elsewhere
- **WHEN** a sandboxed command writes that repository's `.git/hooks/pre-commit`
- **THEN** the write SHALL fail

#### Scenario: An existing tmux server cannot be used

- **GIVEN** a `tmux` server running outside the sandbox
- **WHEN** a sandboxed command sends keys to it
- **THEN** the connection SHALL fail

#### Scenario: Internet still works

- **WHEN** a sandboxed command fetches a public HTTPS URL
- **THEN** it SHALL succeed

### Requirement: Blocked folders are offered for approval without re-running

When a sandboxed command exits with an error and the sandbox reported a blocked path that the operator could approve, the system SHALL ask the operator in the session's own conversation, naming the command, the path and the access. The prompt SHALL follow the path gate's rules for `Allow once`, `Always allow <directory>` and `Always allow the whole project <directory>` with their second confirmation, `Deny`, timeout and recent denials. A sensitive path SHALL NOT be offered; the result SHALL say that only an unsandboxed run can use it. One command SHALL raise at most one such prompt; further blocked folders SHALL be listed in the result. The system SHALL NOT re-run the command. The result SHALL tell the agent what was blocked, what the operator decided, and that re-running may repeat side effects. `Allow once` SHALL admit the folder, with only the access that was blocked, for the session's next `bash` command only. "Stop asking" SHALL NOT answer this prompt, because its answer would outlive the request. Blocked accesses of a command that succeeded SHALL NOT raise a prompt.

#### Scenario: Approval does not repeat side effects

- **GIVEN** a script that appends a line to a workspace file and then reads `/h/other/a.txt`
- **WHEN** the read is blocked and the operator chooses `Allow once`
- **THEN** the script SHALL have run once, and the result SHALL say that access was granted for the next command

#### Scenario: Allow once covers one command

- **GIVEN** the operator allowed `/h/other` once
- **WHEN** the agent runs two more commands that read it
- **THEN** the first SHALL succeed and the second SHALL be blocked

#### Scenario: Harmless probes stay quiet

- **WHEN** a command probes a blocked file and still exits with success
- **THEN** no prompt SHALL be raised

#### Scenario: Unreported blocks explain themselves

- **GIVEN** a platform whose sandbox does not report blocked reads
- **WHEN** a sandboxed command fails
- **THEN** the result SHALL say that folders outside the workspace appear missing and that `access` can request them

### Requirement: The agent can request access before running

The `bash` tool SHALL accept an optional `access` list of folders, each for reading or writing, and an optional `unsandboxed` reason, while the sandbox is on. `access` for folders not already allowed SHALL ask the operator under the same rules before the command starts, and the command SHALL NOT start when any is denied. "Stop asking" SHALL answer it as it answers the file tools, for that command only. A decision SHALL be bound to the command it was asked for, also when commands run in parallel. Command text, paths and reasons SHALL be shown as plain text without control or direction characters, cut with a visible mark after 2,000 characters for a command and 300 for a reason, visibly apart from the dashboard's own words. `unsandboxed` SHALL ask the operator, showing the full command and the reason and saying that the command will have the user's full access; it SHALL offer only `Allow once` and `Deny`. Neither a "Stop asking" session nor a saved grant SHALL answer an `unsandboxed` request; under session YOLO the question does not arise. With no surface to ask on, both SHALL be denied. Approving `unsandboxed` SHALL require what switching session YOLO on requires (`agent-session-yolo`), because it removes the same protection for one command.

#### Scenario: Access requested up front

- **WHEN** the agent runs a command with `access` for reading `/h/other` and the operator allows it
- **THEN** the command SHALL start once, able to read `/h/other` and not to write it

#### Scenario: Unsandboxed runs are single decisions

- **GIVEN** a "Stop asking" session is active and session YOLO is off
- **WHEN** the agent requests an unsandboxed run
- **THEN** the operator SHALL be asked, and an approval SHALL cover only that command

### Requirement: A sandbox that does not work never looks protected

Before the first sandboxed command, and again whenever the sandbox configuration changes, the system SHALL run a self-test proving that a sandboxed command starts and produces output, that it can use the workspace, and that it cannot read or write a test file outside the allowed folders, reach a test loopback server, or connect to a test Unix socket. The test SHALL use a policy built the same way as the session's, and SHALL leave out only the loopback check when the user allowed local servers. A command that fails to start SHALL NOT count as proof of blocking. On a supported platform, when the self-test fails or a required system program is missing, `bash` commands SHALL be refused with the reason and the remedy, unless the operator approves an unsandboxed run. On an unsupported platform, commands SHALL run as before and the state SHALL be Not protected.

#### Scenario: A sandbox that cannot start anything is not trusted

- **GIVEN** a configuration under which every sandboxed command fails to launch
- **WHEN** the self-test runs
- **THEN** it SHALL fail, and the state SHALL be Not working

#### Scenario: Missing Linux package

- **GIVEN** `bubblewrap` is not installed, or was removed after an earlier successful self-test
- **WHEN** the agent runs a command
- **THEN** it SHALL be refused, naming the missing package

#### Scenario: Windows

- **GIVEN** the setting is on and the platform is Windows
- **WHEN** the agent runs a command
- **THEN** it SHALL run, and the session SHALL show Not protected

### Requirement: Protection state is visible and accurate

While the setting is on, each session SHALL show whether its `bash` commands are Protected, Checking (until the current self-test has passed), Not protected, Not working or, under session YOLO, YOLO, in text and not by colour alone. The settings SHALL show the same state for this computer beside the switch, and SHALL name what is not covered: `!` commands, pi's search tools (`grep`, `find`, `ls`), custom tools, MCP servers, extensions, and sessions whose dashboard bridge is disabled. If another extension replaces the `bash` tool, the state SHALL be Not protected. Every refusal, approval request, decision and unsandboxed run SHALL be logged without file contents or secret values.

#### Scenario: Another extension owns bash

- **GIVEN** another extension's `bash` tool is the active one
- **WHEN** the session is shown
- **THEN** its state SHALL be Not protected, naming that cause

#### Scenario: An older session process

- **GIVEN** a session whose bridge does not report a sandbox state
- **WHEN** the setting is on
- **THEN** the session SHALL show Not protected and suggest reloading it

### Requirement: Existing bash features keep working

A sandboxed command SHALL keep pi's streaming output, timeout, cancellation, exit code, truncation and output rendering. Cancelling SHALL end every process of the command. Vault redaction SHALL apply to its output, to violation messages and to prompts. Commands of different sessions in one pi process SHALL each use their own policy. The sandbox SHALL add no more than 100 ms at the median to a trivial command after the self-test, not counting the search for repositories, whose limit is set by task 1.6.

#### Scenario: Two sessions, two policies

- **GIVEN** two sessions in one pi process with different workspaces, running commands at the same time
- **WHEN** each command reads the other's workspace
- **THEN** both reads SHALL fail

#### Scenario: A secret in a prompt is masked

- **GIVEN** a vault value that appears in a command
- **WHEN** that command causes an approval prompt
- **THEN** the prompt SHALL show the masked text
