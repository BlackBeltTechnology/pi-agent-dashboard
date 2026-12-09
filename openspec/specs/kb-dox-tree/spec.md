# kb-dox-tree Specification

## Purpose
The kb-dox-tree capability maintains a directory-level `AGENTS.md` navigation tree over a codebase: it scaffolds one `AGENTS.md` per source directory, audits the tree for drift against the filesystem, triages drifted rows against the git history, resolves the nearest-applicable chain of `AGENTS.md` files on a path, and synthesizes a routing manifest when none exists. It is pure-local and deterministic — it fills path columns, prunes rows, and applies externally-supplied purpose text, but never authors a row purpose itself.

## Requirements

### Requirement: Directory-level tree scaffolding
The `dox init` operation SHALL scaffold an `AGENTS.md` in every directory that holds at least one source file, and SHALL be idempotent — never clobbering an existing `AGENTS.md`, only adding missing files and missing path rows.

Source files are `.ts`/`.tsx`/`.js`/`.jsx` excluding `.d.ts` type declarations and `.test`/`.spec` tests. The walk skips `__tests__` directories and paths matching the default exclude set (e.g. `node_modules`, `.git`, `dist`, `build`, `out`, `coverage`, `openspec`, `.worktrees`).

The `.pi` tree SHALL NOT be excluded wholesale. `.pi/skills/`, `.pi/agents/` and `.pi/prompts/` carry per-file DOX rows under the Documentation Update Protocol, so they SHALL be walked; only the non-source `.pi` subdirectories (`dashboard`, `npm`, `git`, `flows` — caches, the kb index, package/VCS mirrors, and flow run state) SHALL be skipped. A blanket `.pi` exclusion silently disables every lint category on that whole subtree.

#### Scenario: Documentation-bearing .pi subdirectories are walked
- **WHEN** the walk reaches `.pi/skills`, `.pi/agents`, or `.pi/prompts` (at the repo root or nested under a package)
- **THEN** the directory is traversed and any `AGENTS.md` in it participates in lint

#### Scenario: Cache and state .pi subdirectories are skipped
- **WHEN** the walk reaches `.pi/dashboard`, `.pi/npm`, `.pi/git`, or `.pi/flows`
- **THEN** the directory is skipped and contributes no issues

#### Scenario: Directory with source files has no AGENTS.md
- **WHEN** `dox init` runs and a directory containing source files has no `AGENTS.md`
- **THEN** a new `AGENTS.md` is created in that directory with a `# DOX — <relative dir>` heading
- **AND** it contains one table row per source file in the form `` | `<basename>` |  | `` with the purpose column left blank for the agent to author

#### Scenario: AGENTS.md already exists with some rows
- **WHEN** `dox init` runs and a directory's `AGENTS.md` already exists but is missing rows for some source files
- **THEN** only the missing rows are appended
- **AND** existing rows and content are left unchanged

#### Scenario: Dry run
- **WHEN** `dox init` runs in dry-run mode
- **THEN** it returns a plan listing files to create and rows to append
- **AND** no files are written to disk

### Requirement: Drift lint
The `dox lint` operation SHALL scan all `AGENTS.md` files and report drift issues in the categories `stale`, `orphan`, `missing`, `missing-companion`, `broken-pointer`, `broken-ref`, and `over-threshold`, and MAY auto-correct a subset when fix mode is enabled. The `missing` category SHALL cover source files as well as markdown files, because a source file with no per-file record is unreachable through the `agents` document-type lane that retrieval depends on.

Only table rows under a `# DOX` heading are treated as file-index rows; rows under other headings are ignored.

#### Scenario: Row points to a non-existent source file
- **WHEN** a DOX row references a path that does not exist and the path does not end in `AGENTS.md`
- **THEN** an `orphan` issue is reported
- **AND** in fix mode the orphan row is pruned from the file

#### Scenario: Row points to a non-existent AGENTS.md
- **WHEN** a DOX row references a path that does not exist and ends in `AGENTS.md`
- **THEN** a `broken-pointer` issue is reported
- **AND** the row is retained even in fix mode (only orphan rows are pruned)

#### Scenario: Documented source hash drifted
- **WHEN** a row's source file exists, is tracked in the staleness sidecar, and its current SHA-256 differs from the acknowledged hash
- **THEN** a `stale` issue is reported

