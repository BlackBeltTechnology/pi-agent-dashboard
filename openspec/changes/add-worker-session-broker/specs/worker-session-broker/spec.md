## Purpose

Lets the dashboard show the files, changes, shell and local web servers of a session that runs in a task container on a worker machine, without giving the container or the worker access to the dashboard host.

## ADDED Requirements

### Requirement: Session operations run inside the task container
Every file, search, git, shell and port operation for a delegated session SHALL run inside that task's container as the agent's user. The worker daemon SHALL start only operations from a fixed list and SHALL NOT open files of the task folder or run git on it outside a container for these operations.

#### Scenario: Agent swaps a folder for a link
- **WHEN** the agent replaces a folder with a link to a path of the worker machine while the user opens a file below it
- **THEN** no content from the worker machine outside the container SHALL be returned

#### Scenario: Agent plants git configuration
- **WHEN** the task repository sets a `core.fsmonitor` command and the user opens the changes view
- **THEN** no command SHALL run on the worker machine outside the container

#### Scenario: Unknown operation
- **WHEN** the daemon is asked for an operation that is not on its list
- **THEN** it SHALL refuse with `worker_unsupported` and start nothing

### Requirement: The viewer stays inside the task folder
File operations SHALL serve only regular files and folders whose real path is inside the task folder. Links that lead outside, pipes, sockets and devices SHALL be refused with the status of the local file routes for a path outside the folder.

#### Scenario: Link to the secrets file
- **WHEN** the project contains a link to the mounted secrets file and the user opens it
- **THEN** the request SHALL be refused and no content SHALL be returned

#### Scenario: Named pipe
- **WHEN** the user opens a named pipe in the task folder
- **THEN** the request SHALL be refused without waiting for a writer

#### Scenario: Absolute path from the chat
- **WHEN** the user clicks a link to an absolute path inside the task folder as the agent sees it
- **THEN** that file SHALL open

### Requirement: Files of a delegated session open in the existing viewers
For a running delegated session the text, raw, tree, existence, digest and file-mention routes SHALL answer with the same shapes, tiers and content headers as for a local session. Content from a container SHALL be delivered with the sandbox headers of untrusted files.

#### Scenario: Browse and open
- **WHEN** a user with tier `observe` opens the file tree of a running delegated session and selects a text file
- **THEN** the tree and the file SHALL come from the task folder

#### Scenario: Session in a subfolder
- **WHEN** the project was delegated from `packages/a` and the user opens `src/x.ts`
- **THEN** the file SHALL be `packages/a/src/x.ts` of the task folder, and the tree and search SHALL start in `packages/a`

#### Scenario: File changes while it is open
- **WHEN** the agent changes a file that is visible in the viewer
- **THEN** the viewer SHALL show the new content within 10 s

#### Scenario: Slow reader
- **WHEN** a browser stops reading a 100 MiB file for two minutes and then goes on
- **THEN** the file SHALL arrive complete

#### Scenario: Large image
- **WHEN** the user opens a 40 MiB image
- **THEN** it SHALL be streamed and the server SHALL NOT hold the whole file in memory

#### Scenario: Script in an SVG file
- **WHEN** the user opens an SVG file with a script from a container
- **THEN** the script SHALL NOT run with the dashboard's origin

### Requirement: Files of a delegated session are read-only
Write routes SHALL refuse a delegated session's folder with `worker_unsupported`, and the editor SHALL NOT offer editing or saving there.

#### Scenario: Write request
- **WHEN** a client with tier `control` sends a file write for a delegated session
- **THEN** the server SHALL answer `worker_unsupported` and change nothing on the host or the worker

### Requirement: Other folder features refuse delegated sessions
Every HTTP request and every browser WebSocket message that carries the cwd of a delegated session, in any field, SHALL be answered with `worker_unsupported` unless it is explicitly supported. This SHALL include routes added later and routes of plugins. The value SHALL NOT be resolved as a path on the host.

#### Scenario: Plugin route
- **WHEN** a plugin route is called with the cwd of a delegated session
- **THEN** the answer SHALL be `worker_unsupported` and the plugin SHALL NOT be called

#### Scenario: Another field name
- **WHEN** a plugin route gets the cwd of a delegated session as `worktreePath` or inside an array
- **THEN** the answer SHALL be `worker_unsupported` and the plugin SHALL NOT be called

#### Scenario: WebSocket message
- **WHEN** a client sends `watch_files` or `openspec_refresh` with the cwd of a delegated session
- **THEN** nothing SHALL be read or watched on the host

#### Scenario: Host folder with the same name
- **WHEN** the server's working directory contains a folder named like the session's cwd
- **THEN** no request for the session SHALL read it

### Requirement: Only the task's owner reaches its container
Each operation SHALL require the tier of the matching local feature and, when signed-in users are required, that the caller owns the task. Another user SHALL get the answer for an unknown folder.

#### Scenario: Another user
- **WHEN** user B requests a file, a search, a terminal or a preview for a task of user A
- **THEN** each SHALL be refused as unknown and the worker SHALL receive nothing

