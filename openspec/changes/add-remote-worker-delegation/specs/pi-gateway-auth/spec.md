# Spec Delta

## ADDED Requirements

### Requirement: A worker-relayed bridge registers only its worker's tasks
A bridge admitted with a ticket minted by a `worker` device SHALL register only when its first register carries the spawn token of a live delegated task assigned to that worker. Any other register on that socket SHALL be refused and the socket closed. The registered session SHALL be attributed to the worker device and the task.

#### Scenario: Task bridge registers
- **WHEN** a container bridge relayed by worker `w1` registers with the spawn token of a `w1` task
- **THEN** the session SHALL register and SHALL be linked to that task and worker

#### Scenario: Foreign or missing spawn token refused
- **WHEN** a bridge relayed by `w1` registers without a spawn token, or with the token of a task assigned to `w2`
- **THEN** the gateway SHALL refuse the registration and close the socket

#### Scenario: Ended task cannot re-register
- **WHEN** a bridge relayed by `w1` registers with the spawn token of a task that is `stopped`, `failed` or `lost`
- **THEN** the gateway SHALL refuse the registration
