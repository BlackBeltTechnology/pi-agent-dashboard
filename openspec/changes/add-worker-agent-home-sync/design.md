# Design

## Context

See proposal.md (Why). "Core" is `add-remote-worker-delegation`, "nested" is `add-nested-worker-delegation`. Both are written but not implemented.

Rules of core and nested this change builds on:

- Core D3: a task session's cwd is `worker:<workerId>/<taskId>`, its transcript lives in the server's own store, and it has a fixed `workerTaskId`. Vault frames are refused for tasks.
- Core D5: `/api/worker/*` takes only an active worker bearer and only for that worker's own tasks. Operator routes live elsewhere. D10: a task belongs to the user who delegated it.
- Core D13, D15: provider keys are local to the worker. A container reaches only its relay and the egress proxy.
- Core D18: what an agent can write is untrusted. The daemon does not process it outside a container.
- Nested D8: a task stores `policy {egress, grants}`. A child gets the intersection of its parent and its worker.

Facts from installed code. `HERMES/` is `~/.pi/agent/npm/node_modules/pi-hermes-memory/src/` (0.14.2), `PI/` is `node_modules/@earendil-works/pi-coding-agent/` (1.11.0).

hermes:
- Markdown is the source. SQLite is a search mirror, reconciled at session start for the global files and the current project (`HERMES/handlers/sync-markdown-memories.ts:1-4`, `HERMES/index.ts:385-405`). So the database needs no copy.
- It indexes `<agent-dir>/sessions` by itself, by folder, following links (`HERMES/index.ts:290-307`, `HERMES/store/session-discovery.ts:111-129,218-222`). The project of a session is the last part of the header's `cwd` (`HERMES/store/session-parser.ts:167-181`).
- Entries are separated by `\n§\n` (`HERMES/constants.ts:7`) and end with `<!-- created=…, last=…[, project64=…] -->` (`HERMES/store/memory-store.ts:1172-1195`).
- `STANDING.md` is put into every system prompt (`HERMES/store/standing-instructions.ts:1-21`, `HERMES/prompt-context.ts:55-61`). It is an instruction, not memory.
- Writers take a lease `mutation:<canonical path>` in `.pi-hermes-locks.sqlite`, two levels above the file, wait 5 s and treat it as stale after 300 s (`HERMES/store/markdown-mutation-lock.ts:8-18`; table in `HERMES/store/atomic-lock-coordinator.ts:383-392`). A running session reloads a changed file before its next write (`HERMES/store/memory-store.ts:1359-1366`).
- The project name is the basename of the repository root (`HERMES/project.ts:169-193`). A task has its own repository in `<workerHome>/tasks/<taskId>`, mounted at the same path, so in a container the name is `<taskId>`.
- The project folder also holds large recovery copies of `MEMORY.md` (120 MB on this host). Only exact file names may be sent.

pi:
- Sessions go to `sessions/--<cwd with separators as dashes>--/` (`PI/dist/core/session-manager.js:293-298`). `piSessionDirForCwd` mirrors this (`packages/shared/src/dashboard-paths.ts:103-108`). `PI_CODING_AGENT_SESSION_DIR` moves where a process writes (`PI/docs/environment-variables.md:82`).
- `pi --continue` takes the newest file in the folder of the cwd (`PI/dist/core/session-manager.js:1404-1412`). A returned session there would be continued on the host by accident.
- Instructions are read from the agent folder, then from every folder above the cwd; in one folder the first of `AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD` counts (`PI/dist/core/resource-loader.js:129-130,179-215`).
- `mcp.json` values may be `${NAME}` or `!command` (`PI/docs/mcp.md:84`).

