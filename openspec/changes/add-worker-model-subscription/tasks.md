# Tasks

Every group writes its failing tests first, updates the `AGENTS.md` rows of the files it touches, and sends changes under `docs/` through DocScribe.

## 1. Spike and grant

Blocked by: none

- [x] 1.1 Spike first: pi with a placeholder credential and a proxied `baseUrl`, a relay that swaps the authorization header, one real turn, then a second turn after the relay's token is replaced without restarting pi. Done in S8 on macOS with pi 1.10.0 (`docs/research/remote-worker-delegation.md`).
- [ ] 1.2 Write failing tests, then implement `packages/server/src/worker/worker-grants.ts` as in D1, or add `model:anthropic` to it when `add-worker-agent-home-sync` shipped first: names, default `["home:read"]`, unknown stored names, task list and worker row. Verify with a table test, also for a task with `policy.grants` and one with `grants`.
- [ ] 1.3 Unless they exist already, add the field `grants` to the rows of `WorkerDeviceRegistry` and `PUT /api/worker-devices/:id/grants` (tier `operate`, `confirm`), and list the route in `route-tiers.ts`, `http-road-classification.ts` and the MCP denylist. Verify on the `inject` seam: a row without the field, missing confirmation, unknown name, tier `control`, worker bearer; and core's route-table test.
- [ ] 1.4 Store the grants on a root task, without `model:anthropic` when the delegation did not come with tier `operate`. Verify through both spawn entry points.
- [ ] 1.5 Add to `packages/shared/src/worker-protocol.ts`: `worker_model_token`, `worker_model_token_drop`, `modelSubscription` and `modelAccess` on `worker_hello`, `grants` on `worker_spawn`, and, unless they exist, `worker_hello_ack.grants` and `worker_grants`. Verify with codec tests that an unknown field or frame is ignored.

