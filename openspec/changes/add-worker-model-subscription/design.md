# Design

## Context

See proposal.md (Why). "Core" is `add-remote-worker-delegation`, "nested" is `add-nested-worker-delegation`, "sync" is `add-worker-agent-home-sync`. None of them is implemented. This change needs core only. It was D24 of sync until the user split it out on 2026-12-27.

Rules of core this change builds on:

- D1: `/ws/worker` is the control channel. Its frames are in `packages/shared/src/worker-protocol.ts`; unknown types are ignored.
- D5: a worker row is a device of its own. Operator routes are not under `/api/worker/*`. D5b: a credentialed request never follows a redirect.
- D6: each task has its own relay, so the daemon knows which task a request comes from. Any path that is not listed gets 403 `relay_path_not_allowed`.
- D8, D12: the slot is reserved when the worker is chosen; a named worker is never replaced.
- D13, D15: provider keys are local to the worker. A container reaches only its relay and the egress proxy. `start` without a known provider exits with `no_provider_host`.

Rule of nested, when it is present: D8, a task stores `policy {egress, grants}`, and a child gets the intersection of its parent and its worker.

Facts from installed code. `PI-AI/` is `node_modules/@earendil-works/pi-ai/dist/` (1.11.0).

- `isProvenTls` is true only when the server itself ended the TLS connection and no proxy header is present (`packages/server/src/auth/proven-tls.ts:27-32`).
- The model runtime renews a login under the credential lock when it is valid for less than `minOAuthValidityMs` (`PI-AI/auth/resolve.js:100-120`). The server's type for `getAuth` does not have that option yet (`packages/server/src/model-proxy/server-model-runtime.ts:59`).
- `readCredentialLocked` reads one stored login with its expiry (`packages/server/src/auth/provider-auth-storage.ts:232`).
- pi selects subscription mode when the key contains `sk-ant-oat` (`PI-AI/api/anthropic-messages.js:905`).
- pi reads the token once per process.
- The image has pi 1.11.0 (`docker/Dockerfile:137`).

Evidence (`docs/research/remote-worker-delegation.md`):

- S6: the access token alone runs a real turn on another machine. But there the agent could read it, and it could not be renewed.
- S8 (pi 1.10.0 on macOS, real Anthropic API): with a placeholder in `ANTHROPIC_OAUTH_TOKEN` and only `baseUrl` set, a relay that swaps the authorization header ran a real turn. An invalid relay token gave a clean 401. After the relay's token was replaced, the same pi process succeeded. The token was absent from pi's output, its files and the relay log.

Unproven:

- the container with pi 1.11.0,
- tool calls and long streams through the relay,
- delivery and renewal by the server,
- whether Anthropic keeps an older access token valid after a renewal.

If one of these fails in the image, the feature is not released. The S6 method is no fallback, because the agent could read the token.

## Goals / Non-Goals

**Goals:**
- A task on a worker without a provider key runs model turns on the operator's subscription.
- The agent cannot read the token. No refresh token leaves the host.
- A session outlives one token without a restart of pi.
- The change ships alone after core, and in any order with nested and sync.

**Non-Goals (design-level):**
- No change to pi or to the bridge.
- No general proxy for provider APIs in the relay.
- No protection against the owner of the worker machine: that person can read the token.

## Architecture

```mermaid
sequenceDiagram
    participant H as Login on the host
    participant S as Server
    participant D as Worker daemon (relay)
    participant C as pi in the container
    participant A as api.anthropic.com
    S->>S: grant, live task, direct TLS?
    S->>H: valid for at least 15 min, renew if needed
    H-->>S: access token and expiry
    S->>D: worker_model_token (kept in memory)
    S->>D: worker_spawn
    C->>D: POST /model/anthropic/v1/messages (placeholder)
    D->>A: same request with the token
    A-->>D: stream
    D-->>C: stream
    Note over S,H: 10 min before expiry
    S->>H: renew
    S->>D: worker_model_token (new)
    S->>D: worker_model_token_drop (grant removed or last granted task ended)
```

## Decisions

### D1 The permission is the grant `model:anthropic` (durable)
- Context: sync has a list of grants per worker. One list with one check is safer than a second switch. But this change must be able to ship without sync.
- Choice, the part this change needs:
  - A worker row holds `grants: string[]`. A missing field means `["home:read"]`. This change adds the name `model:anthropic`, which needs no other grant. `home:read` is accepted but has no effect until sync ships, so no row has to be converted later.
  - `PUT /api/worker-devices/:id/grants {grants, confirm?}` (tier `operate`) replaces the list. Adding `model:anthropic` needs `confirm: true`, else 400 `confirmation_required`. An unknown name is refused. A stored name that the server does not know has no effect, is not reported, and is gone after the next change of the list.
  - A task gets the grant when it starts, from the worker row, and only when the delegation came with tier `operate`: the request of the user, or with nested the answer to its approval question. The subscription belongs to the host's account, not to each dashboard user.
  - The list is stored on the task: with nested as `policy.grants`, without nested as the optional field `grants`. One function reads both. A root's grants come from the worker row, never from `worker_hello`.
  - The task's list and the worker row are both checked each time the server sends a token. Removing the grant works at once; adding it works for new root tasks.
  - `worker_hello_ack.grants` and the frame `worker_grants` tell the daemon the worker's list. `worker_spawn` carries the task's list, in `policy.grants` or in `grants`. The relay serves a task only when both lists have the grant.
