# kb-read-discipline Specification

## Purpose

Steer agents to the `kb_*` tools before raw source search. The docs-first READ
discipline is expressed as a mechanical tool-substitution table (reflex → exact
`kb_*` command) in the root `AGENTS.md` and in the `project-init` seeded
doctrine, so agents reflex-run the cheap kb call instead of grepping source.
Established by change `steer-agents-to-kb-tools` after measured under-use of the
kb surface (grep/rg dominating `kb_search` ~10:1, mostly symbol lookups).

## Requirements

### Requirement: The READ discipline is a mechanical tool-substitution table

The docs-first READ discipline SHALL be expressed as a tool-substitution table
that maps a raw-search reflex (`grep`/`rg`/`cat`/`Read`) to the exact `kb_*`
invocation to run first, rather than as prose. The table SHALL name the
symbol-lookup case explicitly and SHALL present `kb_neighbors` and `kb_get` as
the follow-through after `kb_search`.

#### Scenario: Symbol-lookup row exists with an exact command
- **WHEN** an agent reads the root `AGENTS.md` READ discipline
- **THEN** a table row maps "find where a function / type / const lives" to `kb_search --doc-type agents "<Symbol>"`
- **AND** the row states the tree indexes key exported symbols per file

#### Scenario: Chain-through tools are named
- **WHEN** the READ discipline table is present
- **THEN** it includes a row routing "chase imports / callers" to `kb_neighbors`
- **AND** a row routing "read one doc section in full" to `kb_get`

#### Scenario: Framing leads with cost, not compliance
- **WHEN** the READ discipline is rendered
- **THEN** it presents the kb-first rule as faster/cheaper with the exact command
- **AND** it does not rely on "STOP" / "you violated the protocol" scare framing to carry the rule

### Requirement: Fall-through to raw search stays explicit and loops back

The substitution table SHALL preserve an explicit fall-through: raw `rg` / source
read is permitted when the tree misses, and the agent SHALL then add the missing
row per the WRITE discipline. The table SHALL NOT read as "kb replaces grep."

#### Scenario: Tree miss permits grep then requires a row
- **WHEN** `kb_search` returns nothing relevant for a lookup
- **THEN** the discipline permits `rg` / source read as the fall-through
- **AND** it directs the agent to add the missing `AGENTS.md` row afterward

### Requirement: New projects inherit the substitution table

The READ discipline, including the substitution table using `kb agents` / `kb_search`, SHALL be delivered to new projects by per-turn doctrine injection rather than by text seeded into the root `AGENTS.md`, for any project where the kb extension is loaded. The kb extension SHALL provide the doctrine content; it SHALL inject it itself (its `dox_doctrine` section) while the context manager is not active for the session, and the context manager SHALL inject it (its pinned `context` section) while it is active. `project-init` SHALL seed only a marker + pointer block naming the extension and the project settings file. The manual (`dox:read:manual`) variant is no longer produced.

#### Scenario: kb-wired seed carries the table
- **WHEN** `project-init` seeds a project and the kb extension is loaded there
- **THEN** the agent's system prompt carries the substitution table via injection
- **AND** the root `AGENTS.md` carries only the marker + pointer block

#### Scenario: Context manager active
- **WHEN** `project-init` seeded a project, the kb extension is loaded and the context manager is active for the session
- **THEN** the substitution table arrives once, inside the context manager's `context` section, and no `dox_doctrine` section is present

#### Scenario: Extensionless seed carries only the pointer
- **WHEN** `project-init` seeds a project and the kb extension is not loaded
- **THEN** no degraded table is seeded
- **AND** the root `AGENTS.md` pointer block names the extension and the settings file that provide the doctrine

### Requirement: The coding template does not steer to blind source reads

The `project-init` `coding` profile `AGENTS.md` template SHALL NOT instruct
"read the file first" without a kb-first qualifier. It SHALL direct the agent to
consult the doc tree (`kb agents <path>` / `kb_search`) before opening the
specific file.

#### Scenario: Template routes through the tree first
- **WHEN** the `coding` profile template renders its "Think Before Coding" guidance
- **THEN** the never-speculate rule reads "consult the doc tree (`kb agents <path>` / `kb_search`) first, then read the specific file"
- **AND** no line instructs reading a source file as the first investigation step

### Requirement: A guard observes search chains that bypass the kb tools
The kb extension SHALL count consecutive search actions taken without any knowledge-access call, and SHALL surface a nudge once that chain reaches 3. Search actions SHALL include raw-search tool calls and bash commands in which any segment split on `|`, `||`, `;`, or a newline leads with a file-search binary. Search actions SHALL also include bash segments that lead with a file-read binary (`cat`, `head`, `tail`, `sed`, `less`, `more`, `bat`) and name, as an argument, a file the kb has indexed. Bash that does neither in any segment SHALL NOT count.

#### Scenario: A source-grep chain fires the guard
- **WHEN** three consecutive search actions occur with no intervening knowledge access
- **THEN** the agent SHALL receive a nudge naming the kb call to run instead

