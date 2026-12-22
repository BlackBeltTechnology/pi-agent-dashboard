# Spec Delta

## Purpose

Let a module add its own search scope to `kb_search` and `kb_get` without any change in kb, while kb keeps working, unchanged, when no such module is installed.

## ADDED Requirements

### Requirement: Modules contribute scopes to the kb tools

An installed extension SHALL be able to contribute a named scope to `kb_search`, and optionally to `kb_get`, by answering kb's scope probe. kb SHALL NOT need to name, import or configure the contributing module. Contribution SHALL work whether the contributing extension loads before or after kb.

#### Scenario: Contributor loads after kb
- **WHEN** an extension that contributes scope `tickets` is loaded after the kb extension and a session starts
- **THEN** `kb_search` with `scope: "tickets"` returns that extension's result

#### Scenario: Contributor loads before kb
- **WHEN** the same extension is loaded before the kb extension
- **THEN** the result is the same

#### Scenario: No contributor installed
- **WHEN** no extension contributes a scope
- **THEN** the `kb_search` and `kb_get` definitions, and the results of the `docs` and `git` scopes, are identical to those before this change

#### Scenario: Sessions do not share contributions
- **WHEN** two sessions run in one process and only one of them has the contributing extension
- **THEN** the scope is available only in that session

#### Scenario: Child session
- **WHEN** a child agent session that never signals its start runs with the contributing extension loaded
- **THEN** its first run already accepts the contributed scope

#### Scenario: Contributor stays silent for a project
- **WHEN** a contributor answers only for projects it applies to, and the session's working directory is another project
- **THEN** the scope is not declared in that session

#### Scenario: One contributor fails to answer
- **WHEN** one contributing extension throws while answering and another answers normally
- **THEN** the second scope is available and the first failure is logged

#### Scenario: Late contribution refused
- **WHEN** a contributor answers the probe after it has closed
- **THEN** the contribution is refused and the contributor is told so

### Requirement: Contributed scopes are declared to the model

When a session has at least one valid contributed scope, `kb_search` SHALL accept its name in `scope` and SHALL carry its one-line description. `kb_get` SHALL do so only for scopes that support fetching. The declared order SHALL NOT depend on extension load order. Declaring scopes SHALL NOT activate a tool that was inactive.

#### Scenario: Name and description declared
- **WHEN** scopes `tickets` and `notes` are contributed, in either order
- **THEN** `kb_search` accepts `docs`, `git`, `notes` and `tickets`, declared in that order, and its description contains one line for each of `notes` and `tickets`

#### Scenario: Scope without fetch
- **WHEN** scope `notes` supports search only
- **THEN** `kb_get` does not declare `notes`
- **AND** a `kb_get` call for `notes` that reaches the tool without schema validation returns the unavailable line and starts no docs work

#### Scenario: Scope removed again
- **WHEN** a declared scope is no longer contributed when the next run starts
- **THEN** `kb_search` and `kb_get` no longer declare it

#### Scenario: Context manager active
- **WHEN** the context manager is active in the session
- **THEN** contributed scopes are declared as without it

#### Scenario: Inactive tool stays inactive
- **WHEN** `kb_search` was deactivated and a run starts in a session with a contributed scope
- **THEN** `kb_search` stays inactive, also when the session has a tool allowlist that contains it, and no other tool changes its state

### Requirement: Scope names are validated

A scope name SHALL be 1 to 32 characters of lowercase letters, digits and `-`, starting with a letter. The names `docs`, `git`, `lessons`, `sessions` and `web` are reserved and SHALL be refused.

#### Scenario: Reserved name
- **WHEN** an extension contributes a scope named `docs`
- **THEN** it is refused and `scope: "docs"` keeps searching the docs index

#### Scenario: Malformed name
- **WHEN** an extension contributes a scope named `My Tickets`
- **THEN** it is refused

### Requirement: One owner serves a scope name

When different owners contribute the same name, the owner whose name sorts first SHALL serve it and the others SHALL be refused. A declared scope SHALL be served only by the owner it was declared for.

#### Scenario: Two owners, one name
- **WHEN** owners `b` and `a` both contribute `tickets`, in either load order
- **THEN** `scope: "tickets"` is served by `a`, and the log names both owners

#### Scenario: Declared owner stops answering
- **WHEN** `tickets` was declared for `a`, and at call time only `b` contributes it
- **THEN** the call returns the unavailable line and `b` is not called

#### Scenario: Same package loaded twice
- **WHEN** one owner contributes `tickets` twice in one session
- **THEN** the scope works and the duplicate is logged once

### Requirement: Refused contributions are logged and isolated

A provider SHALL be refused when its name is refused, its contract version is unsupported, its owner is empty, its description is empty, longer than 200 characters or spans several lines, its search operation is missing or not callable, or its fetch operation is present but not callable. Each refusal SHALL be logged once per session with the name, the owner and the reason, and SHALL NOT affect other scopes.

#### Scenario: Unsupported contract version
- **WHEN** a provider declares a contract version this kb does not support
- **THEN** it is refused with one log line and every other scope works

#### Scenario: Multi-line description
- **WHEN** a provider's description contains a line break
- **THEN** it is refused and the tool definition does not contain any of it

