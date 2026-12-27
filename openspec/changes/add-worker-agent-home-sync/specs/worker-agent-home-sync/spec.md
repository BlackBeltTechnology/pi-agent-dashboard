# worker-agent-home-sync

## Purpose

Gives a session on a remote worker what a local session has: the operator's instructions, config, memory and session history. What comes back never changes the host's memory without a person and never replaces a host file.

## ADDED Requirements

### Requirement: Access is granted per worker by an operator
Each worker SHALL have a list of grants out of `home:read`, `memory:read`, `memory:propose`, `history:read` and `history:return`. The list MAY hold names that another capability defines. A worker without a list SHALL have `home:read` only. Only a caller with tier `operate` SHALL be able to change it. Adding any other grant than `home:read` SHALL need a confirmation. `memory:propose` SHALL need `memory:read`, and `history:return` SHALL need `history:read`.

#### Scenario: New worker
- **WHEN** a newly paired worker runs a task
- **THEN** the task SHALL get instructions and config, and no memory and no session history

#### Scenario: Missing confirmation
- **WHEN** an operator adds `history:read` without the confirmation
- **THEN** the answer SHALL be 400 `confirmation_required` and the grants SHALL not change

#### Scenario: Worker tries to raise its own access
- **WHEN** a request with a worker bearer calls the grants route or a memory decision route
- **THEN** it SHALL be refused and nothing SHALL change

#### Scenario: Invalid combination
- **WHEN** an operator sets `memory:propose` without `memory:read`
- **THEN** the request SHALL be refused

#### Scenario: Stored name the server does not know
- **WHEN** a worker row holds `history:read` and a name this server does not know
- **THEN** `history:read` SHALL work and the other name SHALL have no effect

### Requirement: The server checks grants on every request
The server SHALL answer a request for instructions, memory or history only for a task of the calling worker that has not ended, and only when both the task's stored policy and the worker's current grants allow it. A child task SHALL get at most the grants of its parent. A task that a user or a session on the host started without tier `operate` SHALL get `home:read` at most. For a child of a task only its parent's grants and its worker's grants count.

#### Scenario: Stolen worker token without a task
- **WHEN** a caller with a worker bearer asks for history while that worker has no live task
- **THEN** no session name and no session content SHALL be returned

#### Scenario: Grant beyond the worker
- **WHEN** a worker with `memory:read` asks for the history plan
- **THEN** the request SHALL be refused

#### Scenario: Grant removed while a task runs
- **WHEN** an operator removes `history:read` during a transfer
- **THEN** the next history request SHALL be refused and the worker SHALL be told to delete its history cache

#### Scenario: Child on a worker with more access
- **WHEN** a parent without `memory:read` delegates to a worker that has it
- **THEN** the child SHALL get no memory

#### Scenario: Child of a granted task
- **WHEN** a parent with `memory:read` delegates to a worker that also has it
- **THEN** the child SHALL get the memory

#### Scenario: User without operate tier
- **WHEN** a signed-in user with tier `control` delegates to a worker with all grants
- **THEN** the task SHALL get no memory and no history

### Requirement: Instructions and config go down only
With `home:read` a task SHALL get the operator's global instruction file, system prompt files, subagent definitions, prompts, themes, hermes standing instructions, and cleaned `models.json`, `providers.json`, `mcp.json` and `hermes-memory-config.json`. The container SHALL get them read-only. No change to them SHALL ever reach the host.

#### Scenario: Subagent available
- **WHEN** the host has `agents/review.md`
- **THEN** a session in the container SHALL be able to use that subagent

#### Scenario: Agent edits its instructions
- **WHEN** an agent in a container writes to `~/.pi/agent/AGENTS.md`
- **THEN** the write SHALL fail and the host file SHALL not change

#### Scenario: Instructions above the repository
- **WHEN** a folder above the repository on the host has an `AGENTS.md`
- **THEN** its text SHALL be part of the container's global instructions under a heading with its host path

#### Scenario: Other file name on the host
- **WHEN** the host's global instruction file is `CLAUDE.md` and a folder above the repository has an `AGENTS.md`
- **THEN** the agent SHALL get the text of both

#### Scenario: Delivered by extension provisioning
- **WHEN** extension provisioning already delivers the prompts of a task
- **THEN** each prompt SHALL be present once

### Requirement: Only named files are sent
The server SHALL send only files of the lists in this capability. It SHALL NOT send `auth.json`, `mcp-auth.json`, `plugin-credentials.json`, backups, databases or recovery copies, also not through a link. An instruction, subagent, prompt, theme or system prompt file with a detected token SHALL be left out.

