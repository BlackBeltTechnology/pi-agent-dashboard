# Spec Delta

## ADDED Requirements

### Requirement: Retired lessons are left out of lessons results
`context_search` SHALL exclude retired lessons before ranking, so they take no place on the result page. A lessons file without a status SHALL be treated as active. `context_get` SHALL still return a retired lesson named by its path.

#### Scenario: Retired lesson
- **WHEN** a retired and an active lesson both match a query with scope `lessons` and `limit: 1`
- **THEN** the active lesson is returned

#### Scenario: Plain markdown file
- **WHEN** a markdown file without frontmatter in a lesson directory matches the query
- **THEN** it is returned as before

#### Scenario: Fetched by path
- **WHEN** `context_get` is called with a retired lesson's path and scope `lessons`
- **THEN** its text is returned

### Requirement: Retired lessons stay hidden while delivery is off
The exclusion of retired lessons SHALL NOT depend on lesson delivery being enabled or on how the lesson was retired.

#### Scenario: Retired by hand with delivery off
- **WHEN** `PI_CONTEXT_LESSONS=0` is set and a lesson file was edited to `status: retired`
- **THEN** a `lessons` search does not return it

### Requirement: Untrusted projects' lessons are not returned
When pi does not report the project as trusted, `context_search` and `context_get` with scope `lessons` SHALL cover only global lessons.

#### Scenario: Search in an untrusted clone
- **WHEN** an untrusted project has a lesson matching the query
- **THEN** it is not in the results, and `context_get` with its path or as a neighbour does not return it

### Requirement: A lesson written by the lesson tool is searchable
A `lessons` search in the same process that starts after a lesson was added, updated, retired or accepted SHALL reflect that change, under the freshness rules that apply to a lesson edited with a file tool.

#### Scenario: Search after add
- **WHEN** the `lesson` tool adds a lesson and `context_search` with scope `lessons` runs next
- **THEN** the lesson is found

## MODIFIED Requirements

### Requirement: Scopes map to separate kb databases
The context manager SHALL register the scopes `docs`, `lessons`, `git`, `sessions` and `web`. `docs` SHALL be served by the session's kb-extension docs provider over its existing store, which the context manager SHALL NOT write. `lessons` SHALL use its own kb database `<root>/.pi/dashboard/context_manager/lessons.db` over `<root>/.pi/lessons/` (`lessons:project`) and `~/.pi/agent/lessons/` (`lessons:global`); results from `lessons:project` SHALL be returned only while pi reports the project as trusted; `<root>` is the session cwd's git toplevel, or the cwd outside a repository.

#### Scenario: A lesson appears once
- **WHEN** the project is trusted and a lesson file under `<root>/.pi/lessons/` also lies inside a configured docs source (as `.pi` is in this repo)
- **THEN** `context_search` with `scope: ["docs", "lessons"]` returns that file once, tagged `[lessons]`
- **AND** `kb_search` behaves as it does without the context manager

#### Scenario: Session in a subdirectory
- **WHEN** a session's cwd is `<root>/packages/kb`
- **THEN** `lessons` covers `<root>/.pi/lessons/` and uses `<root>/.pi/dashboard/context_manager/lessons.db`
