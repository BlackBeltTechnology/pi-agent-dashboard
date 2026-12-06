# Spec Delta

## MODIFIED Requirements

### Requirement: Command routing in send_prompt handler
The bridge extension's command handler SHALL parse `send_prompt` text for `!`, `!!`, and `/` prefixes and route them to the appropriate pi APIs instead of always calling `sendUserMessage()`.

Routing order:
1. `!!<cmd>` → silent bash via `pi.exec()`, forward `bash_output` event
2. `!<cmd>` → bash via `pi.exec()`, forward `bash_output` event + send to LLM
3. `/compact [args]` → `ctx.compact()` with optional custom instructions
3b. `/btw` or `/btw:<sub>` → side-thread controller (`command-routing` step 8b); never `session.prompt` or `sendUserMessage`
4. `/` prefixed → `session.prompt(text)` for extension commands, skills, templates
5. Default → `pi.sendUserMessage(text, { deliverAs })`, `deliverAs` defaulting to `"followUp"`

In a team-confined session (the process carries `PI_EXT_TEAM_TOOLS`), the routing SHALL follow the team carve-out of `command-routing` "Command routing order": steps 1, 2 and 4 SHALL NOT run, step 3b SHALL refuse with `command_feedback`, `/skill:` is handled only for effective skills, and other `/` text is sent unexpanded or dropped.

#### Scenario: Bang command routed to exec
- **WHEN** `send_prompt` arrives with text `!npm test`
- **THEN** the handler SHALL call `pi.exec()` with the command, NOT `sendUserMessage()`

#### Scenario: Compact routed to ctx.compact
- **WHEN** `send_prompt` arrives with text `/compact`
- **THEN** the handler SHALL call `ctx.compact()`, NOT `sendUserMessage()`

#### Scenario: Regular text unchanged
- **WHEN** `send_prompt` arrives with text `explain this function`
- **THEN** the handler SHALL call `sendUserMessage("explain this function", { deliverAs: "followUp" })` as before

The command handler SHALL also handle `kill_process` messages by calling `killProcessByPgid(pgid)` from the process-scanner module.

#### Scenario: Kill process command received
- **WHEN** the command handler receives a `kill_process` message with a valid PGID
- **THEN** it SHALL call `killProcessByPgid(pgid)` and log the result

#### Scenario: Kill process for wrong session ignored
- **WHEN** the command handler receives a `kill_process` message with a sessionId that does not match the current session
- **THEN** it SHALL ignore the message

#### Scenario: Bang command refused in a team session
- **WHEN** a team-confined session receives `send_prompt` with text `!id`
- **THEN** the handler SHALL NOT call `pi.exec()` or `sendUserMessage()`, and SHALL emit `prompt_received { fresh: false }`

#### Scenario: /btw routed to the side-thread controller
- **WHEN** `send_prompt` arrives with text `/btw why hold steers?`
- **THEN** the handler SHALL hand it to the side-thread controller and SHALL NOT call `session.prompt()` or `sendUserMessage()`

### Requirement: Inbound command bounds

The bridge SHALL bound concurrent bash per session (`!`/`!!` and `exec` slash templates) and the combined rate, per bridge process (one allowance shared across reconnects and `/reload`), of every turn-starting inbound command: `send_prompt`, `retry_session`, `git_commit_draft`, flow `run`, `plugin_emit_event`, follow-up promotion, and side-thread operations that call a model or start a turn (`btw_command` ask, summary draft, hand-off confirm). Limits come from `PI_DASHBOARD_BRIDGE_MAX_BASH` and `PI_DASHBOARD_BRIDGE_PROMPT_RATE` (`"<burst>/<refillPerSec>"`), defaulting above normal use. Refusals SHALL emit a `command_feedback` error naming the limit.

#### Scenario: Bash command beyond the concurrency limit is refused