#### Scenario: Credential files present
- **WHEN** the agent folder has `auth.json` with a known value, `providers.json.old` and `.MEMORY.md.recovery-1`
- **THEN** neither the value nor any content of these files SHALL be in the answer

#### Scenario: Link to a credential file
- **WHEN** `prompts/x.md` is a link to `auth.json`
- **THEN** it SHALL be left out

#### Scenario: Link to memory or to another folder
- **WHEN** `prompts/x.md` is a link to hermes' `MEMORY.md`, to a session file or to a file outside the agent folder
- **THEN** it SHALL be left out and named with `link_outside`

### Requirement: Config is sent without credentials
A provider or MCP server with a literal credential, a command as value, or credentials in its URL or its command arguments SHALL be left out as a whole. References to environment variables SHALL stay. The task SHALL list what was left out with a reason and without the value.

#### Scenario: Literal key
- **WHEN** a provider in `models.json` has a literal `apiKey`
- **THEN** that provider SHALL be absent and the task SHALL show its name with `literal_secret`

#### Scenario: Key in the arguments
- **WHEN** an MCP server is started with `--api-key` and a literal value
- **THEN** that server SHALL be absent and the task SHALL show its name with `literal_secret`

#### Scenario: Reference to a variable
- **WHEN** an MCP server has the header `Bearer ${DOCS_TOKEN}`
- **THEN** the reference SHALL be kept unchanged

### Requirement: MCP servers that cannot work are left out
An MCP server SHALL be left out when it uses OAuth, has a loopback URL, has a host that is not in the task's egress list, or is started by a command given as a path. The task SHALL show its name and the reason.

#### Scenario: Server on the host
- **WHEN** `mcp.json` has a server at `http://localhost:3000`
- **THEN** the container SHALL not have it and the task SHALL show `host_only`

### Requirement: Memory of the task's project goes down
With `memory:read` a task SHALL get hermes' global memory, user memory, failures and stored skills, and the memory and skills of the task's project. Other projects' memory SHALL NOT be sent. In the container hermes SHALL find the project's memory as that of the current project. Two tasks SHALL NOT be able to read or change each other's copy.

#### Scenario: Project memory found
- **WHEN** the host has memory for project `shop` and a task runs in that repository
- **THEN** hermes in the container SHALL return it as memory of the current project

#### Scenario: Other project
- **WHEN** the host also has memory for project `bank`, and `failures.md` has an entry of `bank`
- **THEN** neither SHALL be sent

#### Scenario: Delegated from a linked worktree or a subfolder
- **WHEN** the task was delegated from a linked worktree or from a folder inside the repository
- **THEN** the memory of the same project SHALL be sent as hermes would use on the host there

### Requirement: Returned memory changes the host only after a person accepted it
With `memory:propose` new memory entries and new or changed skills of a task SHALL come back as proposals, at most every 10 minutes while the task runs and once at its end. No proposal SHALL change a host file until a caller with tier `operate` who may act on the task accepts it. This SHALL hold for every worker. The host's entries SHALL stay when a worker changed or deleted them; the number of such entries SHALL be shown.

#### Scenario: New entry
- **WHEN** an agent on a worker saves a memory and the task stops
- **THEN** one proposal SHALL be shown and the host's `MEMORY.md` SHALL be unchanged

#### Scenario: Accepted
- **WHEN** the operator accepts an entry of the project's memory
- **THEN** the host file of that project SHALL contain it exactly once, under the host's project name, and all other bytes SHALL be unchanged

#### Scenario: Same upload twice
- **WHEN** the worker sends the same memory files again, also after a decision
- **THEN** no new proposal SHALL appear

#### Scenario: Worker deletes everything
- **WHEN** the memory file comes back empty
- **THEN** the host's memory SHALL be unchanged and no proposal SHALL appear

#### Scenario: Worker with read access only
- **WHEN** a task with `memory:read` and without `memory:propose` saves a memory
- **THEN** nothing SHALL be uploaded, and an upload SHALL be refused

#### Scenario: Removing a task with open proposals
- **WHEN** the user removes a task with 3 open proposals
- **THEN** the question SHALL say that 3 proposals will be lost

### Requirement: All notes at once, skills one at a time
The review SHALL have one action that accepts all open entries that are not blocked. It SHALL NOT include a skill. Skills SHALL be accepted one at a time.

#### Scenario: Save all notes
- **WHEN** a task has 3 open entries, 1 blocked entry and 1 skill, and the operator uses the action for all notes
- **THEN** the 3 entries SHALL be saved, and the blocked entry and the skill SHALL stay open