Dashboard:
- The bridge answers `transcript_request` with whole lines of its own session file and a cursor that detects rewrites (`packages/extension/src/bridge-handlers/dispatch.ts:99-134`, `packages/extension/src/transcript-backfill.ts:28-35`). `RemoteTranscriptStore` keeps them unchanged, at most 256 MB per session (`packages/server/src/session/remote-transcript-store.ts:52,215-253`). No server code sends that request today; `add-worker-session-broker` D8 plans the same fetch.
- The session scan reads every folder below `sessions/` (`packages/server/src/session/session-scanner.ts:403-420`).
- `providers.json` counts as a credential file (`packages/shared/src/agent-credential-files.ts:21-26`). Secret patterns exist in `packages/shared/src/secret-patterns.ts`.
- The image has pi 1.11.0 (`docker/Dockerfile:137`).

Sizes on this host: `MEMORY.md` 0.3 MB, `USER.md` 0.2 MB, `failures.md` 3.8 MB, stored skills 0.2 MB; 4,959 session files in 459 folders, 5.3 GB, largest 171 MB.

## Goals / Non-Goals

**Goals:**
- A granted task has the operator's instructions, memory and history without a manual step.
- Nothing written by an agent on a worker changes the host's memory or an existing file by itself.
- A failed sync never stops a task; the task says what is missing.
- With warm caches the start gets at most 2 s longer.

**Non-Goals (design-level):**
- No SQLite transfer, no merge engine, no rollback journal.
- No sync between running tasks. A task sees the state of its start.
- No change to hermes, pi, context-mode or the bridge.

## Architecture

```mermaid
flowchart LR
    subgraph Host["Dashboard host"]
        AH[("~/.pi/agent")]
        SRV["server: grants, bundle, history index, proposals"]
        P["person reviews proposals"]
        RS[("remote transcript store")]
        SF[("sessions/worker--<taskId>/")]
    end
    subgraph W["Worker machine"]
        D["daemon"]
        HC[("history/ (shared)")]
        TH[("homes/<taskId>/")]
        C["container"]
    end
    AH -->|"home, memory (JSON)"| SRV --> D --> TH
    AH -->|"new bytes of sessions"| SRV --> D --> HC
    HC -->|read-only| C
    TH -->|"config read-only, memory writable"| C
    C -->|"memory files, read in a container"| D -->|proposals| SRV --> P -->|accepted entries| AH
    C -->|"transcript lines on its bridge"| RS -->|"at the end"| SF
```

## Decisions

### D1 One list of grants per worker, checked by the server (durable)
- Context: access differs per worker, children must not get more, and a stolen worker bearer must not read more than was granted.
- Choice:
  - A worker row holds `grants: string[]`: `home:read`, `memory:read`, `memory:propose`, `history:read`, `history:return`. A missing field means `["home:read"]`. `memory:propose` needs `memory:read`, `history:return` needs `history:read`.
  - `PUT /api/worker-devices/:id/grants {grants, confirm?}` (tier `operate`) replaces the list. Adding anything but `home:read` needs `confirm: true`, else 400 `confirmation_required`. An unknown name is refused.
  - The grants of a root task are those of the worker row, not of `worker_hello`. A child gets the intersection of nested D8.
  - A root task, or a child of a host session, gets grants beyond `home:read` only when the delegation came with tier `operate`: the request of the user, or the answer to the approval of nested D5. The agent folder belongs to the host's account, not to each dashboard user.
  - The answer to nested D5 covers the grants that the question named. The approval stores them. When a later delegation of that session would give a grant that was not named, for another worker or after a change of the list, the question is asked again.
  - Every route and frame below checks `task.policy.grants` and the worker row at that moment. Removing a grant works at once; adding one works for new root tasks.
  - The routes answer only for a task of that worker that has not ended. A stolen bearer without a live task gets nothing.
  - `worker_hello_ack.grants` and the frame `worker_grants` tell the daemon. When `history:read` is gone, or on `device_revoked`, it deletes the history cache.
  - The list is open for names of other changes. `add-worker-model-subscription` uses the same list with a name of its own. The change that ships first builds the row field, the route, `worker_hello_ack.grants`, the frame `worker_grants` and the check in `packages/server/src/worker/worker-grants.ts`; the other one adds its names. The default is `["home:read"]` in both, so no row has to be converted.
  - A stored name that the server does not know, for example after a rollback, has no effect, is not reported, and is gone after the next change of the list.
  - The grants of a task are read by one function, from `policy.grants`. If the other change shipped before nested, a task from that time may have them in `task.grants`; the function reads that too.
