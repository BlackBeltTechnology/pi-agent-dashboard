# Design — ticket-handler-cli-two-way-sync (two-way sync layer for `ticket-handler-cli`)

> Companion of [`ticket-handler-cli`](../ticket-handler-cli/proposal.md) — implemented after it and `add-ticket-api` are complete; adds the two-way sync layer only.
> **Split (2026-12-22, user):** the ticket operations moved to `@blackbelt-technology/tix-api` ([`add-ticket-api`](../add-ticket-api/proposal.md)). The logic of this layer (connector, pull, push, merge base, conflict handling, online keys, feature checks) therefore goes into that package, and `packages/tix` gets only the commands and their output. Requirements below are named with their current spec: `ticket-operations`, `ticket-api` and `ticket-repo-setup` belong to `add-ticket-api`, `ticket-cli` and `ticket-lifecycle-skill` to `ticket-handler-cli`.

## Context

`ticket-handler-cli` (specs `ticket-cli`, `ticket-lifecycle-skill`) and `add-ticket-api` (specs `ticket-api`, `ticket-operations`, `ticket-repo-setup`; both from `docs/local-ticket-cycle.md`) own the complete local cycle: the `tix` CLI, single write path, lock, workflow, `tix resolve`, LFS attachments, `tix init` and lifecycle skill. This change adds a two-way sync layer on top of the completed base: `tickets/` ↔ GitHub Issues via `tix pull` / `tix push`, with Jira JNG imported once and frozen. It is implemented after the base is complete and shipped; it does not stand on its own. Everything the base specifies applies unchanged unless a sync-layer rule below names a base requirement it builds on or overrides while sync is in use ("Base interaction points"). Sources: `/tmp/gh-issues-research/` round 1 `C-ticket-handler-cli.md` (GitHub as record), round 2 `C-ticket-handler-cli-sync.md` (KEEP/EXTEND/CONFLICT/REMOTE-LOSS), `CONTEXT-SYNC.md` (J1–J9, P1, rounds 3–5), `CONTEXT.md` (G1–G18).

Scenario in one paragraph. **S1** `tickets/` in git stays the hub and system of record (ticket-common format, `tix`, kb, board); a sync tool connects it hub-and-spoke to remotes, which never sync with each other. **S2** Hub changes are pushed only to GitHub Issues; Jira (JNG) is imported once (judo-ng `sync-github-issues`) and frozen at the import; `tix` has no Jira connector. **S3** Hub key `JNG-<N>` ↔ issue `#N` of a private sync repo created in key order with placeholders for gaps; new keys by variant A (mint online); variant B (provisional keys) dropped. **S4** The hub workflow takes the GitHub statuses. **S5** Comment deletion via tombstone. **S6** No sync key in `config.yaml`. **S7** `requires` + `features` (compat/ro/incompat) version handling. **S8** No sync runner: users pull from and push to GitHub themselves (`tix pull` on any branch, `tix push` from the default branch by whoever merges), like a git remote; the merge base per field is the newest pulled remote event in `events.jsonl` (echoes of pushes included), so no sync state exists outside the tickets' own history; conflicts are resolved by the user as in a branch merge; deterministic event ids, rate-limit pacing. **S9** Attachments stay on Gitea (links only on GitHub). **S10** A standing sync exemption replaces `allowImport`.

This companion owns **the sync commands** (`tix pull`, `tix push`, `tix status`, `tix resolve --sync`, the sync base from pulled events, GitHub connector), online key allocation and the retirement of renumbering under sync, the sync-specific workflow rules, comment deletion and tombstone-aware resolve, `tix feature` and the outdated-tool checks, the sync-layer `tix init` rules, and the sync duties of the lifecycle skill. Format-level rules (event ops and ids, config keys, feature catalogue, diagnostics) belong to `add-ticket-common-format-two-way-sync`; the search tool to `add-ticket-handling-tool-two-way-sync`; the board to `add-ticket-boardui-two-way-sync`; the importer and cutover to judo-ng `sync-github-issues`. How the sync layer ships relative to the published base (compatibility, versioning, old-tool breakage) is open (Open Questions 17).

## Goals / Non-Goals

**Goals**
- Specify `tix pull` and `tix push` so users can move changes both ways between the repo's `tickets/` and GitHub Issues, the way git moves commits between a clone and a remote: GitHub → any branch by `tix pull`, develop → GitHub by `tix push`, develop ↔ clones by ordinary git. Every hub write goes through the base's **single write path**.
- Concurrent edits on GitHub and in `tickets/` merge like two git branches: same rules as `tix resolve`, conflicts resolved by the user, never decided silently by a policy.
- Mitigate every weakness a non-git remote adds (D16).
- Keep the base's file-based hub model: lock, journal, derived files, `tix resolve`, LFS attachments apply as in the base except where a sync-layer rule below says otherwise.
- While sync is in use, replace what GitHub numbering makes obsolete (renumbering, key reservation) and add what the remote makes necessary (tombstones, sync exemption, outdated-tool checks).
- No Jira code in `tix`: the Jira import is a one-time judo-ng step and JNG is frozen at it (S2).

**Non-Goals**
- No change to the base change's artifacts; the base's local cycle is complete without this layer.
- No Jira connector at all: no Jira pull, no Jira writes, no transition planner, no Markdown→ADF conversion (S2; J1–J9 drop out of `tix`).
- No GitHub-as-record mode (round 1 is superseded: `gh`-wrapper CLI, no files).
- No format rules (owned by `add-ticket-common-format-two-way-sync`), no importer logic (`sync-github-issues`).
- No webhook receiver, hosted service or scheduled sync job (S8): nothing syncs unless a user runs `tix pull` / `tix push`.
- No automatic conflict policy (remote wins, hub wins, latest wins).
- Not changing git semantics: `tix` never commits, never pushes a git ref and keeps no sync ref, notes or state file. Pull writes the working tree through the single write path; the user commits (D1).
- No sync state outside the tickets' history: no snapshot ref, no `sync.yaml`, no `sync` event op (rejected alternatives, D4).

## Decisions

