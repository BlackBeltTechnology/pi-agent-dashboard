# Design

## Context

See proposal.md (Why). Builds on `add-remote-worker-delegation` (core). Facts this change relies on:

- Core D3: a delegated session has the cwd `worker:<workerId>/<taskId>`. It is a name, not a path. The bridge connects on `/ws/worker/bridge/:taskId` with a frame allowlist. `sessionFile` and `pid` are dropped. The session has an immutable `workerTaskId`.
- Core D5, D5b: a worker bearer works only under `/api/worker/`, for that worker's own tasks, and requests that carry it never follow a redirect.
- Core D10: a task has an owner. `stopped` and `failed` are final. The task folder is deleted after the final return was acknowledged, unless work is left over.
- Core D14: the client hides host-folder actions on these sessions. This change makes a part of them available.
- Core D15: a container has no route out except its relay and the egress proxy.
- Core D18: the daemon never runs git on a repository the agent can write. It uses a container for that.
- Nested D4, D7, D8 (`add-nested-worker-delegation`): publish fields are inherited, idle children stop after five minutes, a policy is never widened.

Facts from the current code (`packages/server/src/` unless the path says otherwise):

- `routes/file-routes.ts:480` (`gateReadPath`, used by `/api/file` at `:793`) and `:1027` (`admitFileCwd`), `routes/grep-routes.ts:58` and `routes/session-routes.ts:418` take a `cwd` or session and read the host's disk.
- `browser-handlers/terminal-handler.ts:108` refuses a `cwd` that is not absolute. `handleOpenInlineTerminal` (`:147`) has no such check and starts a host shell in the session's recorded cwd.
- `terminal/terminal-manager.ts:194` holds an `IPty` per terminal, and only `write`, `resize`, `kill`, `onData`, `onExit` and `pid` of it are used. `TerminalSession` is a data type, not an interface to implement. Output goes to the browser without a look at `bufferedAmount` (`:366`).
- `live-server/live-server-manager.ts:129` finds a target by host and port only. All three preview entry points forward with `reply.from("http://127.0.0.1:<port>…")` (`live-server/live-server-proxy.ts:387`, plugin registered at `:441`, `live-server/preview-pool.ts:239`, `live-server/preview-dispatch.ts:213`). WebSocket upgrades use `net.connect` (`live-server-proxy.ts:585`).
- `browser-handlers/session-action-handler.ts:660` and `session/session-api.ts:501` refuse to resume a session of another device (`decideResume`, `session/session-origin.ts:111`).
- `forceKillSession` (`session-action-handler.ts:1418`) without a pid (`:1443`) closes the socket and reports success. A delegated session has no pid, so today its container would keep running and reconnect.
- `session/remote-transcript-store.ts:106` keeps transcripts of remote sessions, and `event-wiring.ts:2434` stores `transcript_chunk` frames. The bridge sends a chunk only as the answer to `transcript_request` (`packages/extension/src/bridge-handlers/dispatch.ts:99`), and no code in `packages/server/src` sends that request. **The store therefore stays empty today.** A request without a cursor answers `restarted: false` (`packages/extension/src/transcript-backfill.ts:68`).
- `pi --fork <file>` starts a new session in the current folder from any session file (`forkFrom`, pi 1.11.0 `dist/main.js:317`). `pi --session <file>` ends with an error in rpc mode when the folder named in the file does not exist (`dist/main.js:611-629`).
- `docker/Dockerfile:31` installs `ripgrep`, and the image contains the server package with `node-pty` (`packages/server/package.json:114`).

Measured on OrbStack (Docker 29.8.2, `node:26-bookworm-slim`, no network, no capabilities, uid 1000): `docker exec -i … node -e 0` p50 45 ms, max 113 ms. A shell started by `node-pty` in the container behind plain pipes: echo p50 1.5 ms, resize worked, the shell ended when stdin closed. Undici 7.29.0 and `@fastify/reply-from` 12.6.4 accepted a `connect` function that returns a plain `Duplex` for a made-up host name.

## Goals / Non-Goals

**Goals:**
- Files, search, changes, terminals and web previews of a running delegated session work from the dashboard.
- An ended delegated session can be continued, also after its container and folder are gone.
- Nothing that a container or a stolen worker token reports is ever used as a path, port or process on the dashboard host.
- The daemon never opens the agent's files itself.
- Local sessions behave exactly as before.

