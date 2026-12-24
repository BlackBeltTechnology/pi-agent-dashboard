# Pi Dashboard REST API Reference

Base URL: `http://localhost:{port}` (default port: `8000`, configurable in `~/.pi/dashboard/config.json`).

All responses use JSON. Mutation endpoints require `Content-Type: application/json`.

---

## WebSocket bus verbs

Session/flow COMMAND verbs are preferably driven over the SAME WebSocket bus the
web client uses, via `@blackbelt-technology/pi-dashboard-bus-client` (wrapped by
[`scripts/dashboard-bus.ts`](../scripts/dashboard-bus.ts)). The client sends
`BrowserToServerMessage` verbs; the per-verb helpers are codegen'd from that
union, with a denylist that excludes `plugin_config_write` (stays REST). `spawn`
and `resume` replies are **exact-correlated** to the request; all other waits are
**structural** (matched on session-id + status). The REST endpoints below remain
a supported compatibility shell for the same operations plus the read-only and
no-WS-twin endpoints.

---

## UI routes (browser)

Open these in a browser (an agent's browser pane) to show the dashboard UI. Prefix every route with `BASE` (for example `http://localhost:8000`). Prefer the ready-made `uiUrl` / `diffUrl` from `GET /api/sessions` for sessions.

| Route | Shows |
|-------|-------|
| `/session/:id` | Session chat |
| `/session/:id/diff` | Session changed-files diff |
| `/session/:id/editor` | Session editor pane |
| `/folder/:encodedCwd` | Folder home |
| `/folder/:encodedCwd/openspec` | OpenSpec board |
| `/folder/:encodedCwd/openspec/specs` | OpenSpec specs browser |
| `/folder/:encodedCwd/openspec/:changeName/:artifactId` | One OpenSpec change artifact |
| `/folder/:encodedCwd/openspec/archive[/:entry[/:artifact]]` | OpenSpec archive list, one entry, one artifact |

**Session ids.** Use the full `id` from `GET /api/sessions`. A prefix of at least 8 characters (case-insensitive) is accepted when it matches exactly one session, and the URL converges to the full id. Session ids are time-ordered UUIDs, so sessions created within about a minute share their first 8 characters: prefer `uiUrl` over a hand-cut prefix. A shorter or unknown id shows "Session not found" (the page is not redirected), and an ambiguous prefix lists the candidates. `GET /api/sessions?id=<id>` returns only the matching rows (same rules).

**Archived sessions.** Open `/session/<full id>?archived=1`. The full id is required, a prefix is not resolved for archived sessions. Get ids from `GET /api/sessions/archived`.

**Embed.** Append `?embed=1` to show the session without the session list (for a narrow pane). It sticks for that browser tab until `?embed=0`. The "Open full dashboard" control leaves embed mode.

**`uiUrl` / `diffUrl`.** Each `GET /api/sessions` row carries absolute links built from the origin you called: a configured public base URL or live tunnel whose host matches, else an admitted `Host` as given, else `http://localhost:<port>`. A reverse proxy that terminates https but is not listed in `publicBaseUrls` therefore yields `http://` links: add its origin to `publicBaseUrls`.

**`:encodedCwd`.** base64url of the UTF-8 absolute path, with no `=` padding. In a POSIX shell:

```bash
printf %s "$CWD" | base64 | tr '+/' '-_' | tr -d '=\r\n'
```

`:changeName`, `:artifactId`, `:entry` and `:artifact` are `encodeURIComponent`-encoded.

**No credentials in UI URLs.** Never put a token, header value or password in a UI URL. When the page asks to sign in, the user signs in inside the browser.

---

## Health & Status

### `GET /api/health`
Server liveness check.

**Response:**
```json
{ "ok": true, "pid": 12345, "uptime": 3600 }
```

### `GET /auth/status`
Check authentication status.

**Response (auth disabled):**
```json
{ "authenticated": true, "authEnabled": false }
```

---

## Sessions

### `GET /api/sessions`
List all sessions. Optional `?id=<id>` (single value) returns only the matching session(s): case-insensitive exact id, or a prefix of 8+ characters. A repeated `id` returns 400.

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "id": "abc123",
      "cwd": "/path/to/project",
      "name": "my-session",
      "source": "tui",
      "status": "active",
      "model": "claude-sonnet-4-20250514",
      "startedAt": 1711900000000,
      "tokensIn": 5000,
      "tokensOut": 1200,
      "cost": 0.05,
      "currentTool": "Edit",
      "gitBranch": "main",
      "hidden": false,
      "uiUrl": "http://localhost:8000/session/abc123",
      "diffUrl": "http://localhost:8000/session/abc123/diff"
    }
  ]
}
```

**Session fields:**
| Field | Type | Description |
|-------|------|-------------|
| `id` | string | Unique session identifier |
| `cwd` | string | Working directory |
| `name` | string? | User-assigned name |
| `source` | string | Origin: `tui`, `zed`, `tmux`, `dashboard`, `terminal`, `unknown` |
| `status` | string | `active`, `idle`, `streaming`, `ended` |
| `model` | string? | Current model name |
| `thinkingLevel` | string? | Current thinking level |
| `startedAt` | number | Unix timestamp (ms) |
| `endedAt` | number? | Unix timestamp (ms) when ended |
| `tokensIn` | number? | Total input tokens |
| `tokensOut` | number? | Total output tokens |
| `cost` | number? | Total cost in USD |
| `currentTool` | string? | Currently executing tool name |
| `gitBranch` | string? | Current git branch |
| `attachedProposal` | string? | Attached OpenSpec change name |
| `hidden` | boolean? | Whether session is hidden |
| `activeFlowName` | string? | Running flow name |
| `flowStatus` | string? | `running`, `success`, `error`, `aborted` |
| `sessionFile` | string? | Path to session JSONL file |
| `uiUrl` | string | Absolute browser link to the session chat, built from the origin of this request. Append `?embed=1` for a narrow pane. Never stored |
| `diffUrl` | string | Absolute browser link to the session diff (`uiUrl` + `/diff`) |

---

## Session Control

### `POST /api/session/:id/prompt`
Send a text prompt to a session.

**Body:**
```json
{ "text": "your prompt message", "images": [], "delivery": "steer" }
```
- `text` (required): Prompt text
- `images` (optional): Array of `{ type: "image", data: "base64...", mimeType: "image/png" }`
- `delivery` (optional): `"steer"` (while the agent streams: held by the bridge, handed to pi after the current step; cancellable from the browser until then; idle → straight to pi) or `"followUp"` (after the agent finishes). Absent behaves as `"followUp"`. Same modes as the browser composer. ACP sessions have no steering: `"steer"` queues as a follow-up until the current turn ends. Timing and cancellation apply to ordinary prompts only: slash commands (`/…`) are dispatched by the bridge immediately and are never held.

Steer example: `pi-dashboard api POST /api/session/ID/prompt --data '{"text":"focus on X","delivery":"steer"}'`

**Responses:**
- `200`: `{ "success": true }`
- `400`: Missing `text`, invalid `images`, or `delivery` not `"steer"`/`"followUp"` (`delivery must be "steer" or "followUp"`; checked before the session lookup)
- `404`: Session not found
- `502`: No bridge connection (session not connected to dashboard)

### `POST /api/session/:id/abort`
Abort the current operation in a session.

**Body:** `{}`

**Responses:**
- `200`: `{ "success": true }`
- `404`: Session not found

### `POST /api/session/:id/shutdown`
Shut down a pi session (terminates the process, not the server).

**Body:** `{}`

**Responses:**
- `200`: `{ "success": true }`
- `404`: Session not found

### `POST /api/session/:id/rename`
Rename a session.

**Body:**
```json
{ "name": "new-session-name" }
```

**Responses:**
- `200`: `{ "success": true }`
- `400`: Missing `name`
- `404`: Session not found

### `POST /api/session/:id/hide`
Hide a session from the default view.

**Body:** `{}`

**Responses:**
- `200`: `{ "success": true }`
- `404`: Session not found

### `POST /api/session/:id/unhide`
Unhide a previously hidden session.

**Body:** `{}`

**Responses:**
- `200`: `{ "success": true }`
- `404`: Session not found

### `POST /api/session/spawn`
Spawn a new pi session (or a configured ACP agent) in a directory.

**Body:** (every field but `cwd` is optional; an empty string counts as absent)
```json
{
  "cwd": "/path/to/project",
  "agent": "qmt",
  "model": "@planning",
  "thinkingLevel": "high",
  "initialPrompt": "Run the test suite",
  "attachProposal": "add-auth"
}
```

- `model` — `provider/id`, `provider/id:<level>`, `@role` or `@role:<level>`. An
  `@role` is resolved ONCE, at spawn time, against `~/.pi/agent/providers.json#roles`;
  the session keeps that concrete model and does not follow later role edits.