### D1 — `tix pull` / `tix push`: GitHub as a remote, pulled events as the merge base (S1, S8)
- **Surface:** `tix pull [--keys K,…] [--skip K,…] [--dry-run] --json`, `tix push [--keys K,…] [--dry-run] --json`, `tix status --json` (tickets changed on either side since their base, open conflicts, newest pulled event age), `tix resolve --sync KEY [--field F] --take ours|theirs`. There is no `tix sync`, no sync runner and no Jira remote (S2). Credentials come from env (`TIX_GITHUB_TOKEN`) or `gh auth token`, never arguments (S6; base "Safe subprocess and file handling"); each user uses their own token, scoped to issues of the sync repo.
- **Directions:** develop ↔ clones by ordinary git (as in the base); GitHub → any branch by `tix pull`; develop → GitHub by `tix push`. Any user may run both.
- **Sync base (D4):** per ticket and mapped field, the base is the value set by the newest pulled remote event (`src: github`) in `events.jsonl`, ordered by remote time. Pull stores every remote event of a mapped field, including the echoes of pushes (D5), so the base always reflects the last value both sides agreed on. No snapshot ref, no sync file, no extra op: the base travels with the tickets through every branch, merge, squash and rebase, and `validate` sees it.
- **`tix pull`:** (1) read GitHub (no lock): issues updated since the newest `src: github` event in the tree, minus the overlap window (D16); (2) per issue, list remote events (timeline, comments, body edits) and drop those whose derived id is already in `events.jsonl`; (3) per mapped field, three-way (D4) decides: ingest, leave for push, or conflict; (4) under the lock, append the ingested events and write `ticket.md` through the single write path, re-derive; (5) the user commits (`chore(tickets): pull github` suggested in the result). On a protected default branch the user pulls on a branch and opens a PR, like any ticket change. Conflicted fields are not ingested and are reported per ticket and field with ours, theirs and base.
- **`tix push`:** run by **whoever merges** a PR into the default branch. Preconditions: on the default branch, `tickets/` clean, `HEAD` equal to `origin/<default>` after a fetch, compatibility mode `ok` (D14); otherwise `usage` / `tools-outdated` and nothing is sent. Per ticket and mapped field, three-way: base from `HEAD`'s pulled events, ours = `HEAD`, theirs = GitHub now. Changed only on ours → sent; changed only on theirs → not sent (it is a pull); changed on both to different values → skipped, `remote-conflict` ("run `tix pull`"), other fields and tickets continue. Push writes nothing in the tree; its writes come back as echoes on the next pull.
- **`tix resolve --sync`:** settles a pull conflict like recording a merge parent: `--take theirs` ingests the remote events (base := theirs, fold := theirs); `--take ours` ingests them and appends a local event re-asserting ours after them (base := theirs, ours ≠ base, so the next push sends ours). Without `--field` it applies to every conflicted field of the ticket.
- **Commits:** `tix` never commits and never pushes a git ref; the user commits pull results like any ticket edit.
- Pull and push are clients of the base's single write path (batch API, both relation ends, re-derive, journal); they never write ticket files directly. Both are refused in `--root` mode (`usage`).
- Rationale: S8. Correctness comes from pulled events as the base, deterministic ids and union merge (D5), not from the clone-local lock. A reported conflict cannot be forgotten: its remote events stay un-ingested, so the base does not move and every later pull and push sees it again until `tix resolve --sync` settles it.

### D2 — Run phases keep the network outside the lock (S8; G7)
- **Pull:** read GitHub and plan (no lock) → append events and write `ticket.md`, re-derive (short lock) → report. If the tree changed between plan and lock (journal check), the plan is recomputed.
- **Push:** fetch, check preconditions, plan (no lock) → per issue: re-read, compare, write (paced, D8, D16) → report. No hub file is written by push.
- If push stops halfway (crash, network, budget), GitHub holds part of the values; the next pull ingests their echoes as agreement, the next push recomputes the rest from the three-way comparison. No persisted write queue (D8).

### D3 — GitHub connector: mapping, ids, no external-id field (S3, S4, S6; G1–G5, G13–G16)
- Ticket ↔ issue: issue number = the numeric part of the hub key in the dedicated sync repo (D9). No `external` field, no mapping file. `owner/name` of the sync repo comes from `TIX_SYNC_REPO` or the clone-local `git config tix.github.repo` (written by `tix init --sync-repo`, D13); never from `config.yaml` (S6). Whether a shared binding is needed is open (Open Questions 7).
- Field mapping (hub → GitHub): `title`→title, body→body (+ footer line with the hub key and the repo path of the ticket), `type`→issue type (G3), `priority`/`rank`/`fix-version`/`component`→org issue fields where they exist else labels (G4, G17), status→issue status via `workflow.labels` display-name match (G5, D7), `assignee`→assignee (via `people` alias, G15), `labels`→labels, `parent`→sub-issue parent (G1), `blocks`/`blocked-by`→dependencies (G2), `duplicates`→status Duplicate with target.
- Everything else stays hub-only (D12): themes, `relates`/other relation directions, change links, claims, resolutions beyond the three close states.
- Status writes use `gh api` / GraphQL `setIssueStatus`; `gh` 2.104 has no flag (G5). Preview APIs are a risk (Risks).
- Issues labelled `placeholder` (created by `sync-github-issues` for key gaps, S3) are ignored both ways.
- Rationale: S3/S6 forbid an external-id field and sync settings in the tree; deriving the id from the key makes the mapping stateless.

### D4 — Pulled events are the base; three-way per field (S8; G14, G16)
- **Remote events:** timeline events (`closed`, `reopened`, `assigned`, `labeled`, `renamed`, `typed`, status and field changes, sub-issue and dependency changes; G14), comments, and body edits (GraphQL `userContentEdits`, UNVERIFIED, Open Questions 2) become hub events (`move`, `assign`, `edit`, `link`/`unlink`, comment) with `src: github`, the remote timestamp and a deterministic id (D5). A mapped field without remote events falls back to a value comparison whose event id derives from `(issue id, field, value hash, remote updated_at)`.
- **Base per field:** the value set by the newest stored `src: github` event for that field, by remote time (not file order: a union merge does not sort `events.jsonl`). Before any pulled event the base is the value of the ticket's import or creation events (`src: jira` import, or the issue creation by `tix new`, D9). Every `src` event carries the field's new value (body as a hash; format, Open Questions 1).
- **Agreement points:** among the new remote events, the newest whose value equals a value the hub field held since the base (hub history after the base) moves the base to it before the comparison. This makes the echo of a push an agreement even when the hub changed again afterwards.
- **Three-way on pull** (ours = hub fold, theirs = GitHub now, base as above):
  - ours = base → ingest all new remote events; the field becomes theirs.
  - ours = theirs → ingest (echoes are no-ops in the fold); base := theirs.
  - theirs = base (remote net unchanged, hub changed) → ingest nothing for the field; push will send ours and the echo settles it.
  - all three differ → conflict: nothing ingested for the field, reported; `tix resolve --sync` settles it (D1).