- Rejected: one field per topic plus a server flag (three gates for one question); grants reported by the worker (the worker would choose its own access).

### D2 Instructions and config are one read-only bundle per task (durable)
- Choice:
  - `GET /api/worker/tasks/:taskId/home` answers JSON `{files: [{path, text}], notices: [{item, reason}]}`, compressed, at most 32 MiB. It is built per request and cached nowhere. The whole set is a few MB, so a delta protocol is not worth it.
  - The server collects exact names only: the agent folder's instruction file (first match in pi's order), `SYSTEM.md`, `APPEND_SYSTEM.md`, `agents/*.md`, `prompts/*.md`, `themes/*.json` and the config of D3, and `STANDING.md` from hermes' global memory folder (`pi-hermes-memory/` or the configured `memoryDir`). A file has at most 1 MiB. A link is followed only when its real target is inside the agent folder and not in a memory, session or state folder and not a credential file; else notice `link_outside`.
  - `STANDING.md` goes into the container's memory folder, read-only, also when nothing else is there without `memory:read`.
  - Instruction files of host folders above the repository do not exist on the worker. The container's agent folder always has one instruction file, `AGENTS.md`, whatever the host's file is called, so pi's order of names cannot hide a part of it. It starts with the host's file. The files of the folders above are appended, outermost first, each under a heading with its host path. A last section says which host path is which container path and where the project's old sessions are.
  - A file in which `secret-patterns.ts` finds a token is left out with notice `secret_found`.
  - The daemon writes the files to `<workerHome>/homes/<taskId>/` and mounts each one read-only into the container's agent folder. An agent cannot change them, so nothing has to be compared later.
  - When extension provisioning delivers prompts, they are not mounted twice. `settings.json`, extensions and skills belong to provisioning.
- Rejected: a git mirror with bundles, as in the first draft (caches, heads and corruption handling for a few MB).

### D3 Config is rebuilt from known fields
- `models.json`, `providers.json` and `mcp.json` are read, and new files are written with known fields only. Of `providers.json` these are the role settings and the provider entries.
- A provider or MCP server with a literal key, header or env value, with `!command`, or with user info or a query in its URL is left out as a whole (`literal_secret`). So is an MCP server with a secret in `args` or in the path of its URL: a value after or in an option whose name contains `key`, `token`, `secret`, `password`, `auth` or `credential` (unless it is a variable reference), any token pattern of `secret-patterns.ts`, or a part of at least 24 characters with letters and digits. In doubt the server is left out and named. `$NAME` and `${NAME}` stay; the value comes from the worker's own secrets file (core D13).
- Also left out: MCP servers with OAuth or an `auth` entry (`oauth_not_supported`), with a loopback URL (`host_only`), with a host that is not in the task's egress list (`not_reachable`), and stdio servers whose command is a path (`not_installed`). Values stored in `auth.json` and `mcp-auth.json` are never used here.
- `hermes-memory-config.json` is sent without `memoryDir` and `projectsMemoryDir`, with `memoryOverflowStrategy: "reject"`, so that a worker never merges old entries into new ones, and with `sessionIndexExclude` set to all history folders but those of the same repository, its linked worktrees and subfolders included. Otherwise hermes would index 5 GB again in every task.
- Consequence: `session_search` in a container covers the task's project. The files of all projects are there for tools that read them.