- `thinkingLevel` — `off`, `minimal`, `low`, `medium`, `high`, `xhigh`. For an `@role`
  the level is: this field > the ref `:<level>` suffix > the role's own level. A
  thinking-only body is paired with the Settings default model.
- `initialPrompt` — first prompt, sent once the session registers.
- `attachProposal` — OpenSpec change attached once the session registers (REST only).
- `agent` — ACP agent id; `model` / `thinkingLevel` are pi-only and rejected with it.

**Responses:**
- `200`: `{ "success": true, "data": { "message": "..." } }`
- `400`: Missing `cwd`, a non-string field, an invalid `model`, an unresolvable
  `@role`, an invalid `thinkingLevel`, or `agent` combined with `model` /
  `thinkingLevel`. Validated before anything is spawned or queued.
- `500`: Spawn failed

REST is strict; the WebSocket `spawn_session` verb is lenient: it drops an invalid
or unresolvable choice, spawns with the default model, and reports the drop in
`spawn_result.choiceWarning` (the bus client passes it to `onWarning`).

### `POST /api/session/:id/resume`
Resume or fork an ended session.

**Body:**
```json
{ "mode": "continue" }
```
- `mode`: `"continue"` (resume same session) or `"fork"` (create a new branch from this session)

**Responses:**
- `200`: `{ "success": true, "data": { "message": "..." } }`
- `400`: Invalid `mode` or missing session file
- `404`: Session not found
- `409`: Session is still active or already resuming
- `500`: Spawn failed

