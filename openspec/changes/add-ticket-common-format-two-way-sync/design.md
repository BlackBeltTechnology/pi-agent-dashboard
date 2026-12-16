# Design — add-ticket-common-format-two-way-sync (two-way sync version of `add-ticket-common-format`)

## Context

Design-only companion: no `proposal.md`, no specs, no tasks. It records how [`add-ticket-common-format`](../add-ticket-common-format/design.md) (spec `ticket-common-format`, 145 requirements, 0/396 tasks done) would change if the ticketing system gets a two-way sync tool. The original change is not edited. This companion owns the **format-level** rules; the sync tool itself is `ticket-handler-cli-two-way-sync`, the dashboard side `add-ticket-handling-tool-two-way-sync` / `add-ticket-boardui-two-way-sync`, the importer `sync-github-issues` (judo-ng).

Scenario (S1–S10): `tickets/` in git stays the system of record (S1). A sync tool connects it hub-and-spoke to GitHub Issues (push + pull) and Jira JNG (pull only until the freeze; no Jira writes, so the read-only freeze stays possible, S2). Hub key `JNG-<N>` ↔ issue `#N` of a private sync repo (S3). The hub workflow carries the 7 GitHub statuses (S4). Comments can be deleted through a tombstone event (S5). No sync key in `config.yaml` (S6). Version handling: `requires` + `features` with classes compat/ro/incompat (S7). No sync runner: users pull and push with `tix pull` / `tix push` against a shared snapshot ref, conflicts are resolved by users as branch merges, deterministic event ids (S8). Attachments stay on Gitea (S9). A standing sync exemption replaces `allowImport` (S10).

Because no task of the original change is implemented, every change below can be baked into the `@1` schemas, `rules@1` and the config template before first publication; retrofitting would need `config@2`, which old readers fail on (CONTEXT-SYNC Round 5, "Timing").

## Goals / Non-Goals

**Goals:**
- Keep the format closed, versioned and deterministic; add only what sync cannot do without.
- No sync state in `tickets/`: keys derive ids (S3), settings live outside (S6), so no new file kind, no `ticket@2` key, no external-id field.
- Remote-sourced events (`src`) become a standing stream, not a one-off import (S10).
- Old tools degrade by feature class instead of failing on any newer version (S7).

**Non-Goals:**
- The sync algorithm, conflict policy, echo suppression, rate limits, identity lookup, markdown⇄remote conversion (`ticket-handler-cli-two-way-sync`).
- Anything Jira-writing: no transition planner, no leak guard towards JNG (S2).
- Changing kb, the package layout (D1), the kb-safe profile (D3), derivation (D5), attachments/LFS (D9, S9).

## Decisions

### D1 — Keys: the number is an issue number by convention, not by format (S3, S6)
The format core stays prefix- and repository-agnostic. `Ticket keys` keeps `^[A-Z][A-Z0-9]*-[1-9][0-9]{0,14}$`; "`N` = GitHub issue number of the repo bound to the prefix" is a property of the sync setup (bound outside `tickets/`, S6), not a validity rule. Consequences: no repo field in `config.yaml` (resolves round-3 SETUP row "`tix init --prefix` binds a repo"); gaps are legal (133 placeholder issues have no folder, G13); an imported `JNG-N` keeps its folder (`#N == JNG-N`).
- **Variant A (mint online)**: no format change. GitHub numbers are unique (G13), so key collisions between branches cannot occur; the unmerged-ticket renumbering permission in `Folders on the base branch never move` stays valid but is never exercised.
- **Variant B (provisional key)**, feature `provisional-keys`, class **incompat** (S7): a second key shape `^[A-Z][A-Z0-9]*-P[0-9A-HJKMNP-TV-Z]{8}$` (`P` + 8 random Crockford chars, 40 bits). Valid only as a *local* key; never an external target key; a base folder with a provisional key is a warning (`provisional-key`) until renamed. `compareKeys` orders provisional keys after all numeric keys of the same prefix, then by `compareStrings`. The sync actor may rename a base folder from provisional to numeric: only that direction, `events.jsonl` bytes identical, every `key:` frontmatter rewritten and derived files regenerated. Folders linking to it get appended `unlink` + `link` (same append-only rule as renumbering, D6). Old tools must not read such a tree: the folder name fails the key pattern, so the class is incompat.
- Rationale: A needs no format feature, so it is the cheaper default for the format; B is the only part of S3 that costs an incompat class. The choice stays open (Open Question 1).

