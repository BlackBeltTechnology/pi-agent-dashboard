> Companion of [`add-ticket-common-format`](../archive/2026-12-22-add-ticket-common-format/proposal.md) — implemented after it is complete; adds the two-way sync layer only.

## Why

[`add-ticket-common-format`](../archive/2026-12-22-add-ticket-common-format/proposal.md) owns the complete local cycle: the `tickets/` format with a one-time Jira import followed by local-only `tix` work, the search tool and the board. The ticketing system then needs a two-way sync with GitHub Issues: `tickets/` stays the system of record, `tix pull` / `tix push` exchange changes with a private sync repo, and Jira JNG is imported once and frozen. Several base format rules do not fit that: `src` events are a one-off import (`allowImport`, "Import runs alone"), comments can never be removed, and remote-sourced event ids are random, so two clones that pull the same change write conflicting lines.

This change records the format-level rules the sync layer adds on top of the completed base. It does not stand on its own and does not alter the base. Like the base, it has no version handling (decided 2026-12-23, design D7): no `requires`, no `features`, no classes, no new `config.yaml` key. The consuming repo chooses `tix` through npm, and an older core rejects the new op with `meta-schema` / `event-schema`. The sync operations are in `add-ticket-api-two-way-sync`, their commands in `ticket-handler-cli-two-way-sync`.

## What Changes

Each addition applies to the events it names (`src: github`, `uncomment`), with no switch in `config.yaml`. A tree without such events keeps the base behaviour.