#### Scenario: Several skills at once
- **WHEN** a request accepts two skills together
- **THEN** it SHALL be refused and no skill SHALL be written

### Requirement: Returned memory cannot hide content
The review SHALL show the exact text that would be written, as plain text. An entry whose text has an HTML comment or a separator line SHALL NOT be acceptable. An entry or a skill with a bidirectional, zero-width or control character other than line feed and tab SHALL NOT be acceptable. A decision SHALL be valid only for the exact text that was shown.

#### Scenario: Hidden characters
- **WHEN** a returned entry has a zero-width character
- **THEN** the review SHALL mark it as blocked and accepting it SHALL be refused

#### Scenario: Hidden characters in a skill
- **WHEN** a returned `SKILL.md` has a zero-width character
- **THEN** accepting it SHALL be refused

#### Scenario: Text changes after it was shown
- **WHEN** the agent changes a skill while the review is open and the operator accepts the shown version
- **THEN** nothing SHALL be written and the answer SHALL be 409 `proposal_changed`

#### Scenario: Note with several lines
- **WHEN** a returned entry has three lines and hermes' own trailing metadata
- **THEN** it SHALL be possible to accept it

### Requirement: Returned memory stays in its folder
File names outside the allowed form SHALL be refused. The worker SHALL read the files of a task only inside a container that has no more access than the task had.

#### Scenario: Path escape
- **WHEN** an upload names the skill file `../../AGENTS.md`
- **THEN** the upload SHALL be refused and no file outside the proposal store SHALL be written

#### Scenario: Planted link
- **WHEN** an agent replaces its skill folder with a link to a folder of the worker machine
- **THEN** no file of the worker machine SHALL be uploaded

### Requirement: Accepted memory respects hermes
The server SHALL write an accepted entry under the same lock that hermes uses and SHALL replace the file as a whole. When the lock is busy or its format is unknown, or the host's skill changed since the task started, it SHALL write nothing and keep the proposal open.

#### Scenario: hermes is writing
- **WHEN** a host session holds the lock for longer than 5 seconds
- **THEN** the answer SHALL be 409 `memory_busy` and the proposal SHALL stay open

#### Scenario: Unknown lock format
- **WHEN** the lock table has other columns than expected
- **THEN** the answer SHALL be 409 `memory_store_unsupported` and no file SHALL change

#### Scenario: Skill changed on the host
- **WHEN** the host's version of a skill changed after the task started
- **THEN** the answer SHALL be 409 `host_changed`

### Requirement: Session history of all projects can be used on a worker
With `history:read` a task SHALL see the host's pi sessions of all projects read-only at `~/.pi/agent/sessions`, each file once and with its host paths. Sessions of folders in `worker.history.exclude`, sessions of folders with a policy, and sessions that came back from workers SHALL NOT be sent. The operator's confirmation SHALL say that the content is sent unredacted.

#### Scenario: Other project
- **WHEN** a script in the container searches all session files
- **THEN** it SHALL find sessions of other projects of the host

#### Scenario: Excluded folder
- **WHEN** `worker.history.exclude` matches `/Users/me/private/**`
- **THEN** no session with a cwd below it SHALL reach a worker

#### Scenario: Folder with a policy
- **WHEN** a folder policy applies to a project
- **THEN** its sessions SHALL NOT be sent

#### Scenario: Session of another worker
- **WHEN** a session from worker A is in the host's session folder and worker B starts a task
- **THEN** that session SHALL NOT be sent to B

#### Scenario: Write attempt
- **WHEN** an agent writes to a host session in its container
- **THEN** the write SHALL fail and other tasks SHALL see the file unchanged

#### Scenario: Task without the grant on the same worker
- **WHEN** one task has `history:read` and another task on that worker has not
- **THEN** the second container SHALL NOT contain the history folder

### Requirement: Only new history bytes are transferred
For a file that only grew, the server SHALL send only the new complete lines. A file with other earlier content SHALL be sent whole. A file that was deleted or excluded on the host SHALL be deleted on the worker. An interrupted transfer SHALL continue where it stopped. The worker SHALL keep the newest files within its size limit.

#### Scenario: Grown session
- **WHEN** a host session grew by 40 KiB since the last sync
- **THEN** 40 KiB of that file SHALL be sent

#### Scenario: Rewritten session
- **WHEN** pi rewrote a session file
- **THEN** the whole file SHALL be sent and replace the copy

#### Scenario: Line being written
- **WHEN** the last line of a session has no line end yet
- **THEN** it SHALL be sent with a later sync

