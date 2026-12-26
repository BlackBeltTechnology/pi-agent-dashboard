# Spec Delta

## ADDED Requirements

### Requirement: No-start attach

`ensure` SHALL accept `noStart: true` in its REST body, and the CLI verbs `ensure` and `exec` SHALL accept `--no-start`. With it, `ensure` SHALL probe or re-adopt an instance that is already running, SHALL NOT start one, and SHALL return the current state, with a lease only when `healthy`. Its authority and route tier SHALL be those of `ensure`.

#### Scenario: Running instance the manager does not know is adopted
- **GIVEN** an `attached` service whose process runs, but whose stored state is `stopped` because the dashboard restarted or the user started it by hand
- **WHEN** `pi-dashboard service ensure --no-start obs --json` runs
- **THEN** it SHALL print `state: "healthy"` with a lease, and no start command SHALL be issued

#### Scenario: Backoff does not hide a running instance
- **GIVEN** a service in `failed` with its retry time in the future
- **WHEN** the user starts the program by hand and a no-start `ensure` runs
- **THEN** it SHALL return `healthy`

#### Scenario: Start in progress is answered at once
- **GIVEN** a start of the service is in progress
- **WHEN** a no-start `ensure` or a status read arrives
- **THEN** it SHALL answer `starting` without waiting for the start to finish

### Requirement: No-start result when nothing runs

When a no-start `ensure` finds no running instance, it SHALL return a recorded `failed` or `unavailable` state with its reason, otherwise `stopped`. `ensure` without `noStart` SHALL never return `stopped`.

#### Scenario: Never started
- **WHEN** a no-start `ensure` runs for a service that is not running and has no recorded failure
- **THEN** it SHALL return `stopped`, no lease and no `invalid-definition` reason

#### Scenario: Failure reason is kept
- **GIVEN** a service whose last start failed
- **WHEN** a no-start `ensure` finds no running instance
- **THEN** it SHALL return `failed` with its reason

### Requirement: No-start exec never runs without its service

`exec --no-start` SHALL NOT spawn its child unless the first no-start `ensure` returns `healthy`. Otherwise it SHALL exit non-zero, naming the state on stderr, or in the stdout payload with `--json`.

#### Scenario: Stopped service is not started
- **WHEN** `pi-dashboard service exec --no-start obs -- <cmd>` runs while `obs` is `stopped`
- **THEN** `<cmd>` SHALL NOT run, no start command SHALL be issued, and `exec` SHALL exit non-zero naming the state

### Requirement: No-start exec ends with its service

When the lease of an `exec --no-start` becomes unknown, `exec` SHALL call the no-start `ensure`. On `stopped`, `failed`, `unavailable` or `not-added` it SHALL end the child through the signal-and-grace path and exit non-zero whatever the child's status, naming the state on stderr. On `blocked`, `starting`, an error response or an unreachable server it SHALL keep the child and retry at the next heartbeat. Without the flag, behaviour SHALL be unchanged.

#### Scenario: Service gone after a long sleep
- **GIVEN** `exec --no-start obs -- <child>` is running
- **WHEN** `obs` quits, the lease expires during a host sleep, and the next heartbeat gets `lease-unknown`
- **THEN** the child SHALL be ended, `exec` SHALL exit non-zero naming `stopped`, and no start command SHALL be issued

#### Scenario: Blocked service keeps the child
- **WHEN** the lease is unknown and the no-start `ensure` returns `blocked` or an HTTP 500
- **THEN** the child SHALL keep running and the next heartbeat SHALL try again

#### Scenario: Server restart is survived
- **GIVEN** `exec --no-start obs -- <child>` is running and `obs` keeps running
- **WHEN** the dashboard server restarts
- **THEN** the next answered heartbeat SHALL lead to a new lease and the child SHALL keep running

#### Scenario: Unreachable server does not end the child
- **WHEN** a heartbeat or the no-start `ensure` that follows it cannot reach the server
- **THEN** the child SHALL keep running and the next heartbeat SHALL try again

#### Scenario: Default exec still re-ensures
- **WHEN** `exec` runs without `--no-start` and its lease becomes unknown after the service has quit
- **THEN** it SHALL call `ensure`, which MAY start the service, as before

## MODIFIED Requirements

### Requirement: Leases, idle-stop and pin
`ensure` SHALL create a lease, with a TTL of 300 s by default, only when it
returns `healthy`. `heartbeat` SHALL
extend it, `release` SHALL end it, and an expired lease SHALL be removed.
`heartbeat` or `release` on an unknown lease SHALL return `lease-unknown`. On
`lease-unknown`, the CLI `heartbeat` and `exec` SHALL call `ensure` again and
continue with the new lease; in no-start mode (see "No-start attach") that call
SHALL NOT start the service. A service with zero live leases SHALL be idle. An
idle service SHALL be stopped after `idleStopMinutes` (default 15) only if it
is not pinned, is not `blocked`, its current instance has
`startedBy: "dashboard"`, and the service has a stop path. An `attached` entry
without `lifecycle.stop` SHALL require `idleStopMinutes: null`. Pinning, unpinning, or changing a definition SHALL
reset the idle clock. `idleStopMinutes: null` SHALL disable idle-stop and SHALL
be the default for `attached` services.

#### Scenario: Crashed holder does not keep a service alive
- **WHEN** the only lease holder is killed without releasing
- **THEN** the lease SHALL expire at its TTL after the last heartbeat
- **AND** the service SHALL be stopped `idleStopMinutes` after that