---

## Flow Control

### `POST /api/plugins/flows/control`
Control a session's flow (flows plugin route; replaces the removed core
session flow route). Requires operate authority.

**Body:**
```json
{ "sessionId": "abc123", "action": "flow.abort" }
```
- `action`: `"flow.abort"`, `"flow.ask-session"` (`questionId`, optional `requestId`),
  `"flow.dismiss-summary"`,
  `"flow.run"` (`flowName`, optional `task`; relays `notifyParent: true` so dashboard-started runs are attached and steps can ask the parent session; automations stay detached), `"flow.delete"` (`flowName`),
  `"flow.set-edit-mode"` (`enabled: boolean`)

**Responses:**
- `200`: `{ "success": true }`
- `400`: Unknown `action` or invalid payload
- `403`: Missing operate authority
- `404`: Session not found
- `409`: ACP session (`code: "unsupported_for_acp"`)
- `429`: `flow.ask-session` repeated for the same session + `questionId` within 30 s (`code: "throttled"`)

---

## Model Configuration

### `GET /api/models`
List the dashboard's reachable model catalogue (model-introspection surface). Ungated beyond the dashboard's own auth gate — no `pi-proxy-...` Bearer key required (same posture as `GET /api/provider-auth/status`). To inspect available/reachable models, call this endpoint; do NOT parse `~/.pi/agent/providers.json` or `~/.pi/agent/models.json` — that path is wrong and fails silently (those files hold roles/presets, not the catalogue).

**Query:**
- `annotated=1`: return every model plus `excludedReason` (`no-credential` | `oauth-incompatible`); default returns only reachable models.

**Responses:**
- `200`: `{ "object": "list", "data": [{ "id": "provider/modelId", "provider", "reasoning?", "input?", "contextWindow?", "maxTokens?", "cost?", "excludedReason?" }] }` (capability/cost metadata only — never credentials)
- `503`: model runtime (pi-ai) unavailable

### `POST /api/session/:id/model`
Set the model for a session.

**Body:**
```json
{ "provider": "anthropic", "modelId": "claude-sonnet-4-20250514" }
```

**Responses:**
- `200`: `{ "success": true }`
- `400`: Missing `provider` or `modelId`
- `404`: Session not found

### `POST /api/session/:id/thinking-level`
Set the thinking level for a session.

**Body:**
```json
{ "level": "high" }
```

