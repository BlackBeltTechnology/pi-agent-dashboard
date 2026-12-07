# @blackbelt-technology/pi-dashboard-context-manager

Flag-gated pi extension: the single owner of the context hooks, the retrieval tools and the pinned system-prompt block for the dashboard's context extensions. **Off by default.**

## What it does

- **Hook chassis:** one subscription per context hook, an ordered, fault-isolated consumer registry. `kb-extension` binds into it as a consumer.
- **Tools:** `context_search` (scopes `docs`, `lessons`, `git`; RRF fusion; optional abstention floor) and `context_get`. The `kb_*` tools stay as unchanged aliases.
- **Injection:** a byte-stable pinned `context` section plus one per-turn message (onboarding nudges).
- **Overlap refusal:** inert when pi-hermes-memory, pi-blackhole or context-mode is loaded (by package identity).
- **Commands:** `/context status` (read-only).

## Enable

Set `PI_CONTEXT_MANAGER=1`, or `{"enabled": true}` in `<cwd>/.pi/dashboard/context_manager.json` or `~/.pi/dashboard/context_manager.json`. Requires `@blackbelt-technology/pi-dashboard-kb` and `@blackbelt-technology/pi-dashboard-kb-extension`.

## Rollback

Unset the flag, or remove the package. Derived data lives in `<root>/.pi/dashboard/context_manager/`. Delete it by hand only after every pi process that had the kernel active for that root has exited. Never earlier. The kb store is never written by this package.

Full guide: `docs/context-manager.md` in the dashboard repository.
