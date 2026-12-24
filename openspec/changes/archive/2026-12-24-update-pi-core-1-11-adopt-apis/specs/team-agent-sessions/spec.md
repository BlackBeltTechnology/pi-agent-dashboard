## MODIFIED Requirements

### Requirement: Tool presets and file confinement

A team session SHALL only run with the team extension active: the plugin SHALL refuse to spawn when the extension file is missing (`503 guard_unavailable`), and SHALL abort a spawned session whose extension does not send its readiness plugin message within the spawn timeout. A team session SHALL be spawned with a tool allowlist from the persona preset: `chat` = `read, grep, find, ls`; `files` = `chat` + `write, edit`; `full` = `files` + `bash`. The team extension SHALL block, before execution, every tool call whose tool name is not in the preset (including extension, MCP and codemode tools), and every file-tool call whose path, canonicalised through its longest existing ancestor with symlinks resolved, lies outside the target directory (project root or own workspace), except that a `read`, `grep`, `find` or `ls` call SHALL be allowed when its canonicalised path lies inside the root of one of the session's effective skills (the skill's directory); `write` and `edit` SHALL stay confined to the target directory. A call with no path argument targets the target directory. The team extension SHALL remove every skill whose file is not inside an effective skill root from the system prompt before each agent run, without replacing the rest of the prompt. A skill command SHALL be recognised by one shared rule in every layer: the text starts with exactly `/skill:`, the name runs up to the first whitespace, and an empty name is not a command. The extension SHALL also refuse, without expanding it, any user input `/skill:<name>` where `<name>` is not an effective skill, and any input that is a skill envelope (`<skill name=… location=…>`) whose location is not inside an effective skill root. This covers skills added at runtime by other extensions. In a team session the dashboard bridge SHALL NOT expand prompt templates or skills from disk or from pi's command registry. It SHALL expand a leading `/skill:<name>` (single or multi-line) only when `<name>` is an effective skill, from that skill's own `SKILL.md`, in the same `<skill name location>` envelope as outside team sessions. It SHALL refuse any other `/skill:`, and any effective skill whose `SKILL.md` cannot be read at send time, with "skill not available" feedback, settling the pending prompt, before it is queued or buffered, and SHALL never send such text unexpanded. In a team session the bridge SHALL NOT dispatch extension commands, run executable templates, take the flow fast-path, or send with prompt-template expansion enabled, whatever the input's line structure. The team extension SHALL treat a missing or unparseable skill policy as an unusable policy (no readiness signal), like an unparseable tool policy. The `full` preset is exempt from the skill-confinement guarantees, because its `bash` can read any file. It SHALL block when the policy or a path cannot be parsed, and with an unparseable policy it SHALL show no skill in the prompt and refuse every `/skill:` input. A path argument SHALL be judged as pi 1.11.0 reads it and as an older pi reads it (a leading `@`, Unicode spaces and pi's other candidate spellings), and the call SHALL be blocked when either reading breaks a rule above.

#### Scenario: Escape blocked
- **WHEN** an agent in alice's own workspace calls `read` on `../../<other-uk>/workspace/notes.md`
- **THEN** the call is blocked and the file is not read

#### Scenario: Symlink escape blocked
- **WHEN** the own workspace contains a symlink to `/etc` and the agent reads through it
- **THEN** the call is blocked

#### Scenario: Project symlink escape blocked
- **WHEN** project `billing` contains a symlink `shared -> ../other-repo` and the agent reads `shared/README.md`
- **THEN** the call is blocked

#### Scenario: Extension tools blocked
- **WHEN** a `chat` persona session calls `update_roles`, `write` or `bash`
- **THEN** each call is blocked before execution

#### Scenario: Guard missing fails closed
- **WHEN** the team extension does not signal readiness after a spawn
- **THEN** the session is aborted, no conversation record is created or changed, and the response is `503 guard_unavailable`