### D2 — Workflow template and config keys for GitHub statuses (S4)
New template `config.yaml` workflow: states `backlog`, `todo` (category `todo`); `in-progress`, `in-review` (category `in-progress`); `done`, `not-planned`, `duplicate` (category `done`); `initial: backlog`; `labels` = GitHub display names (`Backlog`, `Todo`, `In progress`, `In review`, `Done`, `Not planned`, `Duplicate`, G5) so the tool matches by label. `cancelled` → `not-planned` and `tested`/`blocked` retirement use the existing recorded rename/retirement mechanism (D7 original) for trees that already hold history; a tree born with the new template needs none. `tested` and `blocked`, if kept, are hub-only and pushed as Done/In progress + label (lossy, see Remote losses).
Three optional workflow keys, declared by feature `github-statuses` (class **compat**: old tools fold any configured state and preserve the keys):
- `workflow.start` — the state `claim` moves to (replaces "the unique `in-progress`-category state reachable from initial"; with `in-progress` and `in-review` both in that category the old rule is ambiguous). G5 auto-moves (assign → Todo, draft PR → In progress) cannot be switched off, so the hub must tolerate them as pulled moves.
- `workflow.ready` — the state `tix next` picks from (`todo`); `initial` (`backlog`) is unplanned work.
- `workflow.requires_relation` — state → relation name (`duplicate: duplicates`); GitHub needs a target to close as duplicate (S4). Format effect: warning `state-relation-missing` when a ticket folds to such a state without an active link of that relation. A warning, not an error, because a pulled GitHub close-as-duplicate may carry no recoverable target.
Template `relations` gains `duplicates` / `duplicated_by` next to `blocks` / `blocked_by` (G2) and `relates_to`; `parent`/`child` stay built in (G1).
Transitions (S4 open point): **local-strict** — the template keeps its transition set for local `tix move`, and every `src` move is exempt everywhere (D5). A fully connected set would make the workflow a no-op to match G5's lack of restrictions; the exemption gives GitHub's freedom without that. A tree may still choose a connected set.
`resolution` stays optional hub-only detail: GitHub close reasons are states now (`done`/`not-planned`/`duplicate`, G5), so the template drops resolutions that duplicate a state (Open Question 4).

### D3 — Comment deletion by tombstone event (S5)
New event op `uncomment` with one field `comment` (a comment id), feature `comment-tombstones`, class **ro**: an old tool's `tix resolve` unions comment blocks by id and would resurrect the deleted comment (CONTEXT-SYNC D7), so old tools may read but not write. Lines use `event@2` (`v: 2`, events are never migrated; `event@2` lists the new op only, each op lives in the schema that introduced it, Open Question 6).
Rules:
- A comment whose id has an `uncomment` event is deleted: the block is removed from `comments.md`; its presence next to a tombstone is an error `comment-tombstoned`. This is what makes the union drop it: `tix resolve` unions blocks by id, then drops tombstoned ids.
- A deleted id is never reused: a comment appended with a tombstoned id is an error (`n-` ids are random, `c-` ids come from the remote, so reuse only arises by resurrection).
- `Append-only comments`: with a base, a removed base comment is an error **unless** its id has an `uncomment` (on the base or new in the branch); a changed comment stays an error.
- A tombstone for an id that never appeared is a warning (`tombstone-unknown-comment`), e.g. a comment created and deleted between two pulls.
- Pulled deletions carry `src: github`; hub-originated deletions have none (the sync pushes the delete when the comment has a remote id; tool concern).
- **No redaction**: the comment bytes stay in git history. Tombstones remove a comment from the tree, not from the repository (existing Risk "No redaction" unchanged); the guide must not promise otherwise.
- Comment **edits** stay errors; whether remote edits are ignored or modelled is Open Question 3 (G14).
- Derived `comments.md` frontmatter shrinks with the file (`count`, `authors`, `themes`, `first`/`last`): no rule change. An attachment mentioned only by a deleted comment stays a tracked file with its row; `Unreferenced attachment files` is untouched because rows, not comments, reference files (attachments stay permanent in LFS, S9).