- **GIVEN** a session whose `!` commands in flight equal the configured concurrency limit
- **WHEN** another `!` or `!!` command arrives
- **THEN** the bridge SHALL NOT start it
- **AND** the session SHALL show a `command_feedback` error stating that the concurrency limit was reached

#### Scenario: Exec slash template counts toward the bash bound

- **GIVEN** a session whose bash commands in flight equal the concurrency limit
- **WHEN** an `exec` slash template that runs a bash command is invoked
- **THEN** the bridge SHALL NOT start it
- **AND** the session SHALL show a `command_feedback` error stating that the concurrency limit was reached

#### Scenario: Slot frees when a command finishes

- **GIVEN** a session at its bash concurrency limit with one further command refused
- **WHEN** one running command finishes
- **THEN** a new `!` command SHALL be accepted

#### Scenario: Prompt flood is refused visibly

- **GIVEN** a server sending `send_prompt` messages at a sustained rate far above any interactive rate and above the configured limit
- **WHEN** the bridge process's prompt allowance is exhausted
- **THEN** each further `send_prompt` SHALL be refused with a `command_feedback` error reported to the sender, not discarded without notice
- **AND** prompts within the allowance SHALL still be handled
- **AND** the allowance SHALL replenish over time so that later prompts are accepted again

#### Scenario: Retry and commit draft share the prompt allowance

- **GIVEN** a bridge process whose prompt allowance is exhausted
- **WHEN** a `retry_session` or `git_commit_draft` message arrives on it
- **THEN** the bridge SHALL refuse it with a `command_feedback` error and SHALL NOT start a turn

#### Scenario: Flow run, plugin event and follow-up promotion share the prompt allowance

- **GIVEN** a bridge process whose prompt allowance is exhausted
- **WHEN** a flow `run`, a `plugin_emit_event` or a follow-up promotion message arrives on it
- **THEN** the bridge SHALL refuse it with a `command_feedback` error, SHALL NOT start a turn, and SHALL NOT emit the plugin event
- **AND** a flood of any mix of these commands SHALL consume the same single allowance as `send_prompt`

#### Scenario: Limits are configurable

- **WHEN** an operator sets `PI_DASHBOARD_BRIDGE_MAX_BASH` or `PI_DASHBOARD_BRIDGE_PROMPT_RATE` to a different value
- **THEN** the bridge SHALL enforce the configured limit

#### Scenario: Invalid limit value falls back to the default
- **WHEN** `PI_DASHBOARD_BRIDGE_MAX_BASH` is `abc` or `0` (it must be a positive integer), or `PI_DASHBOARD_BRIDGE_PROMPT_RATE` is `30` or `x/y`
- **THEN** the bridge SHALL enforce the default for that limit and log the fallback once

#### Scenario: Rate format is burst/refill
- **WHEN** `PI_DASHBOARD_BRIDGE_PROMPT_RATE` is `30/10`
- **THEN** the bridge SHALL allow a burst of 30 turn-starting commands and replenish 10 per second

#### Scenario: Reconnect does not refill the allowance
- **GIVEN** a bridge process whose prompt allowance is exhausted
- **WHEN** the connection to the server drops and is re-established
- **THEN** the allowance SHALL remain exhausted until it replenishes with time

#### Scenario: Normal use is not throttled

- **WHEN** a user types prompts interactively, an automation run sends one prompt, or a flow or `/reload` fan-out sends one prompt to each of many sessions
- **THEN** every prompt SHALL be accepted with no refusal, and the default limits SHALL be at least 3× the peak of that workload
- **AND** a user running a few `!` commands in parallel in one session SHALL see none refused

#### Scenario: Side-thread operations share the prompt allowance
- **GIVEN** a bridge process whose prompt allowance is exhausted
- **WHEN** a side-thread question, summary draft or hand-off confirmation arrives on it
- **THEN** the bridge SHALL refuse it with a `command_feedback` error and SHALL NOT call a model or start a turn

