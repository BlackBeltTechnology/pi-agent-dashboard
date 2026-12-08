# browser-tool Specification

## Purpose
TBD - created by archiving change add-dashboard-browser-tool. Update Purpose after archive.

## Requirements

### Requirement: The bridge extension registers the `browser` tool

The bridge extension SHALL register a pi tool named `browser` with one required string parameter `command` (an `agent-browser` command without the `agent-browser` prefix), on every pi it loads into, main sessions and subagent children alike. It SHALL register it at `session_start`, never while the extension loads (pi drops a whole extension whose load-time tool name clashes with another extension's), and only when no other extension supplies a `browser` tool. It SHALL NOT register it when the bridge is inert, or when `PI_DASHBOARD_BROWSER_TOOL=off`. The description SHALL keep the workflow and command list of the tool it replaces.

#### Scenario: Tool available in a dashboard session

- **WHEN** a pi session loads the bridge extension with the bridge active
- **THEN** `browser` SHALL be among the registered tools with parameter `command`

#### Scenario: Subagent child gets the tool

- **WHEN** a subagent child process loads the extension and the bridge's re-entry guard skips its own init
- **THEN** `browser` SHALL still be registered in that child

#### Scenario: Opt-out

- **WHEN** `PI_DASHBOARD_BROWSER_TOOL=off` is set
- **THEN** the bridge SHALL NOT register `browser`

### Requirement: Each pi session drives its own browser daemon

The tool SHALL pass `--session pi-<id>` on every `agent-browser` call except the version probe, where `<id>` is the first 10 hex characters of the SHA-256 of the pi session id, so sessions never share `default`. It SHALL name the session in the text of its first result per pi session and of every `connect` result (the model sees result text, not `details`), and in `details.session`. A `--session X` or `--session=X` argv entry is honoured unless X is empty or `default`, which are refused.

#### Scenario: Two sessions, two daemons

- **WHEN** sessions A and B each run `open https://example.com`
- **THEN** the calls SHALL carry different `--session` values and SHALL NOT use `default`

#### Scenario: Explicit session honoured

- **WHEN** the command is `--session mytask open https://example.com`
- **THEN** the tool SHALL NOT add its own `--session`

#### Scenario: Shared default refused

- **WHEN** the command contains the argv entries `--session default`, or `--session=`
- **THEN** the tool SHALL return an error naming the session-scoped alternative without running the CLI

#### Scenario: Trailing session flag refused

- **WHEN** the command ends with a `--session` argv entry that has no value
- **THEN** the tool SHALL return the same error as for an empty name without running the CLI

#### Scenario: Session named up front

- **WHEN** the first `browser` call of a pi session completes, including after a `new`, `resume` or `fork` in the same process
- **THEN** its text result SHALL contain the `pi-<id>` session name

#### Scenario: Session named again on connect

- **WHEN** a `connect` call completes
- **THEN** its text result SHALL contain the `pi-<id>` session name, even if an earlier result named it

### Requirement: Explicit sessions are caller-owned and refusals do not consume the naming

A trailing `--session` with no value SHALL be refused like an empty name. An explicit `--session X` is caller-owned: the result text SHALL name the effective session actually used, and the `used`, `attached` and named state SHALL track only the tool's own `pi-<id>` name. Only a call that reached the CLI SHALL consume the first-result naming; a refusal or pre-flight error (close-all, shared `default`, unterminated quote, win32, CLI missing or too old, missing `file://` target) SHALL NOT.

#### Scenario: Explicit session named, not owned

- **WHEN** the command is `--session mytask open https://example.com`
- **THEN** the first result text SHALL name `mytask` as the session used, and the tool SHALL NOT mark its own `pi-<id>` as used for teardown

#### Scenario: Refusal does not consume the naming

- **WHEN** the first `browser` call of a pi session is refused or fails a pre-flight check without reaching the CLI, and a later call runs
- **THEN** the first result of a call that reached the CLI SHALL contain the `pi-<id>` session name

### Requirement: Close-all is refused on parsed arguments only

The tool SHALL refuse a command whose first argv entry, after dropping every `--session X` pair and `--session=X` entry, is `close`, `quit` or `exit` (the CLI's aliases) and that has a later argv entry exactly `--all` or starting `--all=`. Matching SHALL be on whole parsed argv entries, never on substrings of a quoted payload.

#### Scenario: Close-all refused

- **WHEN** the command is `close --all`
- **THEN** the tool SHALL return an error naming `close` for the own session, without running the CLI

#### Scenario: Aliases do not evade

- **WHEN** the command is `quit --all` or `exit --all`
- **THEN** the tool SHALL return the same error without running the CLI

#### Scenario: Session-equals form does not evade

- **WHEN** the command is `--session=mytask close --all`
- **THEN** the tool SHALL return the same error without running the CLI

#### Scenario: Quoted payload not matched

- **WHEN** the command is `eval "console.log('--all')"` or `fill @e1 "--all"`
- **THEN** the tool SHALL run it normally

### Requirement: Arguments are parsed quote-aware and run without a shell

The tool SHALL split `command` with a word splitter that honours single quotes, double quotes and Unicode, and SHALL run the CLI with an argument vector, never through a shell. A backslash SHALL be an escape only inside double quotes and only before `"` or `\`; everywhere else it is literal. An unterminated quote SHALL be an error naming the position. Arguments SHALL NOT be re-split on whitespace.

#### Scenario: Quoted JavaScript

- **WHEN** the command is `eval "document.title"`
- **THEN** the CLI SHALL receive the argument `document.title` and its result, not the source text, SHALL be returned

#### Scenario: Quoted text locator

- **WHEN** the command is `find text "Two words" click`
- **THEN** the CLI SHALL receive `Two words` as one argument

#### Scenario: Unicode and shell metacharacters

- **WHEN** the command is `click "text=Bejelentkezés"` or contains `; rm -rf x`
- **THEN** the characters SHALL reach the CLI verbatim as argument text and nothing SHALL be executed by a shell

#### Scenario: Backslashes stay literal

- **WHEN** the command is `screenshot C:\tmp\a.png` or `eval "/\d+/.test(x)"`
- **THEN** the CLI SHALL receive `C:\tmp\a.png` and `/\d+/.test(x)` with every backslash intact

#### Scenario: Unterminated quote

- **WHEN** the command is `eval "x`
- **THEN** the tool SHALL return an error without running the CLI

### Requirement: Teardown closes only this session's browser

On `session_shutdown` the tool SHALL run `agent-browser --session <own> close` only when the session used the tool, and only for reason `quit`, `new`, `resume` or `fork`. It SHALL NOT close on `reload`, and SHALL NOT close a session that did a relay `connect`, whatever the reason (`fork` included). It SHALL NOT close a caller-chosen `--session X` daemon at any shutdown. The used and attached flags SHALL be held process-wide so they survive `reload`. It SHALL NOT touch any other session's daemon.

#### Scenario: Other sessions keep their browser

- **WHEN** session A shuts down while session B has an open page
- **THEN** B's browser SHALL stay open

#### Scenario: Reload keeps the page

- **WHEN** `session_shutdown` fires with reason `reload`
- **THEN** the tool SHALL NOT run `close`, and the reloaded session SHALL reach the same daemon by name

#### Scenario: Reload then quit closes

- **WHEN** a session used the tool, was reloaded, and then shuts down with reason `quit`
- **THEN** the tool SHALL run `close` for its own session

#### Scenario: Reload then quit while relay-attached

- **WHEN** a session did a relay `connect`, was reloaded, and then shuts down with reason `quit`
- **THEN** the tool SHALL NOT run `close`

#### Scenario: Fork while relay-attached

- **WHEN** a session did a relay `connect` and shuts down with reason `fork`
- **THEN** the tool SHALL NOT run `close` for it

#### Scenario: Unused tool

- **WHEN** a session never called `browser` and shuts down
- **THEN** no `agent-browser` process SHALL be started

#### Scenario: Caller-chosen session not closed

- **WHEN** a session only ran `--session mytask open https://example.com` and shuts down with reason `quit`
- **THEN** the tool SHALL NOT run `close` for `mytask` or for its own `pi-<id>`

### Requirement: CLI presence and minimum version are checked, never auto-installed

Before the first call per process the tool SHALL run `agent-browser --version` without `--session`, and cache only a success. A missing CLI, or a version below 0.41.2, SHALL return an error giving `npm install -g agent-browser` and `agent-browser install`. The tool SHALL NOT install anything. `PI_BROWSER_ALLOW_OLD_CLI=1` SHALL downgrade the version error to a one-time warning. On `win32` the tool SHALL return a "not supported yet" error.

#### Scenario: CLI missing

- **WHEN** `agent-browser` is not on `PATH`
- **THEN** the result SHALL be an error with the install command and no install SHALL be attempted

#### Scenario: CLI too old

- **WHEN** `agent-browser --version` prints `0.27.1`
- **THEN** the result SHALL be an error naming the found and required versions

#### Scenario: Old CLI allowed

- **WHEN** `PI_BROWSER_ALLOW_OLD_CLI=1` and the version is `0.27.1`
- **THEN** the command SHALL run and the result SHALL carry one warning line

#### Scenario: CLI installed after a failure

- **WHEN** a call failed because the CLI was missing and the user then installs 0.41.2
- **THEN** the next call SHALL re-probe and run without a restart

#### Scenario: Windows

- **WHEN** `process.platform` is `win32`
- **THEN** the tool SHALL return a "not supported yet" error without running the CLI

### Requirement: The CLI version string is parsed numerically

The version SHALL be the first `\d+\.\d+\.\d+` in the `--version` output, compared numerically, any pre-release suffix ignored. Output with no such match SHALL return the error "cannot determine agent-browser version" with the install commands, which `PI_BROWSER_ALLOW_OLD_CLI=1` downgrades like an old version.

#### Scenario: Version string forms

- **WHEN** the probe prints `v0.41.2`, `agent-browser 0.41.2` or `0.41.2-beta.1`
- **THEN** the version SHALL read 0.41.2 and the command SHALL run

#### Scenario: Version unparseable

- **WHEN** the probe prints text without a `\d+.\d+.\d+` triple
- **THEN** the result SHALL be the "cannot determine agent-browser version" error with the install commands, and no install SHALL be attempted

### Requirement: A failed daemon start is repaired once, then reported

On a daemon-start error (`Daemon failed to start`, `Daemon process exited during startup`, `Daemon version mismatch`) the tool SHALL remove its own session's `sock`, `pid`, `version`, `stream` and `engine` files when the pid is missing, unparseable or not alive, run `close --session <own>`, and retry once. It SHALL NOT touch other sessions' files. A second failure SHALL say the visual check was not done.

#### Scenario: Stale own socket

- **WHEN** the own session's `.sock` remains and its pid is dead, and the first call fails with `Daemon failed to start`
- **THEN** the tool SHALL delete those files, retry once and return the retry's result

#### Scenario: Version mismatch with a live daemon

- **WHEN** the first call fails with `Daemon version mismatch` and the own pid is alive
- **THEN** the tool SHALL keep the files, run `close --session <own>`, retry once and return the retry's result

#### Scenario: Corrupt pid file

- **WHEN** the own `.pid` file holds non-numeric text during repair
- **THEN** the tool SHALL treat the files as stale and SHALL NOT throw

#### Scenario: Other sessions untouched

- **WHEN** another session's daemon files exist during the repair
- **THEN** the tool SHALL NOT delete or signal them

#### Scenario: Still failing

- **WHEN** the retry fails with a start error
- **THEN** the result SHALL be an error stating that the visual check was not done and naming `agent-browser doctor`

### Requirement: Repair validates the pid file and is serialized

A pid file SHALL be parseable only if its trimmed content matches `^\d+$` and is a safe integer greater than 0; `0`, `-1`, `1e3` and `99999999999` are unparseable. Concurrent repairs of one session SHALL be serialized in-process: the second caller awaits the first repair, then does its single retry without repairing again.

#### Scenario: Out-of-range pid file

- **WHEN** the own `.pid` file holds `0`, `-1`, `1e3` or `99999999999` during repair
- **THEN** the tool SHALL treat the files as stale, SHALL NOT signal any pid and SHALL NOT throw

#### Scenario: Concurrent start errors

- **WHEN** two parallel calls on one session both fail with `Daemon failed to start`
- **THEN** exactly one repair (file removal and `close`) SHALL run, and each call SHALL retry once

### Requirement: A start error on connect is reported, not repaired

A start error on `connect` SHALL NOT trigger repair or retry. The error SHALL carry the hint "run any other command first (it repairs the daemon), then call `browser_connect` for a fresh URL".

#### Scenario: Connect start error

- **WHEN** `connect ws://h/ws/browser-cdp/g?ticket=t` fails with `Daemon failed to start`
- **THEN** the tool SHALL NOT run repair or retry, and the error SHALL carry the "run any other command first" hint

### Requirement: Calls are bounded and abortable

Each CLI call SHALL time out after 60 seconds and SHALL honour the tool call's abort signal. A timeout or abort SHALL return an error result, never hang the turn.

#### Scenario: Call times out

- **WHEN** the CLI does not exit within 60 seconds
- **THEN** the tool SHALL return an error result stating the timeout

#### Scenario: Call aborted

- **WHEN** the agent's turn is aborted during a CLI call
- **THEN** the tool SHALL stop waiting and return an aborted error result

### Requirement: Output keeps the inline-image and truncation contract

For `screenshot`, when the CLI prints `saved to <path>`, the tool SHALL return that text plus the file as an inline image with its MIME type. Other output SHALL be truncated with pi's head limits, the full text saved to a temp file whose path the result names. The tool SHALL provide `renderCall` and `renderResult` equivalent to the tool it replaces, and SHALL NOT override the CLI's screenshot directory.

#### Scenario: Screenshot inline

- **WHEN** the command is `screenshot` and the CLI prints `saved to /x/y.png`
- **THEN** the result SHALL contain an `image/png` content part with that file's bytes

#### Scenario: Large snapshot

- **WHEN** `snapshot -i` output exceeds the head limits
- **THEN** the result SHALL be truncated and SHALL name the temp file holding the full output

### Requirement: The truncation temp file is private and redacted

The temp file holding full truncated output SHALL be created in a fresh `mkdtemp` directory under `os.tmpdir()` with mode 0700 (file mode 0600), SHALL have every `ticket=` value redacted before it is written, and SHALL NOT be cleaned up by the tool.

#### Scenario: Temp file protected

- **WHEN** truncated output contains `ticket=abc`
- **THEN** the temp file SHALL hold `ticket=***`, sit in a 0700 directory and have mode 0600

### Requirement: Relay failures carry an actionable hint

When the CLI fails on `connect ws://…/ws/browser-cdp/…` with a 403, the tool SHALL append that relay tickets are single-use and last 60 seconds and that `browser_connect` must be called again. When output contains `Denied by dashboard relay policy: <method>`, it SHALL append that the method is blocked by design and is not to be retried with another browser. It SHALL redact `ticket=` values in returned text, logs, details and `renderCall`.

#### Scenario: Reused ticket

- **WHEN** `connect` is rejected with 403
- **THEN** the error SHALL tell the agent to mint a fresh ticket via `browser_connect`

#### Scenario: Denied cookie read

- **WHEN** the output contains `Denied by dashboard relay policy: Network.getCookies`
- **THEN** the error SHALL carry the hint and any `ticket=` text SHALL read `ticket=***`

#### Scenario: Ticket in the rendered call

- **WHEN** the command is `connect ws://h/ws/browser-cdp/g?ticket=abc`
- **THEN** the rendered call line SHALL show `ticket=***`

### Requirement: A missing file target fails before navigation

On parsed argv only: when the verb (first entry after any `--session` entries) is `open`, `goto` or `navigate`, or `tab` followed by `new`, the first later entry starting `file://` is the target. The tool SHALL percent-decode its path (accepting `file://localhost/`) and fail without running the CLI when it does not exist on the pi host, recommending `serve_mockup`. Other verbs, such as `eval`, are never checked. It SHALL skip the check for a relay-attached session.

#### Scenario: Missing mock file

- **WHEN** the command is `open file:///tmp/x/index.html` and the file does not exist
- **THEN** the tool SHALL return an error recommending `serve_mockup` without running the CLI

#### Scenario: Encoded path that exists

- **WHEN** the command is `open file:///tmp/a%20b/index.html` and `/tmp/a b/index.html` exists
- **THEN** the tool SHALL run the CLI

#### Scenario: Tab new target

- **WHEN** the command is `tab new file:///tmp/x/index.html` and the file does not exist
- **THEN** the tool SHALL return the same error without running the CLI

#### Scenario: Payload mentioning file URL not checked

- **WHEN** the command is `eval "fetch('file:///x')"`
- **THEN** the tool SHALL run it normally

#### Scenario: Relay-attached session

- **WHEN** the session is relay-attached and the command is `open file:///tmp/x/index.html`
- **THEN** the tool SHALL NOT run the local existence check

### Requirement: A malformed file URL counts as a missing target

A `file://` target whose path has malformed percent-encoding (such as `%zz`) SHALL be treated as non-existent: the same `serve_mockup` error, no CLI run, never a throw.

#### Scenario: Malformed percent-encoding

- **WHEN** the command is `open file:///tmp/%zz/index.html`
- **THEN** the tool SHALL return the `serve_mockup` error without running the CLI and SHALL NOT throw

### Requirement: A second `browser` provider is detected

At `session_start`, never while the extension loads, the tool SHALL look for an existing `browser` entry in `pi.getAllTools()`. When another extension, such as `npm:pi-agent-browser`, already supplies it, the tool SHALL NOT register a second one, SHALL warn once per session through `ctx.ui.notify`, naming the package to remove from `~/.pi/agent/settings.json` `packages`, and the bridge SHALL keep loading normally. A failing check SHALL be swallowed and SHALL NOT prevent registration. It SHALL NOT edit that file.

#### Scenario: Clash with pi-agent-browser

- **WHEN** `npm:pi-agent-browser` is in `packages` and its `browser` tool is the active one
- **THEN** the bridge SHALL load without error, the bridge's `browser` tool SHALL NOT be registered, one warning naming `npm:pi-agent-browser` SHALL be shown and the file SHALL stay unchanged

#### Scenario: No clash

- **WHEN** no other extension supplies a `browser` tool
- **THEN** the bridge's tool SHALL be registered and no warning SHALL be shown

#### Scenario: Check fails

- **WHEN** `pi.getAllTools()` throws
- **THEN** no error SHALL propagate, the session SHALL start normally and the tool SHALL be registered