- **Push:** the same comparison against `HEAD`'s base; only "changed on ours only" is sent. Schema versions, feature names and file diffs never reach GitHub, so lazy upgrades and `tix feature enable` cause no writes (S7, round 5 D6).
- **Branch merges:** pulled events merge like any events (union by id); the same remote event pulled on two branches is one line. A branch-only `src` event that is older (remote time) than a default-side `src` event for the same field and changes the fold is reported by `tix resolve` as stale, like a stale branch move (Open Questions 4).
- **No automatic conflict policy.** No side and no timestamp wins a conflict: pull leaves it to the user, push skips it with `remote-conflict`.
- **List fields** (`labels`, `components`, `fix_versions`, …) compare as whole values; concurrent additions on both sides are a conflict the user resolves (Open Questions 5).

### D5 — Deterministic ids and echo ingestion (S8; G14, G15)
- Hub event ids for remote events are a pure function of the remote id: the same remote change appended by two clones, a re-run or a laptop dry-run gets the same id, so `tix resolve`'s union by id dedupes (base "Merge resolution"). The exact id patterns belong to `add-ticket-common-format-two-way-sync`.
- **Echoes are stored, not suppressed:** a push makes GitHub record its own timeline events; the next pull stores them as `src: github` events. Their value equals the hub's, so they are no-ops in the fold (format: a `src` event equal to the folded value is valid) and they move the base. History views and the board may collapse such no-op events.
- Hub comments pushed to GitHub carry a hidden marker `<!-- tix:<hub-comment-id> -->` and, when the hub author is not the pushing user, an attribution first line ("<person> via tix"); the marker maps hub comment ↔ GitHub comment id for later delete/edit and keeps the comment from being pulled as a new one. Comments need no base: they are a set unioned by id, with tombstones (D10). G15: the GitHub author is the pushing user.
- Rationale: S8. The base is derived from facts already in the tickets' history, so there is no second record to keep consistent, it cannot be edited on the base branch (events are immutable), and the comment marker is remote-side data, so S6 holds.

