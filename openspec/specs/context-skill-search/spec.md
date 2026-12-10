# context-skill-search Specification

## Purpose
Search-only skill catalogue for pi sessions: replaces the full skill index in the system prompt with a short pinned block, a `skill_search` tool and an optional per-prompt hint, gated by its own setting and independent of the context manager kernel state.

## Requirements

### Requirement: The skills feature resolves its own settings once per session
The context manager SHALL resolve a `skills` object with keys `enabled` (boolean, default `false`), `pinned` (array of skill names, default the built-in list) and `hint` (boolean, default `true`). Each key SHALL come from the highest layer that sets it: env `PI_CONTEXT_MANAGER_SKILLS` (`1`/`0`, `enabled` only), `<cwd>/.pi/dashboard/context_manager.json`, `~/.pi/dashboard/context_manager.json`, default. The result SHALL be fixed for the session at its start.

#### Scenario: Project pins override global pins
- **WHEN** the global file sets `skills.enabled: true` and `skills.pinned: ["a"]` and the project file sets only `skills.pinned: ["b"]`
- **THEN** the feature is enabled and the pinned set is `["b"]`

#### Scenario: Env switches the feature off
- **WHEN** the global file sets `skills.enabled: true` and `PI_CONTEXT_MANAGER_SKILLS=0`
- **THEN** the skills feature is off and the session's system prompt carries pi's full skill index

#### Scenario: Absent object means off
- **WHEN** no layer sets any `skills` key
- **THEN** the system prompt, active tool set and messages are identical to a session without the skills feature

#### Scenario: Mid-session edit waits for a new session
- **WHEN** a running session started with `skills.pinned: ["a"]` and the global file is then changed to `["b"]`
- **THEN** that session keeps pinning `a` and a session started afterwards pins `b`

### Requirement: Invalid skills settings are ignored with one warning
A `skills` key with a wrong type (non-boolean `enabled` or `hint`, `pinned` not an array of strings) SHALL be treated as absent in that layer, and SHALL produce one `[context-manager]` warning per process for each file and key. Unknown keys inside `skills` SHALL be ignored silently. An unrecognised `PI_CONTEXT_MANAGER_SKILLS` value SHALL be ignored with one warning.

#### Scenario: Wrong type falls through to the next layer
- **WHEN** the project file sets `skills.enabled: "yes"` and the global file sets `skills.enabled: true`
- **THEN** the feature is enabled and one warning names the project file and `skills.enabled`

### Requirement: The skills feature runs independently of the kernel state
When `skills.enabled` resolves on, the skills feature SHALL be active in the session whatever the kernel state (`disabled`, `refused` or `active`). It overlaps no feature of pi-hermes-memory, pi-blackhole or context-mode. When it resolves off, the feature SHALL contribute nothing. All per-session feature state SHALL be scoped to its session and released at session shutdown.

#### Scenario: Active beside the old packages
- **WHEN** pi-hermes-memory is loaded, the kernel is `refused` and `skills.enabled` is on
- **THEN** `skill_search` is in the active tool set and the skills section carries the pinned block

#### Scenario: Active with the kernel disabled
- **WHEN** the kernel `enabled` resolves off and `skills.enabled` resolves on
- **THEN** the skills feature is active and `context_search` is not registered

#### Scenario: Two in-process sessions
- **WHEN** two sessions with different catalogues run in one process
- **THEN** each session's pinned block, `skill_search` results and hint use only its own catalogue

### Requirement: The feature steps aside on small or unreadable catalogues
On an agent start whose visible catalogue has fewer than 30 skills, or where pi itself would render no skills section (no declared reader, and neither `read` nor `bash` selected), the feature SHALL leave pi's `skills` section untouched and send no hint for that run. `skill_search` stays active.

#### Scenario: Team session with a small grant set
- **WHEN** a team guard registered before the context manager leaves 6 granted skills in the catalogue and `skills.enabled` is on
- **THEN** the rendered prompt carries pi's full index of those 6 skills and no hint is sent

#### Scenario: Session without a reader
- **WHEN** the session's tool set neither declares nor selects `read` or `bash`
- **THEN** the feature sets no `skills` section

#### Scenario: Hidden reader still counts
- **WHEN** `read` is selected but hidden (pi renders the index with an indirect reader) and the catalogue has 190 skills
- **THEN** the `skills` section holds the pinned block

