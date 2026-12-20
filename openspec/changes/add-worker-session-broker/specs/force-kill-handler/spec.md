## MODIFIED Requirements

### Requirement: Force kill process escalation
When the server receives a `force_kill` message for a session whose pid target is `host`, or `unknown` on a Windows server (*A recorded pid is used only in its resolved pid target*), it SHALL terminate the session's process using the platform-provided `killProcess(pid, { timeoutMs: 2000 })` helper, so that the entire process subtree is terminated on every supported OS. For a WSL target it SHALL terminate the process inside its distribution with `verifyAndKillWsl`, with no start-time condition because this is an operator path, and SHALL NOT invoke `taskkill`. When that call returns `error`, `force_kill_result` SHALL be `success: false` with a "not terminated" message, the WebSocket SHALL stay open and the session SHALL NOT be marked ended; `absent` SHALL be `success: true`, already gone. For a session bound to a live worker task, the force-kill SHALL be delegated to that worker's container kill ladder (`worker-session-broker` *Worker sessions are force-killed on their worker*), and the result SHALL follow the worker's confirmed outcome. For any other non-local target, the force-kill SHALL be refused: no signal, no WebSocket close, the session not marked ended, and `success: false` with a message stating that the process is not on this host. On Windows this delegates to `taskkill /F /T /PID <pid>` (immediate tree kill). On POSIX this sends `SIGTERM`, waits up to 2 seconds, and sends `SIGKILL` if the process is still alive. The server SHALL NOT call `process.kill(pid, …)` directly.

The PID used for kill resolution SHALL come from the session's stored `pid` field (`DashboardSession.pid`), populated from `session_register.pid`. The PID stored on the session SHALL have been correlated to the session via the three-tier link in `headlessPidRegistry` (`linkByToken` → `linkByPid` → `linkSession`), so that for sessions registered with a `spawnToken`, the kill target is unambiguously the pi process matching that token rather than the first unsessioned entry in the cwd. This eliminates the prior race where a sibling spawn in the same cwd could be killed by mistake.

`headlessPidRegistry.killBySessionId(sessionId)` SHALL look up the entry by `sessionId` set during link, and SHALL kill the `pid` recorded on that entry, except a restored entry's pid that fails identity verification (`headless-spawn` *A restored entry is verified before every signal*). When called for a session whose registry entry was linked via `linkByToken` or `linkByPid`, the kill SHALL target the strongly-correlated PID. When linked only via cwd-FIFO (legacy), behavior SHALL match pre-change semantics.

#### Scenario: Windows tree kill via taskkill
- **WHEN** the server handles a `force_kill` on `process.platform === "win32"` for a session with a known PID and a `host` pid target (or `unknown` on Windows)
- **THEN** it SHALL invoke `killProcess(pid, { timeoutMs: 2000 })` from `@blackbelt-technology/pi-dashboard-shared/platform/process.js`
- **AND** the platform helper SHALL execute `taskkill /F /T /PID <pid>` so that descendant processes are also terminated

#### Scenario: POSIX SIGTERM sent first
- **WHEN** the server handles a `force_kill` on `process.platform === "linux"` or `"darwin"` for a session with a known PID and a `host` pid target (or `unknown` on Windows)
- **THEN** `killProcess` SHALL send `SIGTERM` to the PID first

#### Scenario: POSIX SIGKILL after timeout
- **WHEN** `killProcess` has sent `SIGTERM` AND the process is still alive after 2 seconds
- **THEN** `killProcess` SHALL send `SIGKILL` to the PID
- **AND** return `{ ok: true, forced: true }`

#### Scenario: Process already dead after SIGTERM
- **WHEN** `killProcess` has sent `SIGTERM` AND the process exits within 2 seconds
- **THEN** `killProcess` SHALL NOT send `SIGKILL`
- **AND** return `{ ok: true, forced: false }`

#### Scenario: No PID available
- **WHEN** a `force_kill` is received for a session with no stored PID
- **THEN** the server SHALL force-close the bridge WebSocket connection
- **AND** return `force_kill_result` with `success: true` and a message indicating WS-only kill

#### Scenario: No direct process.kill in the handler
- **WHEN** the repo-level enforcement test scans `packages/server/src/browser-handlers/session-action-handler.ts`
- **THEN** no `process.kill(` call SHALL be present
- **AND** all termination SHALL go through `killProcess` or `killPidWithGroup`

#### Scenario: Forked session kill does not target parent (token-linked sibling)
- **GIVEN** a parent session P linked to PID 1000 in the same cwd as fork session F linked to PID 1234, both linked via `linkByToken` using their respective spawn tokens
- **WHEN** the user issues `force_kill` for session F
- **THEN** the killed PID SHALL be 1234 (F's PID, by token-correlated linkage)
- **AND** PID 1000 SHALL NOT be signalled
- **AND** session P SHALL remain active

#### Scenario: Forked session kill does not target parent (pid-linked sibling)
- **GIVEN** a parent session P linked to PID 1000 in the same cwd as fork session F linked to PID 1234, both linked via `linkByPid` (legacy bridge sending pid but not token)
- **WHEN** the user issues `force_kill` for session F
- **THEN** the killed PID SHALL be 1234
- **AND** PID 1000 SHALL NOT be signalled

#### Scenario: Force-kill of a remote-origin session is refused
- **WHEN** an operator force-kills a live session registered from a remote device (`originDeviceId` set) that is not bound to a worker task
- **THEN** no local process SHALL be signalled, the bridge WebSocket SHALL stay open, the session SHALL NOT be marked ended
- **AND** `force_kill_result` SHALL carry `success: false` with a message that the process is not on this host

#### Scenario: Force-kill of a WSL session on a Windows server kills inside the distribution
- **WHEN** an operator force-kills a session whose pid target is WSL `D` on a Windows server
- **THEN** the process SHALL be terminated inside `D` and `taskkill` SHALL NOT be invoked for its pid

#### Scenario: Force-kill of a WSL session on a Windows server never uses taskkill
- **WHEN** an operator force-kills a session whose pid target is WSL `D` on a Windows server
- **THEN** `taskkill` SHALL NOT be invoked for its pid
- **AND** the kill SHALL run only inside `D`, as in "Force-kill of a WSL session on a Windows server kills inside the distribution"

#### Scenario: Force-kill of a WSL session whose helper errors is not a termination
- **WHEN** `verifyAndKillWsl` returns `error` for an operator force-kill
- **THEN** `force_kill_result` SHALL carry `success: false` and a message containing "not terminated"
- **AND** the bridge WebSocket SHALL stay open and the session SHALL NOT be marked ended

#### Scenario: Force-kill of an already-gone WSL process succeeds
- **WHEN** `verifyAndKillWsl` returns `absent` for an operator force-kill
- **THEN** `force_kill_result` SHALL carry `success: true` with a message that the process was already gone

#### Scenario: Force-kill of a worker-backed session uses the worker ladder
- **WHEN** an operator force-kills a live session bound to a running task of a connected worker with the broker enabled
- **THEN** no host process SHALL be signalled and the server SHALL delegate `proc.kill` to that worker
- **AND** `force_kill_result` SHALL carry `success: true` only after the worker confirms the container is gone, and the session SHALL then be marked ended

#### Scenario: Force-kill of a worker-backed session while its worker is offline
- **WHEN** an operator force-kills a session bound to a task whose worker is disconnected
- **THEN** `force_kill_result` SHALL carry `success: false` with code `worker_offline`, and the session SHALL NOT be marked ended
