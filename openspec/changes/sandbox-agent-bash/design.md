# Design: sandbox-agent-bash

## Context

- `path-gate/` gates `read`/`write`/`edit` through pi's `tool_call` event. `RootsProvider` and
  `GrantCache` already compute the folders this change needs.
- pi 1.11 lets an extension replace `bash` by registering a tool with the same name, and
  `createBashToolDefinition(cwd, { operations })` keeps pi's own streaming, truncation and rendering
  (`dist/core/tools/bash.d.ts`). A registered tool cannot be unregistered (`docs/extensions.md:2797`).
- `BashOperations.exec(command, cwd, options)` is the seam: it receives the final command and spawns it.
- srt exposes a process-wide `SandboxManager`. `wrapWithSandbox(command, shell, customConfig, signal,
  { commandId })` takes a per-command policy and attributes violations by id.
- Several pi sessions (sub-agents) can share one process, each with its own cwd.
- Spike scripts and logs are in `/tmp/srt-spike-results` on the author's machine and are not durable;
  task 1.1 turns the useful ones into tests.

## Goals / Non-Goals

**Goals:** confine agent `bash` and its children on macOS and Linux; one folder policy with the path
gate; honest state; no change when off.

**Non-Goals:** Windows, sandboxing pi or its extensions, custom tools and MCP servers, internet
filtering, pausing a command mid-read, and containing deliberately hostile code.

## Decisions

### D1 - OS sandbox around the process, through srt (durable)

Command-text checks cannot see what a script does. A virtual filesystem needs a driver per OS and
still allows the original path. A container changes the toolchain. srt uses Seatbelt and bubblewrap,
needs no driver, and was measured on this repo. It is pre-1.0, so the version is pinned exactly and all
use sits behind one adapter, `bash-sandbox/srt-adapter.ts`. It is imported only when the setting is on.

### D2 - Replace `bash`, delegate to pi's own definition

Register `bash` from `createBashToolDefinition` with custom `operations` that wrap the command and
then call `createLocalBashOperations().exec`. Rewriting `event.input.command` in `tool_call` was
rejected: the wrapped command would appear in the transcript, and later handlers would judge the
wrapper instead of the command. The user's `shellPath` and `shellCommandPrefix` are passed on, as pi does
(`dist/core/agent-session.js:3160`).

pi picks the tool object before `tool_call` handlers run, so registering on change would miss commands
already in the batch. The replacement is therefore installed at session start when pi's own `bash` is
available in that session, and only then. Its `execute` reads the setting on every call; when it is off, the
call goes to pi's local operations unchanged. The two extra parameters are declared only while the
setting is on, by registering again. For sandboxed runs the shell path comes from the user's settings only: a project's
`shellPath` would run outside the sandbox. Unsandboxed runs use pi's merged settings, as today. The command prefix runs inside it.

The definition is a copy with two more parameters. Its `execute` runs per call, so the approval, policy
and `commandId` of one call are built there in local variables and passed to a fresh `operations` object.
Nothing is shared between parallel calls. Existing
`tool_call` guards (credential guard, path gate) still run first and see the real command.

pi keeps one owner per tool name, so another extension may win. The state is therefore computed from
the *active* tool's identity, not from our having registered one.

### D3 - Policy is built per command

```mermaid
flowchart LR
  R[RootsProvider] --> P[policy.ts]
  G[GrantCache] --> P
  B[built-in tool folders<br/>+ user extras] --> P
  S[sensitive paths] --> P
  O[one-shot allowances] --> P
  P --> W[srt wrap, commandId]
  W --> X[command + children]
  X --> V{exit error and<br/>blocked path?}
  V -- no --> D[result]
  V -- yes --> A[path-gate prompt]
  A --> D
```

- Unreadable: home, `/Volumes`, `/mnt`, `/media`, `/srv`, `/root`. Then the allowed folders are opened,
  then sensitive paths and pi's agent directory are denied again. Measured with 0.0.84 on macOS and Linux:
  a denied folder inside an allowed one stays closed. On macOS a single file inside a denied folder cannot
  be opened again, so sensitive paths have no `Allow once` here, and a skill inside the agent directory is
  opened by naming its own folder while the agent directory stays closed (measured). If the workspace contains
  the agent directory, its skills stay hidden from commands. On macOS a read denial alone does not stop
  writes (measured: a hidden key could be overwritten), so every closed path is also in `denyWrite`.
- Writable: workspace, checkout roots, grants, the private temp folder and a sandbox-only package cache.
  Shared temp folders are not writable: jiti runs code cached in `os.tmpdir()/jiti`, and the sudo helper
  lives in `os.tmpdir()/pi-askpass-*`. The path gate still allows them for `write`; this is stricter.