### Requirement: The skill index is replaced by a pinned block
On every agent start where the feature applies, the system prompt's `skills` section SHALL hold the pinned block instead of pi's full index. The block SHALL be set through `systemPromptOptions.sections` only, never by forcing or editing the system prompt text. A later handler that assigns the same section SHALL replace it. A value an earlier handler already set SHALL be left alone.

#### Scenario: Full index gone, pinned block present
- **WHEN** the feature applies to 190 skills of which 5 are pinned and installed
- **THEN** the rendered prompt has no `<available_skills>` element
- **AND** the `skills` section names the catalogue size, the `skill_search` tool and exactly those 5 skills

#### Scenario: Section is byte-stable
- **WHEN** two consecutive user turns run with the same catalogue
- **THEN** the `skills` section text is byte-identical in both requests

#### Scenario: Earlier writer kept
- **WHEN** an extension registered before the context manager sets `systemPromptOptions.sections.skills = "y"`
- **THEN** the rendered `skills` section is `y`

#### Scenario: Later writer wins
- **WHEN** an extension registered after the context manager assigns `systemPromptOptions.sections.skills = "x"`
- **THEN** no error is raised and the rendered `skills` section is `x`

### Requirement: The pinned block lists only visible, installed, pinned skills
The pinned block SHALL list, in pinned-set order, each pinned name present in the session's catalogue as rendered, with its description truncated to 110 characters and its file path. Names not installed SHALL be skipped silently. A skill removed from `systemPromptOptions.skills` by any `before_agent_start` handler of the same run SHALL NOT appear, whatever the extension load order.

#### Scenario: Team guard runs after the context manager
- **WHEN** a guard registered after the context manager removes pinned skill `implement` from `systemPromptOptions.skills`, by splicing or by assigning a new array
- **THEN** the rendered `skills` section does not contain `implement`

#### Scenario: Pinned skill not installed
- **WHEN** the pinned set contains `release-cut` and the session has no such skill
- **THEN** the block omits it and no warning is logged

### Requirement: A forced system prompt is not overridden
When the system prompt is forced in a run, the skills feature SHALL NOT alter the forced text and SHALL send no hint once the forced prompt is visible to its handler. Exactly one `[context-manager]` forced-prompt line SHALL be logged per session: the kernel's existing line when it logs, otherwise one from the skills feature. `skill_search` SHALL stay available.

#### Scenario: Forced prompt with the kernel refused
- **WHEN** the kernel is loaded but `refused`, the skills feature is enabled and an earlier extension forces the prompt
- **THEN** exactly one `[context-manager]` line reports the undelivered skills section

#### Scenario: Forced prompt in skills-only mode
- **WHEN** an extension registered before the context manager returns a `systemPrompt` and only the skills feature is enabled
- **THEN** the request carries that text unchanged, no hint is sent, and one `[context-manager]` line reports the undelivered skills section

### Requirement: The catalogue is the session's visible skill set
The searchable catalogue SHALL be exactly the skills in `systemPromptOptions.skills` after every `before_agent_start` handler of the latest run, however a handler filtered them, excluding skills marked `disable-model-invocation`. Skills hidden by a session's policy SHALL never be returned, ranked, counted or loaded through `skill_search` or the pinned block.

#### Scenario: Policy-hidden skill is unsearchable
- **WHEN** a team policy grants only `ship-it` and the model calls `skill_search` with query `release`
- **THEN** no hit other than `ship-it` is returned and the catalogue size reported is 1

### Requirement: skill_search returns ranked skills
`skill_search(query, limit?, load?)` SHALL rank the catalogue by keyword relevance over each skill's name, description and the leading part of its body, with name matches weighing most. It SHALL return up to `limit` hits (default 5, clamped to 1..15), each with name, description and file path. Ranking SHALL run in process with no network access and no persistent store, SHALL tokenize letters and digits of any script, and SHALL handle skills with empty descriptions.

#### Scenario: Relevant skill ranks first
- **WHEN** the catalogue contains `release-cut` described as cutting and tagging a release, and the query is `bump version tag publish npm`
- **THEN** `release-cut` is among the returned hits

#### Scenario: Limit is clamped
- **WHEN** the tool is called with `limit: 100`
- **THEN** at most 15 hits are returned

#### Scenario: Non-Latin query
- **WHEN** a skill's description is `Развертывание приложения` and the query is `развертывание`
- **THEN** that skill is returned

#### Scenario: Empty descriptions
- **WHEN** every catalogue skill has an empty description and one skill's body contains `deploy`
- **THEN** the query `deploy` returns that skill

