# agent-path-confinement

## MODIFIED Requirements

### Requirement: Out-of-root path tool calls are gated before execution

When the gate is enabled, the system SHALL evaluate every `read`, `write` and `edit` tool call of a pi session before the tool executes. The target path SHALL be resolved by the same rules the tool itself applies to its path argument (including home-directory expansion and resolution against the session working directory), and SHALL then be canonicalised to the location the tool would actually open or create before comparison: existing path components through their real path, and a symlink whose own target does not exist (a dangling symlink) followed to that target. The link text SHALL be resolved component by component from the link's real parent directory, as the operating system resolves it: absolute link text starts from its root, a `..` component takes the parent of the already-resolved prefix, and any existing component SHALL be resolved through its real path before the next component is applied. The hop bound SHALL count every link followed for one call. A chain of symlinks that cannot be resolved within a bounded number of hops SHALL count as the gate erroring. Containment SHALL be decided component-wise, never by string prefix, with case sensitivity taken from the filesystem. A call whose canonical target lies within the session's roots SHALL proceed without a prompt. A call whose canonical target lies outside them SHALL NOT execute unless the operator allows it, or a live YOLO session the operator activated answers it as defined by the YOLO requirement of this capability. No other tool SHALL be gated by this capability. Because pi changed these rules in 1.11.0 and a session may run an older pi, the target SHALL be resolved both ways: as pi 1.11.0 does (the path as written, keeping a leading `@` and Unicode spaces; for a tool that needs an existing entry, the first of pi's candidate spellings that names an entry, else the path as written) and as pi before 1.11.0 does (a leading `@` removed, Unicode spaces turned into plain ones, and for `read` the filename-variant fallback). When the two readings give different targets, each target SHALL be decided on its own, one after the other, with its own prompt, grant, suppression, YOLO decision and log record as if it were a separate call. The call SHALL run only when every target is allowed; the first refusal SHALL end it. The prompts of one call SHALL be asked without another call's prompt between them, and one configured timeout, starting when the first of them is asked, SHALL bound them together. A grant saved for the first target SHALL count for the second. Where this capability says that a call runs or proceeds because a target was allowed, that holds for the target; the call still waits for its other target. A lookup that fails for another reason than a missing entry SHALL select that spelling, as pi does.

While `agentBashSandbox.enabled` is on and session YOLO is off, a `write` or `edit` on a file that controls the sandbox (`agent-bash-sandbox`) SHALL be asked about even when it is in-root or this gate is disabled.

While session YOLO (`agent-session-yolo`) is on for the session, every call this capability gates SHALL run without a question, a block or a server request, including a call on a sensitive path and a call with no interactive UI. This overrides every other requirement of this capability that asks about or blocks a call; one record with the outcome `session-yolo` SHALL be logged for each call that is not in-root, in addition to the outcomes this capability lists elsewhere.

#### Scenario: In-root read proceeds silently

- **GIVEN** a session whose working directory is `/w/repo`
- **WHEN** the agent reads `/w/repo/src/a.ts`
- **THEN** the tool SHALL run and no prompt SHALL be raised

#### Scenario: Out-of-root read asks first

- **GIVEN** a session whose working directory is `/w/repo` and no YOLO session is live
- **WHEN** the agent reads `/w/other/secret.txt`
- **THEN** the tool SHALL NOT run until the operator answers

#### Scenario: Relative traversal is resolved before comparison

- **GIVEN** a session whose working directory is `/w/repo`
- **WHEN** the agent reads `../other/x.txt`
- **THEN** the call SHALL be treated as a read of `/w/other/x.txt` and asked about

#### Scenario: Home-directory shorthand is resolved as the tool resolves it

- **GIVEN** a session whose working directory is `/w/repo`
- **WHEN** the agent reads `~/.ssh/id_rsa`
- **THEN** the call SHALL be treated as a read of the file in the user's home directory and asked about, not as a path inside `/w/repo`

#### Scenario: A leading @ marker is resolved as the tool resolves it

- **WHEN** the agent writes `@/etc/hosts`
- **THEN** the call SHALL be asked about, naming `/etc/hosts`, because an older pi would write there

#### Scenario: A string-prefix sibling is not inside the root

- **GIVEN** a session whose working directory is `/w/repo`
- **WHEN** the agent reads `/w/repo-old/a.txt`
- **THEN** the call SHALL be asked about

#### Scenario: A symlink inside the root pointing outside is asked about

- **GIVEN** `/w/repo/link` is a symlink to `/w/other`
- **WHEN** the agent writes `/w/repo/link/f.txt`
- **THEN** the call SHALL be treated as a write of `/w/other/f.txt` and asked about

#### Scenario: A dangling symlink inside the root pointing outside is asked about

- **GIVEN** `/w/repo/link` is a symlink to the not-yet-existing `/w/other/new.txt`
- **WHEN** the agent writes `/w/repo/link`
- **THEN** the call SHALL be treated as a write of `/w/other/new.txt` and asked about

#### Scenario: A relative dangling link under a symlinked directory is resolved from its real parent

- **GIVEN** `/w/repo/s` is a symlink to `/w/other/deep`, and `/w/other/deep/link` is a symlink to the not-yet-existing `../new.txt`
- **WHEN** the agent writes `/w/repo/s/link`
- **THEN** the call SHALL be treated as a write of `/w/other/new.txt` and asked about

#### Scenario: Other tools are not gated

- **WHEN** the agent runs `bash` with `cat /w/other/secret.txt`
- **THEN** this capability SHALL NOT raise a prompt or block the call

#### Scenario: A name that starts with @ is judged as written too
- **GIVEN** a session whose working directory is `/w/repo`, where `/w/repo/@link` is a symlink to `/w/other/secret.txt` and `/w/repo/link` is a regular file
- **WHEN** the agent reads `@link`
- **THEN** the call SHALL be asked about, naming `/w/other/secret.txt`

#### Scenario: An in-root path with a leading @ raises no prompt
- **GIVEN** a session whose working directory is `/w/repo`
- **WHEN** the agent reads `@types/global.d.ts`
- **THEN** the tool SHALL run and no prompt SHALL be raised

#### Scenario: A name with a Unicode space is judged as written too
- **GIVEN** `/w/repo/a<U+3000>b` is a symlink to `/w/other/x` and `/w/repo/a b` does not exist
- **WHEN** the agent edits `a<U+3000>b`
- **THEN** the call SHALL be asked about, naming `/w/other/x`

#### Scenario: Session YOLO skips the gate

- **GIVEN** session YOLO is on for the session
- **WHEN** the agent reads `~/.aws/credentials`
- **THEN** the tool SHALL run without a prompt and one record SHALL name outcome `session-yolo`

### Requirement: Always allow requires a second deliberate step

`Always allow <directory>` SHALL be offered only when the gated path's containing directory is grantable under the path-grant store's forbidden-subject rules and the attached dashboard has proven that it writes the same grant store the gate reads. That proof SHALL NOT be inferred from the dashboard URL's hostname; when it is absent (an older dashboard, no dashboard, or a different store), the prompt SHALL say the answer cannot be remembered. Choosing it SHALL raise a second confirmation naming the exact directory to be persisted and stating that it can be revoked in Settings ▸ Access. Only an explicit confirmation SHALL persist the grant. The directory SHALL be the gated file's containing directory (or the gated path itself when it is a directory). This is the directory other requirements mean when they refer to the one this requirement names. No ancestor of it SHALL be offered, except the project folder defined below. Cancelling the confirmation SHALL be treated as `Deny`. It SHALL NOT be offered for a path of the requirement "Some agent-directory paths are asked about even for reads", wherever its containing directory lies.

Beside that option, the prompt SHALL offer `Always allow the whole project <directory>` when every one of these holds: `Always allow <directory>` is offered; the containing directory lies inside a Git checkout; the root of the innermost such checkout is a strict ancestor of the containing directory; that root is itself grantable under the same forbidden-subject rules; and the attached dashboard has announced that it accepts project grants. For a linked worktree the root SHALL be the worktree's own, never the main checkout's. The root SHALL be confirmed as belonging to the repository it was resolved from, as file-read containment does. When the root cannot be determined within a bounded time the option SHALL be left out and the prompt shown without it. No other ancestor SHALL be offered.

Choosing the project option SHALL raise the same second confirmation, naming the project folder, and saying that the agent may then read and change everything in it, including nested repositories, in every session. Both always-allow options SHALL say that they cover reading and changing files. Both SHALL admit the whole subtree of the saved directory.

Before saving a project grant, the server SHALL determine the project folder itself from the confirmed path, and SHALL refuse when it differs from the folder the confirmation named or is not grantable. A refusal SHALL be treated as a failed grant write. `Deny` SHALL be remembered for the containing directory only, never for the project.

A call that waited behind another prompt SHALL be checked against the grants saved meanwhile before it is asked about.

#### Scenario: Confirmed always-allow persists and runs

- **WHEN** the operator chooses `Always allow /w/other/docs` and confirms
- **THEN** `/w/other/docs` SHALL be recorded in the path-grant store and the call SHALL run

#### Scenario: Cancelled confirmation denies

- **WHEN** the operator chooses `Always allow /w/other/docs` and cancels the confirmation
- **THEN** the call SHALL be blocked and no grant SHALL be recorded

#### Scenario: No ancestor is offered

- **GIVEN** `/w/other/docs` is not inside a Git checkout
- **WHEN** a read of `/w/other/docs/a.md` is gated
- **THEN** no option SHALL name `/w/other` or any other ancestor of `/w/other/docs`

#### Scenario: The whole project is offered and covers sibling folders

- **GIVEN** `/w/other` is the root of a Git checkout and the dashboard accepts project grants
- **WHEN** a read of `/w/other/docs/a.md` is gated, and the operator chooses `Always allow the whole project /w/other` and confirms
- **THEN** only `/w/other` SHALL be recorded, the call SHALL run, and a later write of `/w/other/src/deep/b.ts` SHALL run without a prompt

#### Scenario: Only the innermost project is offered

- **GIVEN** a Git checkout at `/w/other/lib` inside another at `/w/other`
- **WHEN** a read of `/w/other/lib/src/a.ts` is gated
- **THEN** the project option SHALL name `/w/other/lib`, and no option SHALL name `/w/other`

#### Scenario: A linked worktree does not offer the main checkout

- **GIVEN** `/w/wt` is a linked worktree of the repository checked out at `/w/other`
- **WHEN** a read of `/w/wt/src/a.ts` is gated
- **THEN** the project option SHALL name `/w/wt`

#### Scenario: A file in the project root gets one always-allow option

- **WHEN** a read of `/w/other/README.md` is gated and `/w/other` is the checkout root
- **THEN** the prompt SHALL offer `Always allow /w/other` and no separate project option

#### Scenario: A home directory under Git is not offered

- **GIVEN** the user's home directory is a Git checkout
- **WHEN** a read of `~/notes/a.md` is gated
- **THEN** the prompt MAY offer `Always allow ~/notes` and SHALL NOT offer the home directory

#### Scenario: An older dashboard does not get the project option

- **GIVEN** the attached dashboard has not announced project grants
- **WHEN** a read inside another project is gated
- **THEN** the prompt SHALL offer the same options as before this change

#### Scenario: The server refuses a folder that is not the project

- **WHEN** a bridge asks to save `/w` for the confirmed path `/w/other/docs/a.md`, whose project is `/w/other`
- **THEN** the server SHALL save nothing

#### Scenario: Cancelling the project confirmation denies

- **WHEN** the operator chooses the project option and cancels the confirmation
- **THEN** the call SHALL be blocked and no grant SHALL be recorded

#### Scenario: A waiting call uses a grant saved meanwhile

- **GIVEN** a call on `/w/other/src/b.ts` waits behind the prompt for `/w/other/docs/a.md`
- **WHEN** the operator allows the whole project `/w/other`
- **THEN** the waiting call SHALL run without a prompt

#### Scenario: Not offered through a forwarded remote dashboard

- **GIVEN** the session reaches a dashboard on another machine through a loopback port forward
- **WHEN** an out-of-root read is gated
- **THEN** the prompt SHALL offer only `Allow once` and `Deny`

#### Scenario: Offered for a same-machine dashboard reached by a public URL

- **GIVEN** the session and the dashboard share one machine and the session reaches it through a public tunnel URL
- **WHEN** a grantable out-of-root read is gated
- **THEN** the prompt SHALL offer `Always allow <directory>`

#### Scenario: Not offered by a dashboard that cannot prove its store

- **GIVEN** the attached dashboard does not announce which grant store it writes
- **WHEN** a grantable out-of-root read is gated
- **THEN** the prompt SHALL offer only `Allow once` and `Deny` and say the answer cannot be remembered

#### Scenario: Not offered without a local dashboard

- **GIVEN** the session is attached to a dashboard on a different machine, or to none
- **WHEN** an out-of-root read is gated
- **THEN** the prompt SHALL offer only `Allow once` and `Deny`

#### Scenario: Grant write failure still honours the approval once

- **GIVEN** the operator confirms `Always allow` and the grant cannot be recorded
- **WHEN** the gate settles
- **THEN** the call SHALL run once and the operator SHALL be told the grant was not saved

#### Scenario: Not offered for the agent-directory carve-out

- **GIVEN** `PI_CODING_AGENT_DIR` is `/srv/pi-agent`, whose containing directory is grantable
- **WHEN** the agent reads `/srv/pi-agent/mcp.json`
- **THEN** the prompt SHALL offer only `Allow once` and `Deny`
