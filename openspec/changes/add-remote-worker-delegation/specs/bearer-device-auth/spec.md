# Spec Delta

## ADDED Requirements

### Requirement: Paired devices carry a device kind
A paired-device row SHALL carry an optional `kind` whose only non-default value is `worker`; an absent kind SHALL mean an ordinary device and SHALL behave exactly as before. The kind SHALL be set at issuance, SHALL NOT change afterwards, and SHALL be shown in the Paired Devices list.

#### Scenario: Legacy rows load unchanged
- **WHEN** the server loads a device registry written before this change
- **THEN** every row SHALL be an ordinary device with its tier and access unchanged

#### Scenario: Worker pairing creates a worker row
- **WHEN** a worker daemon's pairing request is approved
- **THEN** the created row SHALL have `kind: "worker"` and tier `operate`

### Requirement: Worker ticket scope is restricted to worker devices
`POST /api/ws-ticket {scope:"worker"}` SHALL mint a ticket only for a bearer whose row has `kind: "worker"` and tier `operate`, enforced by the mint itself. Any other caller, including a genuinely-local caller without a worker bearer, SHALL be refused with 403.

#### Scenario: Worker mints a worker ticket
- **WHEN** a `worker` device bearer requests a `worker`-scope ticket
- **THEN** a ticket carrying that device id SHALL be minted

#### Scenario: Ordinary operate device refused
- **WHEN** an ordinary `operate` device bearer requests a `worker`-scope ticket
- **THEN** the server SHALL answer 403

#### Scenario: Local caller refused
- **WHEN** a genuinely-local caller without a bearer requests a `worker`-scope ticket
- **THEN** the server SHALL answer 403

### Requirement: A worker device is confined to worker routes
A `worker` device bearer SHALL be accepted only on `POST /api/ws-ticket` for scopes `worker` and `bridge`, on `/api/worker/*` and on the identity challenge. Every other route and ticket scope SHALL answer 403 `worker_route_not_allowed`. `/api/worker/*` SHALL contain only routes that a worker calls for its own tasks; operator actions on tasks SHALL NOT be served there.

#### Scenario: Worker bearer cannot drive the dashboard
- **WHEN** a `worker` bearer calls `POST /api/session/spawn` or requests a `browser`-scope ticket
- **THEN** the server SHALL answer 403 `worker_route_not_allowed`

#### Scenario: Worker bearer cannot merge or publish
- **WHEN** a `worker` bearer calls merge, push, PR, stop or delete under `/api/worker-tasks/`, for its own task or another's
- **THEN** the server SHALL answer 403 `worker_route_not_allowed` and change no ref or branch

### Requirement: Headless issuance can mint a worker token
`pi-dashboard token create` SHALL accept `--kind worker`, which mints a `manual` row of kind `worker` and tier `operate` and prints the token once with a `pi-dashboard-worker pair` command line instead of client snippets.

#### Scenario: Operator mints a worker token
- **WHEN** `pi-dashboard token create --label m2 --kind worker` runs on the dashboard host
- **THEN** a row with `kind: "worker"` and tier `operate` SHALL be created and stdout SHALL contain the token exactly once
