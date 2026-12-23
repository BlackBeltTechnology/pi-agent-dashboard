# Design — add-ticket-common-format-two-way-sync (two-way sync layer on top of `add-ticket-common-format`)

> Companion of [`add-ticket-common-format`](../archive/2026-12-22-add-ticket-common-format/design.md) — implemented after it is complete; adds the two-way sync layer only.

## Context

Companion with [`proposal.md`](proposal.md) and this design; no specs, no tasks yet. The base change [`add-ticket-common-format`](../archive/2026-12-22-add-ticket-common-format/design.md) (spec `ticket-common-format`) owns the complete local cycle: format, one-time import, `tix`, search tool, board. It is not edited and does not depend on this layer. This companion is implemented after the base is complete and shipped and adds only the **format-level** rules that a two-way sync needs. The sync operations are `add-ticket-api-two-way-sync`, their commands `ticket-handler-cli-two-way-sync`, the dashboard side `add-ticket-handling-tool-two-way-sync` / `add-ticket-boardui-two-way-sync`, the importer `sync-github-issues` (judo-ng).

Scenario (S1–S10): `tickets/` in git stays the system of record (S1). A sync tool connects it hub-and-spoke to GitHub Issues (push + pull) and imports Jira JNG once, frozen at the import (no Jira pull, no Jira writes, S2). Hub key `JNG-<N>` ↔ issue `#N` of a private sync repo (S3). The hub workflow carries the 7 GitHub statuses (S4). Comments can be deleted through a tombstone event (S5). No sync key in `config.yaml` (S6). S7 (version handling with `requires` + `features`) is dropped (2026-12-23, D7): the tree carries no version, as in the base. No sync runner: users pull and push with `tix pull` / `tix push` with the newest pulled `src` event per field as the merge base (echoes of pushes included), conflicts are resolved by users as in a branch merge, deterministic event ids (S8). Attachments stay on Gitea (S9). A standing sync exemption lets pulled `src: github` events in without the one-off import rules (S10).

Every rule below applies to the events it names: the exemption and the no-op rule to `src: github`, the tombstone rules to `uncomment`. No `config.yaml` key switches them on, so a tree without such events keeps the base behaviour. Where a rule differs from a base requirement, it is listed under § Base interaction points, referenced by the base requirement's title. The base has no schema versions (base Open Question 9), no gating (base Open Question 18) and no version marker in the tree (base Open Question 21): repo-owned `tickets/.schema/<kind>.json` changed by an ordinary commit, event lines without `v`, an event shape that grows additively in a newer core, and a `tix` version chosen through npm. This layer follows it (D7).

## Goals / Non-Goals

**Goals:**
- Keep the format closed and deterministic (unversioned, as the base); add only what sync cannot do without.
- No separate sync state in `tickets/`: keys derive ids (S3), settings live outside (S6), and the sync base is the pulled `src` events themselves (D5), so no new file kind, no new `ticket` key, no external-id field, no `sync` op.
- Remote-sourced events (`src`) become a standing stream, not a one-off import (S10).
- No version handling of its own: the base's rules for a newer core and an older tool apply unchanged (D7).

**Non-Goals:**
- Anything in the local cycle the base already owns (format, one-time import, `tix`, search tool, board).
- The sync algorithm, conflict policy, echo handling, rate limits, identity lookup, markdown⇄remote conversion (`add-ticket-api-two-way-sync`).
- Anything Jira-writing: no transition planner, no leak guard towards JNG (S2).
- Touching kb, the package layout, the kb-safe profile, derivation, attachments/LFS (base D1, D3, D5, D9; S9).
- Any version marker, feature switch or compatibility mode in the tree (D7).

## Decisions

### D1 — Keys: the number is an issue number by convention, not by format (S3, S6)
The format core stays prefix- and repository-agnostic. Base `Ticket keys` (`^[A-Z][A-Z0-9]*-[1-9][0-9]{0,14}$`) is used as is; "`N` = GitHub issue number of the repo bound to the prefix" is a property of the sync setup (bound outside `tickets/`, S6), not a validity rule. Consequences: no repo field in `config.yaml` (resolves round-3 SETUP row "`tix init --prefix` binds a repo"); gaps are legal (133 placeholder issues have no folder, G13); an imported `JNG-N` keeps its folder (`#N == JNG-N`).
- **Key minting: online only** (decided: variant A only; see `add-ticket-api-two-way-sync` D9): `tix new` creates the GitHub issue first and takes its number as the key; offline `tix new` fails with `remote-unavailable`. No format addition. GitHub numbers are unique (G13), so key collisions between branches cannot occur; the base's unmerged-ticket renumbering permission (`Folders on the base branch never move`) stays valid but is never exercised.