**Non-Goals (design-level):**
- No access to files of an ended task. The returned commits are reviewed with core D11.
- No general tunnel: only loopback ports inside the task's own container.
- No keeping of containers or folders for a later resume.

## Architecture

```mermaid
flowchart LR
    UI["Browser"]
    subgraph Host["Dashboard server"]
        G{"cwd or session of a task?"}
        LOC["existing code"]
        NO["worker_unsupported"]
        SC["worker-session-streams: owner, limits, stream ids"]
        PX["preview proxy, terminal manager"]
    end
    subgraph W["Worker machine"]
        D["daemon: op table, exec, byte pipe"]
        subgraph C["Task container (untrusted)"]
            H["session-helper (agent user)"]
            F[("task folder, shell, loopback ports")]
        end
    end
    UI --> G
    G -->|no| LOC
    G -->|"yes, supported"| SC
    G -->|"yes, other"| NO
    PX --> SC
    SC -->|"worker_open_stream on /ws/worker"| D
    D -->|"/ws/worker/stream/:streamId (worker ticket)"| SC
    D -->|"exec -i"| H
    H --- F
```

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant D as Worker daemon
    participant H as Helper in the container
    B->>S: GET /api/file?cwd=worker:w1/T&path=a.ts
    S->>S: tier, task owner, task running, limits
    S->>D: worker_open_stream {T, streamId, op: read}
    D->>S: POST /api/worker/ticket, then upgrade /ws/worker/stream/streamId
    S->>S: same worker, same task, once, within 10 s
    D->>H: exec -i session-helper read
    S->>H: one line with the arguments
    H-->>S: one line with the result head, then bytes
    S-->>B: same response shape as a local file
```

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant D as Worker daemon
    participant C as New container
    B->>S: resume_session {sessionId of ended task T}
    S->>S: owner, transcript kept, checks of delegateToWorker()
    S->>D: worker_spawn {T2, snapshot = returned head of T, history: true}
    D->>S: GET bundles, GET /api/worker/tasks/T2/history
    D->>C: pi --fork <history file>
    C-->>S: session_register, new session linked to T2
    S-->>B: resume_result, the new session opens
```

## Decisions

### D1 Every operation runs inside the task container (durable)
- Context: the agent can write the task folder at any time. A file read by the daemon would need protection against swapped folders, links, pipes and devices on each operating system, and git must not run there at all.
- Choice:
  - One script, `session-helper`, is mounted read-only into the container next to core's entry script. The daemon starts it with `exec -i` as the agent user, once per operation, and connects its stdin and stdout to a stream (D2).
  - The daemon has a fixed table of seven operations: `read`, `list`, `stat`, `grep`, `changes`, `term`, `port`. It passes the operation name and nothing else on the command line. Arguments travel inside the stream. The daemon does not read them.
  - The helper resolves real paths and serves only regular files and folders below the task folder. This keeps the viewer to the project. It is not the security boundary: the agent runs as the same user and can change the helper's behaviour. The boundary is the container.
  - Everything that comes back is untrusted. The server checks the head line against a schema, caps sizes, and gives file content the same headers as a local file of unknown origin (`RAW_SANDBOX_CSP`, `routes/file-routes.ts:153`).
- Consequence: a link to the mounted secrets file or to the cache is refused by the helper. If the agent defeats that, the user sees something the agent could already print.
- Rejected: file access by the daemon (needs safe opens per platform and leaves races); a permanent helper per task (about 45 ms saved, but needs request numbering and supervision); the runtime's HTTP API (a second way to talk to the runtime).

### D2 One stream per operation, opened by the worker (durable)
- Context: the worker dials out. Core uses one socket per task bridge for the same reason.
- Choice:
  - The server sends `worker_open_stream {v, taskId, streamId, op}` on `/ws/worker`. The daemon mints a normal `worker` ticket and opens `/ws/worker/stream/:streamId`. If it cannot start the operation it sends `worker_stream_refused {v, streamId, code}`.
  - The upgrade is decided like core's task bridge path: only by a `worker` ticket, before `authorizeWsUpgrade`. The server also checks that the stream id is a random UUID it issued, was not used, is not older than 10 s, and belongs to this device, token generation and task, and that the task runs. Every refusal looks the same.
  - Revoking or renewing the worker, the end of the task, or the loss of the control socket closes its streams.
  - A stream carries bytes. The server sends the arguments as a first JSON line. `read`, `list`, `stat`, `grep` and `changes` answer with one JSON line and then raw bytes. `port` is raw both ways. `term` gets framed input (data or resize) and answers raw.
  - The daemon advertises `sessionStreams: 1` in its hello. It covers everything of this change that needs the worker, also `startSha` and `history` (D9). Without it the server answers `worker_unsupported`, and a continue or fork never chooses that worker.
  - The container's relay does not change. It refuses this path like any other.