#### Scenario: Path not in the plan
- **WHEN** a worker asks for a file that its plan does not name
- **THEN** the request SHALL be refused

#### Scenario: Limit reached
- **WHEN** the history is larger than the worker's limit
- **THEN** the newest files SHALL be present and the task SHALL show `history_truncated`

### Requirement: A task's session returns to the host's session folder
With `history:return` the server SHALL write each session of a task, when the task ends, into the folder `worker--<taskId>` of the host's session folder. The header SHALL have the host path as cwd and name the task and the worker. Entries SHALL be unchanged. The server SHALL build folder, file name and header itself.

#### Scenario: Task ends
- **WHEN** a task with `history:return` that was delegated from `/home/me/shop` stops
- **THEN** its session file SHALL be in `worker--<taskId>`, with cwd `/home/me/shop` and the ids of task and worker in its header

#### Scenario: Continue on the host
- **WHEN** the user runs `pi --continue` in `/home/me/shop` afterwards
- **THEN** the returned session SHALL NOT be continued

#### Scenario: Returned session continued on the host
- **WHEN** a user continued a returned session on the host and the `lost` task then comes back and ends
- **THEN** the file with the user's turns SHALL be unchanged and the new version SHALL be written beside it

#### Scenario: Search on the host
- **WHEN** a session came back and a host session that started after the grant uses `session_search`
- **THEN** the result SHALL NOT contain text of the returned session unless the operator removed the exclusion

#### Scenario: Host file with the same name
- **WHEN** a returned session has the timestamp and id of an existing host session file
- **THEN** the existing file SHALL be unchanged

#### Scenario: Planted paths
- **WHEN** the worker's header has a cwd or parent session outside the task
- **THEN** neither value SHALL be in the host file

#### Scenario: One entry in the dashboard
- **WHEN** the dashboard restarts after a session came back
- **THEN** the session list SHALL show it once, as the session of its task

#### Scenario: Task comes back
- **WHEN** a `lost` task whose session was written continues and ends
- **THEN** the file SHALL hold the whole session once

### Requirement: A failed sync never stops a task
When instructions, memory or history cannot be delivered, the task SHALL start without the missing part and show what is missing. A worker or server without this capability SHALL run tasks as before.

#### Scenario: Bundle not available
- **WHEN** the bundle request fails three times
- **THEN** the task SHALL start and show `home_unavailable`

#### Scenario: Older server
- **WHEN** the server does not know the bundle route
- **THEN** the task SHALL start as without this capability

### Requirement: Sync stays within its time budget
With an unchanged history cache, instructions, memory and history SHALL add at most 2 s to a task start on a local network. A first history transfer SHALL delay the start by at most 60 s and continue in the background.

#### Scenario: Warm start
- **WHEN** a task starts on a worker whose cache holds yesterday's history
- **THEN** the added time SHALL be at most 2 s

#### Scenario: First transfer of 5 GB
- **WHEN** a worker gets the history for the first time
- **THEN** the task SHALL be running after at most 60 s more, and the files SHALL keep arriving

### Requirement: The delegation approval names memory and history
Where a session on the host needs an operator's approval for its first delegation, the question SHALL also say, as plain text, whether memory and session history are sent to the worker. For "a free worker" it SHALL name everything of these that at least one paired worker is granted.

#### Scenario: Worker with memory access
- **WHEN** a host session delegates for the first time to a worker with the grants `memory:read` and `history:read`
- **THEN** the question SHALL say that memory and session history are sent to that worker

#### Scenario: Later delegation to a worker with more access
- **WHEN** a session was approved for a worker without memory access and later delegates to a worker with `memory:read`
- **THEN** the operator SHALL be asked again before anything is sent

#### Scenario: Any free worker
- **WHEN** the question is about "a free worker" and one of two paired workers has `history:read`
- **THEN** the question SHALL say that session history may be sent

### Requirement: The dashboard shows what a worker may get and what came back
Settings › Workers SHALL show and change the access of each worker. The "Run on" choice SHALL name what the selected worker gets beyond the repository. A task SHALL show left-out items and the number of open memory proposals, and open the review. Logs SHALL contain ids, counts, sizes, times and results, and no content or session path.

#### Scenario: Choosing a worker
- **WHEN** the user selects a worker with memory and history access in "Run on"
- **THEN** the dialog SHALL say that memory and session history are sent

#### Scenario: Open proposals
- **WHEN** a task has 2 open proposals
- **THEN** its session card and its row in Settings › Workers SHALL show the number and open the review

#### Scenario: Log of a memory upload
- **WHEN** a worker uploads two new entries
- **THEN** one log line SHALL have the count 2 and none of the text