### D2 — Workflow template for GitHub statuses (S4)
The base already ships what sync needs (free workflow, decided 2026-12-16): the GitHub-status template (`backlog` … `duplicate`, `labels` = GitHub display names, G5), required `workflow.start` / `workflow.ready`, no transition graph, `stateRank` warnings in `tix` only, `duplicates`/`is_duplicated_by`. This layer adds no format rule for it. Sync-layer use:
- The tool matches statuses 1:1 by `labels`.
- G5 auto-moves (assign → Todo, draft PR → In progress) cannot be switched off; the hub tolerates them as pulled moves. A pulled close-as-duplicate without a recoverable target validates (the missing target is a `tix` warning in the base).
- No feature `github-statuses` and no `workflow.requires_relation` (both superseded by the base's decision).
- `resolution` stays optional hub-only detail: GitHub close reasons are states (`done`/`not-planned`/`duplicate`, G5) and `resolution` is never sent to GitHub. The template keeps its `resolutions` (decided 2026-12-23, user). A same-status resolution change is hub-only in synced trees, never pushed (finer than GitHub's three reasons).

### D3 — Comment deletion by tombstone event (S5)
New event op `uncomment` with one field `comment` (a comment id). Per base *Event lines*, `uncomment` is an additive op of the unversioned event shape: no `v` key (a `v` is `event-schema`), shipped in a newer core and `tix` (version chosen through npm); an older core reports the repo's `event.json` as `meta-schema` and the line as `event-schema` (it enforces ops in code, base *Core invariants in code*). The repo's `tickets/.schema/event.json` gets its `uncomment` branch in the commit that moves the repo to the newer `tix`. An older `tix resolve` refuses the unknown op, so it does not bring a deleted comment back; see Risks.
Rules:
- A comment whose id has an `uncomment` event is deleted: the block is removed from `comments.md`; its presence next to a tombstone is an error `comment-tombstoned`. This is what makes the union drop it: `tix resolve` unions blocks by id, then drops tombstoned ids.
- A deleted id is never reused: a comment appended with a tombstoned id is an error (`n-` ids are random, `c-` ids come from the remote, so reuse only arises by resurrection).
- With a base, a removed base comment is valid only if its id has an `uncomment` (on the base or new in the branch); a changed comment stays an error (base interaction: `Append-only comments`).
- A tombstone for an id that never appeared is a warning (`tombstone-unknown-comment`), e.g. a comment created and deleted between two pulls.
- Pulled deletions carry `src: github`; hub-originated deletions have none (the sync pushes the delete when the comment has a remote id; tool concern).
- **No redaction**: the comment bytes stay in git history. Tombstones remove a comment from the tree, not from the repository (the base Risk "No redaction" applies unchanged); the guide must not promise otherwise.
- Comment **edits** in place stay errors. A comment edited on GitHub is **appended as a new comment** and the earlier one stays unchanged (decided 2026-12-23, user; G14). No new op, no exception to *Append-only comments*:
  - The new version is an ordinary block: id `n-` + a `deriveEventId`-style hash of the GitHub comment id and its edit time, heading time = the edit time, author = the comment's author. Two clones that pull the same edit write the same block, so the union keeps one.
  - Its body starts with the fixed line `Edited version of <id> (GitHub):`, where `<id>` is the first version's id in the hub. This is a convention for `tix pull` / `tix push` and readers, not a validity rule.
  - `count` and the other derived keys count each version as a comment.
- Derived `comments.md` frontmatter shrinks with the file (`count`, `authors`, `themes`, `first`/`last`) under the base derivation rules. An attachment mentioned only by a deleted comment stays a tracked file with its row; base `Unreferenced attachment files` is untouched because rows, not comments, reference files (attachments stay permanent in LFS, S9).

### D4 — Standing sync exemption (S10, S2)
The exemption is a property of the event: it holds for every event with `src: github`, with no declaration in `config.yaml`. `src: jira` is not exempt. Rules:
- A `src: github` `move` is valid in **any** folder (hub-born tickets too, pulled GitHub status moves), exempt from `from == folded status` (there is no transition graph) (the pull writes the folded status as `from`, the exemption only keeps union merges harmless).
- `src: github` events may be appended to folders already on the base.
- A `src: github` event whose value equals the folded value is a valid no-op for every op (`move`, `assign`, `edit`, `link`/`unlink`): the echo of a hub change pushed to GitHub and pulled back. It changes no state and is the sync base for its field (`add-ticket-api-two-way-sync` D4, D5).
- New folders may be created by a `create` with `src: github`, with no flag and in PRs that also touch existing folders. It may carry any configured state, `done`-category included, as the base allows (base *Create event*); a hub `create` stays at `workflow.initial` = `backlog`.
- The one-time Jira import (`src: jira`, or create-less folders with `imported_from`) runs before the sync and keeps the base's import rules: `allowImport`, *Import runs alone*, *Imported folders* (S2). They stay for every tree.
- Still errors: a new `create` in a base folder (two-creates hole), a moved/deleted base folder.
A tree that never syncs has no `src: github` events, so nothing changes for it. The cost of having no switch: no tree can forbid `src: github` events, so `validate` accepts one written by hand anywhere; `tix pull` finds it (below).
Guard: the exemption makes `src` a workflow escape hatch, and the format cannot see who committed. Mitigations: actor validity (D6) forbids session ids on `src` events; pulled changes reach the default branch only through `tix pull` merges in ordinary PRs, so a hand-written `src` move is visible in the PR diff. The tree check runs by hand before a PR (`ticket-handler-cli` D13); no automated gate exists.
**No writer check in `validate`** (decided 2026-12-23, user): there is no sync bot and no field naming one, since anyone can type or copy a name. The id is the evidence: an event made by `tix` has a random id, a pulled one an id derived from the remote id (D5). `tix pull` derives the ids again from GitHub's history and does not use a `src: github` event without a match as a sync base (`add-ticket-api-two-way-sync` D6). The `src` mark stays, because the exemption and "last synced" must work offline.

### D5 — Remote ids stay out of the format; ids are derived (S3, S6, S8)
- No external-id key in the `ticket` schema (core keys fixed by base *Core invariants in code*), no `imported_from` second remote, no sync-state file: the issue id is the key number; comments map by id (below).
- Deterministic event ids: the core exports a pure helper `deriveEventId(source, remoteRef, salt?)` → 6 Crockford chars from a pinned hash (pinned algorithm and test vectors, like `compareKeys`). Two clones pulling the same remote change write byte-identical lines, so base `Event id collisions` ("identical duplicate = one event") dedupes them. A collision with different content in the same file re-derives with `salt` 1, 2, … deterministically. The tool, not the core, decides which remote refs exist.
- Comment ids from GitHub: `c-<GitHub comment id>` (digits ≤ 15, fits base `Comment and attachment ids`). Jira comment ids (imported once) are also `c-<digits>` and cannot meet them: the 1,540 JNG comments of the import spike have ids 49,132 to 120,968 and Jira is frozen at the import, while GitHub ids are in the billions (measured 2026-12-23). No fallback id is needed; a duplicate id would be the base's ordinary error (*Comments*). Hub-written comments keep random `n-` ids; the sync records the GitHub comment id of a pushed hub comment outside the format (comment-body marker, `add-ticket-api-two-way-sync`).
- **Same remote change, two author names** (decided 2026-12-23, user): the actor comes from `people`, so two branches with different `people` maps can write one derived id with two actors. When two `src: github` lines with one id differ only in `actor`, `tix resolve` keeps the default side's line and reports no `event-id-collision`. The same holds for a pulled comment block that differs only in its author. Any other difference stays a collision.
- `src` values stay `jira | github`. Pushed hub events carry no `src`. Their echoes come back as no-op `src: github` events (D4) that record the agreed value; the newest one per field, by remote `ts`, is the sync base. No other sync state exists in the tree (no `sync` op, no sync file). Each `src` event therefore carries the field's new value (`move.to`, `assign.assignee`, `link` target; field values on `src` `edit` events, below).
- **Values on pulled edits** (decided 2026-12-23, user): the base's `edit` event only names the changed `fields`; `move`, `assign` and `link` already hold their value. A `src: github` `edit` therefore also carries `values`: one entry per item of `fields` with the field's new value, and for `description` a pinned hash of the normalised text instead of the text. The hash shows that the description changed since the base, not what it said. `values` is an additive optional field, an error on an `edit` without `src: github`; the fold ignores it.

### D6 — Actor validity for remote authors (S8)
Base `Event actor validity` keeps its three shapes; the sync layer adds:
- There is no sync identity (decided 2026-12-23, user): the actor of a pulled event is the remote author, as the Jira import writes the changelog author.
- A pulled event's actor is the remote author mapped through `people` aliases (GitHub login / Jira display name → display name). An unmapped author is written as the remote login or display name verbatim (normalised per the kb-safe profile) with a warning from the tool; email-like values stay errors, so Jira email-based names are replaced by the display name. Name matching and the `person-unknown` warning stay as in the base (decided 2026-12-23, user): exact, so an alias must be spelled as GitHub shows the login, and an unlisted GitHub user gives the warning.
- New rule: an event carrying `src` SHALL NOT have a session-id actor (error `src-actor-session`), because agent sessions never speak for a remote.
- Logins such as `dependabot[bot]` need no rule: the base writes a list with a value containing `[` or `]` as a block list (base *kb-safe frontmatter*).
- Pushed writes are made by the account of the user running `tix push` (G15); a hub author other than that user survives only as an attribution line (Remote losses).

### D7 — No version handling, as in the base (decided 2026-12-23, drops S7)
The base removed schema versions and every version marker from the tree (base Open Questions 9 and 21). The sync layer adds none back:
- **No `config.yaml` key:** no `requires`, no `features`, no feature classes. The rules follow from the events themselves (D3, D4).
- **Which `tix` runs** is chosen by the consuming repo through npm. The base's npm check ("Outdated tix warning") is the only hint that a newer version exists.
- **Moving a tree to this layer** is the base's ordinary step: one commit moves the repo to the newer `tix` and adds the `uncomment` branch and the `values` field of `edit` to `tickets/.schema/event.json` (base Risk "An older tool meets a newer tree"). No existing ticket file changes. New repos get the branch from the `tix init` templates.
- **A tool older than this layer** fails loudly: validation reports `meta-schema` for the repo's `event.json` and `event-schema` for an `uncomment` line, and rejects `src: github` moves and folders by its import rules. There is no degraded or read-only mode.
- **Renames and retirements** use the base's `formerly` and `retired: true`.
- **Dropped with S7:** the `FEATURES` catalogue, `checkCompatibility`, `featureInUse`, `tix feature`, foreign-key preservation, lazy upgrade, the `config.yaml` Document API edits, and the ids `tool-outdated`, `feature-unknown-ro`, `feature-unknown-incompat`, `feature-class-mismatch`, `feature-undeclared`, `feature-requires-low`.
- **New diagnostic ids:** `comment-tombstoned`, `tombstone-unknown-comment` (D3), `src-actor-session` (D6). They ship in a newer package, since `RULES` / `schemas/rules.json` hold exactly the catalogue ids (base *Diagnostic rule catalogue*).
- **New core export:** `deriveEventId` (D5).

## Sync-layer requirements

Added to spec `ticket-common-format` on top of the completed base; each applies to the events it names.

| Requirement | Applies when | Content |
|---|---|---|
| Sync exemption | `src: github` events | Standing rules for pulled events (D4); `src: jira` keeps the base's import rules. |
| Comment tombstones | `uncomment` events | `uncomment` op (additive, no `v`); `comment-tombstoned`, no id reuse, `tombstone-unknown-comment`, union drops tombstoned ids (D3). |
| Derived event ids | `src` events written by the sync | `deriveEventId` pinned hash + vectors; deterministic re-salt on collision (D5). |
| Remote comment ids | pulled comments | `c-<GitHub comment id>` (D5). |
| `src` event values | `src` events | Each carries the field's new value; `src` `edit` gets `values`, with a hash for `description` (D5). |
| Sync actors | `src` events | No session-id actor (`src-actor-session`); actor = remote author, with fallback; no sync bot (D6). |
| Sync diagnostics | the events they name | Three new ids (D7), added to the unversioned `rules.json`. |
| Sync core exports | always (exported) | `deriveEventId`. |
| Sync guide text | guide | `src`-written fields may be overwritten by the sync; tombstones are not redaction. |

## Base interaction points

Base requirements (titles as in the base spec) that this layer builds on or overrides for the events it names. None is edited (**additive** = a base-only tool keeps working on a synced tree for that point; **breaking** = a base-only tool rejects or misreads it).

| Base requirement | Sync-layer rule | Status |
|---|---|---|
| Import runs alone | Unchanged for `allowImport` runs; `src: github` events need no flag, so a sync PR may mix new folders and base folders (D4). | breaking (base validator rejects the PR) |
| Tree check options | New `src: github` folders need no `allowImport` (D4). | breaking |
| Imported folders | `src: github` moves are valid in any folder, not only imported ones; `src: jira` moves unchanged (D4). | breaking |
| Imports against a base | New `src: github` folders need no flag; `src: jira` and create-less folders still do; new `create` in a base folder stays an error (D4). | breaking |
| Folders on the base branch never move | `src: github` events may be appended to base folders; no-rename/no-delete kept (D4). | breaking |
| Per-event workflow moves / Move starts from the folded status | `src: github` moves exempt from `from == folded status` in every folder; no-op `src: github` events valid for every op (D4). | breaking |
| Create event | None: the base already lets a `src` `create` carry any configured state (D4). | additive |
| Append-only comments | A removal is valid only with an `uncomment` tombstone; edits stay errors, and a remote edit arrives as an additional comment (D3). | breaking |
| Union of valid branches | Union drops tombstoned comment ids; `uncomment` lines union like any event (D3). Pulled lines or comment blocks with one id that differ only in the author: the default side's is kept (D5). | breaking (an older `resolve` refuses the ticket; Risks) |
| Event lines / Event op fields / Core invariants in code | `uncomment` is a new op of the unversioned event shape (no `v`), enforced in a newer core; the repo `event.json` needs its branch; `src` set unchanged (`jira \| github`); `src` `edit` events carry values (D3, D5). | breaking (older core: `event-schema`; the npm-chosen version governs) |
| Event actor validity | Adds `src-actor-session`; remote-author fallback (D6). | additive (stricter only for `src` events) |
| Event id collisions | Builds on "identical duplicate = one event" for derived ids (D5). | additive |
| Comment and attachment ids | GitHub `c-<id>` within the base pattern (D5). | additive |
| Ticket keys / Pinned comparison helpers / Merges not covered | None: keys are plain issue numbers minted online (D1). | additive |
| Configuration file / Closed schemas / Repo schemas / Schema changes are applied, not migrated / Canonical emitter | None: no new config key; the `event.json` branch is an ordinary schema edit that affects no existing file (D7). | no change |
| Diagnostic rule catalogue / Validation diagnostics | Three new ids (D7); the unversioned exact-set `rules.json` grows in a newer package. | additive |
| Format core API / Format helper exports | `deriveEventId` (D5). | additive |
| People and modules | Aliases hold GitHub logins / Jira names (D6). | additive |
| Guide warns about DOX | Guide also states the sync text (see table above). | additive |

Base requirements used unchanged that sync still touches: *Event timestamps and line ends*/*Event order* — pulled and hub events interleave by the existing fold order, while the sync base per field is chosen by remote `ts` (D5); concurrent static-field edits are merge conflicts resolved by the user, with no automatic policy (`add-ticket-api-two-way-sync` D4); *Former names* / *Retirement flag* / *Config edits that history depends on* need no status rename: the template already ships GitHub statuses and judo-ng is born with it via `sync-github-issues`; *Initial state*, *Workflow labels*, *Resolution and resolved*, *Same-status resolution change* — used as in D2; *Comments* — pushed hub comments appear on GitHub under the bot's account (tool prefixes the author); *Attachments in Git LFS* — remote-added attachments are ingested into Gitea by the tool (S9).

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

- [`src` becomes a standing escape hatch from the workflow] → actor rule, review of the PR that carries a pull merge; `tix pull` reports events that have no counterpart on GitHub (D4).
- [The layer arrives after the base is published] → a `tix` older than this layer rejects trees that use it (`meta-schema`, `event-schema`, import rules). Accepted, as in the base; the repo moves to the newer `tix` through npm in the same commit as the schema edit (D7).
- [Any tree accepts `src: github` events, with no switch] → they are visible in the PR diff; `tix pull` reports one without a counterpart on GitHub and does not use it as a base (D4).
- [An older `tix` meets a deleted comment] → it refuses `resolve`, `note` and `validate` on that ticket because the op `uncomment` is unknown (tested, Open Question 14), so it cannot bring the comment back. After a merge conflict git may leave the old text in the working tree until a newer `tix resolve` runs. The refusal names the unknown op, not the missing update.
- [`tix new` needs the network] → offline `tix new` fails with `remote-unavailable` (variant A, decided).
- [Deterministic ids are 30 bits] → per-file collisions are negligible, handled by deterministic re-salt.
- [Free workflow] → pulled moves can skip states; hub reports show them via `src`.
- [Backfilled issue creation and placeholders (G7)] → outside the format.

## Migration Plan

1. `add-ticket-common-format` is completed and shipped as is (local cycle).
2. This layer lands on top in a newer package version: the `uncomment` op, three diagnostic ids in `rules.json`, `deriveEventId`, test-plan additions for each rule above. An existing repo adopts it in one commit: newer `tix` through npm plus the `uncomment` branch in `tickets/.schema/event.json`.
3. `add-ticket-api-two-way-sync` then adds tombstones, key allocation (online mint), `tix pull` / `tix push`; the search tool and board companions follow. The judo-ng `sync-github-issues` import runs before the first pull, with the base's `allowImport`.
4. Later additive changes ship the same way, in a newer package version (base).

## Open Questions

1. ~~Variant A (mint online) or B (provisional key + rename)? B adds a base-folder rename exemption.~~ **Decided:** variant A only (user; see add-ticket-api-two-way-sync D9); variant B dropped.
2. ~~Transitions: local-strict or fully connected?~~ **Decided:** free workflow, no transition graph (`add-ticket-common-format`, 2026-12-16).
3. ~~Remote comment edits: ignore or model them (new op)?~~ **Decided 2026-12-23 (user):** neither; the edited text is appended as a new comment and the earlier one stays (D3).
4. ~~Resolutions: drop from the GitHub template, or keep?~~ **Decided 2026-12-23 (user):** keep, as optional detail of the ticket that is never sent to GitHub (D2).
5. ~~GitHub comment ids `c-<id>` vs a distinct class; are the JNG and GitHub ranges disjoint?~~ **Decided 2026-12-23 (user):** both keep `c-<id>`; the ranges do not meet (D5).
6. ~~`event@2` shape: new op only (proposed) or all ops; may `ro` readers skip lines whose `v` they lack?~~ **Decided by the base:** no event versions; a line with `v` is `event-schema`, the event shape grows additively (base *Event lines*, 2026-12-17). Readers do not skip lines with an unknown op: it is `event-schema`.
7. ~~Stricter check of who may write `src` events?~~ **Decided 2026-12-23 (user):** none in `validate`; no sync bot. `tix pull` compares the derived ids with GitHub's history (D4).
8. ~~Brackets in logins; case rule for aliases?~~ **Decided 2026-12-23 (user):** the base's check stays as it is (D6). Brackets are covered by the base.
9. ~~`workflow.start/ready/requires_relation` as base keys or feature `github-statuses`?~~ **Decided:** `start`/`ready` are required config keys in the base change; `requires_relation` and `github-statuses` dropped.
10. ~~Do pulled events carry the new value?~~ **Decided 2026-12-23 (user):** yes; `edit` gets `values`, with a hash for the description (D5).
11. ~~How does the layer reach trees on the unversioned base?~~ **Decided 2026-12-23 by the base's own rules** (D7): (a) the repo adds the `uncomment` branch in the commit that moves it to the newer `tix`; no sync key exists; (b) a tool older than this layer rejects such a tree, accepted; (c) `allowImport` / *Import runs alone* stay, `src: github` does not need them; (d) no rewrite of existing files.
12. ~~Version handling vs the base: keep `requires` / `features`, only `features`, or neither?~~ **Decided 2026-12-23 (user):** neither. The base has no versioning, so the sync layer has none; the rules key on `src: github` and `uncomment` (D7).
13. ~~Template `workflow.tones`?~~ **Decided 2026-12-23 (user):** no; column colours are fixed in the board (`add-ticket-boardui` D5).
14. ~~Does the base's `tix resolve` refuse a tree whose `event.json` or event lines it cannot validate?~~ **Closed 2026-12-23 (tested on `os/add-ticket-api`, `150f36273`):** yes. With an `uncomment` line on the default branch and a branch that appends a comment, the base's `resolve` fails with `validation-failed` (`event-schema`, op unknown), with and without the `uncomment` branch in the repo's `event.json`; `note` on that ticket and `validate` fail the same way. Without the `uncomment` line the same merge keeps the comment, so a deletion must always be recorded as an event. No rule is needed in the base. The test plan of this change repeats the case.
15. ~~One pulled change with two author names, from different `people` maps?~~ **Decided 2026-12-23 (user):** when only the author differs, the default side's version is kept (D5).