### D4 Memory goes down as Markdown (durable)
- With `memory:read` the bundle also has `MEMORY.md`, `USER.md`, `failures.md` and `skills/<name>/**` of hermes, and `MEMORY.md` and `skills/<name>/**` of the task's project. Other projects are not sent. From `failures.md` only entries without a project or of this project are sent. Memory files have their own limit of 8 MiB, not the 1 MiB of D2, and a detected token drops the entry or the skill file, not the whole memory.
- The server finds the project with hermes' rule. It writes `project64` as `<taskId>`, and the daemon puts the project files into `projects-memory/<taskId>/`, the name hermes derives in the container. On the way back the server puts the host's name in.
- The memory folder is writable for that task only. hermes builds its own search database in it.
- Rejected: shipping `sessions.db` (453 MB) as page chunks and merging rows. hermes derives all of it from the files. Also rejected: a repository path named after the project (core fixes the task folder).

### D5 Returned memory is a proposal until a person accepts it (durable)
- Context: later sessions on the host read memory and follow skills. An agent on a worker processes untrusted content without limits. A pattern scan finds only known phrases, so an automatic merge could plant an instruction.
- Choice:
  - With `memory:propose` the daemon reads the memory files every 10 min when they changed, and after the container has ended. It reads them inside the task container, later in a one-shot container without network, as core D18 does for git. Only the names of D4 are read; caps are 8 MiB per memory file, 1 MiB per skill file, 200 skill files, 32 MiB in total.
  - `PUT /api/worker/tasks/:taskId/memory` sends their full text. Each upload replaces the one before, so a repeat changes nothing. The last one is sent before the daemon reports the end of the task. The task's home is deleted after the last upload was acknowledged or refused.
  - The server compares with hashes of what it sent. It takes hermes' own trailing `<!-- created=… -->` line off first. New entries and new or changed skills become proposals. The id of a proposal is the hash of its kind, name and exact content, so a decision for text that has changed since it was shown finds nothing and answers 409 `proposal_changed`. Entries that are missing or changed on the worker are counted and shown; the host's entries stay. An entry the host already has is dropped.
  - A person accepts or rejects entries. One button, "Save all notes", accepts every open note that is not blocked. It never includes a skill. Skills are accepted one at a time, because pi loads them as instructions. The dialog shows the exact text as plain text, for a changed skill also the difference.
  - An entry with an HTML comment or a separator line in its text cannot be accepted. Neither can an entry or a skill with a bidirectional, zero-width or control character other than line feed and tab. An HTML comment in a skill is visible in the plain text, and the dialog points it out.
  - A task has at most 200 open notes of 8 KiB and 50 open skills with the sizes above; the rest is counted.
  - The files have at most 32 MiB; the body is JSON, compressed, with a limit of 72 MiB after decompression, because escaping can double the size. What is above a cap is not read and named in the notice `memory_too_large`, so an upload is not refused as a whole. The upload at the end counts as progress for core's stop timeout, for at most 60 s.
  - Routes `GET /api/worker-tasks/:taskId/memory` and `POST …/memory/decide {ids, decision}`: tier `operate` and core's owner rule. Who decided and when is stored with the proposal. Removing a task with open proposals names their number first.
- Decided by the user on 2026-12-27: a person approves returned memory, with one button for all notes. This holds for every worker; there is no trusted worker whose notes are added without a person.
- Rejected: automatic merge with scan, quarantine, journal and rollback (much more code for a weaker guarantee).

### D6 Accepted memory is written under hermes' own lock
- One line per entry: take the lease as hermes does, append the text with fresh metadata made by the server, write a temporary file, rename, release. A held lease for 5 s → 409 `memory_busy`, the proposal stays open. A lock table with other columns → 409 `memory_store_unsupported`, nothing is written.
- A skill goes to `skills/<name>/`. Names match `^[a-z0-9][a-z0-9-]{0,63}$`; files have at most three path parts of `[A-Za-z0-9._-]` without a leading dot. If the host's skill changed since the task started, 409 `host_changed`.
- A contract test runs the installed hermes against files and leases written by this code.

