## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Retrieval routing names one tool family everywhere
The doctrine's substitution table, its fall-through rule (raw search permitted after a kb miss) and the read-discipline guard's nudge text SHALL name the same retrieval tools. Hiding the declarations of `kb_search`, `kb_get`, `kb_neighbors` and `kb_guard_pause` (they stay callable) SHALL NOT by itself change that routing. A change that renames the recommended retrieval tools SHALL update all three in the same change.

#### Scenario: Doctrine and guard agree
- **WHEN** the bundled doctrine text and every guard nudge level are rendered
- **THEN** every retrieval tool they recommend belongs to one family (today `kb_search`, `kb_get`, `kb_neighbors`)
- **AND** the fall-through rule names a tool of that family as the lookup that missed

#### Scenario: Renamed retrieval tools
- **WHEN** a change makes `context_search` / `context_get` the recommended retrieval tools
- **THEN** that change updates the substitution table, the fall-through rule and every guard nudge to name them