- A saved grant is writable for the file tools today, whatever its `mode`; the sandbox matches that.
- `policy.ts` is pure, so the mapping is testable without an OS sandbox.
- Files outside home that every user may read (`/etc`, `/opt`) stay readable. Denying `/` breaks
  toolchains. The UI copy says "your home folder", not "all files".

Built-in tool folders found by the spike: Node install, npm, pnpm and its cache, `.gitconfig` plus its
`include.path` files. The srt helper's own folder must be readable on Linux: when it was hidden, every
command failed to start, which looked like perfect blocking.

### D4 - Closed routes

| Route | Handling |
|---|---|
| Host loopback | blocked; `allowLocalServers` (default off) opens it on macOS, where srt cannot exclude one port. On Linux the command has its own network namespace, so its own servers work and the host's stay hidden |
| Unix sockets, macOS | allowed only in one private folder per pi process. srt takes this list process-wide, not per command, so sessions sharing a process share this folder; files in the private temp folder stay per session |
| Unix sockets, Linux | all blocked: srt cannot filter by path. `tsx` fails as a result; see Risks |
| Apple Events, `launchd`, Docker, SSH agent | srt default deny |
| Editor task folders (`.vscode`, `.idea`) | found and denied with the same search as repositories |
| Git hooks and config | explicit absolute `denyWrite` for each repository found under writable roots, because srt searches relative to `process.cwd()` and to a limited depth |
| Project `.pi` folder | explicit `denyWrite`; pi loads extensions, packages and MCP servers from it. The agent can still use `write` |
| Dashboard credentials | `PI_DASHBOARD_TOKEN` and the sudo helper's variables are removed from the environment |
| Internet | allowed through srt's proxy by an ask callback; private ranges and the dashboard's own published names are denied, also after name resolution. With a parent proxy srt cannot check resolved addresses, so the callback resolves the name locally first and refuses private or unresolvable results. The proxy may resolve differently; accepted |
| Sandbox code inside the workspace (this repository) | srt and the bridge are loaded from a path that is explicitly `denyWrite` |

On macOS srt's patterns cover hooks that appear later. On Linux repositories are searched before each
command, because others may create one between commands; the search is bounded and its cost is measured in
task 1.6. A command that creates a repository can put a hook in it in the same run on
Linux (measured). That repository is as untrusted as any script the command wrote, so the result reports
it rather than claiming protection. If the bound is hit, the command is refused rather than run with an
unprotected repository.

Changing the process directory (`process.chdir`) to steer srt was rejected: it is shared by all
sessions in the process.

### D5 - Approval never re-runs a command

Showing "allow and retry" would be smoother, but a script may already have written, sent or deleted
something. The agent gets the decision and can judge whether to re-run. The prompt reuses the path
gate's handler path (mutex, timeout, suppression, grant link), with new metadata kinds so the card can
say that a shell command was blocked. The server knows prompt kinds by name (`event-wiring.ts:441,2744`,
`question-store.ts:44`), so one shared list replaces those copies; otherwise `Always allow` and remembered
denials would fail. Prompt text passes through the vault masker before it leaves the bridge, because
prompts do not go through the event filter.

One-shot allowances live in memory, are keyed by session, and are consumed by the next command.
Only grantable, non-sensitive paths are asked about. Switching session YOLO either way clears them. Preference files and other known probes are ignored.

### D6 - `access` and `unsandboxed`

Linux hides blocked paths, so nothing can be offered after a failed read. Guessing a path from
"No such file" output would let script output choose what the operator is asked, so it is not done.
Instead the agent states what it needs. Command text and reason are shown as untrusted text.

`unsandboxed` covers what cannot work inside: `sudo` (its prompt helper uses a Unix socket), Git over
SSH, Docker, and `pnpm install` on macOS. It is never remembered. "Stop asking" does not answer it because it
removes the boundary instead of adding a folder; session YOLO makes it unnecessary. If approval fatigue shows up in use, a later change can
consider saved exceptions.

### D7 - Self-test with a positive control (durable)

Each check needs a control. The test (1) prints a random marker, (2) writes and reads a workspace temp
file, (3) fails to read a random canary outside the allowed folders, while (4) the same read succeeds
unsandboxed. It also (5) fails to write outside, (6) to reach a loopback server and (7) to reach a Unix
socket, each with an unsandboxed control. Without controls, a broken sandbox passes. Missing seccomp on
Linux is a failure, because srt then only warns. The canary sits in a private folder that the test policy
relies on as in a real session: in the home folder, denied by the ordinary rule. Only when home is the
workspace is an explicit denial used. With local servers allowed, check 6 is skipped. Results are cached per policy shape; a launch
failure clears the cache and sets Not working.

