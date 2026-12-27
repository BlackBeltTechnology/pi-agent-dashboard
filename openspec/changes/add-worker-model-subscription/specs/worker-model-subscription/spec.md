# worker-model-subscription

## Purpose

Lets a task on a remote worker use the model subscription of the dashboard host. The login stays on the host, and the agent never sees a token.

## ADDED Requirements

### Requirement: An operator grants the subscription per worker
A worker SHALL use the host's Anthropic subscription only when its list of grants has `model:anthropic`. A worker without a list SHALL NOT have it. Only a caller with tier `operate` SHALL be able to change the list, and adding `model:anthropic` SHALL need a confirmation. A task that a user or a session on the host started without tier `operate` SHALL NOT get the grant; for a child of a task see *A child task needs the grant of its parent and its worker*. The grant SHALL NOT need any other grant.

#### Scenario: New worker
- **WHEN** a newly paired worker runs a task
- **THEN** no model token SHALL be sent to it

#### Scenario: Missing confirmation
- **WHEN** an operator adds `model:anthropic` without the confirmation
- **THEN** the answer SHALL be 400 `confirmation_required` and the grants SHALL not change

#### Scenario: Worker tries to grant itself
- **WHEN** a request with a worker bearer calls the grants route, or `worker_hello` names the grant
- **THEN** the worker's grants SHALL not change

#### Scenario: User without operate tier
- **WHEN** a signed-in user with tier `control` delegates to a worker that has `model:anthropic`
- **THEN** the task SHALL not get the grant and its model path SHALL be refused

#### Scenario: Other grants stay
- **WHEN** an operator switches the subscription on or off in Settings
- **THEN** every other grant of that worker SHALL be unchanged

### Requirement: The server sends only a short-lived token
The server SHALL send the short-lived access token of the host's login only to a worker that has the grant and has, or is about to get, a live task with it, and only over a connection whose TLS the server itself ended. It SHALL never send a refresh token or an API key. For a new task the token SHALL be sent before the task.

#### Scenario: Token before the task
- **WHEN** a granted task is delegated over a direct TLS connection
- **THEN** the worker SHALL get the token before `worker_spawn`, and no frame SHALL contain a refresh token

#### Scenario: Host uses an API key
- **WHEN** the host has an Anthropic API key in its store or environment and no login
- **THEN** no token SHALL be sent and the state SHALL be `no_login`

#### Scenario: Connection through a tunnel
- **WHEN** the worker connects through a tunnel or proxy
- **THEN** no token SHALL be sent and Settings SHALL say that a direct TLS connection is needed

#### Scenario: No live task
- **WHEN** a granted worker is connected and has no live task
- **THEN** no token SHALL be sent

#### Scenario: Worker reconnects
- **WHEN** the daemon restarts while a granted task is live
- **THEN** the server SHALL send the token again after `worker_hello`

#### Scenario: Worker without support
- **WHEN** a worker does not report `modelSubscription`
- **THEN** no token SHALL be sent, and Settings SHALL say that the worker must be updated

### Requirement: The host renews the token before it expires
Only the host SHALL renew the login. While a granted task is live, the server SHALL send a renewed token before the old one expires. A renewal by another process on the host SHALL reach the worker within two minutes.

#### Scenario: Session outlives one token
- **WHEN** the token nears its expiry while a task is live
- **THEN** the server SHALL send a renewed one before the expiry, and later turns SHALL succeed without restarting pi

#### Scenario: Login renewed by a host session
- **WHEN** another process on the host stores a new token
- **THEN** the worker SHALL get it within two minutes

#### Scenario: Renewal fails
- **WHEN** the login cannot be renewed until the token expires
- **THEN** model requests SHALL be answered 503 `model_token_unavailable` and the task SHALL show that there is no valid token

### Requirement: The agent never sees the token
The worker SHALL keep the token in memory only. The container SHALL get a placeholder and the address of its relay. When the task gets an Anthropic key from the worker's own secrets, that key SHALL be used instead.

#### Scenario: Agent cannot read the token
- **WHEN** a task runs a model turn on a subscription
- **THEN** the turn SHALL succeed and the token SHALL be absent from the container's environment, files and answers, from `docker inspect` and from the worker's disk

#### Scenario: Worker with its own key
- **WHEN** a granted worker has an Anthropic key in its secrets file
- **THEN** the task SHALL use that key and SHALL not get the placeholder

#### Scenario: Config delivered from the host
- **WHEN** the operator's `models.json` is also delivered to the container
- **THEN** its other providers SHALL be unchanged, Anthropic requests SHALL go to the relay, and an `apiKey` it names for Anthropic SHALL NOT be used

### Requirement: The relay serves one model path for a granted task
In addition to the paths that `worker-daemon` allows, the relay of a task with the grant SHALL serve `POST /model/anthropic/v1/messages`, without a query or with `beta=true`. It SHALL send the request to `https://api.anthropic.com` only, with the token in place of every credential of the client, and stream the answer. Every other path SHALL stay refused. The model host SHALL NOT need to be in the egress list. A request above 32 MiB and a ninth request at the same time SHALL be refused.