#### Scenario: Externally started instance is never idle-stopped
- **WHEN** an attached service is already running when the dashboard first ensures it
- **THEN** its instance SHALL be recorded as `startedBy: "external"`
- **AND** no stop command SHALL be issued when its leases reach zero

#### Scenario: Unpin does not stop immediately
- **WHEN** a pinned service with zero leases has been idle longer than `idleStopMinutes` and is then unpinned
- **THEN** it SHALL NOT be stopped until `idleStopMinutes` have elapsed after the unpin

#### Scenario: exec survives a server restart
- **WHEN** the server restarts while `pi-dashboard service exec docling -- <cmd>` is running
- **THEN** the exec's next heartbeat SHALL receive `lease-unknown`, re-ensure, and hold a new lease
- **AND** the service SHALL NOT be idle-stopped while the child runs

### Requirement: CLI and REST consumer contract
The CLI SHALL provide
`pi-dashboard service ensure|heartbeat|release|exec|list|status|start|stop|retry|pin|unpin|add|remove|prefetch|secret`.
Every verb with `--json` SHALL exit 0 with its outcome in the payload, and
without `--json` SHALL exit non-zero on failure. `remove --all` SHALL apply
`remove` to every defined service.
- `ensure --json` SHALL always exit 0 and print
  `{ id, state, reason?, retryAt?, endpoints?, leaseId?, driver?, exposure?, updateAvailable?, hint? }`.
- When the server is unreachable, the CLI SHALL emit `state: "no-server"`.
- An offered but not-added id SHALL yield `not-added` with a hint naming the add
  command.
- Without `--json`, `ensure` SHALL exit non-zero unless the state is `healthy`.
- `exec <id> -- <argv…>` SHALL hold a lease for the child's lifetime,
  heartbeating every 30 s, and SHALL forward the child's exit code, except
  when `exec --no-start` itself ended the child because the service is gone.
- While the child runs, `exec` SHALL forward `SIGTERM`, `SIGINT` and `SIGHUP`
  to it, wait for it to exit, release the lease, and exit with the child's
  status (128+n when the child died to signal n). If the child is still alive
  after a kill-grace (default 5 s) from the first forwarded signal, `exec` SHALL
  send it `SIGKILL`. A repeated signal SHALL be forwarded but SHALL NOT shorten
  the grace (a terminal delivers the same signal to `exec` directly and through
  the CLI wrapper). Its handlers SHALL stay installed until the lease release has
  completed and SHALL then be removed. `exec` signals its direct child only;
  descendants reparented by a child that exits are not reaped. `SIGKILL` of
  `exec` itself cannot be forwarded; the lease then expires at its TTL.
- REST read routes under `/api/services` SHALL be protected by the existing
  network guard. `GET /api/services/:id/logs` returns process output and SHALL
  instead require the same authority as mutating routes. Every mutating route SHALL additionally require an
  authenticated caller with `operate` authority (a bearer of tier `observe` or
  `control` SHALL be refused) or a locally trusted caller, honouring the strict
  local-proof mode. Every route SHALL carry a route-tier entry and SHALL be
  bound in or denylisted from the MCP tool manifest.
- User-origin OCI entries SHALL NOT declare privileged mode, host networking or
  non-loopback ports.

#### Scenario: Dashboard down
- **WHEN** `pi-dashboard service ensure docling --json` runs and no server is reachable
- **THEN** it SHALL print a payload with `state: "no-server"` and exit 0

#### Scenario: Observe-tier bearer cannot create an attached service
- **WHEN** a caller authenticated with an `observe`-tier bearer POSTs a user-origin `attached` definition
- **THEN** the request SHALL be rejected and `services.json` SHALL be unchanged

#### Scenario: Trusted-network caller cannot create an attached service
- **WHEN** an unauthenticated caller from a configured trusted network POSTs a user-origin `attached` definition
- **THEN** the request SHALL be rejected and `services.json` SHALL be unchanged

#### Scenario: Logs need operate although they are a read
- **WHEN** an unauthenticated caller from a configured trusted network requests `/api/services/docling/logs`
- **THEN** the request SHALL be refused and no output SHALL be returned
#### Scenario: exec forwards SIGTERM and releases the lease
- **GIVEN** `service exec docling -- <child>` is running a child that is terminated by `SIGTERM`
- **WHEN** `exec` receives `SIGTERM`
- **THEN** the child SHALL receive `SIGTERM`, the lease SHALL be released after it exits, and `exec` SHALL exit with 143
- **AND** a child that handles `SIGTERM` and exits with code N SHALL make `exec` exit with N

#### Scenario: A child that ignores the signal is killed after the grace
- **GIVEN** a child that ignores `SIGTERM`
- **WHEN** `exec` receives `SIGTERM` and the kill-grace elapses
- **THEN** `exec` SHALL send the child `SIGKILL`, release the lease, and exit

#### Scenario: A repeated signal does not escalate
- **GIVEN** a child that ignores `SIGTERM` and a forwarded `SIGINT` is already in flight
- **WHEN** `exec` receives `SIGINT` again immediately (a terminal Ctrl-C reaching `exec` directly and through the wrapper)
- **THEN** the child SHALL NOT receive `SIGKILL` before the kill-grace elapses

#### Scenario: Handlers do not outlive the child
- **WHEN** the child has exited, `exec` has released the lease, and the release call has resolved
- **THEN** no `SIGTERM`, `SIGINT` or `SIGHUP` listener added by `exec` SHALL remain registered

#### Scenario: A signal during the lease release does not skip it
- **GIVEN** the child has exited and the lease release call is in flight
- **WHEN** `exec` receives `SIGTERM`
- **THEN** `exec` SHALL still complete the lease release before exiting