- **Standing sync exemption** for events with `src: github`. They may be appended to any folder, including folders already on the base and hub-born tickets. A `src: github` `move` is exempt from `from == folded status`. New folders may be created by `src: github` events without a flag and in PRs that also touch existing folders. A `src: github` event whose value equals the folded value is a valid no-op for every op (the echo of a pushed change). A `src: github` `create` may start in any state, `done`-category included, as the base already allows for imported tickets (*Create event*). `src: jira` gets no exemption: Jira is imported once, so the base's `allowImport` / "Import runs alone" rules stay for it unchanged. Still errors: a new `create` in a base folder and a moved or deleted base folder.
- **Pulled events are the sync base.** Each `src` event carries the new value of its field (`move.to`, `assign.assignee`, `link` target; `src` `edit` events get a `values` field, with a hash for the description). For each field, the newest `src: github` event by remote `ts` is the base `tix` compares against. There is no sync ref, no sync file, no `sync` op, no external-id key and no repo binding in `config.yaml` (S6).
- **Deterministic event ids.** A new pinned helper `deriveEventId(source, remoteRef, salt?)` returns 6 Crockford base32 chars from a pinned hash, with test vectors. Two clones pulling the same remote change write byte-identical lines, which the base's identical-duplicate rule dedupes. A collision with different content re-derives deterministically with `salt` 1, 2, ….
- **Comment tombstones.** A new op `uncomment {comment}`, added to the unversioned event shape (no `v`, base *Event lines*). A repo adds its `event.json` branch in the same commit that moves to the newer `tix` (base *Core invariants in code*). A tombstoned comment is removed from `comments.md`. Keeping it next to its tombstone is `comment-tombstoned`, and reusing its id is an error. A removal of a base comment is valid only when a tombstone exists, and edits in place stay errors: a comment edited on GitHub is appended as a new comment beside the earlier one (decided 2026-12-23, design D3). The union in `tix resolve` drops tombstoned ids. A tombstone for an id that never appeared is the warning `tombstone-unknown-comment`. Tombstones are not redaction: the comment bytes stay in git history.
- **Remote ids and actors.** GitHub comments are `c-<GitHub comment id>`. Imported Jira comments use the same `c-` form; their ids are far below GitHub's, so the two never meet (design D5). Hub comments keep random `n-` ids. Remote authors map to people through `people` aliases (GitHub logins, Jira display names), and unmapped authors are written verbatim, kb-safe normalised. There is no sync bot: the actor of a pulled event is the remote author. A new error `src-actor-session` forbids session-id actors on `src` events.
- **No version handling** (decided 2026-12-23). The earlier plan (S7: `requires`, a `features` map with `compat | ro | incompat` classes, a `FEATURES` catalogue, foreign-key preservation, lazy upgrade) is dropped, because the base has no version in the tree. New diagnostic ids are only `comment-tombstoned`, `tombstone-unknown-comment` and `src-actor-session`; they go into the base's unversioned exact-set `rules.json` in a newer package.
- **Keys.** `<PREFIX>-<N>` with `N` = issue number of the sync repo is a sync convention, not a format rule, and gaps are legal. Keys are minted online (decided: variant A only; see `add-ticket-api-two-way-sync` D9): `tix new` creates the GitHub issue first and takes its number; offline `tix new` fails with `remote-unavailable`. No format addition.
- **Core API addition:** `deriveEventId`.
- **Guide:** it states that fields written by `src` events may be overwritten by the sync and that tombstones are not redaction.
- **Used from the base as is:** the GitHub-status template (`backlog` … `duplicate`, labels, `duplicates`/`is_duplicated_by`), required `workflow.start` / `workflow.ready`, the absence of a transition graph, and `stateRank`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ticket-common-format` (introduced by `add-ticket-common-format`, not yet under `openspec/specs/`): the sync layer adds requirements *Sync exemption*, *Comment tombstones*, *Derived event ids*, *Remote comment ids*, *`src` event values*, *Sync actors*, *Sync diagnostics*, *Sync core exports* and *Sync guide text*, each applying to the events it names. Base requirements it builds on or overrides (e.g. *Imported folders*, *Import runs alone*, *Append-only comments*, *Event lines*) are referenced by title in [`design.md`](design.md) § "Base interaction points", with their breaking/additive status; the base requirements themselves are not edited.

## Discipline Skills

- `doubt-driven-review`: the `uncomment` op, the `src: github` exemption and the new diagnostic ids become part of a published contract on top of an already published, unversioned base; a `tix` older than this layer rejects trees that use them.
- `security-hardening`: `src` turns into a standing escape hatch from the workflow and the format cannot see who committed. Remote authors, comment ids and labels are untrusted input from GitHub.
- `performance-optimization`: tombstone, exemption and derived-id checks run in the tree check and must stay within the base budget (~6,320 tickets ≤ 60 s).

## Shipping

Not shipped on its own. Implemented after `add-ticket-common-format` is complete and shipped, as an additive layer on top of it. The format additions reach a published tree the way the base prescribes: one commit moves to the newer `tix` and updates `tickets/.schema/`. It sits in the group **Ticketing — two-way sync** together with `add-ticket-api-two-way-sync`, `ticket-handler-cli-two-way-sync`, `add-ticket-handling-tool-two-way-sync` and `add-ticket-boardui-two-way-sync`, which build on it.

## Impact

- `packages/tix-api` (from `add-ticket-common-format`): template schema `event.json` (the `uncomment` op), new ids in `rules.json`, the format core (tree check, fold, union), the export `deriveEventId` and the guide text. The format section of the `ticket-cycle` skill ships in `packages/tix` (`ticket-handler-cli` D1). Existing repos update their own `tickets/.schema/event.json` with the version move.
- `add-ticket-common-format`: not edited. The base requirements this layer builds on are listed in [`design.md`](design.md) § "Base interaction points".
- Downstream: `add-ticket-api-two-way-sync` (pull, push, tombstones, key allocation), `ticket-handler-cli-two-way-sync` (the commands), `add-ticket-handling-tool-two-way-sync` and `add-ticket-boardui-two-way-sync` (deleted comments, pulled events), and judo-ng `sync-github-issues`, whose plan still writes `requires` and `features` and has to drop them (other repo).
- Unchanged: kb, `kb_search`, derivation (base D5), attachments and Git LFS (base D9), the package layout and the kb-safe profile, except that the inline-list check for `[`/`]` in logins is re-checked (Open Question 8).
