# Spec Delta

## MODIFIED Requirements

### Requirement: Server moves packages between scopes via hybrid execution
The server SHALL expose `POST /api/packages/move` accepting:

```
{
  entry:     string | { source: string, ...filters },
  fromScope: "global" | "local",
  fromCwd?:  string,    // required if fromScope === "local"
  toScope:   "global" | "local",
  toCwd?:    string     // required if toScope === "local"
}
```

The endpoint SHALL execute the move using a hybrid strategy keyed on `parseSourceKind(entry.source)`:

- For source kinds `npm:`, `git:`, and `https://`, the server SHALL:
  1. Install the package at `toScope` (and `toCwd` if local) using pi's `installAndPersist` via the existing `package-manager-wrapper`, with session reload suppressed.
  2. On install success, remove the package from `fromScope` (and `fromCwd` if local) using `removeAndPersist`.
  3. Mark the package queue for reload; sessions reload exactly once when the queue drains, which is after the remove phase.
- For source kinds `abs-path` and `rel-path`, the server SHALL:
  1. Read both `settings.json` files via pi's settings APIs.
  2. Compute a destination-appropriate source string (absolute when `toScope === "global"`; relative-to-toCwd when `toScope === "local"` and the relative form does not escape the cwd subtree by more than 2 levels).
  3. Splice the (rewritten) entry into the destination `packages[]` and remove from origin `packages[]`.
  4. Atomically write both `settings.json` files.
  5. Mark the package queue for reload (one reload when the queue drains).

The endpoint SHALL preserve the entire original entry verbatim (including filter object form with `extensions`/`skills`/`prompts`/`themes` keys) across the move, replacing only the `source` field when path-rewriting.

The move SHALL run as one job of the server package queue (`package-operation-queue`). The endpoint SHALL return `202 { moveId, phases, operationId, position }` on success (`operationId` equals `moveId`), where `phases` is `["install","remove"]` for the npm/git/https arm and `["settings-edit"]` for the path arm.

#### Scenario: Move npm package from global to local
- **WHEN** client sends `POST /api/packages/move` with `{ entry: "npm:pi-flows", fromScope: "global", toScope: "local", toCwd: "/abs/cwd" }`
- **THEN** the server installs `npm:pi-flows` at `/abs/cwd/.pi/settings.json`
- **AND** removes `npm:pi-flows` from `~/.pi/agent/settings.json`
- **AND** returns `202` with `phases: ["install","remove"]`
- **AND** sessions reload exactly once, when the package queue drains after the move

#### Scenario: Move git package preserving pinned ref
- **WHEN** client sends `POST /api/packages/move` with `entry: "git:github.com/x/y@v1.2.3"`
- **THEN** both phases use the verbatim source string `git:github.com/x/y@v1.2.3`
- **AND** the destination `packages[]` entry retains the `@v1.2.3` pin

#### Scenario: Move filtered package preserves filters
- **WHEN** client sends `POST /api/packages/move` with `entry: { source: "npm:my-pkg", extensions: ["a.ts"], skills: [] }`
- **THEN** the destination `packages[]` entry is identical to the input entry except for any path-rewriting of `source`
- **AND** the `extensions` and `skills` filter arrays are preserved verbatim

#### Scenario: Move relative-path package to global resolves absolute
- **WHEN** client sends `POST /api/packages/move` with `entry: { source: ".." }, fromScope: "local", fromCwd: "/abs/project", toScope: "global"`
- **THEN** the server computes the destination source as the absolute path `/abs` (resolving `..` against `/abs/project/.pi/settings.json` location)
- **AND** writes only to settings; no file copy occurs

#### Scenario: Move absolute-path package to local with relative form
- **WHEN** client sends `POST /api/packages/move` with `entry: { source: "/abs/project/vendor/x" }, toScope: "local", toCwd: "/abs/project"`
- **THEN** the server computes the destination source as `./vendor/x` (relative to `/abs/project/.pi/settings.json`)
- **AND** writes only to settings; no file copy occurs

#### Scenario: Move absolute-path package to local across volumes keeps absolute
- **WHEN** the relative form would require `../../...` escaping the cwd tree by more than 2 levels
- **THEN** the destination source remains absolute

### Requirement: Move endpoint rejects already-at-destination via identity preflight
The server SHALL compute package identity using pi's dedup rules:

- `npm:<spec>` identity = bare package name (with scope, without `@version`).
- `git:<url>` / `https://<url>` identity = repository URL with `@<ref>` stripped.
- Path source identity = resolved absolute path.

When the move job starts, before invoking install or settings-edit, the server SHALL check whether any entry in `toScope`'s `packages[]` has the same identity. If so, the move job SHALL complete with `success: false` and code `already_at_destination` (reported through `package_operation_complete`) and have no side effects.

#### Scenario: Already at destination returns 409
- **GIVEN** `~/.pi/agent/settings.json` already contains `npm:pi-flows`
- **WHEN** client sends a move from local to global for `npm:pi-flows`
- **THEN** the move job completes with `success: false` and code `already_at_destination` and performs no install or remove

#### Scenario: Destination gains the package while the move waits
- **GIVEN** a move of `npm:pi-flows` to global is queued behind an install of `npm:pi-flows` to global
- **WHEN** the move job starts
- **THEN** it completes with `success: false` and code `already_at_destination` and performs no install or remove

### Requirement: Atomic reset-to-npm composite operation
Package management SHALL provide an atomic composite operation that resets a source-override package to its canonical published npm version by installing the `npm:<name>` spec FIRST and, only on a successful install, removing the local/git `settings.json#packages[]` entry — both in the row's own scope. This mirrors the existing scope-to-scope move (install-new + remove-old) but swaps the source kind (local/git → npm) rather than the scope.

The reset SHALL run as one job of the server package queue and answer `202 { resetId, publishedSource, phases, operationId, position }` (`operationId` equals `resetId`). Sessions reload once when the queue drains after it, not from the reset itself. The operation SHALL surface a package action value `reset` and SHALL emit a `package_operation_complete` WebSocket event through the same composite-operation protocol as `move`. If the install step fails, the local/git entry SHALL remain untouched and the operation SHALL report failure. If the install succeeds but the remove step fails, the operation SHALL report partial success (npm installed, local/git entry still present) so the client can surface a cleanup affordance.

#### Scenario: Successful reset installs npm then drops local entry
- **WHEN** a reset is requested for an override row whose canonical spec is `npm:<name>` in scope S
- **THEN** `npm:<name>` SHALL be installed in scope S first
- **AND** on install success the original local/git `packages[]` entry SHALL be removed from scope S
- **AND** a `package_operation_complete` event with action `reset` SHALL be emitted

#### Scenario: Install failure leaves override intact
- **WHEN** the `npm:<name>` install step fails during a reset
- **THEN** the original local/git entry SHALL remain registered
- **AND** the operation SHALL report failure without removing anything

#### Scenario: Partial success when remove fails after install
- **WHEN** the npm install succeeds but removing the local/git entry fails
- **THEN** the operation SHALL report partial success naming both the installed npm spec and the still-present local/git entry