### D4 — Standing sync exemption replaces `allowImport` (S10, S2)
Feature `sync-exemption`, class **ro** (old validators reject such events; reading is fine). When the tree declares it:
- A `move` carrying `src` is valid in **any** folder (hub-born tickets too, pulled GitHub status moves), exempt from the transition check and from `from == folded status` (the pull writes the folded status as `from`, the exemption only keeps union merges harmless).
- Events carrying `src` may be appended to folders already on the base.
- New folders may be created by `src` events (`create` with `src`, or create-less with `imported_from`) with no flag and in PRs that also touch existing folders.
- `allowImport` and `Import runs alone` disappear; the Jira import is the first producer of this stream, and the last Jira pull before the freeze is the final import (S2).
- Still errors: a new `create` in a base folder (two-creates hole), a `create` with `src` carrying a `done`-category status (a `done` state comes from a `move`), a moved/deleted base folder (except D1-B).
When the feature is **not** declared, any `src` event is an error `feature-undeclared`; trees that never sync keep the original strict behaviour without a flag. Writers add the feature in the same commit as the first `src` event (D7).
Guard: the exemption makes `src` a workflow escape hatch, and the format cannot see who committed. Mitigations: actor validity (D6) forbids session ids on `src` events; pulled changes reach the default branch only through `tix pull` merges in ordinary PRs, and CI runs the tree check on every PR, so a hand-written `src` move is reviewable there. Open Question 7 covers a stricter, config-free check.

### D5 — Remote ids stay out of the format; ids are derived (S3, S6, S8)
- No external-id key in `ticket@1`, no `imported_from` second remote, no sync-state file: the issue id is the key number; comments map by id (D6 below).
- Deterministic event ids: the core exports a pure helper `deriveEventId(source, remoteRef, salt?)` → 6 Crockford chars from a pinned hash (pinned algorithm and test vectors, like `compareKeys`). Two clones pulling the same remote change write byte-identical lines, so `Event id collisions` ("identical duplicate = one event") dedupes them. A collision with different content in the same file re-derives with `salt` 1, 2, … deterministically. The tool, not the core, decides which remote refs exist.
- Comment ids from GitHub: `c-<GitHub comment id>` (digits ≤ 15, fits `Comment and attachment ids`). Jira comment ids (pulled before the freeze) are also `c-<digits>`; GitHub ids are currently far larger than JNG's, but the namespaces are not guaranteed disjoint (UNVERIFIED, Open Question 5): on a clash with a different comment the pull falls back to `n-` + `deriveEventId`-style hash. Hub-written comments keep random `n-` ids; the sync records the GitHub comment id of a pushed hub comment outside the format (comment-body marker, `ticket-handler-cli-two-way-sync`).
- `src` values stay `jira | github`. Pushed hub events carry no `src` and the sync records no echo marker in the tree.

### D6 — Actor validity for the sync identity and remote authors (S8)
`Event actor validity` keeps its three shapes; additions:
- The sync identity is a **configured bot** (entry in `bots`; the name is a sync setting kept outside `tickets/`, S6). Its events validate as an ordinary bot actor.
- A pulled event's actor is the remote author mapped through `people` aliases (GitHub login / Jira display name → display name). An unmapped author is written as the remote login or display name verbatim (normalised per the kb-safe profile) with a warning from the tool; email-like values stay errors, so Jira email-based names are replaced by the display name.
- New rule: an event carrying `src` SHALL NOT have a session-id actor (error `src-actor-session`), because agent sessions never speak for a remote.
- Logins such as `dependabot[bot]` contain `[`/`]`; in a `comments.md` derived `authors: [a, b]` inline list the profile's comma/`#`/quote test does not mention brackets. The format core must either extend the inline-list test to `[` `]` (block list instead) or require such actors to be aliased; checked at implementation (Open Question 8).
- Pushed writes are made by the account of the user running `tix push` (G15); a hub author other than that user survives only as an attribution line (Remote losses).