#### Scenario: New file outside the target blocked
- **WHEN** a `files` persona writes `../other/new.txt` that does not exist yet
- **THEN** the call is blocked

#### Scenario: Granted skill readable
- **WHEN** a `chat` persona with effective skill `review` (root `/opt/skills/review`) reads `/opt/skills/review/SKILL.md` and `/opt/skills/review/references/x.md`
- **THEN** both reads are allowed

#### Scenario: Granted skill not writable
- **WHEN** a `files` persona with effective skill `review` edits `/opt/skills/review/SKILL.md`
- **THEN** the call is blocked

#### Scenario: Sibling of a skill root blocked
- **WHEN** a persona with effective skill root `/opt/skills/review` reads `/opt/skills/release/SKILL.md`, or follows a symlink inside the root that points outside it
- **THEN** the call is blocked

#### Scenario: Extension-discovered skill hidden
- **WHEN** another loaded extension adds skill `memory-x` through `resources_discover` in a team session whose effective skills are `[review]`
- **THEN** the provider-bound prompt lists `review` and not `memory-x`
- **AND** the bridge session-context fragment and the persona are still in the prompt

#### Scenario: Leaked skill command refused
- **WHEN** alice sends `/skill:memory-x do it` in a session whose effective skills are `[review]`
- **THEN** the input is not expanded, no model turn starts and alice sees "skill not available"

#### Scenario: Granted skill command works
- **WHEN** alice sends `/skill:review` in that session
- **THEN** the skill is expanded as usual

#### Scenario: Bridge expansion cannot leak
- **WHEN** alice sends the multi-line text `/skill:memory-x\nsummarise` from the team app, in a session whose effective skills are `[review]`, while `memory-x` is registered in pi's command list by another extension
- **THEN** no skill text is read or sent, no model turn starts and alice sees "skill not available"

#### Scenario: Granted skill works single-line from the app
- **WHEN** alice sends the single-line `/skill:review check the PR` from the team app
- **THEN** the bridge expands `review` from its own file, and the turn runs with the skill envelope followed by `check the PR`

#### Scenario: Project prompt templates not expanded
- **WHEN** project `billing` contains `.pi/prompts/deploy.md` and alice sends `/deploy\nnow`
- **THEN** the text reaches the model unexpanded

#### Scenario: Reuse of a live session re-checks
- **WHEN** alice's session with a persona listing `review` is live, the operator removes `review` from the config file, and alice reopens the conversation
- **THEN** the live session is ended and the response is `409 skill_not_allowed`

#### Scenario: Refused skill command is not queued
- **WHEN** alice sends `/skill:memory-x` while her session is streaming
- **THEN** nothing is added to the follow-up queue and she sees "skill not available"

#### Scenario: Same-name leaked skill removed
- **WHEN** an extension adds a skill named `review` from a different directory than the granted `review` root
- **THEN** the provider-bound prompt lists only the granted `review`

#### Scenario: Unreadable granted skill fails closed
- **WHEN** the granted `review` directory is deleted while alice's session is live, and she sends `/skill:review go`
- **THEN** nothing is sent to the model, the pending prompt settles, and she sees "skill not available"

#### Scenario: No extension command or exec template in team sessions
- **WHEN** a team session's cwd has an `executable: bash` prompt template `x`, and alice sends `/x` and then `/x\nargs`, and a registered extension command `/y`
- **THEN** no command is dispatched, no bash runs, and no text is sent with template expansion enabled

#### Scenario: Missing skill policy aborts the spawn
- **WHEN** a team session starts without a parseable skill policy in its environment
- **THEN** the team extension does not signal readiness, and the ensure answers `503 guard_unavailable`

#### Scenario: A leading @ does not bypass confinement
- **GIVEN** `<target root>/@out` is a symlink to a directory outside every allowed root
- **WHEN** a `files` persona writes `@out/x.txt`, or reads `@/etc/hosts`
- **THEN** both calls are blocked before execution