**Responses:**
- `200`: `{ "success": true }`
- `400`: Missing `level`
- `404`: Session not found

---

## OpenSpec

### `POST /api/session/:id/attach-proposal`
Attach an OpenSpec change proposal to a session. Auto-names the session if unnamed.

**Body:**
```json
{ "changeName": "add-new-feature" }
```

**Responses:**
- `200`: `{ "success": true }`
- `400`: Missing `changeName`
- `404`: Session not found

### `POST /api/session/:id/detach-proposal`
Detach the currently attached proposal from a session.

**Body:** `{}`

**Responses:**
- `200`: `{ "success": true }`
- `404`: Session not found

### `GET /api/openspec-archive?cwd=CWD`
List archived OpenSpec changes for a directory.

**Response:**
```json
{
  "success": true,
  "data": [
    { "name": "add-feature", "date": "2025-01-15", "path": "openspec/changes/archive/2025-01-15-add-feature" }
  ]
}
```

---

## Git Operations

All git endpoints are **localhost-only**.

### `GET /api/git/branches?cwd=CWD`
List git branches.

**Response:**
```json
{
  "success": true,
  "data": {
    "current": "main",
    "detached": false,
    "branches": [
      { "name": "main", "isRemote": false, "isCurrent": true },
      { "name": "origin/main", "isRemote": true, "isCurrent": false }
    ]
  }
}
```

### `POST /api/git/checkout`
Checkout a branch.

**Body:**
```json
{ "cwd": "/path", "branch": "feature-branch", "stash": false }
```

**Responses:**
- `200`: `{ "success": true, "data": { "stashed": false } }`
- `409`: Dirty working tree (returns `{ "success": false, "dirty": true, "files": [...] }`)

### `POST /api/git/init`
Initialize a git repository.

**Body:** `{ "cwd": "/path" }`

### `POST /api/git/stash-pop`
Pop the most recent stash.

**Body:** `{ "cwd": "/path" }`

**Response:** `{ "success": true, "data": { "conflicts": false } }`

---

## Files & Browse

### `GET /api/file?cwd=CWD&path=RELPATH`
Read a file or list a directory (localhost-only).

**Response (file):**
```json
{ "success": true, "data": { "type": "file", "content": "file contents..." } }
```

**Response (directory):**
```json
{ "success": true, "data": { "type": "directory", "entries": ["file1.ts", "dir/"] } }
```

### `GET /api/browse?path=PATH`
Browse directories (localhost-only).

**Response:**
```json
{
  "success": true,
  "data": {
    "current": "/Users/me/projects",
    "parent": "/Users/me",
    "entries": [
      { "name": "my-app", "path": "/Users/me/projects/my-app", "isGit": true, "isPi": true }
    ]
  }
}
```

### `GET /api/readme?cwd=CWD`
Read README.md from a directory (localhost-only).

---

## Events

### `GET /api/events/:sessionId/:seq`
Fetch a specific event by sequence number.

**Response:**
```json
{
  "success": true,
  "data": {
    "eventType": "tool_use",
    "timestamp": 1711900000000,
    "data": { "toolName": "Edit", "input": "..." }
  }
}
```

### `GET /api/events/stream`
Server-Sent Events feed of agent transitions, for a controller that reacts instead of polling (observe tier).
Query: `session=<id>[,<id>…]` (full ids) and `types=<type>[,<type>…]`. Unknown type → `400`.
The response never ends: it starts with a `ready` frame, then every currently open question as `question_opened`, then live events. A `: ping` comment arrives every 20 s.

```
retry: 3000
event: ready
data: {"sessions":["<id>"],"types":["status","question_opened"]}

id: 1
event: question_opened
data: {"type":"question_opened","sessionId":"<id>","questionId":"<qid>","questionType":"select","preview":"Push to main?","sessionLabel":"<label>"}
```

| Event | Data |
|---|---|
| `session_added` | `sessionId`, `status?`, `cwd?`, `name?` |
| `status` | `sessionId`, `from?` (absent when the previous status is unknown), `to` (`active`, `idle`, `streaming`, `ended`). Emitted only when the status changes |
| `session_removed` | `sessionId` |
| `question_opened` | `sessionId`, `questionId`, `questionType`, `preview`, `sessionLabel`. Detail and answer: `GET /api/questions/:id`, `POST /api/questions/:id/answer` |
| `question_closed` | `sessionId`, `questionId`, `reason` (`answered`, `removed`) |