### D7 — Version handling baked into `@1` (S7)
Applied as designed in CONTEXT-SYNC Round 5; the format-level parts:
- **`config@1`**: required `requires: {ticket-cycle: ">=X.Y.Z"}` (only the `>=` form of a plain semver; one tool number, since `tix`, sync, `ticket_search` and the board bundle the same core) and `features: {<name>: compat | ro | incompat}` (map, may be empty). The class written in the tree is authoritative for tools that do not know the feature.
- **Feature catalogue**: `FEATURES` constant in the core, frozen entry by entry like `rules@1.json` and hash-tested: `{name, class, since, keys}`. Initial entries: `github-statuses` (compat), `comment-tombstones` (ro), `sync-exemption` (ro), `provisional-keys` (incompat, variant B only). A known feature with a different class than the tree states is an error `feature-class-mismatch`; a file using a feature's key or op while the feature is not declared is `feature-undeclared`; `requires` below the highest `since` among declared features is `feature-requires-low`.
- **Closed schemas stay closed**: a key is valid if it is in the tool's schema version or declared by a known feature. Keys from an *unknown* `compat` feature are foreign: preserved, not errors; the tool reports "typo check skipped: tools outdated"; CI (pinned) still catches typos.
- **Lazy upgrade**: writers emit the lowest version that expresses the content; a ticket not using a feature stays `@1`. The writer that creates the first use also adds the feature and raises `requires` in the same commit (`tix feature enable`, CLI companion). Removing the last use does not remove the feature; the core exports `featureInUse(tree, name)` for `tix feature disable`.
- **Foreign-key preservation**: the canonical emitter writes known keys in schema order, then foreign keys of an unknown `compat` feature in original order and bytes; regeneration never touches them; they are excluded from kb-safety checks the tool cannot evaluate. `config.yaml` is edited through the `yaml` Document API, not re-serialised from a model, so foreign config keys and their order survive `tix config …`.
- **Diagnostics** (new ids in `rules@1`): `tool-outdated` (notice when tool < `requires`, all unknown features compat), `feature-unknown-ro` (readers: banner; writers refused), `feature-unknown-incompat` (the Round-4 error, "tools outdated, tickets cannot be shown correctly; update to ≥ X"), `feature-class-mismatch`, `feature-undeclared`, `feature-requires-low`; with D1–D4: `provisional-key`, `state-relation-missing`, `comment-tombstoned`, `tombstone-unknown-comment`, `src-actor-session`, `feature-undeclared` for `src`. A file whose own schema version the tool lacks (feature unknown) is left out and the rest shown. All messages name the version from `requires`.
- **Core API**: export `FEATURES`, `checkCompatibility(config, toolVersion)` → `{mode: 'ok' | 'compat' | 'ro' | 'incompat', required, unknown[]}`, `deriveEventId`, `featureInUse`. Readers and writers decide behaviour from `mode` (matrix D4 of Round 5); the CLI/board companions own the messages' UI.
- Sync-pinned tool: the connector never pushes a value it cannot fully interpret (`ro`/`incompat` unknown → push refused for affected tickets); schema versions and feature names never reach GitHub because the sync compares mapped field values (S8).

## Requirement changes to `add-ticket-common-format`

Spec `ticket-common-format`. Titles as in the original spec.