### D6 — Sync identity and exemption (S8, S10; G15)
- Actor of every synced event = the configured sync bot (a `people` bot entry, base design D6 "configured bot"); `by` = the remote author mapped through `people` aliases (GitHub login). Unmapped login: `by` falls back to the bot, the comment body gets the line "GitHub user <login>:" and the result lists `warnings[unmapped-author]`; the base's rejection of `@`/unknown authors applies unchanged to local writes.
- Outbound: the GitHub author is the user running `tix push` with their own token (G15); the hub author of a change made by someone else is kept only in the attribution line (Remote losses). The sync bot is a logical identity for pulled events, not an account or token.
- Pull writes events with `src: github` (`src: jira` only from the one-time import). The standing exemption (S10, feature `sync-exemption`, class `ro`) lets such events by the sync identity be appended to any folder on the base, and create folders (move permission needs no exemption: the base workflow has no transition graph, D7). How `validate` recognises the sync identity (a flag on the bot's `people` entry?) is a format decision (Open Questions 10).
- In a tree with `sync-exemption`, the exemption takes the place of the base's `--allow-import` flag (D13).

### D7 — Sync rules on top of the base workflow (S4; G5)
The base workflow applies as specified there (free workflow, GitHub-status template, `workflow.start` / `workflow.ready`, policy warnings, `claim` / `release` / `next`; `claim` and `next` refuse a backward move with `move-backward` unless `--backward`, the user's confirmation, base decision 2026-12-18). GitHub allows every move (G5), so the hub has no stricter rule a remote edit could bypass. The sync layer adds:
- **Pulled moves:** stored with `from` = the hub's folded status at append time, so a stale remote `from` never fails; never warn and never refuse, backward or not (no reason or duplicate target on the remote; the base's `claim` / `next` backward refusal applies to local commands only). A pulled Duplicate without a resolvable target is accepted silently (UNVERIFIED: whether the status change exposes the target, Open Questions 2). Any `tix move` corrects a pulled status; no folder-specific exemption.
- **Unassign:** a `release` unassign is pushed only for logins mapped through `people`.
- **Assignee race:** GitHub moves an assigned issue to Todo (G5). Push orders assignee before status and re-reads the issue after both writes; a pulled auto-move is an ordinary `src: github` move.
- **Status mapping guard:** `workflow.labels` hold GitHub display names for 1:1 matching (D3). The base has no `tix config` commands; `config.yaml` is hand-edited by anyone (`ticket-handler-cli` D13) and checked by `tix validate`. Under sync, `validate` also reports an active state left unmapped in `workflow.labels` as an error; a state rename (`formerly`) renames its `workflow.labels` key in the same edit, and the base already reports a label keyed by a former or retired state name (format "Workflow labels").
- **Close reason as state:** for synced tickets the close reason is the state; changing it is a move between `done` / `not-planned` / `duplicate`; `resolution` stays hub-only detail or derived (format decision). Resolution config edits follow the same format decision.

### D8 — Rate limits without a persisted queue (S8; G7)
- Push is a paced queue: ≤ 60 content writes/min and a budget of 400/h per user token (below G7's 80/min, 500/h); `Retry-After` and secondary-limit responses pause the queue. When the budget is spent the push ends with `result.deferred` and exit 0; the next `tix push` recomputes the remaining differences from the three-way comparison (D4). No queue file, so no state to corrupt.
- Each user pushes with their own token: a fine-grained PAT with Issues read/write on the sync repo only, or `gh auth token` (G7: an Actions `GITHUB_TOKEN` cannot reach the separate sync repo, and only user tokens are used). Read calls use the 5,000/h user quota; a full scan of ~6,500 issues is a few dozen list calls.
- Bulk creation of issues in key order (initial 6,470 + placeholders) uses the same queue; the procedure is owned by `sync-github-issues`.
- Error codes: `remote-auth`, `rate-limited`, `remote-unavailable`, `remote-conflict` added to the `--json` error catalogue; partial success is reported per ticket and per remote (`pulled`, `pushed`, `skipped`, `conflicted`, `deferred`).

### D9 — Key allocation under sync: mint online (variant A); no renumbering (S3; G13, J1)
- The key number equals the issue number in the sync repo. Because issue numbers are unique and never reused, key collisions cannot arise from two branches. Therefore, in a tree bound to a sync repo, **the base's base-ref/worktree scan, the key reservation file `<git-common-dir>/tix/keys` and `tix resolve` renumbering (`K′`) are not used**. `validate --base` keeps a plain collision check as a safety net (it should never fire).
- **A — mint online:** `tix new` creates the issue first (title only, plus body marker `<!-- tix:origin=hub -->`), takes `N`, writes `JNG-N`. Needs network and `TIX_GITHUB_TOKEN`; offline → `remote-unavailable`, nothing written. Pull ignores issues with the origin marker until their folder exists on the base (otherwise a feature-branch ticket would be created a second time by pull); the next push replaces the body and drops the marker. An issue whose branch never merges stays an orphan, reported by `tix status` after 14 days (Open Questions 8). The created issue's `opened` event is the ticket's first pulled event, so the title base exists from the start (D4).
- **Variant B (provisional key, renamed after push) is dropped** (decided): it needed an `incompat` feature, a folder rename and broke references in branches, PRs and openspec proposals.
- **Jira keys:** the one-time import keeps Jira keys `JNG-M`; JNG is frozen at the import (S2), so Jira mints no key after GitHub minting starts and no `key-conflict` path exists.

### D10 — Comment deletion and tombstone-aware resolve (S5; G14)
- New command `tix note --delete KEY <comment-id> [--reason …]` appends a tombstone event (op name owned by the format; working name `uncomment`) and re-derives `comments.md`. The deleted id is never reused. Deleting a comment id that is unknown or already tombstoned is `not-found` / idempotent no-op.
- `tix resolve` unions comments by id and then drops tombstoned ids; a comment deleted on either side stays deleted. The base's "existing comments never change" rule stays for edits (S5: edits open, Open Questions 9).
- Sync: a remote comment that disappears from a GitHub listing (comment carries `src: github` id or hub marker) becomes a tombstone (`src: github`); hub-side deletion deletes the GitHub comment (via marker). The first tombstone enables `comment-tombstones` (class `ro`).
- Attachment rows referenced only by a deleted comment become unreferenced: `validate` warns (format rule), the Gitea file stays (immutable, S9).

### D11 — Jira: one-time import only (S2)
- `tix` has no Jira connector: no `--remote jira`, no Jira read or write. The judo-ng importer writes the tickets once with `src: jira` events, and JNG is frozen at that import (`sync-github-issues`).
- Imported `src: jira` events give each imported ticket its first base (D4) until the first `src: github` event arrives; the creation of `#1…#6470` with full content plus a baseline `tix pull` then stores the GitHub-side base (`sync-github-issues` D7).
- In a synced tree the standing exemption (S10, D6) covers what the base's `--allow-import` covers.

### D12 — Remote losses are explicit, not silent (S9; G1, G2, G5, G11, G14)
- Fields without a GitHub equivalent stay in the hub and are never pushed (listed in Remote losses). The planner prints them once per run as `unmapped` info, not as warnings.
- Attachments: push writes a link row (Gitea URL, sha256, size) into the issue body; no upload (G11). Remote-added files (GitHub user-attachments) are downloaded by the pulling user's `tix`, staged to Gitea LFS through `tix attach`, and referenced in the hub; size, host allowlist and content scan apply (base "Fetch input checks", "Attachments"). A file that cannot be downloaded without a user session stays an external-URL row (UNVERIFIED).
- Remote deletes: `issues deleted` or `transferred` (G16) never deletes a hub folder; the ticket is reported `remote-gone` and no longer pushed.

### D13 — Repo setup under sync: no CI, no gating, no version pin (S6, S8, S10)
The base has no CI workflow, no gating of config or schema edits and no tool version in the tree (`ticket-handler-cli` D13). The sync layer adds no CI and no gating.
- **Checks:** `tix validate --base <default branch>` runs where the lifecycle skill runs it (skill "Base check before a PR"). In a synced tree it needs no `--allow-import` (S10, D6).
- `tix init --sync-repo <owner/name>` writes the clone-local `git config tix.github.repo` and declares `sync-exemption` in `features:`; nothing about the sync repo goes into `config.yaml` (S6). No ref is created. A re-run of `tix init` preserves `requires` / `features`; `--sync-repo` only (re)writes the clone-local binding.
- The repo chooses the `tix` version through npm (setup "Repo-owned schemas and tool version"). `requires` would be a version marker in the tree, which the base does not have. Declaring `features:` / `requires` on an existing tree is a write to `config.yaml`, which base `tix` never makes after the first scaffold (Open Questions 17, 18).
- `validate` can see every sync base (pulled events are tree content), so it checks sync data like any ticket data.

### D14 — Version handling (S7; round 5 D1–D6)
- **Check first:** every API operation on tickets calls the format core's `checkCompatibility(config, toolVersion)` right after parsing `config.yaml`, before the config check and before reading or writing tickets. `@blackbelt-technology/tix-api` passes its own version as `toolVersion`. The result is `{mode, required, unknown[]}` (`add-ticket-common-format-two-way-sync` D7). A config without `requires` / `features` is `ok`.
- **What each mode allows.** This table is the only definition; `add-ticket-common-format-two-way-sync`, `add-ticket-handling-tool-two-way-sync` and `add-ticket-boardui-two-way-sync` refer to it. The board's card list counts as `list`, its detail panel as `show`. `write` is every operation that changes ticket files, `tix pull` included.

| `mode` | show | list | search | write |
|---|---|---|---|---|
| `ok` | runs | runs | runs | runs |
| `compat` (newer tool required, every unknown feature is `compat`) | runs, with a notice | runs, with a notice | runs, with a notice | runs, with a notice |
| `ro` (an unknown `ro` feature) | runs, with a warning | runs, with a warning | runs, with a warning | refused, `tools-outdated` |
| `incompat` (an unknown `incompat` feature) | refused, `tools-outdated` | refused, `tools-outdated` | refused, `tools-outdated` | refused, `tools-outdated` |

  - **Unreadable tickets** (`compat`, `ro`): a ticket that uses a feature the tool cannot read is left out of list and search and counted; `show` of that ticket fails as for a damaged ticket.
  - **Failed config check** (the repo's `.schema/config.json` fails the bundled meta-schema, or `config.yaml` fails that schema): under `ok` it is the base failure. Under `compat` and `ro`, show, list and search continue on the parsed config with the notice `typo check skipped: tools outdated`; a write gets the base failure (Open Questions 19). Under `incompat` the check is not reached. A `config.yaml` that does not parse is always the base failure.
  - **Push** writes no ticket file and is stricter: it runs only under `ok` (D1).
- **Error:** code `tools-outdated`, message "tools outdated, tickets cannot be shown correctly; update to ≥ X" (reads, unknown `incompat`) or "tools outdated, update to ≥ X before changing tickets" (writes under `ro`), naming `requires.tix` and the update command. Exit code: the domain-error code (1, as `validation-failed`) or a new documented code (Open Questions 11).
- **Relation to the base npm check** (base "Outdated tix warning", 2026-12-22): that check compares the running version with npm `latest` and only prints a stderr warning; this one compares it with the tree's `requires` / `features` and may refuse. Both stay. When `tools-outdated` is reported, the npm warning is not printed as well, so the user gets one update instruction. The `requires` check needs no network and also runs in root mode and under `CI`, where the npm check is skipped.
- **`tix feature list|enable <name>|disable <name>`:** `enable` writes the feature into `features:` and raises `requires` in the same change as the first file that uses it (also implicit from the command that needs it, e.g. `tix note --delete`). `disable` checks that no file or history uses it. List shows class and whether the running tool knows it.
- **Writers emit the oldest version that fits** (lazy upgrade); unknown `compat` keys are preserved verbatim by the canonical emitter.
- **Wrapper:** `bin/tix.mjs` resolves `requires.tix` first; when its own version is lower and wrapper mode is on, it re-executes the required version (npx-style); otherwise it reports. Run-time fetch from npm is open (Open Questions 12).
- **Pull/push:** pull is a write in the table: it runs under `ok` and `compat`. Push runs only under `ok`, so it never pushes a value it cannot interpret (D16).
- **No `tix migrate`:** the base has no schema versions, no migrations and no `tix migrate`; schemas are unversioned and repo-owned, and schema or config changes go through the base's schema and config change loop (`formerly` / `retired`, `tix validate --fix`). `requires` / `features` is the only version mechanism; a change no feature class can describe has no tree-wide upgrade path (Open Questions 17).
- **Writes to `config.yaml`:** `features:` and `requires` live in `config.yaml`, which base `tix` never writes after the first scaffold. `tix feature enable` (explicit or implicit, e.g. the first `tix note --delete`) does write it (Open Questions 18).
- **Repo-owned schemas:** the format additions of `add-ticket-common-format-two-way-sync` (`src` rules, tombstone op, `requires` / `features` keys) reach a fresh tree through `tix init`'s initial schemas; an existing tree's `tickets/.schema/` is never refreshed by `init`, so they reach it only by an ordinary commit that edits the schema (Open Questions 17).
- How this mechanism reaches trees and tools of the already-shipped base (and what a base-only `tix` does with them) is open (Open Questions 17).

### D15 — Lifecycle skill: sync duties (S1, S3, S4)
The base's lifecycle mapping and merge procedure apply, with these sync-layer rules when the tree is bound to a sync repo: propose → `tix new` needs network and mints the GitHub issue; closing keywords `Fixes <owner>/<sync-repo>#N` only close on PRs to the default branch (G10; submodules default to develop), so the skill uses mentions and relies on `move` instead. Skill teaches: edit the hub only, never create GitHub issues by hand, `tix pull` at the start of work (on a branch) and `tix status` to see drift, **the agent or person that merges a PR into develop runs `tix push` right after the merge**, conflicts from pull are settled with `tix resolve --sync KEY --take ours|theirs` and committed, `remote-conflict` from push means "pull, resolve, merge, push again", pull PRs may be squashed (the base travels with the events), comments can be deleted (`note --delete`), run `tix feature list` on an "outdated tools" error. The merge procedure has no renumber follow-ups (D9).

### D16 — Mitigations for a non-git remote (S8)
GitHub Issues is not a git remote: no history, no atomic or conditional writes, writers outside `tix`. Each weakness and its mitigation:
- **Intermediate remote states are lost** (A→B→A between pulls looks unchanged): timeline events are pulled as events, so status, assignee, label and rename history survives; the body too when `userContentEdits` is available (Open Questions 2). Missing history is reported as a remote loss, not hidden.
- **Push is not atomic:** per-issue writes in a fixed order (assignee, status, other fields, comments); only confirmed writes come back as echoes; an interrupted push converges on the next push or pull (D2). `result` lists `pushed`, `skipped`, `conflicted`, `deferred` per ticket.
- **Lost updates (no conditional writes on issues):** immediately before writing an issue, push re-reads it and compares `updated_at` and each mapped value with the plan; any change since the plan skips that issue with `remote-conflict`. The remaining window is one read→write round trip; after writing, push re-reads and, if a value differs from what it wrote, reports `remote-raced`; the next pull sees the newer remote event and treats it as a remote change.
- **Writers outside `tix`:** pull maps every remote value or reports it (`unmapped-value`, `unmapped-author`) and never writes an invalid tree; `tix validate` runs over the pull result before the user commits. Unknown labels stay labels; unknown statuses keep the previous status and are reported.
- **Two writers, no transaction** (GitHub and origin): nothing is written to origin by `tix`; GitHub writes are idempotent (value comparison, comment markers, deterministic ids), so a repeated push or pull converges.
- **Lossy and normalising conversion:** hub-only fields (D12) have no remote events, so a pull never touches them; body and comment text are compared after normalisation (LF line ends, trailing whitespace, GitHub's own rewrites such as task-list syntax) so GitHub's reformatting is not a change; a round-trip test suite pins mapping → GitHub → mapping as identity for every mapped field.
- **Push bypasses PR review:** push only sends what is already on `origin/<default>` (preconditions D1), so every pushed value went through the normal PR review; push from any other branch is refused.
- **Mixed clocks:** pulled events carry GitHub server time; local events carry the writer's clock. `tix` warns when the local clock differs from the GitHub `Date` header by more than 2 minutes (`clock-skew`); the base is ordered by remote time only, and the stale-event report on merge lets the user, not the clock, decide which status stands.
- **Freshness depends on users:** `tix status` and every `tix` command warn (`pull-stale`) when the newest `src: github` event in the tree is older than 24 h (Open Questions 13); the lifecycle skill pulls at the start of work and pushes after every merge (D15). Missed pushes are caught by the next push from anyone, because push compares all tickets changed since the base.
- **Pull listing gaps:** the `since` listing starts 5 minutes before the newest `src: github` event in the tree to cover clock and eventual-consistency gaps; duplicates are harmless (deterministic ids).
- **Credentials:** per-user fine-grained token, Issues read/write on the sync repo only (D8); never in arguments or logs.
- **Outdated tools:** pull and push run the D14 check first; pull is refused under `ro` and `incompat`, push under every mode but `ok`.
- **Hot issues:** a changing issue blocks push only when a mapped field of a ticket being pushed changed; comments and unmapped activity do not block.
- **Large conflicted pulls:** one conflict never holds back other tickets or fields: conflicted fields stay un-ingested and everything else is applied; `--skip K,…` / `--keys` leave whole tickets untouched. Nothing un-ingested is lost: the next pull offers it again.

## Sync layer additions

New requirements the sync layer adds to the capabilities the base introduces. They apply when sync is in use and sit on top of the completed base. Where two specs are named, `ticket-operations` gets the behaviour and `ticket-cli` the command.

| Spec | New requirement | Summary |
|---|---|---|
| ticket-operations, ticket-cli | `tix pull` command | Read GitHub, three-way per field against the pulled-event base, ingest through the single write path (echoes included), conflicted fields left un-ingested, user commits (D1, D2, D4). |
| ticket-operations, ticket-cli | `tix push` command | Default branch only, up to date with origin, three-way per field against `HEAD`'s pulled-event base, re-read before write, writes nothing in the tree (D1, D2, D16). |
| ticket-operations, ticket-cli | `tix status` command | Tickets changed on either side since their base, open conflicts, unpushed tickets, newest pulled event age, clock skew (D1, D16). |
| ticket-operations | Sync base from pulled events | Base per field = newest `src: github` event by remote time; agreement points; first base from import/creation events (D4). |
| ticket-operations, ticket-cli | Sync conflict resolution | `tix resolve --sync KEY [--field F] --take ours\|theirs` ingests the remote events and, for ours, re-asserts the hub value (D1). |
| ticket-operations | Sync conflict reporting | Pull: merge conflicts per ticket and field; push: `remote-conflict` / `remote-raced` per field; conflicts persist until resolved (D4, D16). |
| ticket-operations | GitHub connector | Field mapping, id derivation, placeholders skipped, status via `gh api` (D3). |
| ticket-operations | Echo ingestion and deterministic ids | Echoes of pushes stored as no-op `src: github` events that move the base; comment markers; id derivation (D5). |
| ticket-operations | Sync identity | Sync bot actor, remote author mapped via `people` aliases, unmapped fallback with warning (D6). |
| ticket-operations | Online key allocation | `tix new` creates the issue first and takes its number (variant A); `remote-unavailable` offline (D9). |
| ticket-operations | Pending-origin marker (variant A) | Pull skips marker issues until the folder is on the base (D9). |
| ticket-operations, ticket-cli | Comment deletion | `tix note --delete KEY <id>` writes a tombstone; tombstone-aware union in `resolve` (D10). |
| ticket-operations | Non-git remote mitigations | Normalisation, round-trip identity, clock-skew and `pull-stale` warnings, listing overlap, hot-issue rule (D16). |
| ticket-operations | Sync rate limiting | Paced queue, budget, no persisted queue, `deferred` (D8). |
| ticket-operations | Remote-originated attachments | Ingest into Gitea LFS; push writes link rows only (D12). |
| ticket-operations | Remote deletion handling | `remote-gone`, comment tombstones from remote deletes (D10, D12). |
| ticket-operations | Tool version check | `checkCompatibility` first in every operation; mode table; `tools-outdated` error (D14). |
| ticket-operations, ticket-cli | Feature commands | `tix feature list/enable/disable`; implicit enable on first use (D14). |
| ticket-cli | Required version wrapper | `bin/tix.mjs` re-executes `requires.tix` (D14). |
| ticket-repo-setup | Sync repo binding | `tix init --sync-repo` writes clone-local `git config tix.github.repo`, declares `sync-exemption`; nothing in `config.yaml` (S6), no ref (D13). |
| ticket-repo-setup | Sync credentials | Per-user fine-grained token (Issues on the sync repo) (D8). |
| ticket-lifecycle-skill | Sync duties | Pull at start of work, whoever merges runs `tix push`, `tix resolve --sync` loop, `note --delete`, outdated-tools remedy, no hand-made issues (D15). |

**Package additions.** In `packages/tix-api`: `src/sync/` (connector interface, GitHub) and one network module, the only exception to the API's "no network request" rule (token as an argument). In `packages/tix`: reading the token from the environment, the commands, the required-version mode of `bin/tix.mjs` (Open Questions 12). Further: runtime deps an HTTP client / `gh` (open); the Windows smoke covers `tix pull --dry-run` and `tix push --dry-run` against a mocked remote. Claims stay clone-local and are never synced.

## Base interaction points

Base requirements (by title, in the specs of `add-ticket-api` and `ticket-handler-cli`) the sync layer builds on or overrides while sync is in use. The base text stays as it is. **Additive** = the sync rule only adds behaviour; a base-only `tix` stays correct on a synced tree. **Override** = the sync rule replaces base behaviour; a base-only `tix` (or a repo set up by the base alone) acting on a synced tree may diverge. Override points feed Open Questions 17.

| Spec | Base requirement | Sync-layer rule | Status |
|---|---|---|---|
| ticket-cli | Root mode limits | `pull` and `push` join the commands refused with `--root` (D1). | Additive |
| ticket-cli | JSON output contract | Error codes `remote-auth`, `rate-limited`, `remote-unavailable`, `remote-conflict`, `tools-outdated`; per-ticket partial-success reporting (D8, D14). | Additive |
| ticket-cli | Outdated tix warning | Not printed when `tools-outdated` is reported; otherwise unchanged (D14). | Override |
| ticket-cli | Result shapes | Schemas for `pull` (`pulled`, `conflicts` with ours/theirs/base, `skipped`, `ingested`), `push` (`pushed`/`skipped`/`conflicted`/`raced`/`deferred`, `plan`), `status`, `resolve --sync`, `feature list`, `note --delete`. | Additive |
| ticket-operations | Single write path | `pull` writes through the batch API; events carry `src`; deterministic ids; D14 compatibility check runs first; writes refused under `ro` and `incompat`. | Override (compatibility check gates every write) |
| ticket-operations | Write lock; Time limit under the lock | Lock stays clone-local; no remote call ever runs under it; remote changes applied in short locked batches (D2). | Additive |
| ticket-cli | Identity | Sync bot actor for pulled events, remote author via `people` aliases, unmapped fallback (D6); local-write rules unchanged. | Additive |
| ticket-operations | Ticket creation; Key allocation | Key = GitHub issue number (variant A); `tix new` needs network; `max+1` scan and `--base`/`TIX_BASE` not used for allocation (D9). | Override |
| ticket-operations | Lock artefacts | Key reservation file `<git-common-dir>/tix/keys` not used; lock and claims as in the base (D9). | Override |
| ticket-operations | Key collision renumbering | Not used: GitHub-minted keys cannot collide; no `K′`, no branch/PR/proposal follow-ups; `validate --base` keeps a plain collision check (D9). A base-only `tix resolve` could renumber a GitHub-minted key. | Override |
| ticket-operations | Merge resolution | Pulled events union by id; tombstone-aware union drops tombstoned comment ids; stale branch-only `src` events reported (D4, D5, D10). A base-only `tix resolve` resurrects tombstoned comments. | Override |
| ticket-operations | Resolve reports stale branch events | Branch moves older than a pulled `src` move on the base are reported as stale (D4, D7). | Additive |
| ticket-operations | Resolve event remedies | `--drop-event` on a `src` event is refused unless a tombstone/ack stops the next pull from re-adding it; `--reid` unchanged. | Override |
| ticket-operations | Workflow enforcement; Policy warnings; Backward moves; Close reasons; Duplicate moves; Corrections in imported folders | Pulled moves take `from` from the folded status and never warn or refuse (no `move-backward`, `reason-missing`, `duplicate-target-missing`; the `claim` / `next` backward refusal is local-only); any `tix move` corrects a pulled status (D7). | Additive |
| ticket-operations | Claim and release; Release | Push orders assignee before status (GitHub assign → Todo); unassign pushed only for mapped logins (D7). | Additive |
| ticket-operations | Changing the resolution in place | For synced tickets the close reason is a state; change = move between `done`/`not-planned`/`duplicate` (D7). | Override |
| ticket-operations | Validation entry point | `validate` also errors on an active state unmapped in `workflow.labels` (D7). A base-only `validate` accepts such a config. | Override (stricter) |
| ticket-operations | Writes use active names; Applying former names; Resolve across renames; Cleanup after a retirement; Leaving a state with a retired resolution | Pull writes active names only; a GitHub status whose label maps to no active state is `unmapped-value`; push sends active names; resolution edits follow the format decision on `resolution` (D7). Pulled event lines are never rewritten, as in the base. | Additive |
| ticket-operations | Repo-defined fields | Keys set with `edit --set` have no GitHub mapping; they stay hub-only and are never pushed (D12, Remote losses). | Additive |
| ticket-operations | Links and relations; Reparenting | Only parent/child, blocks/blocked-by, duplicates are pushed; GitHub limits (1 parent, 8 levels, 100 children, G1) reported as `remote-conflict`, hub keeps the tree (D3). | Additive |
| ticket-operations | Missing local link target; One-sided link completion | Remote references to issues absent from the hub stay unresolved external refs; a remote relation change emits both hub ends with deterministic ids (D5, D9). | Additive |
| ticket-operations | Comments; Changing static fields | Remote comments and edits arrive as `src: github` events with remote timestamps; pushed comments carry the hub marker; concurrent edits settled by `tix resolve --sync` (D4, D5). | Additive |
| ticket-operations | Attachments; Fetch input checks | Remote-added files ingested via `attach`; inbound GitHub URLs untrusted (host allowlist, size, path checks) (D12). | Additive |
| ticket-operations | Import validation flag | In a tree with `sync-exemption`, the standing sync exemption covers `src` events; `--allow-import` is not used (D6, D13). | Override |
| ticket-operations | Validation entry point | Adds compatibility check (feature class mismatch), sync-identity exemption, plain collision check (D9, D14). A base-only `validate` rejects exempt `src` events. | Override |
| ticket-operations | Validation of event dates and LFS configuration | None: the rule rejects only events dated ahead of now, so old remote timestamps pass (D4). | Additive |
| ticket-operations | Safe subprocess and file handling; Write confinement | Remote text untrusted (YAML-safe, no path traversal); tokens only via env; remote boundary: only the configured sync repo, push only from the default branch, no Jira code (D1, D11). | Additive |
| ticket-cli | Performance budgets | Network phases of `pull`/`push` are outside local budgets (rate limits, D8); the merge phase keeps the `resolve` budget. | Additive |
| ticket-operations | Interrupted multi-folder writes | Remote retry is idempotent (D8, D5). | Additive |
| ticket-api | The API uses only what it is given | One network module, used only by pull, push and online key allocation; the token is an argument (D3, D9). | Override |
| ticket-api | Invalid tickets config stops a search | Compatibility check runs first; under `compat` / `ro` a failed config check is a notice; under `incompat` the search is refused with `tools-outdated` (D14). | Override |
| ticket-api | Damaged tickets do not stop a search | A ticket that uses a feature the tool cannot read is left out and counted the same way (D14). | Additive |
| ticket-repo-setup | Scaffold tickets | Writes `requires` and empty `features`; re-runs preserve them; `--sync-repo` binding (D13). | Additive |
| ticket-repo-setup | Repo-owned schemas and tool version | `requires` in `config.yaml` is a tool-version marker in the tree, which the base never writes; sync format additions reach an existing tree's `.schema/` only by an ordinary commit (D13, D14; Open Questions 17). | Override |
| ticket-lifecycle-skill | Schema and config change loop | Adding `sync-exemption` / features, raising `requires` and keeping `workflow.labels` mapped are config edits; the skill names them in the loop (D7, D14, D15). | Additive |
| ticket-lifecycle-skill | Base check before a PR | Needs no `--allow-import` in a synced tree; still the only base-comparison check (D13). | Additive |
| ticket-lifecycle-skill | Lifecycle skill content | Hub-only editing, no hand-made issues, pull/push duties, `note --delete`, outdated-tools remedy (D15). | Additive |
| ticket-lifecycle-skill | Openspec lifecycle mapping | `tix new` mints the GitHub issue online; closing-keyword limits, mentions instead (D15; G10). | Override |
| ticket-lifecycle-skill | Merge and follow-up procedure | No renumber follow-ups; whoever merges runs `tix push`; pull at start of work; conflict loop (D9, D15). | Override |

## Remote losses

**Hub keeps, GitHub cannot round-trip:**
- Local author of hub-written events and comments: GitHub author = token holder, attribution line only (G15).
- Event history: pushed changes appear with push time; hub timestamps cannot be backdated (G14). Remote history is timeline-based, hub history is `events.jsonl`.
- Themes, claims, change links (`ticket:` ↔ openspec change), relation directions other than parent/child, blocks, duplicates (G1, G2).
- `rank` order: org number field or nothing (G4, G6); order may not round-trip.
- Resolutions beyond Done/Not planned/Duplicate; `blocked` travels as relation/label only (G2, G5).
- Policy warnings (`move-backward`, `reason-missing`, `duplicate-target-missing`) and the `claim` / `next` backward refusal (`move-backward` unless `--backward`): `tix`-local only; GitHub moves never produce them (G5).
- Attachment bytes: links only, Gitea images do not render inline (G9/G11).
- Comment edits: open (Open Questions 9); until then remote edits are reported, not applied.
- Hierarchy beyond GitHub limits (G1).
- Body above 65,536 characters (G9): pushed truncated with a link to the hub copy.

**Jira imported once (judo-ng importer, not `tix`):** losses of the import (ADF → Markdown, link-type collapse, J8, J9) are owned by `sync-github-issues`; nothing flows between Jira and the hub after the import.

## Risks / Trade-offs

- **Preview APIs (G4, G5):** status and issue-field writes are preview and may change; the connector isolates them behind one module and a contract test against recorded responses.
- **Timeline coverage:** the base needs a remote event per change; fields GitHub records without events (UNVERIFIED: body edits, org issue fields, dependencies) fall back to value comparison with derived ids, which loses intermediate states (Open Questions 2).
- **Echo noise:** every pushed change returns as one no-op `src: github` line, roughly doubling events for synced fields; history views collapse them (Open Questions 6).
- **Base by remote time:** concurrent pulls on branches can leave older `src` events after newer ones in file order; `tix resolve` reports the stale ones (Open Questions 4).
- **No runner:** freshness depends on people running pull and push; a forgotten push leaves GitHub stale until the next push by anyone; mitigated by the skill, `pull-stale` warnings and push comparing all tickets against their base (D16).
- **Many writers to GitHub:** every pushing user is a writer; lost updates are narrowed to one read→write window per issue and detected afterwards (`remote-raced`), not prevented (D16).
- **Per-user tokens:** every pushing user needs a GitHub token for the sync repo; a leaked token reaches only that repo's issues.
- **Variant A offline gap:** `tix new` fails offline; orphan issues if a branch is abandoned.
- **GitHub auto-moves (G5)** produce moves not authored by humans; a pulled auto-move may fight a hub `claim` for one run.
- **Echo:** stored, not suppressed (D5): it is the agreement record, independent of which login pushed.
- **Hidden markers in bodies/comments** are visible to GitHub editors; deleting one makes the comment a new pulled comment.
- **Wrapper run-time npm fetch** adds a supply-chain surface (Open Questions 12).
- **Layered on a shipped base:** the override points in "Base interaction points" change behaviour that base-only tools already have; how that is shipped is open (Open Questions 17).

## Migration Plan

1. `ticket-handler-cli`, `add-ticket-api` and `add-ticket-common-format` are complete and shipped; this change starts after that.
2. `add-ticket-common-format-two-way-sync`: `requires`/`features`, tombstone op, `src` rules (including no-op `src` events, Open Questions 1), derived event ids.
3. This companion, as a layer on the shipped CLI: compatibility mechanism (D14) first, then the sync-independent parts (tombstones, `feature`), then `tix pull`/`tix push`/`tix status`/`tix resolve --sync` (GitHub). Delivery of the override points follows the answer to Open Questions 17.
4. `add-ticket-handling-tool-two-way-sync` and `add-ticket-boardui-two-way-sync` after `tix-api` runs the compatibility check (D14).
5. judo-ng `sync-github-issues`: one-time Jira import, JNG frozen; create the sync repo and issues `#1…#6470` with placeholders; `tix init --prefix JNG --sync-repo <owner/name>`; set the first GitHub-side base (Open Questions 15); then `tix push --dry-run` and `tix pull --dry-run` to check for zero differences.
6. Rollback: stop running pull/push; hub files stay valid because features are classified (`ro`/`compat`); pulled events stay as ordinary history.

## Open Questions

Decided earlier and removed from this list: workflow transitions and reason marking (free workflow, base; D7); Jira pull connector and Jira/GitHub minting race (one-time import, S2, D11); snapshot ref (replaced by pulled events as the base, D1, D4).

1. **Format, pulled-event base:** does every `src` event carry the field's new value (`move.to`, `assign`, `edit` values, `link` target), the body as a hash on `src` `edit` events, and is a `src` event equal to the folded value a valid no-op for every op, not only `move`? (D4, D5; owned by `add-ticket-common-format-two-way-sync`.)
2. **Timeline coverage (UNVERIFIED):** do body edits (`userContentEdits`), org issue fields, dependencies and the Duplicate target produce remote events with ids? Fields without them fall back to value comparison. (D4, D7.)
3. **Agreement points:** is "newest new remote event whose value the hub field held since the base" precise enough, and how are A→B→A hub histories handled? (D4.)
4. **Stale pulled events after a branch merge:** report-only (current), or should fold order for `src` events follow remote time? (D4.)
5. List fields (`labels`, `components`, `fix_versions`, …) conflict as whole values: should the format emit them one item per line so additions on both sides merge? Per-field automatic policies are rejected. (D4.)
6. Echo display: should history views, the board and kb collapse no-op `src` events, and is that a format-level flag or a reader rule? (D5.)
7. Sync repo binding: clone-local `git config tix.github.repo` / `TIX_SYNC_REPO` (current), or a shared binding (which would change S6)? (D3, D13.)
8. ~~Key variant A or B?~~ **Decided:** A only (D9). Still open: how long may a hub-origin issue stay an orphan before it is reported or closed, and how does `tix new` allocate keys in a tree without a sync repo?
9. Remote comment edits: apply as an `edit`-style comment event, or ignore and report? Hub-side edits? (S5, D10.)
10. How does `validate` identify the sync identity for the exemption? (D6, format-owned.)
11. Exit code and `--json` code for `tools-outdated`: reuse the validation exit class or a new documented code?
12. May the wrapper fetch a tool version from npm at run time, or is it report-only? (D14, round 5 Q1.) The base has no version in the tree and only warns (base Open Questions 36, 37), so the wrapper is an override to confirm: keep the wrapper, or drop it and report only?
13. Is the 24 h `pull-stale` threshold right, and should it be configurable (outside `config.yaml`, S6)?
14. Should `tix push` also be allowed from a release or hotfix branch that merges into the default branch later, or strictly from the default branch only (D1)?
15. ~~First GitHub-side base for the 6,470 imported tickets?~~ **Decided** (judo-ng `sync-github-issues` D7, open question 11): the bulk procedure creates the issues with full content, so the base is the imported `src: jira` values until a baseline `tix pull` stores the creation's echo events. (D11.)
16. Stub edited on GitHub before its PR merges (variant A): pull ignores the stub until the folder is on the base, so the first push would overwrite the edit; report `remote-conflict` instead? (D9; judo-ng open question 18.)
17. **Shipping the sync layer on a shipped base (open, not decided):** the base is published before this layer, so the override points in "Base interaction points" (key allocation, renumbering, tombstone-aware resolve, `src`-exempt validation, `workflow.labels` checks, import flag, `requires` in the tree, lifecycle mapping and merge procedure, compatibility check in the write path) change behaviour base-only tools already have. The base has no schema or format versioning and never refreshes a tree's repo-owned schemas. How is that delivered: an ordinary schema and config edit per tree (base change loop), a major version of `tix`, or a flag that enables the layer per tree? Feature classes (D14) cannot stop a base-only `tix`, because it does not know them. Do `requires` and the classes stay at all on a base without versions (`add-ticket-common-format-two-way-sync` Open Questions 11, 12)? What happens to a base-only `tix` (renumbering, resolving, validating) on a synced tree? (D9, D10, D13, D14, D15.)
18. **`tix` writes to `config.yaml`:** base `tix` never writes `config.yaml` after the first scaffold. `tix feature enable` (also implicit, e.g. the first `tix note --delete`) and `tix init --sync-repo` on an existing tree would write `features:` / `requires` there. Keep the implicit enable, make it report-only (a user adds the feature by hand), or enable every sync feature once at `init --sync-repo` time? (D13, D14.)
19. **Skipped config check:** under `compat` and `ro`, reads continue on a parsed `config.yaml` whose check failed (D14 table). Is that safe for the board, whose columns come from that config, or should list stop there?
