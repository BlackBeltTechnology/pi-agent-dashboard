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