- Limits: per task 8 short operations, 4 terminals and 16 preview connections at a time, per worker 128 streams. Further short operations and preview connections wait up to 5 s, then `worker_busy`. A frame is at most 256 KiB. Both sides stop reading while more than 1 MiB waits to be sent.
- Each short operation has one deadline that starts with the request and includes waiting and opening: 10 s for search, as locally, 20 s for the others, then `worker_timeout`. Text answers are capped at 10 MiB.
- A raw file read has 20 s until its head line. After that it may take as long as the browser needs. It ends when the size from the head line is reached, when the browser leaves, or when the server is ready to read and gets no byte for 30 s. Time in which the browser does not read does not count, so a paused video goes on.
- The main listener closes a silent socket after 10 s (`MAIN_CONNECTION_TIMEOUT_MS`). Requests that wait for a worker, and a REST force kill, lift this for their duration, as `access/hold-request.ts` does.
- Core D2 keeps bulk bytes off `/ws/worker`, so that control frames are never held up. This holds here too: each operation has its own socket with its own back-pressure. Bundles and history stay on HTTP.
- Rejected: result frames on `/ws/worker` (bulk on the control channel); separate HTTP routes for large bodies (a second path for the same bytes).

### D3 One place decides about `worker:` cwds
- Choice: `packages/server/src/worker/worker-session-access.ts` maps a session with a `workerTaskId`, or a cwd that starts with `worker:`, to its task. The caller must own the task (core D10); else the answer is that for an unknown folder. No other form of a worker path is accepted.
- A request hook looks at every string in the path parameters, the query and the parsed JSON body, under any name and in arrays. A value that as a whole has the form `worker:<workerId>/<taskId>`, alone or followed by a path, is refused with `worker_unsupported`. The exceptions are one single `cwd` field on a route of the list below, and free text: `q`, `text`, `prompt` and `content`, which no route uses as a path. New routes and plugin routes (some call the field `repo` or `worktreePath`) are covered without a change.
- The same check runs in the browser gateway before a WebSocket message is dispatched. Only `create_terminal` and `open_inline_terminal` may carry such a cwd, in their `cwd` field. `watch_files`, `openspec_get`, `openspec_refresh`, `openspec_bulk_archive` and `spawn_session` get their normal error with `worker_unsupported`. The value never reaches `path.resolve`.

| Route | Tier, unchanged (`packages/shared/src/route-tiers.ts`) | Operation |
|---|---|---|
| `/api/file`, `/api/file/raw`, `/api/file/digest`, `/api/file/exists`, `/api/file/tree`, `/api/session-file` | observe | `read`, `stat`, `list` |
| `/api/file/resolve-mention`, `/api/file/resolve-mentions` | observe | `stat` for exact paths, one call per batch, no fuzzy search |
| `/api/grep` | observe | `grep` (`rg --no-config --no-follow`, caps and timeout of the local search) |
| `/api/session-diff` | observe | `changes` |
| `POST /api/live-server/start` | operate | `port` |
| `create_terminal`, `open_inline_terminal` (WebSocket) | operate | `term` |

- The session folder is the task folder plus core's `cwdRel`, where pi was started. Relative paths, the tree, search and new shells start there, as for a local session in a subfolder. The daemon sets it as the working folder of the `exec` from its own task state. The helper accepts any real path below the task folder, so other files of the repository open from the chat and the changes view.
- One line: a path in a request may be relative or start with the task folder as the agent sees it, so links in the chat work. The worker reports that folder once in `worker_task_status`; the server stores it as text for shortening names and never uses it as a path.
- Open files stay current without `watch_files`: for a delegated session the client asks `/api/file/digest` for the visible file every 5 s and after each finished tool call, and not while the tab is hidden.
- Rejected: teaching `originOf` about tasks (a security check with many callers).

