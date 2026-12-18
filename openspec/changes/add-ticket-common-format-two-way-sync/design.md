# Design — add-ticket-common-format-two-way-sync (two-way sync layer on top of `add-ticket-common-format`)

> Companion of [`add-ticket-common-format`](../add-ticket-common-format/design.md) — implemented after it is complete; adds the two-way sync layer only.

## Context

Companion with [`proposal.md`](proposal.md) and this design; no specs, no tasks yet. The base change [`add-ticket-common-format`](../add-ticket-common-format/design.md) (spec `ticket-common-format`) owns the complete local cycle: format, one-time import, `tix`, search tool, board. It is not edited and does not depend on this layer. This companion is implemented after the base is complete and shipped and adds only the **format-level** rules that a two-way sync needs. The sync tool itself is `ticket-handler-cli-two-way-sync`, the dashboard side `add-ticket-handling-tool-two-way-sync` / `add-ticket-boardui-two-way-sync`, the importer `sync-github-issues` (judo-ng).

Scenario (S1–S10): `tickets/` in git stays the system of record (S1). A sync tool connects it hub-and-spoke to GitHub Issues (push + pull) and imports Jira JNG once, frozen at the import (no Jira pull, no Jira writes, S2). Hub key `JNG-<N>` ↔ issue `#N` of a private sync repo (S3). The hub workflow carries the 7 GitHub statuses (S4). Comments can be deleted through a tombstone event (S5). No sync key in `config.yaml` (S6). Version handling: `requires` + `features` with classes compat/ro/incompat (S7; conflicts with the base's CI-pin rule, Open Question 12). No sync runner: users pull and push with `tix pull` / `tix push` with the newest pulled `src` event per field as the merge base (echoes of pushes included), conflicts are resolved by users as in a branch merge, deterministic event ids (S8). Attachments stay on Gitea (S9). A standing sync exemption takes the place of the one-off import for synced trees (S10).

Every rule below applies only when the sync layer is in use, i.e. under a declared feature (D7) or for `src` events. Trees that never sync keep the base behaviour. Where a rule differs from a base requirement, it is listed under § Base interaction points, referenced by the base requirement's title. The base has no schema versions (decided 2026-12-17, base Open Questions 8 and 9): repo-owned, gated `tickets/.schema/<kind>.json`, event lines without `v`, the event shape grows additively in a newer core, and the generated CI workflow's `tix` pin decides which tool validates a tree. How these additions reach existing trees on that base is Open Question 11; whether `requires`/`features` classes survive it is Open Question 12.

## Goals / Non-Goals

**Goals:**
- Keep the format closed and deterministic (unversioned, as the base); add only what sync cannot do without.
- No separate sync state in `tickets/`: keys derive ids (S3), settings live outside (S6), and the sync base is the pulled `src` events themselves (D5), so no new file kind, no new `ticket` key, no external-id field, no `sync` op.
- Remote-sourced events (`src`) become a standing stream, not a one-off import (S10).
- Old tools degrade by feature class instead of failing outright (S7). Pending Open Question 12: the base lets the CI pin decide and an older core rejects a new op as `event-schema`.

**Non-Goals:**
- Anything in the local cycle the base already owns (format, one-time import, `tix`, search tool, board).
- The sync algorithm, conflict policy, echo handling, rate limits, identity lookup, markdown⇄remote conversion (`ticket-handler-cli-two-way-sync`).
- Anything Jira-writing: no transition planner, no leak guard towards JNG (S2).
- Touching kb, the package layout, the kb-safe profile, derivation, attachments/LFS (base D1, D3, D5, D9; S9).
- Deciding how the layer ships (Open Question 11) and whether S7 version handling survives the base's CI-pin rule (Open Question 12).

## Decisions

### D1 — Keys: the number is an issue number by convention, not by format (S3, S6)
The format core stays prefix- and repository-agnostic. Base `Ticket keys` (`^[A-Z][A-Z0-9]*-[1-9][0-9]{0,14}$`) is used as is; "`N` = GitHub issue number of the repo bound to the prefix" is a property of the sync setup (bound outside `tickets/`, S6), not a validity rule. Consequences: no repo field in `config.yaml` (resolves round-3 SETUP row "`tix init --prefix` binds a repo"); gaps are legal (133 placeholder issues have no folder, G13); an imported `JNG-N` keeps its folder (`#N == JNG-N`).
- **Variant A (mint online)**: no format addition. GitHub numbers are unique (G13), so key collisions between branches cannot occur; the base's unmerged-ticket renumbering permission (`Folders on the base branch never move`) stays valid but is never exercised.
- **Variant B (provisional key)**, feature `provisional-keys`, class **incompat** (S7): a second key shape `^[A-Z][A-Z0-9]*-P[0-9A-HJKMNP-TV-Z]{8}$` (`P` + 8 random Crockford chars, 40 bits). Valid only as a *local* key; never an external target key; a base folder with a provisional key is a warning (`provisional-key`) until renamed. `compareKeys` orders provisional keys after all numeric keys of the same prefix, then by `compareStrings`. The sync actor may rename a base folder from provisional to numeric: only that direction, `events.jsonl` bytes identical, every `key:` frontmatter rewritten and derived files regenerated. Folders linking to it get appended `unlink` + `link` (same append-only rule as the base's renumbering, base D6). Old tools must not read such a tree: the folder name fails the key pattern, so the class is incompat.
- Rationale: A needs no format feature, so it is the cheaper default for the format; B is the only part of S3 that costs an incompat class. The choice stays open (Open Question 1).

### D2 — Workflow template for GitHub statuses (S4)
The base already ships what sync needs (free workflow, decided 2026-12-16): the GitHub-status template (`backlog` … `duplicate`, `labels` = GitHub display names, G5), required `workflow.start` / `workflow.ready`, no transition graph, `stateRank` warnings in `tix` only, `duplicates`/`is_duplicated_by`. This layer adds no format rule for it. Sync-layer use:
- The tool matches statuses 1:1 by `labels`.
- G5 auto-moves (assign → Todo, draft PR → In progress) cannot be switched off; the hub tolerates them as pulled moves. A pulled close-as-duplicate without a recoverable target validates (the missing target is a `tix` warning in the base).
- No feature `github-statuses` and no `workflow.requires_relation` (both superseded by the base's decision).
- `resolution` stays optional hub-only detail: GitHub close reasons are states (`done`/`not-planned`/`duplicate`, G5); whether the template drops resolutions that duplicate a state is Open Question 4. A same-status resolution change is hub-only in synced trees, never pushed (finer than GitHub's three reasons).

### D3 — Comment deletion by tombstone event (S5)
New event op `uncomment` with one field `comment` (a comment id), feature `comment-tombstones`, class **ro** (class pending Open Question 12): an old tool's `tix resolve` unions comment blocks by id and would resurrect the deleted comment (CONTEXT-SYNC D7), so old tools may read but not write. Per base *Event lines*, `uncomment` is an additive op of the unversioned event shape: no `v` key (a `v` is `event-schema`), shipped in a newer core and `tix` under the CI pin; an older core rejects the line as `event-schema` (it enforces op fields in code, base *Core invariants in code*). The repo's `tickets/.schema/event.json` needs an `uncomment` branch, a gated edit (Open Question 11).
Rules (under `comment-tombstones`):
- A comment whose id has an `uncomment` event is deleted: the block is removed from `comments.md`; its presence next to a tombstone is an error `comment-tombstoned`. This is what makes the union drop it: `tix resolve` unions blocks by id, then drops tombstoned ids.
- A deleted id is never reused: a comment appended with a tombstoned id is an error (`n-` ids are random, `c-` ids come from the remote, so reuse only arises by resurrection).
- With a base, a removed base comment is valid only if its id has an `uncomment` (on the base or new in the branch); a changed comment stays an error (base interaction: `Append-only comments`).
- A tombstone for an id that never appeared is a warning (`tombstone-unknown-comment`), e.g. a comment created and deleted between two pulls.
- Pulled deletions carry `src: github`; hub-originated deletions have none (the sync pushes the delete when the comment has a remote id; tool concern).
- **No redaction**: the comment bytes stay in git history. Tombstones remove a comment from the tree, not from the repository (the base Risk "No redaction" applies unchanged); the guide must not promise otherwise.
- Comment **edits** stay errors; whether remote edits are ignored or modelled is Open Question 3 (G14).
- Derived `comments.md` frontmatter shrinks with the file (`count`, `authors`, `themes`, `first`/`last`) under the base derivation rules. An attachment mentioned only by a deleted comment stays a tracked file with its row; base `Unreferenced attachment files` is untouched because rows, not comments, reference files (attachments stay permanent in LFS, S9).

### D4 — Standing sync exemption (S10, S2)
Feature `sync-exemption`, class **ro** (old validators reject such events; reading is fine; how the feature is declared and whether classes survive is Open Question 12). When the tree declares it:
- A `move` carrying `src` is valid in **any** folder (hub-born tickets too, pulled GitHub status moves), exempt from `from == folded status` (there is no transition graph) (the pull writes the folded status as `from`, the exemption only keeps union merges harmless).
- Events carrying `src` may be appended to folders already on the base.
- A `src` event whose value equals the folded value is a valid no-op for every op (`move`, `assign`, `edit`, `link`/`unlink`): the echo of a hub change pushed to GitHub and pulled back. It changes no state and is the sync base for its field (`ticket-handler-cli-two-way-sync` D4, D5).
- New folders may be created by `src` events (`create` with `src`, or create-less with `imported_from`) with no flag and in PRs that also touch existing folders. A `src` `create` in a newly synced folder may carry any non-`done` state; a hub `create` stays at `workflow.initial` = `backlog`.
- The one-time Jira import is the first producer of this stream (JNG is frozen at it), GitHub pulls the standing one (S2). Under the feature the base's one-off import mechanics (`allowImport`, `Import runs alone`) are not needed; whether they stay for non-synced trees or are retired is part of Open Question 11.
- Still errors: a new `create` in a base folder (two-creates hole), a `create` with `src` carrying a `done`-category status (a `done` state comes from a `move`), a moved/deleted base folder (except D1-B).
When the feature is **not** declared, any `src` event outside the base's import rules is an error `feature-undeclared`; trees that never sync keep the base's strict behaviour without a flag. Writers add the feature in the same commit as the first `src` event (D7).
Guard: the exemption makes `src` a workflow escape hatch, and the format cannot see who committed. Mitigations: actor validity (D6) forbids session ids on `src` events; pulled changes reach the default branch only through `tix pull` merges in ordinary PRs, and CI runs the tree check on every PR, so a hand-written `src` move is reviewable there. Open Question 7 covers a stricter, config-free check.

### D5 — Remote ids stay out of the format; ids are derived (S3, S6, S8)
- No external-id key in the `ticket` schema (core keys fixed by base *Core invariants in code*), no `imported_from` second remote, no sync-state file: the issue id is the key number; comments map by id (below).
- Deterministic event ids: the core exports a pure helper `deriveEventId(source, remoteRef, salt?)` → 6 Crockford chars from a pinned hash (pinned algorithm and test vectors, like `compareKeys`). Two clones pulling the same remote change write byte-identical lines, so base `Event id collisions` ("identical duplicate = one event") dedupes them. A collision with different content in the same file re-derives with `salt` 1, 2, … deterministically. The tool, not the core, decides which remote refs exist.
- Comment ids from GitHub: `c-<GitHub comment id>` (digits ≤ 15, fits base `Comment and attachment ids`). Jira comment ids (imported once) are also `c-<digits>`; GitHub ids are currently far larger than JNG's, but the namespaces are not guaranteed disjoint (UNVERIFIED, Open Question 5): on a clash with a different comment the pull falls back to `n-` + `deriveEventId`-style hash. Hub-written comments keep random `n-` ids; the sync records the GitHub comment id of a pushed hub comment outside the format (comment-body marker, `ticket-handler-cli-two-way-sync`).
- `src` values stay `jira | github`. Pushed hub events carry no `src`. Their echoes come back as no-op `src: github` events (D4) that record the agreed value; the newest one per field, by remote `ts`, is the sync base. No other sync state exists in the tree (no `sync` op, no sync file). Each `src` event therefore carries the field's new value (`move.to`, `assign.assignee`, `link` target; body as a hash on `src` `edit` events; Open Question 10).

### D6 — Actor validity for the sync identity and remote authors (S8)
Base `Event actor validity` keeps its three shapes; the sync layer adds:
- The sync identity is a **configured bot** (entry in `bots`; the name is a sync setting kept outside `tickets/`, S6). Its events validate as an ordinary bot actor.
- A pulled event's actor is the remote author mapped through `people` aliases (GitHub login / Jira display name → display name). An unmapped author is written as the remote login or display name verbatim (normalised per the kb-safe profile) with a warning from the tool; email-like values stay errors, so Jira email-based names are replaced by the display name. Alias matching case rule to verify (GitHub logins are case-insensitive, Open Question 8).
- New rule: an event carrying `src` SHALL NOT have a session-id actor (error `src-actor-session`), because agent sessions never speak for a remote.
- Logins such as `dependabot[bot]` contain `[`/`]`; in a `comments.md` derived `authors: [a, b]` inline list the profile's comma/`#`/quote test does not mention brackets. The format core must either extend the inline-list test to `[` `]` (block list instead) or require such actors to be aliased; checked at implementation (Open Question 8).
- Pushed writes are made by the account of the user running `tix push` (G15); a hub author other than that user survives only as an attribution line (Remote losses).

### D7 — Version handling: feature registry (S7) — pending Open Question 12
As designed in CONTEXT-SYNC Round 5; the format-level parts, kept on record. The base since decided (2026-12-17, base Open Questions 8 and 9) that there are no schema versions and no in-tree minimum version marker: the CI `tix` pin decides, an older core meets a new op or field as `event-schema`. `requires` below conflicts with that; the points marked *gap* have no anchor in the base. Whether and in which form D7 survives is Open Question 12; how it reaches existing trees is Open Question 11.
- **Config keys**: required `requires: {ticket-cycle: ">=X.Y.Z"}` (only the `>=` form of a plain semver; one tool number, since `tix`, sync, `ticket_search` and the board bundle the same core) and `features: {<name>: compat | ro | incompat}` (map, may be empty). The class written in the tree is authoritative for tools that do not know the feature.
- **Feature catalogue**: `FEATURES` constant in the core: `{name, class, since, keys}`. *Gap:* the base dropped frozen files and hash tests, so how entries stay stable is open (Open Question 12). Initial entries: `comment-tombstones` (ro), `sync-exemption` (ro), `provisional-keys` (incompat, variant B only). A known feature with a different class than the tree states is an error `feature-class-mismatch`; a file using a feature's key or op while the feature is not declared is `feature-undeclared`; `requires` below the highest `since` among declared features is `feature-requires-low`.
- **Closed schemas stay closed**: a key is valid if a known feature declares it. Keys from an *unknown* `compat` feature are foreign: preserved, not errors; the tool reports "typo check skipped: tools outdated"; CI (pinned) still catches typos. *Gap:* the base validates every file against the closed repo schema `tickets/.schema/<kind>.json` (base *Closed schemas*, *Repo schemas*, *Bundled meta-schema*), so a feature key is valid only once the repo schema lists it; foreign keys vs closed repo schemas is open (Open Question 12).
- **Lazy upgrade**: writers write a feature's keys or ops only where content needs them. The writer that creates the first use also adds the feature and raises `requires` in the same commit (`tix feature enable`, CLI companion). Removing the last use does not remove the feature; the core exports `featureInUse(tree, name)` for `tix feature disable`. *Gap:* the base has no versions to upgrade between and applies every schema or config change by rewriting all affected files in the same change, no lazy normalisation (base *Schema changes are applied, not migrated*); open (Open Question 12).
- **Foreign-key preservation**: the canonical emitter writes known keys in schema order, then foreign keys of an unknown `compat` feature in original order and bytes; regeneration never touches them; they are excluded from kb-safety checks the tool cannot evaluate. *Gap:* depends on foreign keys surviving the closed repo schema (above). `config.yaml` is edited through the `yaml` Document API, not re-serialised from a model, so foreign config keys and their order survive `tix config …`.
- **Diagnostics** (new ids): `tool-outdated` (notice when tool < `requires`, all unknown features compat), `feature-unknown-ro` (readers: banner; writers refused), `feature-unknown-incompat` (the Round-4 error, "tools outdated, tickets cannot be shown correctly; update to ≥ X"), `feature-class-mismatch`, `feature-undeclared`, `feature-requires-low`; with D1–D6: `provisional-key`, `comment-tombstoned`, `tombstone-unknown-comment`, `src-actor-session`, `feature-undeclared` for `src`. A file using an unknown feature is left out and the rest shown. All messages name the version from `requires`. Per base *Diagnostic rule catalogue*, `RULES` / `schemas/rules.json` are unversioned and hold exactly the catalogue ids, so the new ids ship in a newer package (CI pin); which ids remain depends on Open Question 12.
- **Core API** (`FEATURES`, `checkCompatibility`, `featureInUse` pending Open Question 12): export `FEATURES`, `checkCompatibility(config, toolVersion)` → `{mode: 'ok' | 'compat' | 'ro' | 'incompat', required, unknown[]}`, `deriveEventId`, `featureInUse`. Readers and writers decide behaviour from `mode` (matrix D4 of Round 5); the CLI/board companions own the messages' UI.
- Sync-pinned tool: the connector never pushes a value it cannot fully interpret (`ro`/`incompat` unknown → push refused for affected tickets); schema names and feature names never reach GitHub because the sync compares mapped field values (S8).

## Sync-layer requirements

Added to spec `ticket-common-format` on top of the completed base; each applies only when sync is in use.

| Requirement | Applies when | Content |
|---|---|---|
| Sync exemption | `sync-exemption` declared | Standing `src` rules (D4); `feature-undeclared` without it. |
| Comment tombstones | `comment-tombstones` declared | `uncomment` op (additive, no `v`); `comment-tombstoned`, no id reuse, `tombstone-unknown-comment`, union drops tombstoned ids (D3). |
| Feature registry and compatibility | any feature declared / `requires` present | `requires`/`features` validation, catalogue, class mismatch, `requires` floor, foreign keys, lazy upgrade, `checkCompatibility` (D7). Pending Open Question 12. |
| Derived event ids | `src` events written by the sync | `deriveEventId` pinned hash + vectors; deterministic re-salt on collision (D5). |
| Remote comment ids | pulled comments | `c-<GitHub comment id>`; clash fallback to derived `n-` id (D5). |
| `src` event values | `src` events | Each carries the field's new value; body hash on `src` `edit` (D5, Open Question 10). |
| Sync actors | `src` events | No session-id actor (`src-actor-session`); sync identity = configured bot; remote-author fallback (D6). |
| Sync diagnostics | sync layer in use | New ids listed in D7, added to the unversioned `rules.json`; feature ids pending Open Question 12. |
| Sync core exports | always (exported) | `deriveEventId`; `FEATURES`, `checkCompatibility`, `featureInUse` pending Open Question 12. |
| Sync guide text | guide | `src`-written fields may be overwritten by the sync; tombstones are not redaction. |
| Provisional keys (variant B only) | `provisional-keys` declared | Key shape, `compareKeys` order, `provisional-key` warning, provisional → numeric rename (D1). |

## Base interaction points

Base requirements (titles as in the base spec) that this layer builds on or, when sync is in use, overrides. None is edited; the status feeds Open Question 11 (**additive** = a base-only tool keeps working on a synced tree for that point; **breaking** = a base-only tool rejects or misreads it).

| Base requirement | Sync-layer rule | Status |
|---|---|---|
| Import runs alone | Under `sync-exemption`, mixed PRs (new `src` folders + base-folder `src` events) are the normal sync PR (D4). | breaking (base validator rejects the PR) |
| Tree check options | Under `sync-exemption`, new `src` folders need no `allowImport` (D4). | breaking |
| Imported folders | Under `sync-exemption`, `src` moves valid in any folder, not only imported ones (D4). | breaking |
| Imports against a base | Under `sync-exemption`, new `src` folders need no flag; new `create` in a base folder stays an error (D4). | breaking |
| Folders on the base branch never move | Under `sync-exemption`, `src` events may be appended to base folders; no-rename/no-delete kept; variant B adds the provisional → numeric rename by the sync actor (D1, D4). | breaking (B: incompat) |
| Per-event workflow moves / Move starts from the folded status | `src` moves exempt from `from == folded status` in every folder; no-op `src` events valid for every op (D4). | breaking |
| Create event | `src` create in a newly synced folder may carry any non-`done` state (D4). | breaking |
| Append-only comments | Under `comment-tombstones`, a removal is valid only with an `uncomment` tombstone; edits stay errors (D3). | breaking (class ro: old writer resurrects) |
| Union of valid branches | Union drops tombstoned comment ids; `uncomment` lines union like any event (D3). | breaking (class ro) |
| Event lines / Event op fields / Core invariants in code | `uncomment` is a new op of the unversioned event shape (no `v`), enforced in a newer core; the repo `event.json` needs its branch; `src` set unchanged (`jira \| github`); `src` `edit` events carry values (D3, D5). | breaking (older core: `event-schema`; CI pin governs) |
| Event actor validity | Adds `src-actor-session`; sync bot; remote-author fallback (D6). | additive (stricter only for `src` events) |
| Event id collisions | Builds on "identical duplicate = one event" for derived ids (D5). | additive |
| Comment and attachment ids | GitHub `c-<id>` within the base pattern; clash fallback (D5). | additive |
| Ticket keys / Pinned comparison helpers / Merges not covered | Variant A: none. Variant B: provisional key shape and order; random provisional keys collision-free (D1). | A: additive; B: breaking (incompat) |
| Configuration file / Closed schemas / Repo schemas / Bundled meta-schema | `requires`, `features`; keys admitted by declared features; foreign keys of unknown compat features (D7, pending Open Question 12). Each needs the repo's closed `config.json` (gated edit) to admit it. | breaking (older core or unedited repo schema rejects the keys) |
| Schema changes are applied, not migrated | Lazy upgrade (D7) vs. the base's "rewrite every affected file in the same change". | open (Open Question 12) |
| Canonical emitter | Preserves foreign keys (ticket.md, `config.yaml` Document API) (D7). | open (foreign keys vs closed repo schemas, Open Question 12) |
| Diagnostic rule catalogue / Validation diagnostics | New ids (D7); "tool outdated" as a rule. The unversioned exact-set `rules.json` grows in a newer package. | additive under the CI pin; feature ids open (Open Question 12) |
| Format core API / Format helper exports | New exports (D7). | additive |
| People and modules | Aliases hold GitHub logins / Jira names; sync bot in `bots` (D6). | additive |
| Guide warns about DOX | Guide also states the sync text (see table above). | additive |

Base requirements used unchanged that sync still touches: *Event timestamps and line ends*/*Event order* — pulled and hub events interleave by the existing fold order, while the sync base per field is chosen by remote `ts` (D5); concurrent static-field edits are merge conflicts resolved by the user, with no automatic policy (`ticket-handler-cli-two-way-sync` D4); *Former names* / *Retirement flag* / *Config edits that history depends on* need no status rename: the template already ships GitHub statuses and judo-ng is born with it via `sync-github-issues`; *Initial state*, *Workflow labels*, *Resolution and resolved*, *Same-status resolution change* — used as in D2; *Comments* — pushed hub comments appear on GitHub under the bot's account (tool prefixes the author); *Attachments in Git LFS* — remote-added attachments are ingested into Gitea by the tool (S9).

## Remote losses

Hub keeps, GitHub cannot round-trip (pushed lossy or not at all):
- `blocked` exists only as relation/label (G2, G5); no hub-only states remain.
- `resolution` finer than GitHub's close reasons; `duplicate` target only through the relation (G1/G5).
- Relations beyond parent/child and blocks/blocked-by (`relates_to`, `duplicates` unless GitHub accepts it, change/PR/commit links, `themes`); parent cycles and depth > 8 (G1, G2).
- Hub authors: agent sessions and people appear as the account of the user who ran `tix push` on GitHub, with an attribution line (G15); timeline cannot be written or backdated (G14).
- Hub `rank` (no native field; a number issue field is possible, G4) and comment time precision (hub headings are minute-precise).
- kb-safe normalisation (`"`→`'`, `\`→`/`) alters labels/aliases pulled from GitHub (labels are free-form, G17): the tool must compare normalised values or a push-back renames remote labels.
- Tombstoned comment bytes remain in git history (not redaction).
Imported once, Jira (frozen at the import): Jira statuses `To Be Revised`, `TESTED`, `Blocked` fold into GitHub states plus labels/relations; 13 link types fold into configured relations; ADF → markdown is lossy and not written back (J8); only the changelog as it stood at the import exists (J2, J3).

## Risks / Trade-offs

- [`src` becomes a standing escape hatch from the workflow] → actor rule, CI check on the PR that carries a pull merge; format cannot identify the committer (Open Question 7).
- [The layer arrives after the base is published] → several base interaction points are breaking for tools pinned below the sync version; feature classes would limit the damage only once tools know them, and the base has no class mechanism (Open Question 12). Rollout and breakage: Open Question 11.
- [Features raise format complexity] → catalogue is small (3 entries, 2 without variant B).
- [`ro` for tombstones makes old `tix` read-only on trees with deletions] → intended: the alternative is silent resurrection.
- [Variant B costs an incompat feature and a base-folder rename] → variant A avoids both but needs `tix new` online; decision open.
- [Deterministic ids are 30 bits] → per-file collisions are negligible, handled by deterministic re-salt.
- [Comment-id namespaces `c-` for Jira and GitHub] → fallback id on clash; magnitudes UNVERIFIED.
- [Free workflow] → pulled moves can skip states; hub reports show them via `src`.
- [Backfilled issue creation and placeholders (G7)] → outside the format.

## Migration Plan

1. `add-ticket-common-format` is completed and shipped as is (local cycle).
2. This layer lands on top in a newer package version: the `uncomment` op, new diagnostic ids in `rules.json`, helpers, test-plan additions for each rule above; feature catalogue and config keys per Open Question 12. Updating existing repos' gated `tickets/.schema/` and adopting the layer in existing base trees: Open Question 11.
3. `ticket-handler-cli-two-way-sync` then adds `tix feature …`, tombstone commands, key allocation (A/B), `tix pull` / `tix push`; `add-ticket-handling-tool-two-way-sync` and `add-ticket-boardui-two-way-sync` use `checkCompatibility` messages; `sync-github-issues` writes `requires`, `features: {sync-exemption: ro}` (per Open Question 12) and the template with the first import.
4. Afterwards, an additive change ships in a newer package version under the CI pin (base); whether it also takes a catalogue entry plus lazy upgrade is Open Question 12.

## Open Questions

1. Variant A (mint online) or B (provisional key + rename)? B adds an incompat feature (class per Open Question 12) and a base-folder rename exemption.
2. ~~Transitions: local-strict or fully connected?~~ **Decided:** free workflow, no transition graph (`add-ticket-common-format`, 2026-12-16).
3. Remote comment edits: ignore (hub copy frozen, divergence reported) or model them (new op, needs a feature)?
4. Resolutions: drop from the GitHub template, or keep as hub-only detail?
5. GitHub comment ids `c-<id>` vs a distinct class (e.g. `g-<id>`, which would be a new pattern and an old-tool break); are JNG and GitHub comment id ranges disjoint?
6. ~~`event@2` shape: new op only (proposed) or all ops; may `ro` readers skip lines whose `v` they lack?~~ **Decided by the base:** no event versions; a line with `v` is `event-schema`, the event shape grows additively (base *Event lines*, 2026-12-17). Whether readers may skip lines with an unknown op is part of Open Question 12.
7. Stricter check of who may write `src` without a sync key in config (e.g. only configured bot actors for `src` moves in hub-born folders)?
8. Inline-list `[`/`]` handling for logins like `x[bot]` in `authors:`; alias matching case rules in `people`.
9. ~~`workflow.start/ready/requires_relation` as base keys or feature `github-statuses`?~~ **Decided:** `start`/`ready` are required base `config@1` keys in the base change; `requires_relation` and `github-statuses` dropped.
10. Pulled-event sync base (`ticket-handler-cli-two-way-sync` D4): do `assign`, `edit` and `link` events already carry the new value, and should `src` `edit` events carry a body hash instead of body text?
11. How does the layer reach trees on the unversioned base? The base has no schema versions and no migrations: a new op, key or diagnostic id ships in a newer core and `tix` (CI pin), each repo owns gated `tickets/.schema/<kind>.json` (`CODEOWNERS` + Code Owner review), and schema changes are applied by rewriting every affected file (`tix validate --fix`). Sub-questions: (a) who adds the `uncomment` branch and the sync keys to an existing repo's `event.json` / `config.json` (`tix init` templates cover only new repos); (b) which base interaction points marked breaking above are acceptable for tools pinned below the sync version; (c) whether `allowImport` / `Import runs alone` stay for non-synced trees; (d) how an existing base tree adopts the layer (if a rewrite is needed at all). Undecided.
12. Version handling vs the base's CI pin. The base decided (Open Questions 8, 9a, 2026-12-17) no in-tree minimum version marker: the CI `tix` pin decides and an older core meets a new op or field as `event-schema`. S7/D7 adds `requires` and `features` with compat/ro/incompat classes. Keep S7 for synced trees (overriding the base there), keep only `features` as opt-in switches, or drop both (sync rules keyed on `src` / `uncomment` presence)? Gaps that follow: how `FEATURES` stays stable without frozen files or hash tests; lazy upgrade vs. base *Schema changes are applied, not migrated* (no lazy normalisation); foreign keys of unknown `compat` features vs. closed repo schemas and the meta-schema; `feature-undeclared` without a `features` key; the classes of `sync-exemption`, `comment-tombstones`, `provisional-keys`; `checkCompatibility` modes for `ticket_search` and the board. Undecided.