#### Scenario: Undocumented markdown file in an area
- **WHEN** a markdown file lives in a directory covered by an `AGENTS.md` (itself or an ancestor) and has no row
- **THEN** a `missing` issue is reported against the nearest ancestor `AGENTS.md` (deepest matching directory)
- **AND** in fix mode a blank-purpose row for that file is appended to that owner

#### Scenario: Undocumented source file in an area
- **WHEN** a source file lives in a directory covered by an `AGENTS.md` (itself or an ancestor), has no row in any ancestor `AGENTS.md`, and has no `<file>.AGENTS.md` sidecar
- **THEN** a `missing` issue is reported against the nearest ancestor `AGENTS.md`
- **AND** the same exclusions that apply to the source-file walk (declaration files, test and spec files, excluded trees) SHALL apply, so they are never reported

#### Scenario: A sidecar satisfies the source-file row requirement
- **WHEN** a source file has no row in its directory `AGENTS.md` but does have a `<file>.AGENTS.md` sidecar
- **THEN** no `missing` issue is reported for that file

#### Scenario: Source-file missing rows are separately selectable
- **WHEN** `dox lint` runs
- **THEN** source-file `missing` findings SHALL be distinguishable from markdown `missing` findings by their reported target
- **AND** the source-file arm SHALL be independently enableable, so an existing tree can adopt it without failing wholesale on first run