#### Scenario: Non-search bash never counts
- **WHEN** the agent runs a build, test, or echo command
- **THEN** the chain counter SHALL be unaffected

#### Scenario: Piped search counts
- **WHEN** a bash command contains a segment, split on `|`, `||`, `;`, or newline, that leads with a file-search binary
- **THEN** it SHALL count as a search action

#### Scenario: Or-chained and multi-line search counts
- **WHEN** a bash command contains `rg x || true` or a search binary on its own line
- **THEN** it SHALL count as a search action

#### Scenario: Reading an indexed markdown file counts
- **WHEN** `AGENTS.md` is indexed and the agent runs `cat AGENTS.md`, `head -50 AGENTS.md`, or `sed -n 1,40p docs/guide.md` for an indexed `docs/guide.md`
- **THEN** each SHALL count as a search action

#### Scenario: Reading an unindexed file does not count
- **WHEN** the agent runs `cat src/index.ts`, or `sed -n 1,40p CHANGELOG.md` where `CHANGELOG.md` is not indexed
- **THEN** the chain counter SHALL be unaffected

#### Scenario: Indexed-path lookup unavailable degrades to not counting
- **WHEN** the set of indexed paths cannot be read (no index yet, store error)
- **THEN** file-read commands SHALL NOT count and the tool call SHALL proceed unaffected

### Requirement: Only knowledge access resets the chain
The chain SHALL reset when the agent consults knowledge: a kb retrieval tool call (`kb_search`, `kb_neighbors`, `kb_get`), a context-manager retrieval tool call (`context_search`, `context_get`) while the context manager is active for the session and the called tool is the context manager's own registration (its current `sourceInfo` equals the one recorded when the context manager registered that tool, never a package-name match), or a bash command invoking the kb CLI — the discipline's own recommended path must reset, or compliant agents receive false nudges. Edits, writes, and other non-retrieval actions SHALL NOT reset it. A reset SHALL be clean-slate, clearing both the chain counter and the accumulated firing count, and SHALL be processed before the action itself is counted.

#### Scenario: A kb call clears the chain
- **WHEN** the agent calls a kb retrieval tool or invokes the kb CLI via bash
- **THEN** the chain counter and the firing count SHALL both return to zero

#### Scenario: A context-manager retrieval call clears the chain
- **WHEN** the context manager is active and the agent calls `context_search` or `context_get`
- **THEN** the chain counter and the firing count SHALL both return to zero

#### Scenario: A same-named tool from elsewhere does not reset
- **WHEN** the context manager is not active and another package's tool named `context_search` is called
- **THEN** the chain SHALL NOT reset

