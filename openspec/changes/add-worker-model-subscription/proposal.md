# Proposal

## Why

A session on a remote worker (`add-remote-worker-delegation`) needs a provider key of its own on that worker. An operator with a Claude subscription has a login on the dashboard host and no key, so the worker cannot run a model turn. Copying the login would let two machines renew it, and the agent on the worker could read it. A spike showed that the worker can add a short-lived token to model requests without the agent seeing it.

## What Changes

- **Subscription per worker, default off:** an operator allows a worker to use the host's Claude subscription. Switching it on needs a confirmation.
- **The login stays on the host.** The server sends only the short-lived access token, only while a granted task is live, and only over a direct TLS connection. It renews the token before it expires.
- **The agent never sees the token.** The worker holds it in memory and adds it to model requests in the task's relay. The container has a placeholder.
- **Own key first:** a worker with its own Anthropic key uses that key.
- **Workers without a key:** `pi-dashboard-worker start --model-subscription` runs without a provider key. The server gives such a worker only tasks that can use the subscription.
- **Grants:** the permission is the entry `model:anthropic` in the list of grants of a worker. `add-worker-agent-home-sync` uses the same list; whichever change ships first builds it.
- **Child tasks:** with `add-nested-worker-delegation`, a child gets the subscription only when its parent and its worker have it. Without that change there are no child tasks.
- Mockup: openspec/changes/add-worker-agent-home-sync/mockups/2026-12-27-worker-memory-access (accepted; it also shows the parts of this change: the switch "Use your Claude subscription", its confirmation, "Subscription not possible" and "no valid token")

Non-Goals:
- Subscriptions of providers other than Anthropic.
- Sending refresh tokens, API keys or `auth.json` to a worker. Keys on a worker stay worker-local.
- Sending model requests through the dashboard host.
- Sending the token through a tunnel, a proxy or a plain connection.
- Deciding whether the provider's terms allow this use. The operator checks that.

## Capabilities

### New Capabilities
- `worker-model-subscription`: how a worker task uses the model subscription of the dashboard host. Covers the grant, delivery and renewal of the short-lived token, the model path of the relay, the choice of a worker, and the UI.

### Modified Capabilities
None. `worker-daemon` and `nested-worker-delegation` are not in `openspec/specs` yet, so a `MODIFIED` delta could not be archived. The new capability states its additions to them itself (design D7).

## Impact

- Code:
  - `packages/server/src/worker/`: `worker-grants.ts` (new, or present from `add-worker-agent-home-sync`), `model-token.ts` (new), worker device rows, worker socket handler, scheduler.
  - `packages/server/src/model-proxy/server-model-runtime.ts` (one optional type field).
  - `packages/shared/src/` (`worker-protocol.ts`, `browser-protocol.ts`, `route-tiers.ts`).
  - `packages/worker/` (model path of the relay, token in memory, container setup, `start --model-subscription`).
  - `packages/client/` (Settings › Workers, "Run on", session card, hint for a refused start; the approval question when nested is present).
- APIs, all additive:
  - Operator: `PUT /api/worker-devices/:id/grants`.
  - `/ws/worker` frames `worker_grants`, `worker_model_token`, `worker_model_token_drop`; optional fields on `worker_hello`, `worker_hello_ack` and `worker_spawn`.
  - Relay: `POST /model/anthropic/v1/messages`.
- State: optional `grants` on rows of `worker-devices.json` and on task records. The token is never written to disk on the worker.
- Dependencies: no new package.
- Depends on `add-remote-worker-delegation` only.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/remote-workers.mdx (created by `add-remote-worker-delegation`)
- Docs: screens
- Docs: catalog

## Discipline Skills

- **`security-hardening`**: a model token leaves the host and must stay out of an untrusted container.
- **`doubt-driven-review`**: grant name, new frames, the model path and the rules for sending a token are hard to change once workers use them.
- **`observability-instrumentation`**: token delivery, renewal and a new external call.
- **`stable-tests`**: renewal tests use timers and sockets.