- Shared with sync: the row field, the route, `worker_hello_ack.grants`, `worker_grants` and the check in `packages/server/src/worker/worker-grants.ts` are the same in both changes. The change that ships first builds them; the other one adds its names. Sync D1 describes the whole list.
- Rejected: a separate field for the subscription (two gates for one question); waiting for sync (it is larger and also needs nested).

### D2 Only the host renews, and only a short-lived token leaves it (durable)
- Choice:
  - The server sends `worker_model_token {provider, accessToken, expiresAt}` on `/ws/worker` when the worker has the grant and a live task that has it, or is about to get one. For a new task it is sent before `worker_spawn`. After a reconnect or a restart of the daemon it is sent again.
  - It never sends a refresh token, and never anything but a login token. The runtime can also answer with an API key, from the credential store or the environment. So the server first reads the stored credential with `readCredentialLocked`, goes on only when its type is `oauth`, and sends the token only when it equals the access token stored there. Else the state is `no_login`.
  - It sends only when `isProvenTls` held for the upgrade request of that socket. So nothing is sent through a tunnel or a proxy, and Settings says that a direct TLS connection is needed.
  - It sends only to a daemon that reported `modelSubscription: 1` in `worker_hello`.
  - It gets the token from its model runtime with `minOAuthValidityMs` of 15 min and reads the expiry with `readCredentialLocked`. It does so 10 min before expiry, retries every 30 s, and looks every minute whether another process stored a new token.
  - `worker_model_token_drop {provider}` follows when the grant is removed, the last granted task ends or the login is removed on the host. On `device_revoked` the daemon deletes the token by itself.
- Consequence: pi does not retry a 401, so the host must renew before expiry.
- Limit: a token that was sent stays valid at Anthropic until it expires. pi's login also asks for the scope `org:create_api_key` (`PI-AI/auth/oauth/anthropic.js:23`). Whoever copies the token from a worker machine may be able to create a permanent API key with it. Task 1.6 tests this before anything is built. If it is so, the user decides again, and the confirmation says it.
- Rejected: copying `auth.json` (two machines would renew one login); a tailnet connection as a substitute for TLS (the server cannot prove from the socket that it is encrypted).

### D3 The relay adds the token to one path (durable)
- Choice:
  - The daemon keeps the token in memory, never on disk or in a log.
  - The relay of a granted task serves `POST /model/anthropic/v1/messages` only. The query must be empty or exactly `beta=true`, which pi 1.11.0 sends. It sends the request to the fixed origin `https://api.anthropic.com`, drops the client's authorization, `x-api-key` and cookie headers, adds the token and streams the answer. It uses core's no-redirect helper (D5b).
  - Limits per task: 32 MiB per request, 8 requests at a time, 10 min without bytes.
  - Without the grant it answers 403 `relay_path_not_allowed`, also after the grant was removed. With the grant and without a valid token it answers 503 `model_token_unavailable`.
- Rejected: every model request through the dashboard host (adds the host to each stream and stops all workers when it restarts).

### D4 The container gets a placeholder, and an own key wins
- `ANTHROPIC_OAUTH_TOKEN` holds a fixed placeholder that contains `sk-ant-oat`. A read-only `models.json` sets only `providers.anthropic.baseUrl` to the relay's model path.
- When sync also delivers a `models.json`, the daemon changes its `anthropic` provider before it mounts the file: it sets `baseUrl` and removes `apiKey`, credential headers and a `baseUrl` of single models. pi prefers an `apiKey` there over the environment, so the placeholder would not be used. Other providers stay as they are.
- When the task gets an Anthropic key from the worker's own secrets file, neither is set and the key is used.
- The model host does not need to be in the egress list, because the daemon makes the request.
- Rejected: the token in the container's environment (the agent can read it, and pi reads it once).

### D5 A worker without a key gets only tasks that can use the subscription
- `start --model-subscription` allows a worker without any known provider in its secrets file. It then reports `modelAccess: "subscription"` in `worker_hello`, and offers no slots, reason `no_model_access`, until the server reports the grant.
- For such a worker the server checks three things: the task gets the grant, a token can be sent now (login present, direct TLS), and the task's model, when one is named, is an Anthropic model. `any` skips a worker that fails. A named worker is refused with 409 `no_model_access` and the reason `not_granted`, `no_login`, `tls_required` or `other_model`.
- The check runs before the slot is reserved. The token is fetched after that; when this fails, the start ends with the same code and the slot is freed.
- A worker with a key of its own is chosen as in core. A task with an own Anthropic key uses that key and shows no message about the subscription. A task without one shows `model_token_unavailable` when no token can be sent.

