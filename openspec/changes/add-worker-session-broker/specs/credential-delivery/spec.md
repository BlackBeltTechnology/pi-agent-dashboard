## ADDED Requirements

### Requirement: Worker-relayed sessions receive values only with task binding and worker opt-in
A session whose bridge is relayed by a worker SHALL receive vault values only when all of the following hold:
- the hub proves TLS on the worker → server connection under the existing remote-TLS rule;
- the session is bound to a live task of that worker;
- the worker device has `vaultDelivery` enabled by an operator.

Otherwise delivery SHALL be refused, naming the missing proof (`worker-relay-plain`, `worker-task-unbound`, `worker-not-opted-in`).

#### Scenario: Opted-in worker over TLS
- **WHEN** a granted session runs on a worker with `vaultDelivery` enabled whose connection the hub proves TLS
- **THEN** the granted values SHALL be delivered as environment bindings to that session

#### Scenario: Worker not opted in
- **WHEN** the same session runs on a worker without `vaultDelivery`
- **THEN** delivery SHALL be refused with `worker-not-opted-in` and no value SHALL leave the hub

#### Scenario: Plain-http dashboard
- **WHEN** the worker reaches the dashboard over plain http
- **THEN** delivery SHALL be refused with `worker-relay-plain`