#### Scenario: A same-named foreign tool does not reset while active
- **WHEN** the context manager is active and the tool registered as `context_search` has its `sourceInfo` from another package (it replaced the context manager's definition)
- **THEN** a call to it SHALL NOT reset the chain

#### Scenario: A relocated context manager still resets
- **WHEN** the context manager is active and was loaded from a directory whose package.json `name` differs from its published name
- **THEN** a call to its own `context_search` SHALL reset the chain

#### Scenario: An empty-query kb call still resets
- **WHEN** the agent calls `kb_search` or `context_search` with an empty query
- **THEN** the chain SHALL reset — an attempt to consult is a consult

#### Scenario: An interleaved edit does not clear the chain
- **WHEN** the agent edits a file between two search actions
- **THEN** the chain counter SHALL continue accumulating

### Requirement: The nudge ladder escalates, and blocking is opt-in
The guard SHALL escalate across repeat firings within a session: the first firing warns, the second escalates, and the third blocks a search tool call — but only in `block` mode; `warn` mode escalates without ever blocking, and `off` remains inert. Blocking SHALL be supported but SHALL NOT be the default mode; the default mode SHALL be advisory. An environment-variable override SHALL be able to select a weaker mode but SHALL NOT be able to enable blocking. The escalation text SHALL direct that the next call be a kb retrieval call and SHALL NOT tell the agent it may continue searching without one.

#### Scenario: Second firing escalates
- **WHEN** the guard fires a second time in a session with no intervening knowledge access
- **THEN** the message SHALL escalate beyond the first warning

#### Scenario: Escalation text offers no carry-on exit
- **WHEN** the guard emits its escalation message
- **THEN** the message SHALL name `kb_search` (or `kb_get`) as the next call
- **AND** SHALL NOT contain wording that permits continuing source search without a kb call (for example "carry on")

#### Scenario: Advisory mode never blocks
- **WHEN** the guard is configured in advisory mode and fires repeatedly
- **THEN** no tool call SHALL be blocked

#### Scenario: The shipped default is advisory
- **WHEN** no guard mode is configured
- **THEN** the effective mode SHALL be advisory
- **AND** no tool call SHALL be blocked without explicit configuration

#### Scenario: Blocking mode is reachable only by configuration
- **WHEN** blocking mode is explicitly configured in the config file and the ladder is exhausted
- **THEN** the offending search tool call SHALL be blocked with a reason naming the kb call to run first

#### Scenario: An env override cannot enable blocking
- **WHEN** the environment selects `block` for the guard while the config file does not
- **THEN** the effective mode SHALL NOT be blocking
- **AND** the environment override SHALL remain able to select `off` or `warn`

### Requirement: The agent can suspend the guard itself
The extension SHALL expose a tool letting the agent suspend guard enforcement for a bounded number of model turns without human approval. The suspension SHALL be clamped to the range 1–20 turns, SHALL decrement once per model turn, and SHALL restore enforcement from a clean slate on expiry.

#### Scenario: Suspension silences the guard
- **WHEN** the agent suspends the guard and then takes several search actions
- **THEN** no warning, escalation, or block SHALL be produced

#### Scenario: Out-of-range requests are clamped or rejected
- **WHEN** the agent requests a suspension outside the supported range
- **THEN** the request SHALL be clamped to the range, and a non-positive or non-numeric request SHALL leave the guard unchanged

#### Scenario: Re-suspending never shortens an active pause
- **WHEN** the agent suspends the guard again while a longer suspension is active
- **THEN** the longer remaining suspension SHALL be kept

#### Scenario: Expiry restores a clean slate
- **WHEN** a suspension expires
- **THEN** enforcement SHALL resume with the chain counter and firing count at zero

### Requirement: The guard degrades silently
Any failure inside the guard SHALL leave tool calls and tool results unmodified.

#### Scenario: Guard failure does not corrupt a tool result
- **WHEN** the guard throws while evaluating a tool call
- **THEN** the tool call SHALL proceed and its result SHALL be returned unmodified

### Requirement: Runtime enforcement may replace per-turn pressure, never per-turn routing
Where the guard is active, the compliance-pressure portion of the per-turn READ doctrine MAY be reduced, because the guard delivers it at the moment of violation. The routing portion — which kb call to run, which retrieval lane to select, and which corpus each tool indexes — SHALL be retained in the per-turn doctrine regardless of guard status, because a violation-time nudge cannot carry it.

#### Scenario: Routing survives any trim
- **WHEN** the per-turn READ doctrine is reduced on the strength of runtime enforcement
- **THEN** the tool-substitution rows, the retrieval-lane selection rule, and the corpus boundaries SHALL remain present
- **AND** the fall-through rule SHALL remain present

#### Scenario: A surface the guard cannot observe keeps its doctrine
- **WHEN** an agent surface exists where the guard's hooks do not fire
- **THEN** the per-turn doctrine for that surface SHALL NOT be reduced

#### Scenario: Seeded projects keep the full doctrine
- **WHEN** the kb extension injects the READ doctrine into a project
- **THEN** the injected text SHALL carry the full table irrespective of whether the guard is enabled, because injection is the project's only carrier of the doctrine

### Requirement: Reducing per-turn doctrine is gated on a measured result
Any reduction of the per-turn READ doctrine justified by runtime enforcement SHALL be gated on a non-inferiority result from the context-injection A/B harness, not on an unmeasured assumption that the guard substitutes for the prose.

#### Scenario: A trim without a measurement is not permitted
- **WHEN** a reduction of the per-turn READ doctrine is proposed
- **THEN** it SHALL cite an A/B result over a task battery comparing the trimmed and untrimmed doctrine

#### Scenario: An inconclusive result trims nothing
- **WHEN** the A/B result is inferior or inconclusive
- **THEN** the per-turn doctrine SHALL be left unchanged

### Requirement: The substitution table names the trust verdicts
The READ discipline table SHALL state what a returned trust verdict means for the agent's next action, so a labelled hit resolves to a decision rather than to a re-derivation.

#### Scenario: Stale and gone hits route to an action
- **WHEN** an agent reads the READ discipline
- **THEN** it states that a stale, gone, or unverified verdict means the row must be verified against source before it is acted on
- **AND** it states that a moved verdict must be verified at its reported successor path
- **AND** it states that a fresh verdict may be acted on without re-reading the source

### Requirement: Retrieval routing names one tool family everywhere
The doctrine's substitution table, its fall-through rule (raw search permitted after a kb miss) and the read-discipline guard's nudge text SHALL name the same retrieval tools. Hiding the declarations of `kb_search`, `kb_get`, `kb_neighbors` and `kb_guard_pause` (they stay callable) SHALL NOT by itself change that routing. A change that renames the recommended retrieval tools SHALL update all three in the same change.

#### Scenario: Doctrine and guard agree
- **WHEN** the bundled doctrine text and every guard nudge level are rendered
- **THEN** every retrieval tool they recommend belongs to one family (today `kb_search`, `kb_get`, `kb_neighbors`)
- **AND** the fall-through rule names a tool of that family as the lookup that missed

#### Scenario: Renamed retrieval tools
- **WHEN** a change makes `context_search` / `context_get` the recommended retrieval tools
- **THEN** that change updates the substitution table, the fall-through rule and every guard nudge to name them