#### Scenario: Terminal with a lower tier
- **WHEN** a client with tier `control` asks for a terminal in a delegated session
- **THEN** it SHALL be refused as for a local terminal

### Requirement: Streams are admitted once, for the owning worker
The server SHALL accept `/ws/worker/stream/:streamId` only with a single-use ticket of scope `worker` from the active device that owns the running task the stream was issued for. A stream id SHALL be issued by the server, usable once and valid for 10 s. No other credential, address or network SHALL admit the upgrade.

#### Scenario: Second use
- **WHEN** a used stream id is presented again with a valid ticket
- **THEN** the upgrade SHALL be refused

#### Scenario: Another worker
- **WHEN** worker `w2` presents a stream id issued for a task of `w1`
- **THEN** the upgrade SHALL be refused with the same answer as for an unknown id

#### Scenario: Local caller without a ticket
- **WHEN** a loopback caller with a login cookie opens the path without a `worker` ticket
- **THEN** the upgrade SHALL be refused

#### Scenario: Worker revoked
- **WHEN** the operator revokes the worker while a terminal and a preview are open
- **THEN** their streams SHALL close at once

#### Scenario: Container asks for a stream
- **WHEN** the task container calls the stream path or a stream route through its relay
- **THEN** the relay SHALL answer 403 `relay_path_not_allowed`

### Requirement: Operations are bounded
The server and the daemon SHALL limit the number of operations and streams per task and per worker, the time and output of each operation, and the data that waits to be sent. A container that answers without end or not at all SHALL NOT affect other tasks or local sessions.

#### Scenario: Endless answer
- **WHEN** the container answers a file request without end
- **THEN** the request SHALL end at the size limit and the operation SHALL be ended

#### Scenario: Silent container
- **WHEN** the container does not answer a request for a file
- **THEN** the request SHALL end with `worker_timeout` within 20 s, also when it had to wait for a free place first

#### Scenario: Shell floods a slow browser
- **WHEN** a shell writes 200 MiB and the browser does not read
- **THEN** the server's waiting data for that terminal SHALL stay below 2 MiB

### Requirement: Unavailable features say why
When an operation cannot be served, the client SHALL show the reason in the panel in place of the content, with a retry when it can help, and SHALL NOT show a generic error.

#### Scenario: Worker offline
- **WHEN** the worker is offline and the user opens the file tree
- **THEN** the panel SHALL say that the worker is offline and offer a retry

#### Scenario: Session ended
- **WHEN** the user opens the files of an ended delegated session
- **THEN** the panel SHALL say that the session has ended and offer to continue it

#### Scenario: Old worker
- **WHEN** the worker does not support session streams
- **THEN** the panels SHALL say that the worker needs an update

#### Scenario: Busy or slow session
- **WHEN** a request ends with `worker_busy`, `worker_timeout` or `worker_bad_reply`
- **THEN** the panel or the preview SHALL say what happened in one sentence and offer a retry

### Requirement: The conversation of a delegated session is kept on the server
The server SHALL fetch the full transcript of each delegated session from its bridge after registration, after each turn and before a requested stop, and SHALL keep it after the task ended. It SHALL accept only content it asked for.

#### Scenario: Server restart after the end
- **WHEN** a delegated session ended and the server restarts
- **THEN** the conversation SHALL still open with its full content

#### Scenario: Server restart during the session
- **WHEN** the server restarts while the session runs and the next turn ends
- **THEN** the kept transcript SHALL contain each entry once

#### Scenario: Transfer breaks off
- **WHEN** the server restarts, begins to fetch a 20 MB transcript again and the worker disappears after the first part
- **THEN** the content stored before SHALL be kept

#### Scenario: Unrequested content
- **WHEN** a task bridge sends transcript content that was not requested
- **THEN** the stored transcript SHALL be unchanged

### Requirement: A worker downloads the history of its own task only
`GET /api/worker/tasks/:taskId/history` SHALL stream the conversation for a task that continues another one, only to the active worker device the task is assigned to and only before the task ended. Every other request SHALL get 404.

#### Scenario: Foreign task
- **WHEN** worker `w2` requests the history of a task of `w1`
- **THEN** the answer SHALL be 404 and SHALL NOT reveal the task

#### Scenario: Ordinary task
- **WHEN** a worker requests the history of a task that does not continue another one
- **THEN** the answer SHALL be 404

### Requirement: Session operations are logged without content
The server SHALL write one log line per stream with worker, task, operation, user, outcome, duration and bytes. It SHALL NOT log paths, search text, file content or terminal input and output.

#### Scenario: Terminal and search
- **WHEN** a user opens a terminal, types a command and searches for a word
- **THEN** two lines SHALL be written and neither SHALL contain the command or the word

### Requirement: Session operations are fast enough to work with
On a local network with a running task, the p50 SHALL be at most 400 ms to open a text file of up to 256 KiB, 100 ms from a key press to its echo, and 1 s to the result of a search in this repository.

#### Scenario: Budget run
- **WHEN** 20 of each operation run against a real container on the reference machine
- **THEN** each p50 SHALL be within its limit