### D7 History goes down as new bytes only (durable)
- Context: 5.3 GB in 5,000 files that only grow, except when pi rewrites one.
- Choice:
  - The server lists `*.jsonl` one level below the session folder: size up to the last line end, the hash of the last 64 KiB before it, and the header's `cwd`. The result is kept in memory by size and time, so unchanged files are not read again. The session folder is always the one of `resolvePiSessionsDir()`.
  - Left out: files without a header, folders in `worker.history.exclude` (globs on the cwd), a cwd for which core's folder policy check applies, and all `worker--*` folders. So one worker's session never reaches another worker.
  - `POST …/sessions/plan {files: [{path, size, tail}], maxBytes}` (body limit 16 MiB, at most 50,000 files, since 5,000 files already make 1 MB) is answered per file with nothing to do, `append` from a size, `whole` or `delete`. An append needs an equal tail hash at the old size. Newest files come first until `maxBytes` (`start --history-cap`, default 20 GiB).
  - `GET …/sessions/file?path&from&to` streams one range, compressed. The path must be in the plan of that task. An interrupted file continues with the next plan, because its length and tail are all the state there is. The worker checks the tail hash and asks for the whole file once when it differs.
  - One sync at a time per worker. The task starts when the files of its own project folder are there, at most after 60 s; the rest continues in the background.
- Rejected: git (stores every grown file again); hashes of all blocks (reads 5 GB for a case the tail hash finds).

### D8 The container sees history read-only at pi's usual place
- One line: `<workerHome>/history` is mounted read-only at `~/.pi/agent/sessions`, and `PI_CODING_AGENT_SESSION_DIR` points the container's own sessions to another folder; without `history:read` neither is set. Host sessions keep their host paths; the last section of `AGENTS.md` (D2) names the project's folder. No links and no alias folder, so tools count each session once.

### D9 A task's session returns from the server's transcript store (durable)
- Choice:
  - With `history:return` the server asks a task session for new transcript lines after each turn and, for up to 5 s, before it sends a stop. It uses the existing `transcript_request` with its cursor. A transfer from the beginning replaces what is stored only when it is complete, as in broker D8; the change that ships first adds that mode to `remote-transcript-store.ts`. This is the fetch of `add-worker-session-broker` D8 (`worker-transcript-fetch.ts`); the change that ships first builds it and the other one uses it. The bridge does not change. The same change adds `transcript_chunk` to core's frame allowlist, only as the answer to an open request.
  - When the task ends, or is `lost`, the server writes each of its sessions to `<sessions>/worker--<taskId>/<start time>_<sessionId>.jsonl`, where `<sessions>` is `resolvePiSessionsDir()`, as a temporary file and a rename that does not replace. It stores the hash of what it wrote. If the task comes back, the file is replaced only when it still has that hash. When a user has continued it on the host meanwhile, or another file has the name, the new version gets the ending `-2`, `-3` and so on.
  - The folder name comes from the server's own task id. The server creates it and refuses to use it when it is a link. pi's folders start with `--`, so no host file can be replaced.
  - The header is built new: id, time, host cwd plus the delegated subfolder, and `worker {taskId, workerId}` as its origin. Nothing of the worker's header is copied, so no path from there is used. Other lines must be JSON objects and not a second header, else they are left out and counted. Their text is not changed.
  - The dashboard's scan skips `worker--*`, because it already has the session. pi's list of all sessions, hermes and other tools see it; `pi --continue` in the project does not take it.
