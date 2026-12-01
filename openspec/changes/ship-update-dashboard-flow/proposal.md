# Proposal: ship-update-dashboard-flow

## Why

People who build the dashboard from source have no one-command way to update it: they pull, rebase, `pnpm install`, `npm run build`, restart and reopen by hand. The maintainer already has a flow that does this, but it lives only on one machine. It is also tied to a local automation, so it cannot be shared as-is.

## What Changes

- Commit the flow `/dashboard:update` (`.pi/flows/flows/dashboard/update/**`: `flow.yaml`, the code nodes and their `.ts.default` scaffolds, `_lib.ts`, `_deferred-restart.mjs`) as a default project flow. Anyone who opens pi in a checkout with `pi-flows` installed gets it. Without `pi-flows` it does nothing.
- Commit its resolver agent `.pi/flows/agents/dashboard-update-resolver.md`. Change `.gitignore` from `.pi/flows/agents/` to `.pi/flows/agents/*` plus `!.pi/flows/agents/dashboard-update-resolver.md`. Every other agent stays ignored.
- Move the flow's state out of `.pi/automation/update-dashboard/` into the flow-owned `.pi/flows/state/update-dashboard/`, and gitignore `.pi/flows/state/`. The flow no longer writes anything under `.pi/automation/`.
- A hand-run restarts an already-running dashboard once the flow has completed. The watcher tells a hand-run from an automation run by whether the invoking pi exits after completion; no mode flag and no automation edit. The automation path keeps its current timing.
- Resolver gate: the agent keeps `model: @coding` and runs only when `@coding` resolves through the shared role resolver. Otherwise the flow skips the resolver and ends at `report`, whose failure message says why.
- Never launch an unbuilt tree: `launch` refuses unless `build` succeeded in this run.
- NOT shipped: any `automation.yaml`, `.pi/automation/**`, other `custom:` flows, and any server/plugin/client code. Scheduling stays a local, per-user choice.

## Capabilities

### New Capabilities

None. This is a repo-local developer tool (a project flow plus an agent), not a product capability. `.openspec.yaml` sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

- Files: `.pi/flows/flows/dashboard/update/**` (including its own vitest project `vitest.config.ts` + `__tests__/`), `.pi/flows/agents/dashboard-update-resolver.md`, `.gitignore`, and one project entry in the root `vitest.config.ts` (precedent: `.pi/skills/ship-batch`).
- No runtime, protocol, or package changes. Nothing is published. The flow is only discovered from a source checkout.
- Users need: `pi-flows`, the pi-dashboard bridge extension (for `@coding` resolution), `pi-dashboard` on PATH, `git`, `pnpm`, `bash`. Known limits: Windows unsupported (bash-only), port `8000` hard-coded, and the "already open in a browser" check uses `lsof` (without it, the flow opens a new tab). Two updates at once are unsupported.
- Maintainer-local (not committed): `automation.yaml` already points at `dashboard:update` (renamed before this proposal) and needs no other edit. After the merge, the local untracked copies of the flow and agent must be deleted before pulling.

## Discipline Skills

- `doubt-driven-review`: the watcher's restart decision must never restart the server that owns a live automation run before `flow_complete` was delivered.