### Requirement: skill_search reports no match explicitly
A query matching no skill, or an empty query, SHALL return one line stating that no skill matched and the catalogue size, with no hits. The tool SHALL NOT throw for any query string.

#### Scenario: No match
- **WHEN** the query is `zzqx` and no skill contains it
- **THEN** the result is a single line naming the query and the catalogue size

### Requirement: skill_search loads only catalogue skills
With `load: true` the result SHALL also contain the top hit's `SKILL.md` text, read from that catalogue entry's file path and capped at 2000 lines or 50 KB with a truncation line. No other path SHALL be readable through the tool. A read failure SHALL be reported as one line in the result, not thrown.

#### Scenario: Load top hit
- **WHEN** the tool is called with `load: true` and the top hit is `release-cut`
- **THEN** the result contains the hit list followed by the complete content of `release-cut`'s `SKILL.md`

#### Scenario: Unreadable file
- **WHEN** the top hit's file was deleted after the session started
- **THEN** the result contains the hit list and one line reporting the failed load

### Requirement: skill_search stays in the active tool set
`skill_search` SHALL be active in every session where the feature is enabled, including after a refusal of the kernel and after a session is resumed or reloaded, and SHALL NOT be active in a session where it resolves off. It SHALL NOT widen a tool allowlist the session was started with. No consumer tool SHALL take the name `skill_search`.

#### Scenario: Off for one project
- **WHEN** the global file enables the feature, the process loaded it, and a session's project file sets `skills.enabled: false`
- **THEN** `skill_search` is not in that session's active tool set

#### Scenario: Allowlist respected
- **WHEN** a session is started with `--tools read,grep`
- **THEN** `skill_search` is not added to its active tool set

#### Scenario: Resume keeps the tool
- **WHEN** a session with the feature enabled is resumed
- **THEN** `skill_search` is in the active tool set of the first run

### Requirement: Ranking fits a per-run latency budget
Ranking one query against a catalogue of 500 skills SHALL complete within 25 ms at p95 on the reference CI runner, excluding the first read of body snippets, which SHALL be cached per file path for the session.

#### Scenario: Budget on a large catalogue
- **WHEN** 200 queries are ranked against a synthetic 500-skill catalogue
- **THEN** the p95 ranking time is at most 25 ms

### Requirement: A per-prompt hint names likely skills
With `skills.hint` on, on each user run where the feature applies, the prompt (first 300 characters) SHALL be ranked by name and description against the catalogue as it stands when the context manager's handler runs. It skips prompts under 6 words, slash commands, expanded skill invocations, forced-prompt runs and runs whose message is displayed. Up to 3 non-pinned names at or above the floor SHALL be sent as one hidden, persisted item of at most 300 characters, with no paths.

#### Scenario: Hint for a release request
- **WHEN** the user prompt is `I want to cut a new release of the dashboard: bump versions, tag and publish` and `release-cut` is installed and not pinned
- **THEN** the run carries a hint naming `release-cut`

#### Scenario: Guard registered after the context manager
- **WHEN** a guard registered after the context manager removes `release-cut` and the prompt matches it
- **THEN** the hint may name `release-cut`, while `skill_search` does not return it and `load` refuses it

#### Scenario: No hint below the floor
- **WHEN** no skill scores at least the floor for the prompt
- **THEN** no hint is sent

#### Scenario: Hint off
- **WHEN** `skills.hint` resolves to `false`
- **THEN** no hint is sent on any run

#### Scenario: Onboarding run
- **WHEN** the kernel's first-contact nudge is delivered on the same user run
- **THEN** no hint is sent on that run

#### Scenario: Explicit skill invocation
- **WHEN** the user runs `/skill:release-cut` and pi expands it into the prompt
- **THEN** no hint is sent for that run

### Requirement: The skills feature state is reported
When the feature is enabled, it SHALL log once per session, with a `[context-manager]` prefix, at the first turn of any run, after all `before_agent_start` handlers: its state (`active` or `stepped-aside`), the visible catalogue size after all handlers, the resolved and missing pinned names and the hint setting, each with the layer that set it.

#### Scenario: Log line on first turn
- **WHEN** a session's first run (user or custom) has 190 visible skills after all handlers and pins `a`, `b` of which `b` is not installed
- **THEN** one log line reports `active`, 190, pinned `a`, missing `b`, and the source layer of each key