- [ ] 1.6 Before group 2: check with the user's own login, run by the user, whether an access token can create an API key at Anthropic. Record only yes or no. When it can, stop and ask the user whether the feature is still wanted.
- [ ] 1.7 Test `packages/server/src/worker/__tests__/worker-grants.test.ts` (L1). Input: a new worker, a change without `confirm`, one with tier `control`, one with a worker bearer, a `worker_hello` that names the grant, and a switch while other grants exist · Trigger: each happens · Observable: no grant; 400 `confirmation_required`; refused; refused; ignored; the other grants are unchanged. Copy the harness setup from `packages/server/src/__tests__/bearer-auth.test.ts`. (test-plan #E1)

## 2. Token on the server

Blocked by: 1

- [ ] 2.1 Write failing tests with a fake socket, a fake model runtime and a fake clock, then implement `packages/server/src/worker/model-token.ts`: grant, live task, `isProvenTls`, `modelSubscription`, before `worker_spawn`, again after a reconnect. Verify that no refresh token is in any frame, and that nothing is sent when the host has only an API key in the store or in `ANTHROPIC_API_KEY`.
- [ ] 2.2 Implement renewal 10 min before expiry, retry every 30 s, a token changed by another process, and drop on a removed grant, last ended task and removed login. Add `minOAuthValidityMs` to the type in `server-model-runtime.ts`. Verify with the fake clock.
- [ ] 2.3 Report the state of D8 for each worker to the browser and `model_token_unavailable` on the task. Verify that no token arrives in the browser.
- [ ] 2.4 Test `packages/server/src/worker/__tests__/model-token.test.ts` (L1). Input: grant, live task, direct TLS, `modelSubscription` and login, each missing once · Trigger: a task is delegated · Observable: a token is sent before `worker_spawn` only when all are present; no frame ever has the refresh token. Copy the harness setup from `packages/server/src/__tests__/proven-tls.test.ts`. (test-plan #E2)
- [ ] 2.5 Test `packages/server/src/worker/__tests__/model-token.test.ts` (L1). Input: a host with only an API key in its store, with only `ANTHROPIC_API_KEY`, and with a login plus that variable · Trigger: a granted task is delegated · Observable: nothing and `no_login`, twice; the access token of the login. Copy the harness setup from `packages/server/src/__tests__/proven-tls.test.ts`. (test-plan #E3)
- [ ] 2.6 Test `packages/server/src/worker/__tests__/model-token.test.ts` (L1). Input: a token that expires in 60 min, fake clock · Trigger: 50 min pass; another process stores a new token; the renewal fails until the expiry · Observable: a new token is sent before the expiry; within 2 min; retries every 30 s and then `model_token_unavailable` on the task. Copy the harness setup from `packages/server/src/__tests__/proven-tls.test.ts`. (test-plan #E4)
- [ ] 2.7 Test `packages/server/src/worker/__tests__/model-token.test.ts` (L1). Input: a live task with the grant · Trigger: the grant is removed, the login is removed, the last task ends, the worker is revoked · Observable: a drop each time and an empty memory; the next request gets 403, 503, 403, 403. Copy the harness setup from `packages/server/src/__tests__/proven-tls.test.ts`. (test-plan #E8)

## 3. Relay and container

Blocked by: 1

- [ ] 3.1 Write failing tests against a fake provider, then implement the relay path (D3): one path with the query `beta=true` or none, fixed origin, headers, streaming, limits, no redirect, 503 without a token, 403 without the grant. Verify that the token is in no log, file, container setting or answer.
- [ ] 3.2 Keep the token in memory in the daemon; delete it on drop, on expiry and on `device_revoked`. Verify with a fake server, also a daemon restart and a lost connection.
- [ ] 3.3 Container setup (D4): placeholder, `baseUrl`, own key first, `baseUrl` set and `apiKey`, credential headers and model `baseUrl` removed in a delivered `models.json`. Verify with the runtime stub and a contract test that the installed pi selects subscription mode for the placeholder.
- [ ] 3.4 Add `start --model-subscription` with `no_model_access`. Verify: no key and no option → `no_provider_host`; no key with the option → zero slots until the grant is reported.
- [ ] 3.5 Test `packages/worker/src/__tests__/model-container.test.ts` (L1). Input: a worker with and without an own Anthropic key, and a delivered `models.json` with an `apiKey`, headers and a model `baseUrl` for Anthropic and one more provider · Trigger: the container settings are built · Observable: own key and no placeholder; placeholder and relay address; the three fields are gone and the other provider is unchanged; the token is nowhere. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E5)
- [ ] 3.6 Test `packages/worker/src/__tests__/relay-model.test.ts` (L1). Input: a fake provider; tasks with and without the grant · Trigger: messages without a query, with `beta=true`, with `beta=true&x=1`, another path, `../` in the path and an own authorization header · Observable: served twice; 403 `relay_path_not_allowed` for the next three and for every request without the grant; the provider sees only the token of the relay. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E6)
- [ ] 3.7 Test `packages/worker/src/__tests__/relay-model.test.ts` (L1). Input: bodies of 32 MiB and one byte more, and 8 open streams · Trigger: each is sent, then a ninth request · Observable: accepted, refused, refused; the 8 streams end normally. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #E7)
- [ ] 3.8 Test `packages/worker/src/__tests__/relay-model.test.ts` (L1). Input: a provider that answers 302, 401, and one that breaks off a stream · Trigger: a model request is sent · Observable: no request to the target of the redirect; the 401 is passed on; the client stream ends and the place is free. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #X1)
- [ ] 3.9 Test `packages/worker/src/__tests__/relay-model.test.ts` (L1). Input: a live granted task · Trigger: the daemon restarts; the connection is lost until the token expires · Observable: 503 until the token was sent again; 503 after the expiry; the token was never on disk. Copy the harness setup from `packages/server/src/__tests__/git-operations-async.test.ts`. (test-plan #X2)

## 4. Choice of a worker

Blocked by: 2, 3

- [ ] 4.1 Write failing tests, then extend scheduler and `delegateToWorker()` (D5) for a worker without a key: `any` skips it, a named one gives 409 `no_model_access` with its reason. Verify with a table test over grant, login, TLS and model, and that a failed token fetch frees the slot.
- [ ] 4.2 Add the code to `SpawnFailureCode` and a hint per reason to `SpawnErrorBanner`. Verify with a component test and i18n parity.
- [ ] 4.3 Test `packages/server/src/worker/__tests__/worker-model-access.test.ts` (L1). Input: no key with and without the option, with and without the grant; tasks for `any` and by name; no login, a tunnel and an OpenAI model · Trigger: each start and delegation runs · Observable: `no_provider_host`; zero slots; then slots; `any` skips it; 409 `no_model_access` with `not_granted`, `no_login`, `tls_required`, `other_model`; no slot stays reserved. Copy the harness setup from `packages/server/src/__tests__/session-api-spawn-choice.test.ts`. (test-plan #E9)

## 5. Child tasks

Blocked by: 4

Build this group when `add-nested-worker-delegation` has shipped. When it has not, ask the user to move the group to the tasks of `add-nested-worker-delegation` before this change is archived. The rest of this change does not wait for it.

- [ ] 5.1 Verify with tests that a child gets the grant only from parent and worker, also after a detach, and that no request field sets it.
- [ ] 5.2 Count the grant as provider and host in nested's choice of a worker when a token can be sent. Verify the three child scenarios of the spec.
- [ ] 5.3 Name the subscription in the approval question and ask again when it was not named. Verify with a component test, also for "a free worker".
- [ ] 5.4 Test `packages/server/src/worker/__tests__/worker-model-access.test.ts` (L1). Input: parent and worker with and without the grant, and a detached child · Trigger: a child is delegated, and in one run the request body names the grant · Observable: the grant only when both have it, kept after the detach, never from the body; without a key and grant `no_model_provider`. Copy the harness setup from `packages/server/src/__tests__/session-api-spawn-choice.test.ts`. (test-plan #E10)
- [ ] 5.5 Test `packages/server/src/worker/__tests__/worker-model-access.test.ts` (L1). Input: a host session approved for a worker without the grant · Trigger: it delegates to a worker with the grant · Observable: a new question names the subscription and no token is sent before the answer. Copy the harness setup from `packages/server/src/__tests__/session-api-spawn-choice.test.ts`. (test-plan #E11)

## 6. Proof with the real image

Blocked by: 2, 3

- [ ] 6.1 Extend `qa/tests/30-worker-container.sh` with a fake provider: a turn succeeds, and the token is absent from environment, files, `docker inspect` and the worker's disk.
- [ ] 6.2 Repeat the turns of S8 in a task container with pi 1.11.0, plus a turn with tool calls, a long stream and a renewal by the server. Check whether an older access token stays valid after the renewal. Record the results in this change. Stop and ask the user when one of them fails.
- [ ] 6.3 Run `security-hardening` and `doubt-driven-review` on D1 to D5; record findings in this change.
- [ ] 6.4 Test `qa/tests/30-worker-container.sh` (L2). Input: a real container with a fake provider · Trigger: a turn with a tool call runs, the token is replaced, and a second turn runs · Observable: both succeed in the same pi process; the token is not in the environment, files, `docker inspect`, logs or on the disk. Copy the harness setup from `qa/tests/03-websocket.sh`. (test-plan #X3)

## 7. User interface

Blocked by: 2, 4

- [ ] 7.1 Settings › Workers: switch, confirmation, state and reason, as in the accepted mockup. The switch keeps all other grants. Verify with component tests, keyboard use and i18n parity.
- [ ] 7.2 "Run on" in `WorktreeSpawnDialog.tsx` and `AgentSpawnPicker.tsx`: the selected worker uses the subscription. Verify with component tests.
- [ ] 7.3 `SessionCard.tsx` and the task row: no valid token. Verify with component tests.
- [ ] 7.4 Playwright test with the scripted fake worker: switch on with confirmation; a worker behind a tunnel shows the reason.
- [ ] 7.5 Log lines of D8. Verify with a log capture that no token, header or body appears.
- [ ] 7.6 Test `packages/client/src/components/settings/__tests__/WorkerSubscription.test.tsx` (L1). Input: a direct, a tunnelled and an outdated worker, and a task without a valid token, with and without an own key · Trigger: Settings, "Run on" and the session card render · Observable: switch usable; disabled with the reason, but one that is on can be switched off; update needed; the message only for the task without an own key. Copy the harness setup from `packages/client/src/components/__tests__/SettingsPanel.test.tsx`. (test-plan #F1)
- [ ] 7.7 Test `tests/e2e/worker-subscription.spec.ts` (L3). Input: the scripted fake worker over direct TLS · Trigger: the operator switches the subscription on, reads the confirmation, confirms and reloads · Observable: the confirmation says that the token works until it expires and that the plan must allow it; the switch is on after the reload; no page content has a token. Copy the harness setup from `tests/e2e/acp-spawn-picker.spec.ts`. (test-plan #F2)
- [ ] 7.8 Manual check: the switch, its reasons, the confirmation and the card in light and dark theme, at desktop and phone width · a person compares them with the mockup of add-worker-agent-home-sync · [judgment: matches the mockup and reads clearly; no automatable observable] (test-plan #F3, test-plan: manual-only)

## 8. User documentation

Blocked by: 7

- [ ] 8.1 Extend `packages/docs-site/src/content/docs/mobile-sharing-settings/remote-workers.mdx`: subscription, direct TLS, `--model-subscription`, what the worker's owner can do with the token, provider terms, child tasks when present. Verify that the docs site builds.
- [ ] 8.2 Add or update the capture targets of Settings › Workers and "Run on" and record the screens again. Verify with the docs site's capture check.
- [ ] 8.3 Add the feature to `docs/user-features.md` (through DocScribe) and `packages/docs-site/src/user-features-map.json`. Verify with the catalog check.
- [ ] 8.4 Promote the durable decisions D1, D2 and D3 to `docs/architecture.md` (through DocScribe). Verify `kb dox lint`.

## Workflow follow-up

- Archive with `ship-change` after task 6.2 passed. The specs have `ADDED` requirements only, so the archive order with core, nested and sync does not matter.