### D4 Files are read-only
One line: write routes answer `worker_unsupported` and the editor opens these files without save, because the agent and a terminal can already change them and a write path would need conflict handling through a container that may be hostile.

### D5 Changes view
- `changes` returns, in one call, porcelain status, numstat, the batched `git diff HEAD` with the byte limit of the local path (5 MiB), and up to 200 untracked text files of at most 256 KiB, together at most 4 MiB; further ones are listed without content. The whole answer stays below the 10 MiB of D2. The 1 MiB limit of core D18 is for the daemon's own git calls, whose output it reads. This output is only passed on.
- Its status part also covers the whole repository with deletions, the stash and other local branches, as names only. The changes view uses the part of the session folder; D9 uses all of it. Git runs in the container's session folder as the agent user, with paths and scope as for a local session in that folder, without external diff, textconv, pager and fsmonitor.
- `buildSessionDiff` (`session/session-diff.ts:740`) gets these results as an input. When they are given it makes no file or git call on the host, also not `safeMtime` and `existsSync`. The existing cache cannot be used, because its key needs git on the host. Instead requests for one task that arrive together share one call, and the result serves later requests for 5 s, unless a tool call started or ended meanwhile.
- When the container cannot answer, the list built from session events is returned with a code. The events are on the server.

### D6 Terminals keep the existing manager
- `TerminalManager.spawn` takes an optional object with the used part of `IPty`. For a task that object is backed by a `term` stream. Its `pid` is always undefined and the container's pid is never sent: on Windows `TerminalManager.kill` ends the process tree of any numeric pid. Closing the tab closes the stream. Replay, naming, limits, owner and the browser path `/ws/terminal/:id` stay the same.
- In the container the helper starts the login shell with the image's own `node-pty`, so the worker package needs no native module and no terminal of its own. An image without it answers `terminal_unavailable`.
- The branch comes before the cwd checks in both handlers, and a task terminal is not written to the host's folder order.
- While a browser holds more than 1 MiB of unsent output, the server stops reading the stream.
- When the stream ends, the terminal ends, as when a shell exits. There is no re-attach. The transcript of an inline terminal is kept as today.
- An open terminal does not keep a child task alive (nested D7) and does not delay a stop.
- Limit: the agent runs as the same user and can read what is typed. The docs page says not to type passwords there.
- Rejected: `docker exec -t` (needs a terminal on the worker side); re-attach after a lost stream.

### D7 Previews reach the container by name, not by a local port (durable)
- Context: a host port that forwards to the container would be a local web origin with content from an untrusted container. The dashboard trusts local origins (`live-server/live-server-manager.ts:16-19`).
- Choice:
  - `POST /api/live-server/start` with the `sessionId` of a task creates a target with that `workerTaskId`, in memory only. Targets are matched by task and port, so port 5173 of a container never becomes port 5173 of the host. The rule against the dashboard's own ports protects the host, so it does not apply to a port of a container, which is never opened on the host. The target is not returned by `getByPort` and `list`.
  - The three proxy registrations get one shared `connect` function. The upstream name `<taskId>.worker.invalid` opens a `port` stream, everything else connects as before. Only the forwarder can create that name. `.invalid` never resolves, so a mistake fails instead of reaching a host. The WebSocket upgrade uses the same function.
  - The `Host` header stays `127.0.0.1:<port>`. Capability, sandbox, CSP and cookie rules are untouched. Mint and use of a capability also check the task's owner. The end of the task removes the target and its capabilities.
  - The client sends `sessionId` for every preview that starts in a delegated session, also for a port typed by the user (`LiveServerViewer.tsx:108` sends it only for declared servers today). The answer marks the target as `workerTarget: true`. For such a target `LiveFrame.tsx:224` must not build its direct `http://localhost:<port>` link for a local operator, since that opens the user's own machine; "open" uses the proxied address.
  - A site that must know its own base path (preview tier 5) is not supported: it needs bridge frames that core D3 refuses.
- Rejected: a listener on the host's loopback; publishing container ports (against core D15 and does not reach servers bound to loopback).

