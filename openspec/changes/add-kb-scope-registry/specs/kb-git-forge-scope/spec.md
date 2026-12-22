# Spec Delta

## MODIFIED Requirements

### Requirement: Scope selection on kb_search

`kb_search` SHALL accept an optional `scope` parameter with values `"docs"` and
`"git"`, and the names of the scopes contributed in the session (capability
`kb-scope-registry`), defaulting to `"docs"`. It SHALL also accept an optional `kind` parameter
with values `"commit"`, `"pr"` and `"issue"`, which applies only to the `git` scope.
A call without `scope`, or with `scope: "docs"`, SHALL search the
docs index and SHALL NOT be affected by any other scope.

#### Scenario: Default call is unchanged
- **WHEN** `kb_search` is called without `scope`
- **THEN** it searches the docs index with the same ranking, lanes and output as before
- **AND** no git command or forge request is executed

#### Scenario: Git scope returns history items
- **WHEN** `kb_search` is called with `scope: "git"` and a non-empty query
- **THEN** results are drawn only from commits, pull/merge requests and issues of the session's repository
- **AND** each hit identifies its kind, its identifier (short SHA or number), its date and its author

#### Scenario: Kind filter narrows git results
- **WHEN** `kb_search` is called with `scope: "git"` and `kind: "pr"`
- **THEN** every returned hit is a pull/merge request
- **AND** the result page is filled up to `limit` when enough matching items exist

#### Scenario: Kind without git scope is ignored
- **WHEN** `kind` is passed without `scope`, or with `scope: "docs"`
- **THEN** the call behaves as a docs search and `kind` has no effect

#### Scenario: Not a git repository
- **WHEN** `scope: "git"` is used in a directory that is not inside a git work tree
- **THEN** the tool returns a message stating the git scope is unavailable because the directory is not a git repository
- **AND** it does not throw

#### Scenario: Git scope disabled
- **WHEN** `git.enabled` is `false` and `scope: "git"` is used
- **THEN** the tool returns a message stating the git scope is disabled, and executes no git command

#### Scenario: doc_type ignored in git scope
- **WHEN** `kb_search` is called with `scope: "git"` and a `doc_type`
- **THEN** `doc_type` has no effect on the git results

### Requirement: Git items on kb_get

`kb_get` SHALL accept an optional `scope` parameter (`"docs"` default,
`"git"`, or the name of a contributed scope that supports fetching, capability
`kb-scope-registry`). With `scope: "git"`, `path` SHALL be `commit/<sha>` (a unique prefix of
at least 7 hex characters), `pr/<n>` or `issue/<n>`. For a commit it SHALL return
the full message, author, date and changed paths. For a PR or issue it SHALL
return the indexed fields plus its comments, fetched from the forge on demand and
cached, subject to the minimum interval, the rate floor and back-off. Every git
item result SHALL list linked items. A call without `scope`, or with
`scope: "docs"`, SHALL behave exactly as before.

#### Scenario: Commit by prefix
- **WHEN** `kb_get` is called with `scope: "git"` and `path: "commit/<7-char prefix>"` that matches exactly one indexed commit
- **THEN** it returns that commit's full message, author, date and changed paths

#### Scenario: Ambiguous or unknown commit prefix
- **WHEN** the prefix matches no commit or more than one
- **THEN** a not-found or ambiguity message is returned, listing candidates when ambiguous

#### Scenario: PR with comments
- **WHEN** `kb_get` is called with `scope: "git"` and `path: "pr/12"` for a synced PR
- **THEN** it returns the PR fields and its comments
- **AND** a second call within the minimum sync interval makes no forge request

#### Scenario: Comments under rate floor
- **WHEN** comments are requested while the rate is below the floor and none are cached
- **THEN** the PR fields are returned with a notice that comments are unavailable because of the rate limit

#### Scenario: Item not yet synced
- **WHEN** `kb_get` is called with `scope: "git"` for a PR or issue that is not indexed yet
- **THEN** it returns a not-indexed message with the current forge sync status and makes no per-item forge request

#### Scenario: Docs path unchanged
- **WHEN** `kb_get` is called with a path and no `scope`
- **THEN** it behaves exactly as before this change, including for paths beginning with `pr/` or `commit/`