- Limit: after a crash the lines since the last turn end are missing. Transcripts of subagents inside the container do not return.
- hermes on the host would index these files, and `session_search` would show worker text to host sessions without a person's approval. So granting `history:return` adds `worker--*` to `sessionIndexExclude` in the host's `hermes-memory-config.json`, and the confirmation says so. The file is written with its other content unchanged. When hermes is installed and the file is missing, it is created with this one entry; without hermes nothing is written. If an existing file cannot be read or written, the grant is refused with `hermes_config_unwritable`. hermes reads the setting when a session starts, so the confirmation says that sessions already open keep the old setting until they are restarted; they would index such files only on an explicit `/memory-index-sessions`. An operator who wants these sessions in the search removes the line; the dashboard does not add it again until the next grant.
- Rejected: the project's own session folder (`pi --continue` would run worker content with host rights); an upload by the daemon (the server already has a channel for the same bytes).

### D10 A failed sync never stops a task
One line: the daemon tries the bundle three times, then starts the container without it; each missing part is a notice on the task (`home_unavailable`, `history_unavailable`, or a reason above); transfers count as progress for core D9.

### D11 Observability
One line: one log line per bundle, history sync, memory upload, decision, and returned session, with task, worker, counts, bytes, duration and result, never content or paths of sessions; the worker row shows the last history transfer.

## Failure modes

| Failure | Behaviour |
|---|---|
| Older server | 404 on `home`; the task starts as in core. |
| Older worker | Calls no route; the task starts as in core. |
| hermes not in the container | Memory files are there without tools; notice `hermes_missing`. |
| Server restart while proposals are open | They are on disk and shown again. |
| Server restart during a task | The transcript is read from the start and replaces the stored copy. |
| Worker lost before the last memory upload | Proposals of the last upload stay. The rest arrives if the worker returns. |
| Transcript above 256 MB | The stored part is returned; notice `history_truncated`. |

## Risks / Trade-offs

- [An agent with memory or history can send it out through an allowed host] → accepted per worker with a confirmation that says so; default none.
- [Whoever controls the worker can copy its history cache] → named in the confirmation; deleting on removal of a grant works only on an honest worker.
- [History can contain secrets that were pasted into a chat] → not redacted; exclusion list, folder policies, confirmation.
- [Returned sessions are untrusted text in the host's session folder] → own folder, origin in the header, never continued by default.
- [A person accepts a harmful proposal] → exact text shown, hidden characters blocked, skills one at a time.
- [hermes changes its files or lock] → writes stop with `memory_store_unsupported`; contract test against the installed version.
- [First history transfer of 5 GB] → in the background, newest first, capped.

## Migration Plan

- Order: core, nested, this change. Server and client first, then workers.
- `add-worker-model-subscription` may ship before, after or without this change (D1). Neither needs the other.
- State: all fields are optional and additive. No existing file is converted.
- Compatibility: see Failure modes. An older server ignores `grants` on a worker row.
- Rollback: set grants to none and deploy the previous server. Delete `~/.pi/dashboard/workers/memory/`. An older server would list sessions of `worker--*` folders as ended local sessions; delete or move these folders first. Accepted memory stays, as ordinary entries.

## Seams under test

- Grant check on the worker routes (fastify `inject`): owner, ended task, lowered grant, child, missing confirmation.
- `buildHomeBundle()` and `sanitizeConfig()` on fixture agent folders (new, pure): exact names, links, literal secrets, left-out reasons. Credential fixtures with sentinel values.
- `hermes-files.ts` against the installed hermes (contract): project name, metadata, lease, reconcile after an accepted entry.
- Proposal store with a temporary agent folder: diff, replace, blocked entries, decisions, changed host skill.
- History index and plan on fixture folders: append, rewrite, half line, exclusion, policy.
- Transcript return with a fake task bridge and the real store: cursor, restart, header, links, repeated end.
- Daemon against a fake server and the runtime stub: mounts, history cache, upload, cleanup.
- Rendered dashboard with the scripted fake worker (core Playwright helper): settings, review dialog, approval.
- `qa/tests/30-worker-container.sh` (core), extended: read-only mounts, a planted link in the memory folder.

## Open Questions

None blocks the work. One default can still be changed by the user, without other changes to the design:

- D1: instructions and config go to every paired worker. The alternative is an empty default list, so that each worker needs a grant first.