### D8 The server fetches the transcript of a delegated session (durable)
- Context: the store exists, but nothing asks for the content (Context). Core D3 relies on it, and D9 needs it.
- Choice: for sessions with a `workerTaskId` the server sends `transcript_request` after each accepted register and after each `agent_end`, 256 KiB at a time until the end of the file. One request is open per session, with a 30 s timeout. The cursor is held in memory. A transfer from the beginning (no cursor, or the bridge answers `restarted: true`) is written to a second file and replaces the stored one in one step when its end is reached. Until then, and when it fails, the old content stays. `remote-transcript-store.ts` deletes first today, so it gets this mode. A chunk that nobody asked for is dropped.
- Before a requested stop the server fetches the rest for up to 5 s, then sends `worker_stop`. After a crash the transcript ends with the last finished turn.
- Scope: only delegated sessions. Other remote sessions stay as they are.

### D9 Continue and fork are a new task (durable)
- Context: core deletes the container and the folder when a task ends, and a final state stays final. The kept transcript and `refs/worker/<id>` on the host outlive both. pi refuses to open a session file whose folder is gone, and supports `--fork` into another folder.
- Choice:
  - `resume_session` (`continue` or `fork`) and the REST twin go to `continueWorkerSession()` before `decideResume` when the session has a `workerTaskId`. It needs the task's owner, the existing `control` tier, a stored transcript and the task record. `continue` needs an ended task (`resume.task_not_ended`); `fork` also works while it runs or is `lost`. A session that is not the newest of its task can be continued too: it uses its own transcript and the task's returned state.
  - It uses `delegateToWorker()` with all its checks, including the folder policy and a free slot.
  - The new task keeps the snapshot of the source task and starts at its last returned commit: `refs/worker-snap/<new>`, `refs/worker-base/<new>`, `publishFrom`, `publishOnto` and `sourceBranch` are copied, and `refs/worker/<new>` is set to the returned commit. A continue also copies `pushBranch` and core D11's last published source and result, so a second push goes on from the first and a rewrite is noticed as `history_rewritten`. A fork copies neither and gets a branch name of its own, because source and fork would overwrite each other's branch. The snapshot bundle also holds that commit as `refs/worker-start/<new>` and is built whenever the start differs from the base, also for a task from `baseRef`. The agent's branch starts there (`worker_spawn.startSha`). Core's leftover check leaves this one ref out, else every rewrite would count as unreturned work. So the agent may amend or squash its earlier commits, core's return check and publishing work without a change, and the user's uncommitted files stay out of the shared cache and out of a push. A snapshot of the returned commit was rejected: core would refuse every return after such a rewrite.
  - The owner is copied. What the task may use depends on what the source stored, not on its place in a tree. A source with `restricted: true` or a narrowed `policy` (`add-nested-worker-delegation`), also one that was detached or continued before, passes both on, cut with the target worker's policy. Only workers that qualify under nested D8 are chosen; else `policy_not_satisfiable`. Every other source is a new delegation: it gets the network list and keys of the worker it runs on. That can be another worker only after the user's choice, and the client then says that this worker's keys are used.
  - A continued child becomes a root of its own in the tree: it no longer reports to its parent and does not stop when idle. The client says so.
  - One continue per source session at a time: the guard is keyed by the session id and ends when the new session registers or the start fails, not by a register with the same cwd. A second request gets `resume.in_progress`; a second prompt in that time stays in the composer.
  - The server copies the transcript for the new task before the start (`~/.pi/dashboard/workers/history/<new>.jsonl`, 0600) and deletes the copy when the task ends or its start fails; at server start it deletes copies without a live task. The history route takes a task id and never a path, so the rules for file routes on dashboard state do not change. Later changes to the source session, or its removal, have no effect.
  - The daemon downloads the transcript from `GET /api/worker/tasks/:taskId/history` (worker bearer, own task, no redirect), stores it as a read-only file outside the task folder, readable for the agent user, and starts pi with `--fork`. The file goes with the task.
  - pi gives the session a new id. The ended session stays as it was. This also keeps core's rule that a session id belongs to one task. For both modes the client learns the new id the way it does for a local fork and opens it. The existing requirements say that continue keeps the id; the deltas for `session-resume` and `shared-protocol` add the exception.