#### Scenario: DOX row path resolves outside its own AGENTS.md directory
- **WHEN** a DOX row path is relative and the dir-relative target (resolved against the row's own `AGENTS.md` directory) does not exist
- **THEN** the path is re-resolved against the working directory root, so a nested `AGENTS.md` may document a file living outside its own directory
- **AND** the dir-relative candidate is used only when neither the dir-relative nor the root-relative target exists (the caller then flags it `orphan`)

#### Scenario: Row prose cites a repo path that does not exist
- **WHEN** a DOX row's PURPOSE cell contains a backticked token that names a path in this repository, and that path does not resolve
- **THEN** a `broken-ref` issue is reported against the owning `AGENTS.md`
- **AND** the row is retained in fix mode (only orphan rows are pruned)

This category exists because the hash check validates the file BEHIND a row but never the paths written INSIDE it, so a directory move leaves cross-references dangling while the tree still lints clean.

#### Scenario: Path-shaped prose that is not a repo path is ignored
- **WHEN** a purpose cell contains a backticked token that is a URL route, MIME type, npm package specifier, model identifier, `~`-prefixed or absolute path, placeholder containing `<`/`>`, or a code fragment such as `get/list/remove`
- **THEN** no `broken-ref` issue is reported
- **AND** a token whose first path segment is not a real top-level entry of the working directory is likewise ignored, so prose describing another project's layout does not produce a finding

#### Scenario: References into excluded or not-yet-built trees are ignored
- **WHEN** a referenced path lies under a default-excluded tree, such as build output or a worktree directory
- **THEN** no `broken-ref` issue is reported, because absence there is expected rather than drift

#### Scenario: Large markdown file without companion
- **WHEN** a markdown file exceeds 300 lines or 15000 bytes and has no `<file>.agent.md` companion
- **THEN** a `missing-companion` issue is reported
- **AND** only markdown files are companion-checked — source files are never companion-checked

### Requirement: Fix-mode rewrite preserves non-orphan content
When fix mode is enabled the lint SHALL rewrite each `AGENTS.md` in place, preserving every heading line, every non-DOX line, and every DOX row whose target exists or is a broken pointer, while pruning ONLY orphan rows.

#### Scenario: Fix mode rewrites an AGENTS.md
- **WHEN** `dox lint` runs in fix mode over an `AGENTS.md` containing surviving rows, non-DOX prose, headings, and one orphan row
- **THEN** the file is rewritten keeping all surviving rows, non-DOX lines, and headings verbatim
- **AND** the orphan row is dropped
- **AND** broken-pointer rows (paths ending in `AGENTS.md` that do not exist) are kept, not pruned

### Requirement: Over-threshold split
The lint SHALL flag any `AGENTS.md` that exceeds either the row-count cap of 40 rows or the byte cap of 30000 bytes as `over-threshold`, because pi auto-injects a directory `AGENTS.md` on every turn and an oversized file bloats context.

#### Scenario: Too many rows
- **WHEN** an `AGENTS.md` has more than 40 DOX rows
- **THEN** an `over-threshold` issue is reported advising promotion of the heaviest rows to `<File>.AGENTS.md` sidecars

#### Scenario: Too many bytes
- **WHEN** an `AGENTS.md` file size exceeds 30000 bytes
- **THEN** an `over-threshold` issue is reported advising promotion of the heaviest rows to `<File>.AGENTS.md` sidecars (pull-only, so they are not auto-injected)

### Requirement: Stale-row triage against the acknowledged baseline
The `dox triage` operation SHALL, for each `stale` row, recover the commit whose blob SHA-256 equals the acknowledged hash and emit the diff from that commit as evidence, so a stale row can be judged rather than blindly re-acknowledged.

A `stale` verdict means only that the file's bytes changed since acknowledgement; it is NOT evidence the row text is wrong. A row is a one-line purpose summary and MAY legitimately omit anything a diff added.

#### Scenario: Acknowledged state is found in history
- **WHEN** a stale row's file has a commit within the scanned history window whose blob hashes to the acknowledged value
- **THEN** a work item is emitted carrying the owning `AGENTS.md`, the row path, the resolved target, the current purpose text, the baseline commit, and the diff
- **AND** the row path is resolved with the same resolver the lint uses, so triage and lint never disagree about which file a row denotes

#### Scenario: Diff spans uncommitted work
- **WHEN** the working-tree copy of the file differs from every committed state
- **THEN** the emitted diff SHALL be taken between the baseline commit and the WORKING TREE, not between the baseline commit and `HEAD`
- **AND** a row made stale purely by uncommitted edits therefore carries real evidence rather than an empty diff

#### Scenario: No acknowledged baseline is recoverable
- **WHEN** no commit in the scanned window matches the acknowledged hash, the file is untracked, or the row was never acknowledged
- **THEN** the work item SHALL report that no baseline was found together with the reason
- **AND** it SHALL NOT be given a substitute baseline, because an arbitrary commit would yield misleading evidence

#### Scenario: Applying verdicts
- **WHEN** decisions are applied
- **THEN** a rewrite verdict SHALL replace only the targeted row's purpose cell, leaving every other byte of the file unchanged
- **AND** a decision whose row cannot be located SHALL be reported as skipped rather than silently ignored
- **AND** writes SHALL occur only when write mode is explicitly requested; the default is a dry run

#### Scenario: Re-acknowledging a kept row
- **WHEN** rows are re-acknowledged
- **THEN** each target's current SHA-256 SHALL be recorded in the staleness sidecar
- **AND** targets that do not exist or are not regular files SHALL be ignored

### Requirement: Nearest-applicable agents chain
The `agents` chain resolution SHALL walk from the working directory down to the target path's directory and return every `AGENTS.md` found on the ancestor chain, ordered root→nearest.

Directory boundaries are matched path-segment-aware so a sibling directory sharing a name prefix is not treated as an ancestor. When enabled, `CLAUDE.md` files are collected alongside `AGENTS.md`.

#### Scenario: Multiple AGENTS.md on the path
- **WHEN** the target path has `AGENTS.md` files at several ancestor directories within the working directory
- **THEN** the chain returns them ordered from the root-most directory to the directory nearest the target

### Requirement: Fallback routing manifest
When no `AGENTS.md` exists anywhere on the target path and the fallback option is enabled, the capability SHALL synthesize a routing manifest listing markdown files under the target subtree as a path map.

#### Scenario: No AGENTS.md on the path
- **WHEN** the agents chain is empty and the fallback manifest option is enabled
- **THEN** a manifest is generated listing up to 50 markdown files under the target subtree by relative path
- **AND** when a KB store is provided it appends the top matching sections for the subtree

### Requirement: The AGENTS.md byte cap is enforced by gating the existing lint's byte arm

The existing `kb dox lint` — which already implements `AGENTS_BYTE_CAP = 30000`
and emits an `over-threshold` issue with `arm: "bytes"` — SHALL be the source of
the byte-cap verdict at `ship-it` step 4.4. No second implementation of the cap
SHALL be written; in particular `scripts/split-large-agents.mjs` SHALL NOT gain a
cap-checking mode, because it computes a per-row character cap (`INLINE_CAP`),
not a per-file byte cap.

The lint SHALL NOT be invoked in its default exit-code mode, which fails on any
of its seven issue kinds and would adopt the repo's entire DOX backlog as a
blocking gate. The gate SHALL consume `kb dox lint --json` and fail only on
`over-threshold` issues whose `arm` is `"bytes"`.

#### Scenario: Over-cap file fails the gate

- **WHEN** an `AGENTS.md` exceeds `AGENTS_BYTE_CAP` and `ship-it` step 4.4 runs
- **THEN** the byte-arm gate reports it from `kb dox lint --json`
- **AND** step 4.4 exits non-zero

#### Scenario: Unrelated DOX issues do not fail the gate

- **WHEN** `kb dox lint` reports `missing`, `missing-companion`, `broken-ref`, `orphan`, `broken-pointer`, or `stale` issues, and no `over-threshold` / `arm:"bytes"` issue
- **THEN** step 4.4 exits 0 on this rule
- **AND** the pre-existing DOX backlog is not adopted as a blocking gate

#### Scenario: Row-arm over-threshold is not gated

- **WHEN** `kb dox lint` reports an `over-threshold` issue with `arm: "rows"`
- **THEN** the gate does not fail on it, because the row cap is informational

#### Scenario: Cap logic is not duplicated

- **WHEN** the change's diff is inspected
- **THEN** `scripts/split-large-agents.mjs` is unmodified
- **AND** no new code recomputes a per-file byte threshold; the gate only filters `kb dox lint`'s own verdict

#### Scenario: The splitter remains the remediation tool

- **WHEN** the byte-arm gate reports an over-cap `AGENTS.md`
- **THEN** `node scripts/split-large-agents.mjs <path> --write` remains the documented fix
- **AND** its existing behavior is unchanged

#### Scenario: Existing breach cleared when the gate is wired

- **WHEN** the byte-arm gate is wired into step 4.4
- **THEN** the over-cap `AGENTS.md` measured on this branch has been split
- **AND** the gate exits 0 on the change's own tree

### Requirement: A DOX row's documented subject is resolvable at query time
The DOX tree SHALL expose the resolution from an indexed `AGENTS.md` row to the source file that row documents, using the same resolution rule as lint, so that lint and query-time verification can never disagree about which file a row describes.

#### Scenario: A row resolves to its documented file
- **WHEN** a row in a directory `AGENTS.md` names a file
- **THEN** it SHALL resolve to the same path that lint resolves it to

#### Scenario: An unresolvable row yields no subject
- **WHEN** a row's path cannot be resolved against its own directory or the repository root
- **THEN** it SHALL yield no subject rather than a guessed one

### Requirement: Acknowledgement records a stat baseline beside the hash
When a documented file's row is acknowledged, the record SHALL persist the file's content hash together with its size and modification time. The record SHALL be versioned so a reader can distinguish a hash-only record from a hash-plus-stat record, and a hash-only record SHALL be readable without error by consumers expecting the stat fields.

#### Scenario: Acknowledgement persists the stat baseline
- **WHEN** a row is acknowledged
- **THEN** the stored record SHALL carry the sha256, the byte size, and the modification time observed at acknowledgement

#### Scenario: A hash-only record degrades gracefully
- **WHEN** a consumer reads a record persisted before stat baselines existed
- **THEN** the absent stat fields SHALL be treated as unknown, not as zero or mismatch

### Requirement: Acknowledged row hashes are readable outside lint
The acknowledged content hash recorded for a documented file SHALL be readable by consumers other than lint, so freshness can be established at query time without re-running a lint pass.

#### Scenario: Query-time freshness uses the acknowledged hash
- **WHEN** a consumer asks whether a documented file has changed since its row was acknowledged
- **THEN** the acknowledged hash SHALL be available without executing a lint run

#### Scenario: A file with no acknowledged hash is not reported as changed
- **WHEN** a documented file has never had a row acknowledged
- **THEN** the absence of a hash SHALL NOT be reported as a change

### Requirement: Empty-purpose enumeration
The `dox describe --list` operation SHALL walk the same directory set as `dox init` and report every `| File | Purpose |` row whose Purpose cell is empty, grouped by `AGENTS.md` path. Output SHALL be human-readable by default and machine-readable with `--json`; `--dir <path>` SHALL restrict the walk to one subtree.

#### Scenario: Rows reported per AGENTS.md
- **WHEN** two `AGENTS.md` files each carry an empty-purpose row
- **THEN** the output lists both files, each with its empty subject paths

#### Scenario: JSON output
- **WHEN** `--json` is passed
- **THEN** the output is `{ groups: [{ agentsPath: string, subjects: string[] }], total: number }`

### Requirement: Transactional stale-row resolve

`kb dox resolve --decisions <file> [--write] --json` SHALL apply judged decisions `[{agentsFile,row,verdict:"KEEP"|"REWRITE",purpose?}]` to stale rows as one transaction. These decisions SHALL be skipped with a reason and never acked:
- an unknown or non-stale row (`unknown-row`);
- an `agentsFile` that resolves outside `cwd` (`outside-cwd`);
- a REWRITE without `purpose` (`missing-purpose`);
- a `purpose` containing a newline or an unescaped `|`, longer than 300 characters, or holding a markdown link or an HTML tag (`invalid-purpose`).

The same logic SHALL be exported as `resolveDecisions(opts)` from the package entry.

With `--write` it SHALL:
1. Record the lint issues of each affected AGENTS.md.
2. Snapshot each file's bytes and apply the rewrites.
3. Re-lint, and restore the snapshot of any file that gained an issue, marking its rows skipped (`lint-regression`).
4. Then, holding the staleness lock only for this phase, ack only those targets whose every stale row is KEEP, rewritten or unchanged.

A REWRITE equal to the current cell is `unchanged`. Output: `{ rewritten, kept, unchanged, skipped: [{agentsFile,row,reason}], acked }`. Without `--write` it reports what it would do and changes nothing.

#### Scenario: Mixed decisions
- **GIVEN** decisions with one valid REWRITE, one KEEP, one REWRITE without purpose and one REWRITE equal to the current cell, each for a different target
- **WHEN** `kb dox resolve --decisions d.json --write --json` runs
- **THEN** the output lists them under `rewritten`, `kept`, `skipped` (`missing-purpose`) and `unchanged`
- **AND** only the valid REWRITE changes a file, and three targets are acked

#### Scenario: Escape attempt
- **WHEN** a decision names `agentsFile: "../other/AGENTS.md"`
- **THEN** it is skipped with `outside-cwd` and no file outside `cwd` is read or written

#### Scenario: Lint regression restores bytes
- **GIVEN** an AGENTS.md with an uncommitted user edit, and a rewrite that adds a lint issue to it
- **THEN** the file's bytes equal its pre-run bytes, its rows are skipped with `lint-regression`, and none of its targets are acked

#### Scenario: Shared target
- **GIVEN** two stale rows point at the same target and one is skipped
- **THEN** that target is not acked

### Requirement: Staleness writes are serialized

Every writer of `.pi/dashboard/kb/dox-staleness.json` SHALL hold an exclusive lock file `dox-staleness.json.lock` across its whole read-modify-write and SHALL write the file by atomic rename. The writers are:
- `resolveDecisions` and `ackTargets`;
- kb-extension's `acknowledgeRows` (load and save);
- `seed.ts` `copyStaleness`.

The lock records `{ pid, at }`, and the holder refreshes `at` every 2 s. A lock SHALL be broken only when its pid is dead or `at` is older than 30 s. kb-extension SHALL wait at most 2 s for the lock, then log and skip that acknowledgement.

#### Scenario: Concurrent acks
- **WHEN** `kb dox resolve` and kb-extension acknowledge different targets at the same time
- **THEN** both acknowledgements are present in the file afterwards

#### Scenario: Live lock not stolen
- **GIVEN** a live holder that refreshed the lock 3 s ago and has held it for 40 s
- **THEN** another writer waits instead of breaking it

#### Scenario: Dead holder
- **GIVEN** a lock whose pid no longer exists
- **THEN** the next writer breaks it and proceeds

### Requirement: Counts-only triage

`buildWorkItems` SHALL accept `countOnly: true`. In that mode it resolves baselines without building diffs. Every git call SHALL run with a 5 s timeout and `GIT_OPTIONAL_LOCKS=0`.

#### Scenario: Counts without diffs
- **WHEN** `buildWorkItems({ countOnly: true })` runs on a drifted tree
- **THEN** each item has `baselineFound` set and an empty `diff`, and no `git diff` process is started