| Spec | Requirement | Change kind | What changes |
|---|---|---|---|
| ticket-common-format | Ticket keys | Extend | Variant B: provisional key shape (D1); "N = issue number" is not a format rule. Variant A: none. |
| ticket-common-format | Pinned comparison helpers | Extend | `compareKeys` orders provisional keys after numeric keys (B only); `deriveEventId` pinned hash + vectors added (D5). |
| ticket-common-format | Folders on the base branch never move | Rewrite | Drop "new `src` event in a base folder is an error" (moves to D4); keep no-rename/no-delete; add B exemption (provisional → numeric rename by sync actor). |
| ticket-common-format | Imported folders | Rewrite | `src` moves valid in any folder when `sync-exemption` is declared; error `feature-undeclared` otherwise; imported-folder definition unchanged. |
| ticket-common-format | Imports against a base | Rewrite | New imported folders need no flag when the feature is declared; "new `create` in a base folder" stays an error. |
| ticket-common-format | Import runs alone | Remove | Mixed PRs (new folders + base-folder events) are the normal sync PR. |
| ticket-common-format | Tree check options | Rewrite | `allowImport` removed (the rest unchanged). |
| ticket-common-format | Per-event workflow transitions | Extend | `src` moves exempt in every folder (D4), not only imported ones; local moves stay strict (D2). |
| ticket-common-format | Move starts from the folded status | Extend | Exemption covers `src` moves in all folders. |
| ticket-common-format | Create event | Extend | `src` create in a newly synced folder may carry any non-`done` state; hub create stays `workflow.initial` = `backlog`. |
| ticket-common-format | Event lines | Extend | Lines using new ops carry `v: 2`; `src` set unchanged (`jira \| github`). |
| ticket-common-format | Event op fields | Extend | New op `uncomment` (`comment`), `event@2` (D3). |
| ticket-common-format | Event actor validity | Extend | `src` events: no session-id actor; sync identity = configured bot; remote-author fallback (D6). |
| ticket-common-format | Event id collisions | Extend | Deterministic ids from `deriveEventId`; collision → deterministic re-salt (D5). |
| ticket-common-format | Comment and attachment ids | Extend | GitHub comments `c-<id>`; clash fallback to derived `n-` id (D5). |
| ticket-common-format | Append-only comments | Rewrite | Removal allowed only with an `uncomment` tombstone; edits stay errors (D3). |
| ticket-common-format | Union of valid branches | Extend | Union drops tombstoned comment ids; `uncomment` lines union like any event. |
| ticket-common-format | Merges not covered | Extend | Variant A: one key on two branches cannot occur (G13); B: provisional keys random, collision-free. |
| ticket-common-format | Configuration file | Extend | `requires`, `features`; template states/labels/relations; optional `workflow.start`, `workflow.ready`, `workflow.requires_relation` (D2, D7). |
| ticket-common-format | Initial state | Extend | Template `backlog`; remote creations map to it or arrive with `src`. |
| ticket-common-format | Resolution and resolved | Extend | `resolution` optional hub-only detail; close reasons are states; `resolved` rule unchanged. |
| ticket-common-format | Workflow labels | Extend | Template sets GitHub display names; used for 1:1 status matching by the tool. |
| ticket-common-format | People and modules | Extend | Aliases hold GitHub logins/Jira names; sync bot in `bots`; alias matching case rule to verify (GitHub logins are case-insensitive) (D6). |
| ticket-common-format | Closed versioned schemas | Extend | Keys admitted by declared features; foreign keys of unknown compat features (D7). |
| ticket-common-format | Schema versioning | Rewrite | Feature classes plus lazy upgrade instead of a tree-wide bump for additive changes; `@N+1` only for changes no class can describe. |
| ticket-common-format | Published schemas are frozen | Extend | Feature catalogue frozen entry by entry, hash-tested. |
| ticket-common-format | Canonical emitter | Extend | Preserves foreign keys (ticket.md, config.yaml Document API). |
| ticket-common-format | Diagnostic rule catalogue | Extend | New ids listed in D7 (exact-set catalogue, still `rules@1`). |
| ticket-common-format | Format core API | Extend | Exports `FEATURES`, `checkCompatibility`, `featureInUse`, `deriveEventId`. |
| ticket-common-format | Format helper exports | Extend | Same additions as the row above, if the helpers list is separate. |
| ticket-common-format | Validation diagnostics | Extend | Unsupported-newer-version diagnostics identify "tool outdated" as a rule (D7). |
| ticket-common-format | Guide warns about DOX | Extend | Guide also says `src`-written fields may be overwritten by the sync and that tombstones are not redaction. |
| ticket-common-format | Same-status resolution change | Extend | Hub-only for synced trees; no push (finer than GitHub's three reasons). |
| ticket-common-format | Comment tombstones | New | `uncomment` semantics: `comment-tombstoned`, no id reuse, unknown-id warning (D3). |
| ticket-common-format | Sync exemption | New | Standing `src` rules under feature `sync-exemption`; `feature-undeclared` without it (D4). |
| ticket-common-format | Feature registry and compatibility | New | `requires`/`features` validation, catalogue, class mismatch, `requires` floor, `checkCompatibility` (D7). |
| ticket-common-format | Provisional keys (variant B only) | New | Key shape, `provisional-key` warning, provisional → numeric rename (D1). |

Keep (no change): Published format package, Which tree and which base, Merge base semantics, Comparison base choice, Format core inputs, Unparseable folder input, Tree check API, Unreadable tracked files, Schema registry lookup, Schema copies, Schema copy comparison, Tickets tree layout, Required root files, Ticket folder contents, Ticket file keys, Frontmatter key types, List key types, Integer maximum, Other file keys, Index and guide keys, Unparseable event lines, Event timestamps and line ends, Duplicate event member names, Base events are immutable, Edit fields, Event versions are disjoint (see Open Question 6), Closed event branches, Event order, State is the fold of events, Optional resolution on move, Links fold as a set, Merge drivers, Comment block extent, Retired transitions, Derived files agree with their folder, Semantic agreement, Facts and Parent lines, Instant precision, Relations body grammar, Relation link targets, Relation body rows, Derived comments and attachments frontmatter, Derived attachments frontmatter, Symmetric relations, Self-relations and parent cycles, Relation targets, Untrusted URLs and paths, Change path shape, Tickets link openspec changes, Change path existence, Pull request and commit links, Flat frontmatter, YAML scalar typing, YAML 1.1 boolean words, NFC string comparison, Plain scalars resolve alike, Non-core plain scalars, kb-safe frontmatter, CRLF in frontmatter, No tabs in frontmatter, Frontmatter line shape, kb-safe scalars and items, No edge whitespace, Emitter fallback for quotes and backslashes, Relation key pattern, Double schema binding, Kind fixed by path, Tags mirror grouping keys, Relations visible to kb, Reserved relation names, Configuration changes, Config edits that history depends on, Config edits to initial state, types and priorities, Recorded renames and retirements, Rename and retirement since, Rename mapping, Rename record errors, Event names resolve, Cleanup after a retirement, Leaving a state with a retired resolution, Removed resolutions, Retired values are not folded, Safe comment themes, Comment theme matching, Theme matcher bounds, Rank, Condition evaluator, Condition grammar, Condition type checking, Search weights, Comments, Comment heading strictness, Free-form comment themes, Comment headings outside fences, Attachments in Git LFS, Attachment immutability, Unreferenced attachment files, Attachment table cells, Attachment location confined, LFS policy templates, LFS policy recommendation, Attachment pointer agreement, Attachment hash budget, Determinism, Pinned name helpers, sanitizeFileName edge cases, Conflict marker detection, Bounded untrusted input, Read adapter isolation, Generated index, Tree check performance.

Notes on Keep rows that sync still touches (no format change): *Event timestamps*/*Event order* — pulled and hub events interleave by the existing fold order; concurrent static-field edits are merge conflicts resolved by the user, with no automatic policy (`ticket-handler-cli-two-way-sync` D4); *Recorded renames…* / *Config edits that history depends on* guard the `cancelled → not-planned` migration only for trees that already hold history (judo-ng is born with the new template via `sync-github-issues`); *Comments* — pushed hub comments appear on GitHub under the bot's account (tool prefixes the author); *Attachments in Git LFS* — remote-added attachments are ingested into Gitea by the tool (S9).

## Changes to the original design.md

- **D1 (home, core API)**: core API list gains `checkCompatibility`, `FEATURES`, `featureInUse`, `deriveEventId`; `tickets/.schema/` unchanged (no new schema kinds besides `event@2`).
- **D2 (schemas)**: `config@1` gains `requires`, `features`, optional workflow keys; `event@2` introduced lazily (new op only); no `ticket@2`, no sync-state kind (S6).
- **D3 (parsing/emission)**: emitter preserves foreign keys of unknown compat features; kb-safe inline-list test checked against `[`/`]` in logins (D6 here).
- **D4 (events)**: the long "imported history is written once" paragraph is replaced by the D4 rules here (standing exemption, `allowImport` gone); "Base events are immutable", "Id collisions" gain deterministic ids; "Union invariant" gains tombstones; "Per-event transitions" and "New move starts from folded status" widen the `src` exemption.
- **D5 (derivation)**: unchanged.
- **D6 (keys and renumbering)**: renumbering stays only as a permission; under variant A it never triggers; variant B adds provisional keys and a post-push rename.
- **D7 (config)**: new template workflow/relations; `requires`/`features`; `workflow.start/ready/requires_relation`; renames/retirements mechanism unchanged.
- **D9 (attachments)**: unchanged (S9).
- **D10 (versioning)**: "migrate covers frontmatter and config" stays, but additive changes use features and lazy upgrade; comments append-only rule gets the tombstone exception.
- **Deviations list**: add 29 `src` exemption is standing, not one-off (deviation 24 reworded); 30 `requires`/`features`; 31 `uncomment` op; 32 GitHub-status template.
- **Open Questions**: no. 6 (corrections of imported history) is extended: `src` moves are exempt in all folders, not only imported ones.

## Remote losses

Hub keeps, GitHub cannot round-trip (pushed lossy or not at all):
- Hub-only states `tested`, `blocked` (if kept): pushed as Done / In progress + label (G5 fixed set).
- `resolution` finer than GitHub's close reasons; `duplicate` target only through the relation (G1/G5).
- Relations beyond parent/child and blocks/blocked-by (`relates_to`, `duplicates` unless GitHub accepts it, change/PR/commit links, `themes`); parent cycles and depth > 8 (G1, G2).
- Hub authors: agent sessions and people appear as the account of the user who ran `tix push` on GitHub, with an attribution line (G15); timeline cannot be written or backdated (G14).
- Hub `rank` (no native field; a number issue field is possible, G4) and comment time precision (hub headings are minute-precise).
- kb-safe normalisation (`"`→`'`, `\`→`/`) alters labels/aliases pulled from GitHub (labels are free-form, G17): the tool must compare normalised values or a push-back renames remote labels.
- Tombstoned comment bytes remain in git history (not redaction).
Pulled-only, Jira (frozen later): Jira statuses `To Be Revised`, `TESTED`, `Blocked` fold into GitHub states plus labels/relations; 13 link types fold into configured relations; ADF → markdown is lossy and not written back (J8); only the changelog as it stood at the last pull exists after the freeze (J2, J3).

## Risks / Trade-offs

- [`src` becomes a standing escape hatch from the workflow] → actor rule, CI check on the PR that carries a pull merge; format cannot identify the committer (Open Question 7).
- [Features raise format complexity before first release] → mechanism baked into `@1` now is cheaper than a later `config@2` (Round 5); catalogue is small (4 entries).
- [`ro` for tombstones makes old `tix` read-only on trees with deletions] → intended: the alternative is silent resurrection.
- [Variant B costs an incompat feature and a base-folder rename] → variant A avoids both but needs `tix new` online; decision open.
- [Deterministic ids are 30 bits] → per-file collisions are negligible, handled by deterministic re-salt.
- [Comment-id namespaces `c-` for Jira and GitHub] → fallback id on clash; magnitudes UNVERIFIED.
- [Transitions local-strict] → pulled moves can still skip states; hub reports show them via `src`.
- [Backfilled issue creation and placeholders (G7)] → outside the format.

## Migration Plan

1. Fold this companion into `add-ticket-common-format` **before** its first publication (0/396 tasks done): `config@1` fields, `event@2` and `rules@1` ids, feature catalogue, helpers, test-plan additions for each rule above. Nothing needs migrating.
2. `ticket-handler-cli-two-way-sync` then adds `tix feature …`, tombstone commands, key allocation (A/B), sync command; `add-ticket-handling-tool-two-way-sync` and `add-ticket-boardui-two-way-sync` use `checkCompatibility` messages; `sync-github-issues` writes `requires`, `features: {sync-exemption: ro, github-statuses: compat}` and the new template with the first import.
3. After release, an additive change ships as a new catalogue entry plus lazy upgrade, never as a tree-wide bump.

## Open Questions

1. Variant A (mint online) or B (provisional key + rename)? B adds an incompat feature and a base-folder rename exemption.
2. Transitions: local-strict plus `src` exemption (proposed) or a fully connected set?
3. Remote comment edits: ignore (hub copy frozen, divergence reported) or model them (new op, needs a feature)? 
4. Resolutions: drop from the GitHub template, or keep as hub-only detail?
5. GitHub comment ids `c-<id>` vs a distinct class (e.g. `g-<id>`, which would be a new pattern and an old-tool break); are JNG and GitHub comment id ranges disjoint?
6. `event@2` shape: new op only (proposed) or all ops; may `ro` readers skip lines whose `v` they lack?
7. Stricter check of who may write `src` without a sync key in config (e.g. only configured bot actors for `src` moves in hub-born folders)?
8. Inline-list `[`/`]` handling for logins like `x[bot]` in `authors:`; alias matching case rules in `people`.
9. Should `workflow.start/ready/requires_relation` be base `config@1` keys instead of feature `github-statuses`, given nothing is published?