- A prompt sent to an ended delegated session goes the same way (`handleSendPrompt`, `session-action-handler.ts:411`), with the prompt as the first prompt of the new task. When an answer from the user is needed first (work left behind, another worker), nothing starts, the text stays in the composer and the client opens the dialog.
- The same worker is used. If it is offline or full, the answer is core's `worker_unavailable`, and the client offers "Continue on another worker", which sends `anyWorker: true`. The project is never moved to another machine without that choice.
- **Retention rule:** a worker keeps nothing for a later continue. Core's rules for the task folder stay as they are. A session can be continued while its task record, its returned refs and its transcript exist, which is until the user removes the task.
- Work that was not returned is not part of the new task (user decision). The server enforces that the user knows: when there is such work, or it is unknown, every entry point answers `resume.leftover_unconfirmed` with at most 200 names or `unknown: true` and a digest of that answer. It starts only when the request is repeated with `acceptLeftover: "<digest>"`; another value answers again, as in core D11. For an ended task the names are core's `leftover` list. Commits whose return failed (`return_failed`) count as such work, and a task that ended without the check counts as unknown. For a fork of a running task the names come from the whole-repository part of `changes` (D5), and the text says that commits since the last return are missing too. When the stored conversation does not reach the end of the session (D8), the server gives the same answer with `historyIncomplete: true`, also when no work was left behind, and the client says that the last messages may be missing. The folder stays on the worker until the user discards it.
- Fork from an earlier message (`entryId`) is refused with `worker_unsupported` and hidden.
- Rejected: restarting the same task (needs a way out of a final state, kept folders, a counter on every message and a retention time); copying the session file from the worker (gone after a crash of the machine).

### D10 Force kill stops the task
One line: `forceKillSession` branches on `workerTaskId` before it looks at a pid and requests core's task stop, which ends the container first and still returns the commits; it answers success only when the task ended, `worker_offline` with the stop stored when the worker is away, and `stop_not_confirmed` when the stop timeout passes. Every other server-side end of a delegated session (idle reaper, session caps, end of an automation) uses the same task stop, since there is no host pid to signal. A shutdown of the dashboard leaves tasks running, as core does. In the last two cases the session shows the state that core gives the task (`lost` or stopping), and its socket is closed by the end of the container, not by the server.

### D11 Observability
One line: one log line per stream with worker, task, operation, user, outcome, duration and bytes, and one per continue with both task ids; never a path, an argument, file content or keystrokes.

### D12 The client never builds a host path from a `worker:` cwd
- Context: `fileKind()` throws for a path that is not absolute (`packages/shared/src/file-kind.ts:323`), and the client joins the session cwd with a relative path before each call. With `worker:<id>/<task>` the shipped components crash. Paths below are in `packages/client/src/`.

| Use of the cwd | Callers |
|---|---|
| `fileKind` on the joined path: crash | `components/split/SplitWorkspaceContext.tsx:313`, `:357`, `:417`; `components/editor-pane/EditorFileTree.tsx:385`, `viewer-registry.tsx:88`, `MarkdownViewer.tsx:42`, `EditorPane.tsx:307`; `components/diff/DiffFilePreview.tsx:85`; `components/canvas/useOpenCanvasTarget.ts:34` |
| "Copy full path" and titles show the internal value | `EditorFileTree.tsx:182`, `DocumentBar.tsx:96`, `:176`; `lib/util/link-origin.ts:36` |
| Image and link folder: the joined value is sent as a path | `MarkdownViewer.tsx:125`; `components/preview/MarkdownPreview.tsx:56`, `FilePreviewOverlay.tsx:196`, `resolve-relative-link.ts:45`, `:63` |
| An absolute path from the chat is not recognised as inside the project | `lib/util/normalize-path.ts:28`, used by `ChatView.tsx`, `FileLink.tsx`, `MentionPicker.tsx`, `DiffViewer.tsx`, `file-handler-claims.ts` |
| Last part of the cwd as a name: shows the task id | `lib/session/session-display-name.ts:12`, `session-grouping.ts:344`; `lib/nav/document-title.ts:4` |
| Git requests with the session cwd: refused by D3, so not sent | `components/session/SessionCard.tsx:519` (`/api/git/status`), `:661` (`/api/git/branches`) |

