# Test Plan — add-worker-model-subscription

Stage: design   Generated: 2026-12-27

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| E1 | An operator grants the subscription per worker | decision-table | L1 | automated | a new worker, a change without `confirm`, one with tier `control`, one with a worker bearer, a `worker_hello` that names the grant, and a switch while other grants exist | each happens | no grant; 400 `confirmation_required`; refused; refused; ignored; the other grants are unchanged |
| E2 | The server sends only a short-lived token | decision-table | L1 | automated | grant, live task, direct TLS, `modelSubscription` and login, each missing once | a task is delegated | a token is sent before `worker_spawn` only when all are present; no frame ever has the refresh token |
| E3 | The server sends only a short-lived token | decision-table | L1 | automated | a host with only an API key in its store, with only `ANTHROPIC_API_KEY`, and with a login plus that variable | a granted task is delegated | nothing and `no_login`, twice; the access token of the login |
| E4 | The host renews the token before it expires | state-transition | L1 | automated | a token that expires in 60 min, fake clock | 50 min pass; another process stores a new token; the renewal fails until the expiry | a new token is sent before the expiry; within 2 min; retries every 30 s and then `model_token_unavailable` on the task |
| E5 | The agent never sees the token | decision-table | L1 | automated | a worker with and without an own Anthropic key, and a delivered `models.json` with an `apiKey`, headers and a model `baseUrl` for Anthropic and one more provider | the container settings are built | own key and no placeholder; placeholder and relay address; the three fields are gone and the other provider is unchanged; the token is nowhere |
| E6 | The relay serves one model path for a granted task | decision-table | L1 | automated | a fake provider; tasks with and without the grant | messages without a query, with `beta=true`, with `beta=true&x=1`, another path, `../` in the path and an own authorization header | served twice; 403 `relay_path_not_allowed` for the next three and for every request without the grant; the provider sees only the token of the relay |
| E7 | The relay serves one model path for a granted task | BVA | L1 | automated | bodies of 32 MiB and one byte more, and 8 open streams | each is sent, then a ninth request | accepted, refused, refused; the 8 streams end normally |
| E8 | Access ends at once | state-transition | L1 | automated | a live task with the grant | the grant is removed, the login is removed, the last task ends, the worker is revoked | a drop each time and an empty memory; the next request gets 403, 503, 403, 403 |
| E9 | A worker may run without a provider key | decision-table | L1 | automated | no key with and without the option, with and without the grant; tasks for `any` and by name; no login, a tunnel and an OpenAI model | each start and delegation runs | `no_provider_host`; zero slots; then slots; `any` skips it; 409 `no_model_access` with `not_granted`, `no_login`, `tls_required`, `other_model`; no slot stays reserved |
| E10 | A child task needs the grant of its parent and its worker | decision-table | L1 | automated | parent and worker with and without the grant, and a detached child | a child is delegated, and in one run the request body names the grant | the grant only when both have it, kept after the detach, never from the body; without a key and grant `no_model_provider` |
| E11 | A child task needs the grant of its parent and its worker | state-transition | L1 | automated | a host session approved for a worker without the grant | it delegates to a worker with the grant | a new question names the subscription and no token is sent before the answer |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|----|----|----|----|----|----|----|
| F1 | The dashboard shows the use of the subscription | decision-table | L1 | automated | a direct, a tunnelled and an outdated worker, and a task without a valid token, with and without an own key | Settings, "Run on" and the session card render | switch usable; disabled with the reason, but one that is on can be switched off; update needed; the message only for the task without an own key |
| F2 | The dashboard shows the use of the subscription | state-convergence | L3 | automated | the scripted fake worker over direct TLS | the operator switches the subscription on, reads the confirmation, confirms and reloads | the confirmation says that the token works until it expires and that the plan must allow it; the switch is on after the reload; no page content has a token |
| F3 | The dashboard shows the use of the subscription | visual/subjective | — | manual-only | the switch, its reasons, the confirmation and the card in light and dark theme, at desktop and phone width | a person compares them with the mockup of add-worker-agent-home-sync | [judgment: matches the mockup and reads clearly; no automatable observable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| X1 | The relay serves one model path for a granted task | fault-injection (abort) | L1 | automated | a provider that answers 302, 401, and one that breaks off a stream | a model request is sent | no request to the target of the redirect; the 401 is passed on; the client stream ends and the place is free |
| X2 | The server sends only a short-lived token | fault-injection (abort) | L1 | automated | a live granted task | the daemon restarts; the connection is lost until the token expires | 503 until the token was sent again; 503 after the expiry; the token was never on disk |
| X3 | The agent never sees the token | fault-injection (abort) | L2 | automated | a real container with a fake provider | a turn with a tool call runs, the token is replaced, and a second turn runs | both succeed in the same pi process; the token is not in the environment, files, `docker inspect`, logs or on the disk |

---

## Coverage summary

- Requirements covered: 9/9
- Scenarios by class: edge 11 · perf 0 · frontend 3 · error 3
- Scenarios by level: L1 14 · L2 1 · L3 1
- Scenarios by disposition: automated 16 · manual-only 1

## New infra needed

- A fake model provider for `qa/tests/30-worker-container.sh` and for the relay tests.
- Direct TLS for the scripted fake worker `tests/e2e/helpers/fake-worker.ts`.