Visibility follows the session list: an event for a session the caller may not see is not sent. Not exposed as an MCP tool.

### `GET /api/session-diff?sessionId=ID`
Get file changes made during a session (localhost-only).

**Response:**
```json
{
  "success": true,
  "data": {
    "isGitRepo": true,
    "files": [
      {
        "path": "src/app.ts",
        "changes": [{ "type": "edit", "timestamp": 1711900000000, "message": "Add feature" }],
        "gitDiff": "--- a/src/app.ts\n+++ b/src/app.ts\n..."
      }
    ]
  }
}
```

---

## Configuration

### `GET /api/config`
Read server configuration (redacted secrets, localhost-only).

### `PUT /api/config`
Update server configuration (partial merge, localhost-only).

**Body (any subset):**
```json
{
  "port": 8000,
  "autoShutdown": true,
  "shutdownIdleSeconds": 300,
  "spawnStrategy": "headless",
  "tunnel": { "enabled": true }
}
```

---

## Tunnel

### `GET /api/tunnel-status`
Check tunnel status.

**Response:**
```json
{ "status": "active", "url": "https://abc.share.zrok.io", "serverOs": "darwin" }
```
Status can be `active`, `inactive`, or `unavailable`.

### `POST /api/tunnel-connect`
Create a tunnel connection.

### `POST /api/tunnel-disconnect`
Disconnect the active tunnel.

**Body (optional):**
```json
{ "forget": true }
```
When `forget: true`, releases reserved URL (zrok v2 `zrok2 delete name`) and clears config `tunnel.zrok.reservedName`. Without body or `forget: false`, plain disconnect preserves reserved URL + config (URL stable on next connect).

---

## Server Lifecycle

### `POST /api/shutdown`
Shut down the dashboard server (localhost-only). Flushes persistence before exit.

**Response:** `{ "ok": true }`

---

## Pi Resources

### `GET /api/pi-resources?cwd=CWD`
List discovered extensions, skills, and prompts (localhost-only).

### `GET /api/pi-resource-file?path=FILEPATH`
Read a pi resource file (localhost-only, restricted to allowed locations).

### `GET /api/editors?path=CWD`
Detect available editors (localhost-only).

### `POST /api/open-editor`
Open a file in an editor (localhost-only).

**Body:**
```json
{ "path": "/project", "editor": "vscode", "file": "src/app.ts", "line": 42 }
```

---

## Pinned Directories

### `GET /api/pinned-dirs`
List pinned directories.

**Response:**
```json
{ "success": true, "data": ["/path/to/project1", "/path/to/project2"] }
```

---

## Access Provisioning

An agent proposes the folders a project needs; the dashboard operator approves them line by line. A request is a proposal: it writes no grant and no configuration. Requests are in memory only (a server restart forgets them) and expire 10 minutes after creation. Use the `project-access` skill rather than calling these by hand. Replies use the usual envelope: `{ "success": true, "data": … }` or `{ "success": false, "error": "<code>", … }`.

### `POST /api/access/provision`
Propose a request. Delivered as a dialog only to operator browsers (operate tier holding a prompt capability).

**Body:**
```json
{ "projectRoot": "/abs/project", "lines": [{ "path": "../shared-lib", "why": "sibling package" }], "remote": ["lan"] }
```
- `projectRoot`: absolute path to a directory holding `.git` or `.pi`; its real path is the per-project key
- `lines`: 0–32 entries; `path` absolute, `~/`-rooted or relative to the root; `why` optional (cut at 200 characters, control characters removed)
- `remote` (optional): `lan`, `internet`, `device` — hand-off to the Remote access dialog, nothing is configured

**Response `200`:** `{ "success": true, "data": { "requestId", "status": "pending", "projectRoot", "lines": [{ "lineId", "path", "why", "classification", "projectRoot"? }], "remote": [{ "goal" }], "createdAt", "expiresAt" } }`. `classification`: `invalid`, `missing`, `forbidden`, `sensitive`, `in-root`, `covered`, `grantable`.