### D6 Child tasks follow parent and worker
- Without nested there are only root tasks, and D1 is the whole rule.
- With nested, a child has the grant only when its parent's stored grants and its worker's current grants both have it. The server computes this; no request can ask for it. A detached child keeps what it had.
- For nested's choice of a worker, the grant counts as having the Anthropic provider and its host, when the token can be sent to that worker. `api.anthropic.com:443` is not added to the child's policy.
- The approval question of a host session says when the worker may use the subscription. The approval covers only grants it named, as in sync D1; a later delegation of that session that would use the subscription without having been named asks again.
- The part that needs nested is task group 5. The change that ships second builds it.

### D7 One new capability with added requirements only
- Core's requirements "Relay forwards only the bridge's dashboard calls" and "Task containers have default-deny egress" say that every other relay path is refused and that `start` without a provider exits. This change adds one path and one start option. Nested rewrites the first of them too.
- Choice: core and nested say "unless another requirement allows it" in these two places, and the new capability states what it allows. A `MODIFIED` delta could not be archived before core's specs exist, and two changes that rewrite one requirement would overwrite each other.

### D8 Observability
One line: one log line per token sent, renewed, dropped or not sent, with worker, provider, seconds to expiry and reason, and one per model request with task, status, bytes and duration, never a token, header or body; the worker row shows `off`, `ready`, `tls_required`, `no_login` or `renewal_failed`.

## Failure modes

| Failure | Behaviour |
|---|---|
| Token cannot be renewed | The current token is used until it expires, then the relay answers 503; the task shows `model_token_unavailable`. |
| Worker loses its connection to the server | The daemon keeps the token until it expires, then 503. After the reconnect it gets a new one. |
| Daemon restarts | The token is gone. The server sends it again after `worker_hello`; until then 503. |
| Login removed on the host | `worker_model_token_drop`; the task shows `model_token_unavailable`. |
| Provider answers 401 | The answer is passed on, the turn ends with an error, pi keeps running. The next turn uses the current token. |
| Provider answers with a redirect | `redirect_refused`; the token is not sent to the target. |
| Older server | Sends no grant and no token. A worker without a key offers no slots; others work as in core. |
| Older worker | Does not report `modelSubscription`; no token is sent, and Settings says that the worker must be updated. |

## Risks / Trade-offs

- [Whoever controls the worker can copy the token and use it until it expires] → named in the confirmation; dropping it works only on an honest worker.
- [An agent uses the subscription for its own requests through the relay] → accepted: only the messages path, only while its task is live, with limits.
- [The provider's terms may not allow this use] → the confirmation asks the operator to check; default off.
- [Anthropic may end the older token on a renewal, while a stream is running] → unproven; task 6.2 checks it before the release.
- [pi changes how it selects subscription mode] → contract test against the installed pi and the container script.

## Migration Plan

- Order: core, then this change. Nested and sync may ship before or after it. Server and client first, then workers.
- State: `grants` on worker rows and tasks is optional. No existing file is converted.
- Compatibility: see Failure modes. No existing frame or route changes its meaning.
- When nested ships after this change, tasks that are already running have no stored policy, so nested refuses their children with `parent_policy_unknown`, as for every task from before nested.
- Rollback: remove the grant from all workers, then deploy the previous server. Workers started with `--model-subscription` and without a key offer no slots until they have a key. A token that was sent expires by itself.

## Seams under test

- Grants route (fastify `inject`): missing confirmation, unknown name, tier, worker bearer, row without the field.
- `worker-ws-handler` with a fake socket, a fake model runtime and a fake clock: who gets a token, order before `worker_spawn`, renewal, retry, drop, reconnect. Misses the real provider.
- Relay model path of the daemon against a fake provider: path, headers, streaming, limits, redirect, 403 and 503.
- Scheduler and `delegateToWorker()`: worker without a key, reasons of a refusal, freed slot.
- Runtime stub of the daemon: container settings with and without an own key, with and without a delivered `models.json`.
- Policy of a child (only with nested): parent, worker, detached child.
- Rendered dashboard with the scripted fake worker (core Playwright helper): switch, confirmation, tunnel notice.
- `qa/tests/30-worker-container.sh` (core), extended: token absent from the container; the turns of S8 with pi 1.11.0.

## Open Questions

None blocks the work. One default can still be changed by the user:

- D2: the token needs a direct TLS connection. The alternative is to accept a tailnet connection too, which reaches more workers but which the server cannot prove from the socket.
