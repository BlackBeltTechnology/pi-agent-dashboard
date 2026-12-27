# Proposal

## Why

`add-remote-worker-delegation` runs a session in a container on a worker machine. The dashboard then shows the chat, but not the project: the session's folder, processes and ports are not on the dashboard host, so the file viewer, search, changes view, terminal and web preview are hidden. When the session ends it cannot be continued. This change makes these features work for delegated sessions, without giving the container or the worker any access to the dashboard host.

## What Changes

- **Files, search and changes** of a running delegated session work in the existing panels. They are read-only.
- **Terminals**, as a tab and in the chat, open a shell inside the task container.
- **Web previews** of a server that runs inside the container open in the existing preview panel. They never reach a port of the dashboard host.
- **Continue and fork**: an ended delegated session can be continued, and a running one forked. Both start a new task with the returned commits and the conversation so far, on the same worker or, if the user chooses so, on another one.
- **Force kill** of a delegated session stops its task. Today it would only close the connection while the container keeps running.
- **Conversation history** of delegated sessions is fetched and kept by the server. The store for it exists, but the server never asks for the content.
- **How it works:** every operation runs inside the task container as the agent's user. The worker daemon only starts one fixed helper and passes bytes through a new ticketed socket `/ws/worker/stream/:streamId`. The daemon does not open the agent's files.
- **Clear limits:** any other feature that needs the session's folder answers `worker_unsupported`, and the panel says why.
- Performance: opening a small file ≤ 400 ms, terminal echo ≤ 100 ms, first search result ≤ 1 s (p50, local network).
- Mockup: openspec/changes/add-worker-session-broker/mockups/2026-12-27-worker-session-panels (in this change)

Non-goals:
- Changing files from the editor, and git actions (commit, branch, stash) on the delegated session. The agent or a terminal can do both; returned work is reviewed as in the core change.
- Files, terminals and previews of an ended session.
- Opening the same session again under the same id, and keeping containers or folders for that.
- Taking uncommitted files along when a session is continued. The user is told about them first.
- Fork from an earlier message.
- Vault values and sudo passwords for delegated sessions. The core change refuses them, and this change keeps that.
- Office, e-mail, AsciiDoc and HTML-file previews, approximate file-name search, and sites that must know their public base path.
- OpenSpec, flows, knowledge base, CodeGraph and automation panels for the task's folder, and access for plugins.
- A new session "in the same folder" from a delegated session. Agents use the `delegate` tool of `add-nested-worker-delegation`.
- Full-size view of images attached to the chat of a delegated session, when only a reduced copy is stored.
- "Open in system", tools of the worker's operating system, and moving a running session between machines.

## Capabilities

### New Capabilities
- `worker-session-broker`: access from the dashboard to the files, shell and local web servers of a delegated session through its container, the socket and limits for it, the kept conversation, and the default refusal of everything else.

### Modified Capabilities
- `force-kill-handler`: a force kill of a delegated session stops its task.
- `session-diff-extraction`: for a delegated session, git runs in the task container.
- `editor-file-search`: content search for a delegated session runs in the task container.
- `live-server-preview`: a local port of a delegated session means the port inside its container.
- `terminal-emulator`: terminals of a delegated session run in the task container.
- `session-resume`: a delegated session is continued or forked as a new task.
- `shared-protocol`: `resume_session` gets two optional fields; `resume_result` for a continued delegated session leads to a new session id.
- `auto-resume-on-prompt`: a prompt to an ended delegated session continues it as a new task.
- `fork-from-message`: not offered for delegated sessions.
- `change-summary-table`: the preview of a changed file works for delegated sessions.

## Impact

- Code:
  - Server, new in `packages/server/src/worker/`: `worker-session-access.ts`, `worker-session-streams.ts`, `worker-transcript-fetch.ts`, `continue-worker-session.ts`.
  - Server, changed: `routes/file-routes.ts`, `routes/grep-routes.ts`, `routes/session-routes.ts`, `routes/live-server-routes.ts`, `session/session-diff.ts`, `session/session-api.ts`, `browser-handlers/terminal-handler.ts`, `browser-handlers/session-action-handler.ts`, `terminal/terminal-manager.ts`, `live-server/live-server-manager.ts`, `live-server/live-server-proxy.ts`, `live-server/preview-pool.ts`, `live-server/preview-dispatch.ts`, `event-wiring.ts`, `server.ts`, `auth/ws-ticket.ts`, `session/remote-transcript-store.ts`, `pairing/browser-gateway.ts`.
  - Shared: `packages/shared/src/worker-protocol.ts`, `route-tiers.ts`, `browser-protocol.ts`, `live-server.ts`.
  - Worker: `packages/worker/src/session-streams.ts`, `packages/worker/assets/session-helper.cjs`, the entry script of the core change.
  - Client: `components/editor-pane/*`, `components/diff/DiffPanel.tsx`, `components/terminal/InlineTerminalCard.tsx`, `components/session/SessionHeader.tsx`, `lib/session/session-menu-items.ts`, `components/shell/MobileActionMenu.tsx`.
- APIs, all additive: frames `worker_open_stream` and `worker_stream_refused`; hello capability `sessionStreams`; socket `/ws/worker/stream/:streamId` (scope `worker`); worker route `GET /api/worker/tasks/:taskId/history`; optional `anyWorker` and `acceptLeftover` on `resume_session`; optional `history` and `startSha` on `worker_spawn` and `taskDir` on `worker_task_status`; error codes `worker_offline`, `task_not_running`, `worker_unsupported`, `worker_busy`, `worker_timeout`, `worker_bad_reply`, `terminal_unavailable`, `invalid_pattern`, `stop_not_confirmed`, `resume.task_not_ended`, `resume.no_history`, `resume.leftover_unconfirmed`, `resume.in_progress`.
- State: optional `continuedFrom` and `taskDir` on a task record; transcripts of delegated sessions in the existing store. Nothing is kept on the worker after a task ends.
- Dependencies: none new. The container image needs `node`, `git`, `rg` and `node-pty`, which the default image has.
- Security: the container and the worker are untrusted. Their answers are never used as a host path, port or process. A worker gets no stream for a task of another worker.
- Rollback: deploy the previous server; the panels disappear and continued tasks are ordinary tasks.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/remote-workers.mdx (created by the core change)
- Docs: packages/docs-site/src/content/docs/sessions/rename-resume-fork.mdx
- Docs: packages/docs-site/src/content/docs/sessions/start-stop-sessions.mdx
- Docs: packages/docs-site/src/content/docs/tools/terminal.mdx
- Docs: packages/docs-site/src/content/docs/tools/editor.mdx

## Discipline Skills

- **`security-hardening`** — shell, file and port access to an untrusted container; a new worker socket; browser input that names paths and ports; a preview of untrusted content.
- **`doubt-driven-review`** — public surface that is hard to change: the two frames, `/ws/worker/stream/:streamId`, the history route.
- **`performance-optimization`** — latency budgets, back-pressure for shells and large files.
- **`observability-instrumentation`** — a new socket and a new worker route need logs with outcome and duration.