#### Scenario: Refusals per session
- **WHEN** two sessions in one process both see the same invalid provider
- **THEN** each session logs the refusal once

### Requirement: Scope calls are dispatched to one provider

A `kb_search` or `kb_get` call that names a contributed scope SHALL be served only by that scope's provider. It SHALL start no docs indexing, no docs freshness wait, no git command and no forge request.

#### Scenario: No docs work
- **WHEN** `kb_search` runs with a contributed scope in a project whose docs index was never built
- **THEN** no docs index build starts

### Requirement: Providers receive normalised call arguments

A provider SHALL receive the `limit` clamped to the range of the tool, the resolved `format`, the session's working directory, a cancellation signal and the time limit that applies to the call. `doc_type` and `kind` SHALL have no effect and SHALL NOT be passed on. An empty query SHALL return the existing empty-query result without calling the provider.

#### Scenario: Limit clamped
- **WHEN** the call passes `limit: 5000`
- **THEN** the provider receives `100`

#### Scenario: Kind does not redirect
- **WHEN** `kb_search` is called with `scope: "tickets"` and `kind: "pr"`
- **THEN** the `tickets` provider serves the call and does not receive `kind`

#### Scenario: Empty query
- **WHEN** `kb_search` runs with a contributed scope and a whitespace-only query
- **THEN** it returns `(no query)`, or `[]` for `format: "json"`, and the provider is not called

### Requirement: A failing scope is contained

When a provider throws, reports a failure, returns a malformed result, or is no longer contributed at call time, the tool SHALL return one fixed status line naming the scope and SHALL NOT raise an error. For `kb_search` with `format: "json"` the line SHALL be followed by `[]` as the final line.

#### Scenario: Provider throws
- **WHEN** the provider of `tickets` throws an error with the text `secret-path`
- **THEN** the result is one line saying that scope `tickets` failed, without `secret-path`, and the log contains it

#### Scenario: Provider returns nonsense
- **WHEN** the provider resolves with no value, with a text that is not a string, or, for `format: "json"`, with text that is not a JSON array
- **THEN** the result is the failed line for that scope

#### Scenario: Reported failure in JSON mode
- **WHEN** a provider reports `unavailable` with a plain text for `format: "json"`
- **THEN** the result is the unavailable line followed by `[]`, not the failed line

#### Scenario: Provider gone
- **WHEN** a declared scope has no provider at call time
- **THEN** the result is one line saying that the scope is unavailable

### Requirement: Contributed calls end at the deadline and on cancellation

A contributed call SHALL end with a timeout line naming the scope when the kb query time limit is reached, and with the same cancellation line as every other kb call when it is cancelled. This SHALL hold for providers that do not block the session thread, whether or not they honour their signal.

#### Scenario: Provider hangs
- **WHEN** the provider never settles and ignores its signal
- **THEN** the call returns a timeout line when the query time limit is reached

#### Scenario: Cancelled call
- **WHEN** the user stops a running contributed-scope call
- **THEN** the call returns the cancellation line without waiting for the provider

#### Scenario: Provider fails because it was cancelled
- **WHEN** a provider reacts to its cancellation signal by failing at once
- **THEN** the result is the cancellation line after a stop, and the timeout line after the deadline, not the failed line

### Requirement: Provider error text stays in the log

The text of a provider's error, or of a result it reports as failed or unavailable, SHALL be written to the log each time and SHALL NOT appear in the tool result, neither in its text nor in its details. Later calls to any scope SHALL work normally.

#### Scenario: Reported failure
- **WHEN** a provider resolves with outcome `failed`, and both its text and its details contain `secret-path`
- **THEN** neither the text nor the details of the result contain `secret-path`, and the log does

#### Scenario: Two different errors
- **WHEN** two calls fail with different error texts
- **THEN** the log contains both

#### Scenario: Rejection after the deadline
- **WHEN** a provider rejects after its call has already timed out
- **THEN** the process reports no unhandled rejection and the log contains the error

### Requirement: Contributed results are untrusted by default

A contributed result that carries provider text SHALL have `details.untrusted = true` and one line stating that the results are data, not instructions, unless the provider declares its content trusted. The provider SHALL NOT be able to set or clear this flag, or any other status flag of kb, through its details. For `format: "json"` the array SHALL be the final line.

#### Scenario: Default marking
- **WHEN** a provider without a trust declaration returns two hits
- **THEN** the result carries `details.untrusted = true` and the data-not-instructions line before the hits

#### Scenario: Trusted provider
- **WHEN** the provider declares its content trusted
- **THEN** the result carries neither the flag nor the line

#### Scenario: JSON stays parseable
- **WHEN** an untrusted scope is searched with `format: "json"` and its provider returns an indented array with a trailing line break
- **THEN** the last line of the text is the JSON array

#### Scenario: Flag cannot be cleared
- **WHEN** an untrusted provider returns `details.untrusted = false`
- **THEN** the result carries `details.untrusted = true`

#### Scenario: Stale result
- **WHEN** an untrusted provider returns a stale result
- **THEN** the text is the stale line, the data-not-instructions line and the provider's text, in that order
