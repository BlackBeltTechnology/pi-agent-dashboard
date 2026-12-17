# Proposal

## Why

A provider that an installed package (extension) registers never shows its models in a session's model selector, even after the user signs in or clicks **Refresh models**. KeyConnect is the case that surfaced this.

- The dashboard server fetches the list, but its model runtime stores lists in memory only.
- Sessions refresh locally only, and their offline phase finds no stored list.

Making each session fetch from the network does not work reliably: pi cancels any running refresh whenever another one starts, and reports the cancelled refresh as a success. Instead, the server becomes the single process that fetches lists from the network, and shares them through pi's own model store file. Sessions already read that file on every local refresh.

## What Changes

- The server's model runtime stores the model lists it fetches for **package providers** in the shared `~/.pi/agent/models-store.json` (pi's format and file lock). Built-in providers stay in memory, so `/api/models` and the proxy are unchanged.
- **Setup sync:** when a package provider's setup completes (sign-in, or key saved via the package or provider-auth routes), the connection is known to work. The server then pulls that provider's models right away, stores them, and sends `credentials_updated`, so every open session's selector updates without a restart. Credential removal does the same.
- **Refresh models** fetches and stores every applied package provider, native ones included, and notifies sessions when a list changed.
- A browser `request_models` (selector open, dashboard load, subscribe) also starts that all-package refresh in the background, at most once per 5 minutes server-wide.
- Per-provider 30 s timeouts. A fetch cancelled by another refresh is retried (detected from the stored check timestamp). One `server.log` line per run.
- No bridge-extension or protocol change. The "Selector open stays local" scenario is clarified to cover the session only.

## Capabilities

### New Capabilities

### Modified Capabilities
- `package-provider-loading`: shared storage of package-provider model lists; setup sync to every session; Refresh and throttled model-list sync.
- `custom-provider-model-registry`: "Selector open stays local" is scoped to the session's own registry refresh; the server's package refresh is permitted.

## Discipline Skills

- `doubt-driven-review`: reverses the in-memory store choice of collapse-model-proxy-onto-modelruntime, and adds a second writer to a file shared with pi processes.
- `performance-optimization`: a new background network path (a 5-minute server-wide throttle and a 30 s timeout) must never delay `request_models` forwarding.
- `observability-instrumentation`: one `server.log` line per coordinator run (trigger, providers, duration, changed, retried, errors).

## Impact

- `packages/server/src/model-proxy/server-model-runtime.ts`: pass `modelsStore` with pi's `getAgentDir()` path.
- `packages/server/src/model-proxy/shared-models-store.ts` (new): package-scoped `ModelsStore` (file for package ids, memory otherwise).
- `packages/server/src/model-proxy/package-model-refresh.ts` (new): per-id refresh with timeout, cancellation retry, change detection, throttle, logging.
- `packages/server/src/model-proxy/package-provider-loader.ts`: refresh run uses the coordinator for all applied ids (natives included); `notifyBridges` dep.
- `packages/server/src/routes/package-providers-routes.ts`, `packages/server/src/routes/provider-auth-routes.ts`: setup sync (refresh `[id]`, then notify); package-id check in the provider-auth key/delete routes.
- `packages/server/src/browser-handlers/directory-handler.ts`, `packages/server/src/browser-handlers/subscription-handler.ts`: call the throttled refresh after forwarding `request_models`.
- `AGENTS.md` rows for each touched or new file under `packages/server/src/model-proxy/`, `routes/` and `browser-handlers/`.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/providers-health.mdx (sign-in and Refresh models now update open sessions' model selectors)
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/settings-models-roles.mdx (opening the selector refreshes model lists in the background, at most every 5 minutes)
