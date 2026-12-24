## MODIFIED Requirements

### Requirement: Path tools are confined to the allowed roots

The guard SHALL check every `read`, `write`, `edit`, `grep`, `find` and `ls` call before the tool executes.

- **Resolving the target.** The guard SHALL resolve the target path by the rules the tool itself applies to its path argument: home-directory expansion, `file://` URLs, Windows shell-path forms on Windows, and resolution against the session working directory. Because pi changed these rules in 1.11.0 and a session may run an older pi, the target SHALL be resolved both ways: as pi 1.11.0 does (the path as written, keeping a leading `@` and Unicode spaces; for a tool that needs an existing entry, the first of pi's candidate spellings that names an entry, else the path as written) and as pi before 1.11.0 does (a leading `@` removed, Unicode spaces turned into plain ones, and for `read` the filename-variant fallback).
- **Absent path.** For `grep`, `find` and `ls`, a path argument that is absent, empty or `null` SHALL be treated as the session working directory, as those tools do.
- **Canonicalising.** The guard SHALL then canonicalise the target to the location the tool would actually open or create:
  - existing path components SHALL be resolved through their real path;
  - a symlink whose own target does not exist (a dangling symlink) SHALL be followed to that target.
  - link text SHALL be resolved component by component from the link's real parent directory, as the operating system resolves it.
- **Allowed roots.** Each allowed root SHALL be canonicalised the same way, so that a symlinked root admits the paths it resolves to.
- **Containment.** Containment SHALL be decided component by component, never by string prefix. An exact match SHALL be tried first. Case-insensitive comparison SHALL be used only when the target's volume folds case.
- **Lookup failure.** A lookup that fails for another reason than a missing entry SHALL select that spelling, as pi does.
- **Outcome.** A call SHALL proceed when every canonical target lies within some allowed root. Any other call SHALL be rejected with the reason `path_outside_roots`.

The session working directory SHALL NOT itself be an allowed root unless it lies within a configured one.

The guard SHALL decide on the arguments as its handler receives them. Argument rewrites by other extensions loaded into the same process are outside this capability, because such extensions run with the process's full authority.

#### Scenario: In-root read proceeds

- **GIVEN** `allowedRoots` is `["/w/repo"]`
- **WHEN** the agent reads `/w/repo/src/a.ts`
- **THEN** the read SHALL run

#### Scenario: Traversal out of the root is rejected

- **GIVEN** `allowedRoots` is `["/w/repo"]` and the working directory is `/w/repo`
- **WHEN** the agent reads `../other/x.txt`
- **THEN** the read SHALL be rejected with the reason `path_outside_roots`

#### Scenario: Home shorthand is resolved, not treated as relative

- **GIVEN** `allowedRoots` is `["/w/repo"]` and the working directory is `/w/repo`
- **WHEN** the agent reads `~/.ssh/id_rsa`
- **THEN** the read SHALL be rejected as outside the roots

#### Scenario: A string-prefix sibling is outside

- **GIVEN** `allowedRoots` is `["/w/repo"]`
- **WHEN** the agent writes `/w/repo-old/a.txt`
- **THEN** the write SHALL be rejected

#### Scenario: A symlink escaping the root is rejected

- **GIVEN** `allowedRoots` is `["/w/repo"]` and `/w/repo/link` is a symlink to `/w/other`
- **WHEN** the agent edits `/w/repo/link/f.txt`
- **THEN** the edit SHALL be rejected

#### Scenario: A dangling symlink escaping the root is rejected

- **GIVEN** `allowedRoots` is `["/w/repo"]` and `/w/repo/link` is a symlink to the not-yet-existing `/w/other/new.txt`
- **WHEN** the agent writes `/w/repo/link`
- **THEN** the write SHALL be rejected with the reason `path_outside_roots`

#### Scenario: A relative dangling link under a symlinked directory is rejected

- **GIVEN** `allowedRoots` is `["/w/repo"]`, `/w/repo/s` is a symlink to `/w/other/deep`, and `/w/other/deep/link` is a symlink to the not-yet-existing `../new.txt`
- **WHEN** the agent writes `/w/repo/s/link`
- **THEN** the write SHALL be rejected with the reason `path_outside_roots`

#### Scenario: A not-yet-existing nested target inside the root is allowed

- **GIVEN** `allowedRoots` is `["/w/repo"]` and `/w/repo/new/deep` does not exist
- **WHEN** the agent writes `/w/repo/new/deep/a.txt`
- **THEN** the write SHALL run

#### Scenario: grep without a path searches the working directory

- **GIVEN** `allowedRoots` is `["/w/repo/sub"]` and the working directory is `/w/repo`
- **WHEN** the agent runs `grep` with no path
- **THEN** the call SHALL be rejected, because the working directory lies outside the roots

#### Scenario: ls inside a nested allowed root proceeds

- **GIVEN** `allowedRoots` is `["/w/repo/sub"]` and the working directory is `/w/repo`
- **WHEN** the agent runs `ls` with path `sub/x`
- **THEN** the call SHALL run

#### Scenario: Case folds only on a case-insensitive volume

- **GIVEN** `allowedRoots` is `["/w/Repo"]` on a case-sensitive volume
- **WHEN** the agent reads `/w/repo/a.ts`
- **THEN** the read SHALL be rejected

#### Scenario: A leading @ cannot hide an escaping symlink
- **GIVEN** `allowedRoots` is `["/w/repo"]`, the working directory is `/w/repo` and `/w/repo/@link` is a symlink to `/w/other`
- **WHEN** the agent lists `@link`
- **THEN** the call SHALL be rejected with the reason `path_outside_roots`

#### Scenario: The older reading of a leading @ is still rejected
- **GIVEN** `allowedRoots` is `["/w/repo"]` and the working directory is `/w/repo`
- **WHEN** the agent writes `@/etc/hosts`
- **THEN** the write SHALL be rejected with the reason `path_outside_roots`
