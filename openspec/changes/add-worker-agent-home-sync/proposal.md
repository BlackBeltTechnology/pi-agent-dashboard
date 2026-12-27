# Proposal

## Why

A session on a remote worker (`add-remote-worker-delegation`) starts without the operator's instructions, subagents, model and MCP config, memory and session history. It repeats known mistakes, and what it learns is lost with its container. The user wants a delegated worker to do the same work as a local session.

## What Changes

- **Down, for every worker by default:** global instructions, instructions of folders above the repository, subagent definitions, prompts, themes and config. The container gets them read-only. Literal keys, commands and OAuth servers are left out, and the task lists what was left out and why.
- **Memory, both ways, per worker (default none):** a worker with read access gets the global memory, the memory of the task's project and the skills hermes stored. With "read and propose", what the worker learned comes back as proposals. The host changes only when a person accepts them. One button accepts all notes; skills are accepted one at a time.
- **Session history, both ways, per worker (default none):** a worker with read access gets the pi sessions of all projects, except excluded folders, folders with a policy and sessions that came from workers. Only new bytes are sent after the first time. With "read and return", the session of a task is written to a folder of its own in the host's session folder, with the host path as its cwd and its origin in the header.
- **Grants:** these permissions are entries in the task policy of `add-nested-worker-delegation`. A child never gets more than its parent. The server checks them on every request. `add-worker-model-subscription` uses the same list; whichever change ships first builds it.
- Paths and project names are translated at the boundary. The worker's folder layout does not change.
- Mockup: openspec/changes/add-worker-agent-home-sync/mockups/2026-12-27-worker-memory-access (in this change)

Non-Goals:
- Copying SQLite stores: hermes' `sessions.db` (hermes rebuilds it from the files that are sent) and the context-mode database.
- Applying worker memory without a person.
- Merging edits of instructions, subagents, prompts, themes or config back.
- Applying edits and deletions of existing memory entries made on a worker.
- Redacting session history. The access level, the exclusion list and folder policies are the controls.
- Rewriting paths inside session entries.
- Continuing a returned session on the host from the dashboard.
- Sending logins, API keys or MCP OAuth tokens. How a worker gets model access is not part of this change.
- Returning transcripts of subagents that ran inside a container.

## Capabilities

### New Capabilities
- `worker-agent-home-sync`: what a worker task gets from the operator's agent folder and what comes back. Covers grants, instructions and config, memory and proposals, session history, name and path translation, and the UI.

### Modified Capabilities
- `trust-and-credential-boundaries`: a cleaned copy of three config files, without credentials, may go to a granted worker task.

`worker-daemon` and `nested-worker-delegation` are not in `openspec/specs` yet. The addition to the approval question of nested is a requirement of `worker-agent-home-sync`, so archiving it does not need those specs.

## Impact

- Code:
  - `packages/server/src/worker/worker-grants.ts` (new, or present from `add-worker-model-subscription`).
  - `packages/server/src/worker/agent-home/` (new): `home-bundle.ts`, `config-sanitize.ts`, `memory-proposals.ts`, `hermes-files.ts`, `history-index.ts`, `history-return.ts`, routes.
  - `packages/server/src/worker/` (worker device rows, spawn policy), `packages/server/src/session/session-scanner.ts` (skip returned folders).
  - `packages/shared/src/` (`worker-protocol.ts`, `browser-protocol.ts`, `route-tiers.ts`).
  - `packages/worker/` (home folder, mounts, history cache, memory upload).
  - `packages/client/` (Settings › Workers, "Run on", approval, session card, review dialog).
- APIs, all new and additive:
  - Worker bearer, own task only: `GET /api/worker/tasks/:taskId/home`, `PUT …/memory`, `POST …/sessions/plan`, `GET …/sessions/file`.
  - Operator: `PUT /api/worker-devices/:id/grants`, `GET /api/worker-tasks/:taskId/memory`, `POST /api/worker-tasks/:taskId/memory/decide`.
  - `/ws/worker`: field `worker_hello_ack.grants` and frame `worker_grants`.
  - The server starts to send the existing bridge frame `transcript_request` to task sessions.
- State:
  - Host: optional `grants` on rows of `worker-devices.json`; `~/.pi/dashboard/workers/memory/<taskId>.json`; `~/.pi/agent/sessions/worker--<taskId>/`; accepted memory in hermes' own files.
  - Worker: `<workerHome>/homes/<taskId>/`, `<workerHome>/history/`.
- Dependencies: no new package. Memory needs `pi-hermes-memory` inside the container, which `add-worker-extension-provisioning` delivers.
- Depends on `add-remote-worker-delegation` and `add-nested-worker-delegation` (task policy).
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/remote-workers.mdx (created by `add-remote-worker-delegation`)
- Docs: packages/docs-site/src/content/docs/flows-subagents/nested-worker-delegation.mdx (created by `add-nested-worker-delegation`)
- Docs: packages/docs-site/src/content/docs/sessions/session-list.mdx
- Docs: screens
- Docs: catalog

## Discipline Skills

- **`security-hardening`**: personal data leaves the host; memory and transcripts from an untrusted container come back.
- **`doubt-driven-review`**: grant names, new routes and frames, writes into the operator's memory files, the folder name of returned sessions.
- **`performance-optimization`**: history of 5 GB in 5,000 files, start-time budget.
- **`observability-instrumentation`**: new routes and transfers.