### D8 - Failure behaviour

Supported platform but broken: refuse, because the user asked for protection. Unsupported platform:
run and show Not protected, because refusing would remove `bash` from Windows sessions of a user whose
configuration is shared.

### D9 - Configuration

`agentBashSandbox: { enabled: false, allowLocalServers: false, extraReadFolders: [] }` in the user's
dashboard configuration, with the same parser, env override and signature-based reload as
`agentPathGate`. Project files are ignored because the agent can write them. With home as the workspace,
`write` could reach the configuration, the grant store or pi's user settings, so a check that does not
depend on the path gate setting asks for those while the sandbox is on. It joins "Check files
outside the session folder" in one always-visible section of the Folder access page. The sandbox also denies access to that configuration file.

### D10 - One gate, two enforcers (durable)

`accessPolicy` (roots, grants, sensitive paths, session mode) is shared. The path gate and the sandbox
only consume it. Replacing the path gate with the sandbox was considered and rejected:

| Need | Path gate | OS sandbox |
|---|---|---|
| Ask before access | yes | no, it can only fail the access |
| Name the exact file | always | macOS only |
| `read`/`write`/`edit`, which run inside pi | yes | only if moved to child processes |
| Scripts and child processes | no | yes |
| Windows | yes | not yet |

`path-containment-guard` stays as it is: it serves unattended sessions, where nobody can be asked.

### D11 - Session YOLO is its own mode, not a longer "Stop asking"

"Stop asking" is server-held, dashboard-wide and answers prompts one by one. Session YOLO is
bridge-held and short-circuits both enforcers. Reusing the first would need an unlimited duration, an
unscoped root and exceptions for sensitive paths, which removes all of its rules for everybody.

- State: `Map<sessionId, { on, by, at }>` in process-global `BridgeState`, so an extension reload keeps
  it and a pi restart drops it. Never written to disk.
- Browser to server: `set_session_yolo { sessionId, on }`, owner-gated like `send_prompt`. Switching on
  needs tier `operate`: from the session for a signed-in user, from the device record for a paired device
  (its socket carries `deviceId` but no `sessionTier`, `server.ts:5604`). A connection with neither needs
  local proof even with `requireLocalProof` off, because `decideWsTier` lets tierless sockets through. The
  same check guards the answer to an `unsandboxed` card, which otherwise travels as `prompt_response` at
  tier `control`; off is allowed from `control`, since it only restores protection. The message tier table
  holds one tier per type, so on and off are two message types.
- Server to bridge: a control message on the session's authenticated bridge connection. The bridge
  answers with its state, and the client shows only that.
- In-process sub-agents: `initBridge` returns early for them (`bridge.ts:186`), so today they get no path
  gate either. The `bash` replacement is installed before that return, with the child's own cwd. The child
  needs an explicit parent id from the component that started it, because `isBridgeReentry` only sees "another
  pi instance". With one it reads the parent's mode on every call and asks in the parent's session. Without
  one it is guarded and cannot ask. Gating the
  file tools of such sub-agents would change behaviour with the sandbox off and is left as a recorded gap.
- Moving a session to another dashboard clears the mode, because its owner and devices change.
- The entry is deleted on every `session_shutdown` except an extension reload, and on session replacement.
- A waiting card is released with its own outcome, `session-yolo`: the call runs, and nothing is saved even
  when the open card is the `Always allow` confirmation. A card about an ended command closes without effect. Cancelling it would count as `Deny` and could record a
  lasting refusal. Calls queued behind it check the mode again when their turn comes.
- The server answers a switch request with confirmed, refused or no bridge; the client gives up after 5 s.
- MCP, chat gateway and plugin message roads do not expose the switch.
- One press, no confirmation, by the user's decision. The composer and header state plus the transcript
  entry make a mistaken press visible, and a second press undoes the mode.

The remaining modes of T3 Code belong to `add-supervised-tool-approval`. Its Supervised state and session
YOLO are mutually exclusive; whichever ships second adds the combined control and its transition rules.

### D12 - Allowing a whole project from the agent's card

The card offered only the containing folder, so work in a second project asked once per folder: 75 of the
93 saved grants on the author's machine came from agent cards, many for neighbouring folders.