#### Scenario: Task without the grant
- **WHEN** a task without the grant calls the model path
- **THEN** the relay SHALL answer 403 `relay_path_not_allowed` and contact no provider

#### Scenario: Other API of the provider
- **WHEN** an agent calls another path of the provider through the model path
- **THEN** the relay SHALL refuse it

#### Scenario: Provider answers with a redirect
- **WHEN** a model request is answered with a 3xx
- **THEN** the token SHALL NOT be sent to the target

#### Scenario: Limits
- **WHEN** a task has 8 open model requests and sends one more
- **THEN** the relay SHALL refuse it and the 8 streams SHALL continue

### Requirement: Access ends at once
When the operator removes the grant, the last granted task ends or the login is removed on the host, the server SHALL tell the worker to delete the token. A revoked worker SHALL delete it by itself.

#### Scenario: Grant removed
- **WHEN** the operator removes `model:anthropic` while a task is live
- **THEN** the worker SHALL drop the token and the next model request SHALL be answered 403 `relay_path_not_allowed`

#### Scenario: Last task ended
- **WHEN** the last granted task of a worker ends
- **THEN** the worker SHALL drop the token

#### Scenario: Login removed
- **WHEN** the operator removes the Anthropic login on the host
- **THEN** the worker SHALL drop the token and the next model request SHALL be answered 503 `model_token_unavailable`

### Requirement: A worker may run without a provider key
As an exception to the start rule of `worker-daemon`, `start --model-subscription` SHALL run without a known provider in the secrets file. Such a worker SHALL offer zero slots with reason `no_model_access` until the server reports the grant. The server SHALL give it only tasks that get the grant, whose model is an Anthropic model or not named, and for which a token can be sent.

#### Scenario: Waiting for the grant
- **WHEN** `start --model-subscription` finds no known provider and the worker has no grant
- **THEN** the daemon SHALL run and offer zero slots with reason `no_model_access`

#### Scenario: Without the option
- **WHEN** `start` finds no known provider and neither `--allow-egress` nor `--model-subscription` was given
- **THEN** it SHALL exit with `no_provider_host`

#### Scenario: Any worker
- **WHEN** a task that cannot use the subscription targets `any`, and one worker without a key and one with a key are free
- **THEN** the worker with a key SHALL be chosen

#### Scenario: Named worker behind a tunnel
- **WHEN** a task names a worker without a key that is connected through a tunnel
- **THEN** the request SHALL be refused with 409 `no_model_access` and reason `tls_required`, and no slot SHALL stay reserved

### Requirement: A child task needs the grant of its parent and its worker
Where tasks can delegate to child tasks, a child of a task SHALL have the grant only when its parent's stored grants and its worker's current grants both have it. The grant SHALL then count as the worker having the Anthropic provider and as access to that provider's host, when a token can be sent to that worker. No delegation request SHALL be able to ask for the grant. Where tasks cannot delegate, only root tasks exist and this requirement has no effect.

#### Scenario: Not named in the approval
- **WHEN** a host session was approved for a worker without the grant and later delegates to a worker with it
- **THEN** the operator SHALL be asked again before a token is sent

#### Scenario: Worker with a subscription only
- **WHEN** a child with an Anthropic model names a worker without an Anthropic key, and parent and worker both have `model:anthropic`
- **THEN** the child SHALL start there without `api.anthropic.com:443` in its policy

#### Scenario: Parent without the subscription
- **WHEN** only the target worker has `model:anthropic` and it has no Anthropic key
- **THEN** the request SHALL be refused with reason `no_model_provider`

#### Scenario: Worker without the grant
- **WHEN** a parent with the grant delegates to a worker that has its own Anthropic key and no grant
- **THEN** the child SHALL not get the grant and no token SHALL be sent to that worker

### Requirement: The dashboard shows the use of the subscription
Settings › Workers SHALL show and change the subscription of each worker, with its state and, when it cannot work, the reason. The confirmation SHALL say that the worker gets a token that works until it expires, also after it is switched off, and that the operator must check that the plan allows this use. "Run on", and the approval question where one exists, SHALL say when the selected worker may use the subscription. Logs SHALL contain no token, no request header and no body.

#### Scenario: Subscription not possible
- **WHEN** a worker is connected through a tunnel
- **THEN** the subscription SHALL not be possible to switch on, the reason SHALL stand beside the switch, and one that is already on SHALL still be possible to switch off

#### Scenario: Choosing a worker
- **WHEN** the user selects a granted worker in "Run on"
- **THEN** the dialog SHALL say that the task uses the Claude subscription

#### Scenario: No valid token
- **WHEN** a live task that has the grant and no Anthropic key of its own has no valid token
- **THEN** its session card and its row in Settings › Workers SHALL say so

#### Scenario: Log of a renewal
- **WHEN** a token is renewed
- **THEN** one log line SHALL have the worker and the time to expiry, and no part of the token