- `/api/git/head` is not in the list: only `WorktreeSpawnDialog.tsx:168` calls it, with a host folder. The file tree makes no git request.
- Choice: one new module, `lib/session/session-path.ts`, replaces the nine private copies of `absOf`. For a delegated session it gives the file kind by calling the shared `fileKind()` with `/` and the file name, since only the name counts, and for a host session with the joined path as today, so there is no second classifier; the full path for display; and the base for links and for shortening. For a delegated session, full path and base use the task's `taskDir` plus `cwdRel`, which the owner's task update carries, and the relative path while it is unknown. Names use the source folder (`task.hostCwd`). Requests keep the `worker:` cwd with a relative path. Host sessions get the same values as before.
- Rejected: letting `fileKind` accept relative paths (hides the same mistake on the server); a made-up absolute cwd in the client (could reach a host route).

## Failure modes

| Failure | Behaviour |
|---|---|
| Worker offline | `worker_offline` at once, open streams end. The panel offers a retry. |
| Task ended | `task_not_running`. The panel points to the returned work and to Continue. |
| Old worker | `worker_unsupported`; the panels say that the worker needs an update. |
| Helper killed or changed by the agent | Bad head line or early end → `worker_bad_reply`. No other effect. |
| Endless output | Cut at the cap, helper ended. |
| Too many operations | `worker_busy`; the panel says that the session is busy and offers a retry. A preview shows the same sentence as its page. |
| No answer in time | `worker_timeout`, for a search with HTTP 504 as locally; the panel offers a retry. |
| Search pattern refused by `rg` | HTTP 400 `invalid_pattern`; there is no second search engine in the container. |
| Preview port closed | The stream ends, the preview shows the existing "bad gateway" state. |
| Server restart | Streams, terminals and preview targets are gone, as for local terminals. Tasks go on. |
| Transcript transfer breaks off | The older stored content stays and can be continued. |
| Transcript missing or too large | Continue is not offered; the server answers `resume.no_history`. |
| Repository moved or refs deleted | Core's error for a new delegation. |

## Risks / Trade-offs

- [A stolen worker token answers for its tasks with false files, shells or pages] → it can already do that for the session itself. It gets no stream for another worker's task and no host access.
- [An operator types a secret into a shell the agent can watch] → documented; no technical barrier inside one container.
- [Each operation starts a process, 45 ms and one place in the container's process limit] → limits in D2; a permanent helper can replace this later without a protocol change.
- [A page with many files opens many connections] → keep-alive, 16 connections, the rest wait.
- [The whole transcript crosses the network and stays on the server] → same data the server already shows; existing cap of 256 MiB per session.
- [Continuing does not carry uncommitted files] → named before the start. A follow-up can return them as a commit.

## Migration Plan

- Order: after core. No change to `add-nested-worker-delegation` is needed. `add-worker-agent-home-sync` refers to the removed decisions of this change (per-task sessions folder, vault over relay, kill steps) and must be adapted before it is built.
- State: task records get optional `continuedFrom` and `taskDir`. New are the transcript copies in `~/.pi/dashboard/workers/history/`.
- Compatibility: old workers and old servers keep working; the panels are unavailable. The new fields in `worker_task_status`, `worker_spawn` and `resume_session` are optional. The bridge is unchanged.
- Rollback: deploy the previous server. The panels disappear, continued tasks are normal root tasks and still publish correctly. Delete `~/.pi/dashboard/workers/history/`; an older server does not know it.

## Seams under test

- `worker-protocol.ts` codec — catches the two new frames and the operation list.
- Stream upgrade (core's ticket and upgrade seam) with a scripted worker — catches owner, single use, expiry, revocation, limits.
- Existing routes through Fastify `inject` with a scripted worker — catches response shapes, owner rule, default refusal, unchanged local answers; misses a real container.
- `session-helper` as a child process on temporary folders (new: the only code that opens agent files) — catches links, special files, caps, git options, shell and resize.
- Worker daemon against a fake server and the runtime adapter stub (core seam) — catches the operation table, pipe, back-pressure and cleanup.
- `TerminalManager` and the two terminal handlers — catches no host shell, limits, end of stream.
- Preview proxy with a scripted worker — catches that the host's port is never contacted, for HTTP and WebSocket.
- `resume_session` and `forceKillSession` handlers with temporary repositories — catches D9 and D10.
- Real container script `qa/tests/30-worker-container.sh` (core), extended — catches runtime behaviour and timings.
- Rendered dashboard with the scripted fake worker (core Playwright helper) — catches the visible states.

## Open Questions

- Whether podman's `exec -i` closes stdin of the helper as Docker does. Task 1.1 checks it first.
