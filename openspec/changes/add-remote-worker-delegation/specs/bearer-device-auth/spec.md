# Spec Delta

## ADDED Requirements

### Requirement: Worker devices are kept in a separate registry
The server SHALL keep worker devices, active and revoked, in registry files of their own that hold only token hashes and that a server without this change does not read. A worker bearer SHALL be unknown to every check that accepts paired-device bearers. Ordinary paired devices SHALL behave exactly as before.

#### Scenario: Worker bearer cannot drive the dashboard
- **WHEN** a worker bearer calls `POST /api/session/spawn`, `GET /api/sessions`, `POST /api/ws-ticket`, `POST /api/device-session`, bearer rotation or `/mcp`
- **THEN** each SHALL refuse it, whether or not login is configured and also when the caller is on a trusted network or on the dashboard host

#### Scenario: Worker bearer cannot merge or publish
- **WHEN** a worker bearer calls merge, push, PR, stop or delete under `/api/worker-tasks/`, for its own task or another's
- **THEN** the server SHALL refuse it and change no ref or branch

#### Scenario: Downgrade after a revocation
- **WHEN** a worker was revoked and a server without this change starts with the same state folder
- **THEN** neither its active nor its revoked device list SHALL contain the worker

### Requirement: Worker routes accept only worker bearers
Every route under `/api/worker/` SHALL accept only an active worker bearer, also when a login policy is enforced, and SHALL refuse every other credential and network position before any other access check runs. The signed identity challenge at `POST /api/worker/challenge` SHALL be the only path that needs no bearer. These routes SHALL contain only calls that a worker makes for its own tasks. A refusal SHALL name `device_revoked`, `device_expired` or `unknown_device`.

#### Scenario: Ordinary device refused
- **WHEN** a paired `operate` device, a signed-in browser or a loopback caller calls a route under `/api/worker/`
- **THEN** the server SHALL refuse it

#### Scenario: Worker bearer on a mixed path
- **WHEN** a worker bearer is sent to `/live/x/../../api/worker/ticket`
- **THEN** the server SHALL NOT admit the request to the `/live/` route

#### Scenario: Bearer never reaches an identity provider
- **WHEN** signed-in users are required through a resolver plugin and a worker calls a worker route
- **THEN** no resolver plugin SHALL receive the worker bearer

#### Scenario: Encoded path
- **WHEN** a request reaches a worker route through an encoded or dotted path without a worker bearer
- **THEN** the server SHALL refuse it

#### Scenario: Login policy enforced
- **WHEN** the server requires signed-in users and an active worker calls `POST /api/worker/ticket`
- **THEN** the call SHALL succeed
- **AND** the same bearer SHALL still be refused on every other route

### Requirement: Workers mint their own tickets
`POST /api/worker/ticket` SHALL mint a single-use ticket of scope `worker` for the calling worker device. `POST /api/ws-ticket` SHALL refuse the scope `worker` for every caller.

#### Scenario: Worker mints a worker ticket
- **WHEN** an active worker calls `POST /api/worker/ticket`
- **THEN** a ticket carrying that device id SHALL be minted

#### Scenario: Scope refused on the general route
- **WHEN** an `operate` device or a local caller asks `POST /api/ws-ticket` for scope `worker`
- **THEN** the server SHALL refuse and mint nothing

### Requirement: An operator issues and revokes worker tokens
`POST /api/worker-devices` with a label SHALL create a worker device and return its token exactly once; `GET` SHALL list devices without tokens and `DELETE /api/worker-devices/:id` SHALL revoke one. Only the credentials that may issue a paired-device token directly SHALL be accepted. `pi-dashboard token create --kind worker` SHALL use this route and print the token once with a `pi-dashboard-worker pair` command line.

#### Scenario: Operator mints a worker token
- **WHEN** `pi-dashboard token create --label m2 --kind worker` runs on the dashboard host
- **THEN** a worker device `m2` SHALL be created and stdout SHALL contain the token exactly once

#### Scenario: Token renewed for an existing worker
- **WHEN** an operator renews the token of an expired worker that has unreturned commits
- **THEN** the worker SHALL connect again with the same device id and its returns SHALL be accepted

#### Scenario: Renewal ends the old token
- **WHEN** a token is renewed while a socket opened with the old token is connected
- **THEN** that socket SHALL close and the old token and its unused tickets SHALL be refused

#### Scenario: Paired device cannot mint
- **WHEN** a request authenticated only by a paired-device or worker bearer posts to `/api/worker-devices`
- **THEN** the server SHALL refuse it and create nothing

### Requirement: Worker bearers expire when unused
A worker device SHALL carry an idle deadline 30 days after issuance. Each accepted request with its bearer, and each heartbeat on its live control channel, SHALL move the deadline to 30 days after that use, persisted at most once per day. After the deadline the server SHALL answer 401 `device_expired`. A missing or malformed deadline SHALL count as expired.

#### Scenario: Active worker stays paired
- **WHEN** a worker keeps one control channel open and sends only heartbeats for 45 days
- **THEN** its bearer SHALL still be accepted

#### Scenario: Idle worker expires
- **WHEN** a worker bearer is presented 31 days after its last use
- **THEN** the server SHALL answer 401 `device_expired` and mint no ticket

#### Scenario: Malformed deadline fails closed
- **WHEN** a worker device is loaded without a valid idle deadline
- **THEN** its bearer SHALL be refused with 401 `device_expired`

### Requirement: Revoking a worker ends its connections and tasks
Revoking a worker device SHALL at once close its control socket and every task bridge socket, delete its pending bundles, and mark its live tasks `lost`. Refs already returned SHALL stay reviewable.

#### Scenario: Revoke while tasks run
- **WHEN** an operator revokes a worker that has an open control socket and one running task
- **THEN** both sockets SHALL close, no further `worker_spawn` SHALL be sent, and the task SHALL be `lost`

#### Scenario: Revoked during a return
- **WHEN** a worker is revoked while its return is uploading
- **THEN** the transfer SHALL be aborted and `refs/worker/<taskId>` SHALL NOT move

#### Scenario: Ticket minted before revocation
- **WHEN** a worker is revoked after minting a ticket and then opens a worker channel with it
- **THEN** the upgrade SHALL be refused