- **Which folder:** the innermost Git checkout root, found with `checkoutRootsAsync` and `isBoundCheckoutAsync`,
  which containment already uses. Only `thisCheckout` counts, so a worktree never opens its main checkout.
  A free choice of parent, as in the dashboard's dialog, was rejected: the agent chooses which path is asked
  about, and a list of parents invites a grant of `~/Project`. Folders without Git keep today's options;
  the user can add them in Settings.
- **When it is looked up:** only when a card is about to be shown, starting from the nearest existing folder, with
  a time limit. In-root calls and "Stop asking" answers do not wait for it.
- **Server check:** `handlePathGrantRequest` derives the folder from the confirmed path and refuses any other. It
  gains a second accepted result, the project root it resolves itself, but only when the confirmation named
  that root. The confirmation is consumed before the asynchronous lookup, so it cannot be used twice.
- **Prompt data:** the first card keeps `subject` as the containing folder, because `Deny` and "Stop asking" use it.
  The project folder travels in its own field; the confirmation's `subject` is the folder to be saved.
- **Compatibility:** the server announces support beside the grant store id. Without it the option is hidden;
  an older server would otherwise refuse the grant after the user confirmed it. The stored format is unchanged,
  so a rollback keeps project grants working; they stay listed and revocable in Settings.

## Risks / Trade-offs

- **[A project grant is wider and lasts in every session]** -> the confirmation names the folder and says "read and
  change". Sensitive locations are never covered: a root that contains one is not offered. As with every saved folder, the dashboard's own file
  viewer may open the files too.
- **[An unsandboxed script can run `git init` in a parent folder to make it look like a project]** -> such a
  script already has the user's access. The full path is shown twice, and home and system folders are never offered.

- **[A stolen or unattended signed-in device can switch YOLO on]** -> accepted by the user, who chose no
  extra local approval. Limited to the `operate` tier, logged with the device, and visible everywhere.
- **[Prompt injection under YOLO can read keys and send them out]** -> inherent in "everything off"; the
  button's description says so. It is off in each new session.
- **[An unsandboxed command could switch YOLO on by itself]** -> with the sandbox off or unsupported, a
  script can already use the user's local credentials. Such a script has full file access anyway, but
  could also silence the path gate. The transcript entry shows it. Recorded in residual risks.

- **[`tsx` and other Unix-socket tools fail on Linux]** -> `unsandboxed` works but prompts each time.
  Allowing sockets reopened the `tmux` escape. Hiding `/tmp` and `/run` closed it again and all tests
  matched the baseline, but `pnpm install` hung. Task 1.3 finds the cause. If no safe profile exists,
  Linux ships with this limit documented.
- **[A dev server started in the sandbox on Linux is not reachable from the browser or live preview]** -> each
  command has its own network namespace. Starting it needs `unsandboxed`; the result text says so.
- **[Programs that ignore proxy variables lose internet access]** -> plain Node `fetch` is one. The runner sets
  `NODE_USE_ENV_PROXY=1`; others are documented.
- **[`git config`, `git remote add` and `git push -u` fail]** -> repository configuration is write-protected
  because it can name programs to run. The agent requests `unsandboxed`.
- **[Blocked loopback breaks tests that start servers on macOS]** -> `allowLocalServers`, with the
  dashboard exposure stated beside it.
- **[srt is pre-1.0]** -> exact pin, one adapter, self-test, and an OS-level test suite run on upgrade.
- **[Ubuntu 24.04 restricts user namespaces]** -> detected by the self-test, with the remedy shown. The
  sandbox does not change system settings itself.
- **[A cooperative path remains]** -> the agent can still write `package.json` or, through `write`,
  a hook. The user running it later runs it unconfined. Stated in the docs.
- **[Vault values are in the command's environment]** -> a script can still send them over the internet.
  This is unchanged from today and out of scope; the docs must not claim otherwise.
- **[Extra prompts]** -> at most one after a command, none on success.

## Migration Plan

Default off, so nothing changes on upgrade. Roll out by opt-in on macOS and Linux. Roll back with the
setting or `PI_DASHBOARD_AGENT_BASH_SANDBOX=off`; no stored data needs converting. An older bridge
reports no state and is shown as Not protected.

## Open Questions

1. Can Linux allow private Unix sockets without reopening host sockets or breaking `pnpm install`?
   (task 1.3)
2. Do `codemode` scripts and every sub-agent kind reach the replaced `bash`? (task 1.2) If one does not,
   its `bash` is refused while the setting is on, or the change returns to planning.
3. Do systemd and D-Bus give an escape on an ordinary Linux desktop? The container spike could not
   test this. (task 1.4) A working escape blocks the Linux release, not the macOS one.