**Refusals** (`error`, plus `reason` / `requestId` / `retryAfterMs` where noted; `retry-after` header on 429):
- `400`: `empty`, `too-many-lines`, `invalid-request`, `invalid-root` (`reason`: `not-absolute`, `missing`, `not-directory`, `forbidden`, `no-marker`)
- `409`: `pending-exists` (`requestId` of the open one), `no-operator`, `prompting-disabled`, `report-mode`
- `429`: `capacity`, `rate-limited`, `cooldown` (each with `retryAfterMs`)
- `503`: `disabled` (grant prompt kill switch)

### `GET /api/access/provision`
Pending requests: `{ "success": true, "data": { "requests": [ …request views ] } }`. Observe tier.

### `GET /api/access/provision/:id`
One request: `status` (`pending`, `settled`, `dismissed`, `expired`) and, once ended, each line's `outcome` (`granted`, `rejected`, `changed`, `refused`, `failed`) with `reason`, and each remote goal's `outcome` (`handed-off`). `404 not-found` for an unknown id or after a server restart.

### `POST /api/access/provision/:id/settle` · `POST /api/access/provision/dismiss-all`
Operator-only: `403 no-capability` without a live prompt capability. Used by the dashboard UI, never by an agent or skill. `settle` is `409 already-settled` once the request ended.

---

## Open Questions

Every open `ask_user` question of every session the caller may see, including hidden, headless, automation and goal-driver sessions. Question ids are opaque URL-safe strings, stable while the question is pending (also across a bridge reconnect). A question the caller may not see is `404`, the same as an unknown id. Reads need the `observe` tier, answers the `control` tier. These routes are not exposed as MCP tools.

### `GET /api/questions`
List open questions, newest first. Rows carry no context bodies.

**Response:**
```json
{ "success": true, "data": [
  { "id": "Zk3...", "sessionId": "abc", "sessionLabel": "my session", "changeName": "add-x",
    "preview": "Resume or hand back?", "type": "select", "origin": "chat-gateway",
    "askedAt": 1700000000000, "briefStatus": "ready" } ] }
```
- `origin` (optional): `file` (agent file-access prompt), `chat-gateway`, `widget-bar`
- `briefStatus`: `provided`, `pending`, `ready`, `failed` or `unavailable`

### `GET /api/questions/:id`
Full question: options, brief (with `briefLabel`), context snapshot and an `answerable` flag (false for file-access prompts).

**Responses:**
- `200`: `{ "success": true, "data": { ...row, "question": "...", "options": [], "brief": "...", "snapshot": {}, "answerable": true } }`
- `404`: Unknown, no longer pending, already answered, or not visible to the caller

### `POST /api/questions/:id/answer`
Answer or cancel an open question. At most one answer is ever transmitted per question, across this route, the dashboard chat and the question dialog.

**Body** (exactly one form):
```json
{ "answer": "Resume" }
```
```json
{ "cancelled": true }
```
`answer` uses the encoding the dashboard chat sends: `confirm` → `"true"` / `"false"`; `select` → one of the options; `multiselect` → JSON array of distinct options (`"[]"` allowed, distinct from cancel); `input` / `editor` → any string, empty allowed; `batch` → JSON array with one entry per sub-question. Text only: images cannot be sent on this route.

**Responses:**
- `200`: `{ "success": true, "data": { "transmitted": true } }`. `transmitted` is not a delivery guarantee. `false` means the session's bridge was not reachable: the question stays open and the same answer can be posted again.
- `400`: Both or neither of `answer` / `cancelled`, or an answer invalid for the prompt type; nothing is transmitted
- `403`: File-access prompt (answered on the Access page), or the caller's tier is below `control`
- `404`: Unknown or not visible (also an id answered more than 10 minutes ago, or before a server restart)
- `409`: `{ "error": "answered" }`: an answer was transmitted within the last 10 minutes

### `POST /api/questions/:id/summarize`
Generate a brief for a question whose brief is not a generated one (the dialog's "Summarize" action). The result is stored like an automatic brief.

**Body:** `{}`

**Responses:**
- `200`: `{ "success": true, "data": { ...question detail with the new brief } }`
- `404`: Unknown or not visible
- `409`: Already answered, or the brief is already generated
- `502` / `503`: Generation failed or timed out / the `@fast` role does not resolve; the current brief is kept and the call may be retried
