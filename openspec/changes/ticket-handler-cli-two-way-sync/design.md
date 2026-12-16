# Design — ticket-handler-cli-two-way-sync (two-way sync version of `ticket-handler-cli`)

## Context

This is a **design-only companion**: no proposal, no specs, no tasks. It records how `ticket-handler-cli` (specs `ticket-cli` 62 requirements, `ticket-lifecycle-skill` 4, `ticket-repo-setup` 10; `docs/local-ticket-cycle.md`) would have to change if tickets were synchronised with GitHub Issues. Nothing in the original change, in `docs/`, or in any other openspec change is edited. Sources: `/tmp/gh-issues-research/` round 1 `C-ticket-handler-cli.md` (GitHub as record), round 2 `C-ticket-handler-cli-sync.md` (KEEP/EXTEND/CONFLICT/REMOTE-LOSS), `CONTEXT-SYNC.md` (J1–J9, P1, rounds 3–5), `CONTEXT.md` (G1–G18).

Scenario in one paragraph. **S1** `tickets/` in git stays the hub and system of record (ticket-common format, `tix`, kb, board); a sync tool connects it hub-and-spoke to remotes, which never sync with each other. **S2** Hub changes are pushed only to GitHub Issues; Jira (JNG) is pulled until the freeze, which stays possible; after it the last pull is the final import. **S3** Hub key `JNG-<N>` ↔ issue `#N` of a private sync repo created in key order with placeholders for gaps; new keys by variant A (mint online) or B (provisional key, renamed after push). **S4** The hub workflow takes the GitHub statuses. **S5** Comment deletion via tombstone. **S6** No sync key in `config.yaml`. **S7** `requires` + `features` (compat/ro/incompat) version handling. **S8** No sync runner: users pull from and push to GitHub themselves (`tix pull` on any branch, `tix push` from the default branch by whoever merges), like a git remote; a shared snapshot ref `tix/github` is the merge base; conflicts are resolved by the user as in a branch merge; mapped-value comparison, deterministic event ids, value-based echo suppression, rate-limit pacing. **S9** Attachments stay on Gitea (links only on GitHub). **S10** A standing sync exemption replaces `allowImport`.

This companion owns **the sync commands** (`tix pull`, `tix push`, `tix status`, snapshot refs, GitHub connector, Jira pull connector), key allocation and the removal of renumbering, workflow enforcement/claim/next, comment deletion and tombstone-aware resolve, `tix feature` and the outdated-tool checks, the CI workflow (validation only) and `tix init`, and the lifecycle skill mapping. Format-level rules (key pattern, event ops and ids, config keys, feature catalogue, diagnostics) belong to `add-ticket-common-format-two-way-sync`; the search tool to `add-ticket-handling-tool-two-way-sync`; the board to `add-ticket-boardui-two-way-sync`; the importer and cutover to judo-ng `sync-github-issues`.

## Goals / Non-Goals

**Goals**
- Specify `tix pull` and `tix push` so users can move changes both ways between the repo's `tickets/` and GitHub Issues (and pull from Jira until the freeze), the way git moves commits between a clone and a remote: GitHub → any branch by `tix pull`, develop → GitHub by `tix push`, develop ↔ clones by ordinary git. Every hub write goes through the **same single write path** as every other command.
- Concurrent edits on GitHub and in `tickets/` merge like two git branches: same rules as `tix resolve`, conflicts resolved by the user, never decided silently by a policy.
- Mitigate every weakness a non-git remote adds (D16).
- Keep the file-based hub model: lock, journal, derived files, `tix resolve`, LFS attachments are unchanged except where a decision below says otherwise.
- Remove what GitHub numbering makes obsolete (renumbering, key reservation) and add what the new remote makes necessary (tombstones, workflow exemption, outdated-tool checks).
- Keep the Jira freeze possible: no code path in `tix` writes to Jira (S2).

**Non-Goals**
- No Jira writes, no Jira transition planner, no Markdown→ADF conversion, no leak guard towards JNG (S2; J2–J5, J8 drop out).
- No GitHub-as-record mode (round 1 is superseded: `gh`-wrapper CLI, no files).
- No format rules (owned by `add-ticket-common-format-two-way-sync`), no importer logic (`sync-github-issues`).
- No webhook receiver, hosted service or CI sync job (S8): nothing syncs unless a user runs `tix pull` / `tix push`.
- No automatic conflict policy (remote wins, hub wins, latest wins).
- Not changing git semantics for user branches: `tix` never commits on or pushes a user branch. Its only commits are snapshot commits on `tix/github` (and `tix/jira`), and the only ref it pushes is that snapshot ref (D1).

## Decisions

### D1 — `tix pull` / `tix push`: GitHub as a remote, a snapshot ref as the merge base (S1, S8)
- **Surface:** `tix pull [--remote github|jira] [--keys K,…] [--skip K,…] [--dry-run] --json`, `tix push [--keys K,…] [--dry-run] --json`, `tix status --json` (ahead/behind GitHub, open conflicts, unpushed tickets, snapshot age). There is no `tix sync` and no CI runner. Credentials come from env (`TIX_GITHUB_TOKEN`) or `gh auth token`, never arguments (S6; "Safe subprocess and file handling"); each user uses their own token, scoped to issues of the sync repo.
- **Directions:** develop ↔ clones by ordinary git (unchanged); GitHub → any branch by `tix pull`; develop → GitHub by `tix push`. Any user may run both.
- **Snapshot ref `tix/github`:** a branch in origin holding a linear chain of snapshot commits. Each snapshot's `tickets/` tree is the state both sides last agreed on: the previous snapshot plus GitHub's changes (written by pull) or plus the values confirmed on GitHub (written by push). Hub-only content (D12) is never changed by a snapshot. Every snapshot commit carries the trailer `Tix-Sync: github <repo-url>`. A snapshot is a pure function of (previous snapshot, GitHub state read), so two users building it produce the same tree.
- **`tix pull`:** (1) `git fetch` `tix/github`; (2) read GitHub (D4); (3) build the next snapshot commit on the tip with `git commit-tree` (no working tree, no lock); (4) update `tix/github` in origin with a lease, retrying on rejection by rebuilding on the new tip (D16); (5) under the lock, merge `tix/github` into the current branch with the `tix resolve` rules (events, comments, attachment rows unioned by id; static fields three-way; derived files rebuilt); (6) leave the merge for the user to commit, with `MERGE_MSG` prepared as `chore(tickets): pull github`. Conflicts are reported like `tix resolve` (`conflict`, per ticket and field) and resolved by the user by editing `ticket.md` and re-running `tix resolve`. On a protected default branch the user pulls on a branch and opens a PR, like any ticket change.
- **`tix push`:** run by **whoever merges** a PR into the default branch. Preconditions: on the default branch, `tickets/` clean, `HEAD` equal to `origin/<default>` after a fetch, tool version satisfies `requires` (D14); otherwise `usage` / `tools-outdated` and nothing is sent. Per ticket and mapped field, three-way: base = the newest snapshot that is an ancestor of `HEAD`, ours = `HEAD`, theirs = GitHub now. Changed only on ours → sent; changed only on theirs → not sent (it is a pull); changed on both to different values → skipped, reported `remote-conflict` ("run `tix pull`"), other fields and tickets continue. Confirmed writes are then recorded as a new snapshot on the tip of `tix/github` (lease, rebuild on rejection).
- **Commits:** `tix` commits only snapshot commits, only on `tix/github` / `tix/jira`, and pushes only those refs. It never commits on or pushes a user branch; the pull merge is committed by the user.
- Pull and push are clients of the single write path (batch API, both relation ends, re-derive, journal); they never write ticket files directly. Both are refused in `--root` mode (`usage`).
- Rationale: S8. Correctness comes from the snapshot as merge base, deterministic ids and union merge (D5), not from the clone-local lock. A reported conflict cannot be forgotten: the snapshot only advances by what was really merged or pushed, so the next pull or push sees the same conflict again until a user resolves it.

### D2 — Run phases keep the network outside the lock (S8; G7)
- **Pull:** fetch ref and read GitHub (no lock) → build snapshot (no lock, object store only) → update ref with lease (no lock) → merge into the working tree and re-derive (short lock) → report.
- **Push:** fetch, check preconditions, plan (no lock) → per issue: re-read, compare, write (paced, D8, D16) → build snapshot from the confirmed writes only → update ref with lease. No hub file is written by push.
- Order: GitHub writes before the snapshot. If push stops between the two (crash, lease lost, network), GitHub holds the value and develop holds the same value; the next pull sees both sides changed to the same value, a clean merge, so nothing is lost or duplicated. No persisted write queue (D8).

### D3 — GitHub connector: mapping, ids, no external-id field (S3, S4, S6; G1–G5, G13–G16)
- Ticket ↔ issue: issue number = the numeric part of the hub key in the dedicated sync repo (D9). No `external` field, no mapping file. `owner/name` of the sync repo is read from the `Tix-Sync` trailer of the `tix/github` tip (shared through origin; the root snapshot is written by `tix init --sync-repo`, D13), overridable by `TIX_SYNC_REPO`; never from `config.yaml` (S6).
- Field mapping (hub → GitHub): `title`→title, body→body (+ footer line with the hub key and the repo path of the ticket), `type`→issue type (G3), `priority`/`rank`/`fix-version`/`component`→org issue fields where they exist else labels (G4, G17), status→issue status via `workflow.labels` display-name match (G5, D7), `assignee`→assignee (via `people` alias, G15), `labels`→labels, `parent`→sub-issue parent (G1), `blocks`/`blocked-by`→dependencies (G2), `duplicates`→status Duplicate with target.
- Everything else stays hub-only (D12): themes, `relates`/other relation directions, change links, claims, resolutions beyond the three close states.
- Status writes use `gh api` / GraphQL `setIssueStatus`; `gh` 2.104 has no flag (G5). Preview APIs are a risk (Risks).
- Issues labelled `placeholder` (created by `sync-github-issues` for key gaps, S3) are ignored both ways.
- Rationale: S3/S6 forbid per-ticket sync state in the tree; deriving the id from the key makes the mapping stateless.

### D4 — Pull derives events from remote history; push compares mapped values (S8; G14, G16, J3)
- **Pull, snapshot content:** for each issue changed since the snapshot's `at` (listing with `since`, overlap window D16), the snapshot gets GitHub's current mapped values in `ticket.md` (static fields, canonical emitter) and the remote timeline events (`closed`, `reopened`, `assigned`, `labeled`, `renamed`, `typed`, status and field changes, `cross-referenced`; G14) and comments as hub events (`move`, `edit`, `assign`, `link`, comment) with `src: github`, the remote timestamp and a deterministic id (D5). Body edits are not in the timeline (UNVERIFIED): the body is compared with the snapshot's after normalisation (D16) and a difference becomes an `edit` event.
- **Merge on pull:** the snapshot is merged like a branch (`tix resolve` rules, original "Merge resolution"): events union by id and fold in order; a static field changed on one side since the merge base takes that side; changed on both to different values is a git conflict in `ticket.md` that the **user** resolves. Status and assignee are events: concurrent changes both stay and fold by time; a branch move left stale by a pulled move is reported by `tix resolve` ("Resolve reports stale branch events") and the user decides (keep with a new move, or drop).
- **Push:** per mapped field three-way against the newest snapshot that is an ancestor of `HEAD` (D1); only differences are sent. Schema versions, feature names and file diffs never reach GitHub, so lazy upgrades and `tix feature enable` cause no writes (S7, round 5 D6).
- **No automatic conflict policy.** No side and no timestamp wins a static-field conflict: pull leaves it to the user, push skips it with `remote-conflict`. The conflict stays until resolved because the base only advances by merged or pushed values (D1).
- **List fields** (`labels`, `components`, `fix_versions`, …) merge as whole values like other static fields (format rule), so concurrent additions on both sides are a conflict the user resolves; whether the format should emit them so git can merge them line-wise is open (Open Questions 1).

### D5 — Deterministic ids and echo suppression (S8; G14, G15)
- Hub event ids for remote events are a pure function of the remote id: the same remote change appended by two clones, a re-run or a laptop dry-run gets the same id, so `tix resolve`'s union by id dedupes (original "Merge resolution"). Remote events without an id (body/field comparison) derive it from `(issue id, field, new value, remote updated_at)`. The exact id patterns belong to `add-ticket-common-format-two-way-sync`.
- Hub comments pushed to GitHub carry a hidden marker `<!-- tix:<hub-comment-id> -->` and, when the hub author is not the pushing user, an attribution first line ("<person> via tix"); the marker maps hub comment ↔ GitHub comment id for later delete/edit and for suppressing the echo. G15: the GitHub author is the pushing user.
- **Echo suppression, value-based:** push records the values it wrote in the next snapshot (D1), so the next pull sees no difference for them. A remote timeline event becomes a hub event only when the field's GitHub value differs from the tip snapshot's value; a pushed change therefore never returns as a pulled event, whoever pushed it. Marker comments are matched by marker, never pulled as new comments. No login- or Date-header heuristics (J3 is Jira-only and pull-only here).
- Rationale: S8. The marker is remote-side data, so S6 holds.

### D6 — Sync identity and exemption (S8, S10; G15)
- Actor of every synced event = the configured sync bot (a `people` bot entry, original D6 "configured bot"); `by` = the remote author mapped through `people` aliases (GitHub login, and the Jira account for Jira pulls). Unmapped login: `by` falls back to the bot, the comment body gets the line "GitHub user <login>:" and the result lists `warnings[unmapped-author]`; original D6 (`@`/unknown rejected) is unchanged for local writes.
- Outbound: the GitHub author is the user running `tix push` with their own token (G15); the hub author of a change made by someone else is kept only in the attribution line (Remote losses). The sync bot is a logical identity for pulled events, not an account or token.
- Sync writes events with `src: github|jira`. The standing exemption (S10, feature `sync-exemption`, class `ro`) lets such events by the sync identity be appended to any folder on the base, create folders, and move without a configured transition. How `validate` recognises the sync identity (a flag on the bot's `people` entry?) is a format decision (Open Questions 6).
- Replaces `--allow-import` and the `tix-import` PR label (D13).

### D7 — Workflow with GitHub statuses (S4; G5)
- Template states: `backlog`, `todo` (cat `todo`), `in-progress`, `in-review` (cat `in-progress`), `done`, `not-planned`, `duplicate` (cat `done`); `workflow.initial: backlog`; `workflow.labels` hold GitHub display names for 1:1 matching. `cancelled` → `not-planned` by recorded rename; `tested`/`blocked` retired or hub-only (pushed as Done/In progress + label). The data definitions belong to `add-ticket-common-format-two-way-sync`; the CLI consumes them.
- **Enforcement (rewrite):** `tix move` enforces `config.yaml` transitions for local actors. Sync-origin moves (`src` set, sync identity) are accepted without a transition (S10, G5: GitHub allows every move) and are stored with `from` = the hub's folded status at append time, so a stale remote `from` never fails. Whether the template transition set is instead fully connected is open (Open Questions 2); the CLI code path (exemption for `src`) is needed either way for `ro` feature `sync-exemption`.
- **Start state:** `claim` moves a ticket to the explicit `workflow.start` (new config key, default `in-progress`); the "unique in-progress-category state reachable from initial" rule is dropped because `in-progress` and `in-review` are both in-progress category. `claim` moves from `backlog` or `todo`.
- **Ready state:** `tix next` picks from `workflow.ready` (default `todo`), not `workflow.initial` (`backlog`); unset → falls back to initial with a warning.
- **Terminal reason:** "a move into a terminal state requires `--reason`" no longer identifies any state once reopen is allowed. A per-state "reason required" marker for `not-planned` and `duplicate` comes from the format (Open Questions 3). Pulled moves never require a reason (the remote has none).
- **Duplicate:** `tix move KEY duplicate` requires `--of OTHER` and writes the `duplicates` link in the same transaction (error `duplicate-target-required` otherwise). A pulled Duplicate without a resolvable target is accepted and reported by `validate` as a warning (UNVERIFIED: whether the status change exposes the target).
- **Assignee race:** GitHub moves an assigned issue to Todo (G5). Push orders assignee before status and re-reads the issue after both writes; a pulled auto-move is an ordinary `src: github` move.

### D8 — Rate limits without a persisted queue (S8; G7)
- Push is a paced queue: ≤ 60 content writes/min and a budget of 400/h per user token (below G7's 80/min, 500/h); `Retry-After` and secondary-limit responses pause the queue. When the budget is spent the push ends with `result.deferred` and exit 0, after recording a snapshot of what was confirmed; the next `tix push` recomputes the remaining differences from the three-way comparison (D4). No queue file, so no state to corrupt.
- Each user pushes with their own token: a fine-grained PAT with Issues read/write on the sync repo only, or `gh auth token` (G7: an Actions `GITHUB_TOKEN` cannot reach the separate sync repo, and no CI token is used). Read calls use the 5,000/h user quota; a full scan of ~6,500 issues is a few dozen list calls.
- Bulk creation of issues in key order (initial 6,470 + placeholders) uses the same queue; the procedure is owned by `sync-github-issues`.
- Error codes: `remote-auth`, `rate-limited`, `remote-unavailable`, `remote-conflict` added to the `--json` error catalogue; partial success is reported per ticket and per remote (`pulled`, `pushed`, `skipped`, `conflicted`, `deferred`).

### D9 — Key allocation: variants A and B; renumbering removed (S3; G13, J1)
- **Both variants:** the key number equals the issue number in the sync repo. Because issue numbers are unique and never reused, key collisions cannot arise from two branches (A) or are made impossible by random provisional keys (B). Therefore **the base-ref/worktree scan, the key reservation file `<git-common-dir>/tix/keys`, and `tix resolve` renumbering (`K′`) are removed**. `validate --base` keeps a plain collision check as a safety net (it should never fire).
- **A — mint online:** `tix new` creates the issue first (title only, plus body marker `<!-- tix:origin=hub -->`), takes `N`, writes `JNG-N`. Needs network and `TIX_GITHUB_TOKEN`; offline → `remote-unavailable`, nothing written. Pull ignores issues with the origin marker until their folder exists on the base (otherwise a feature-branch ticket would be created a second time by pull); the next push replaces the body and drops the marker. An issue whose branch never merges stays an orphan, reported by `tix status` after 14 days (Open Questions 4).
- **B — provisional key:** `tix new` writes `JNG-<provisional>` (pattern owned by the format; feature `provisional-keys`, class `incompat`, S7). `tix push` creates the issue with a body marker `<!-- tix:key=<provisional> -->` (idempotency: a re-run adopts the existing issue) and records the rename in its snapshot; the rename reaches develop through the next `tix pull` merge (a PR like any other), which **renames the folder** to `JNG-<N>`: rewrites the key in `relations.md` of every referencing folder, `events.jsonl` link targets, attachment paths; reports branch, PR and proposal `ticket:` follow-ups it cannot do (what `resolve` renumbering reported before). Allowed only for the sync identity on a provisional folder already on the base (format change).
- A vs B is open (Open Questions 4). Cost A: online `new`, issue before ticket. Cost B: incompat feature, rename step, broken references in branches and openspec proposals, board sees remove+add.
- **Jira-minted keys until the freeze (J1):** a pulled Jira ticket keeps its Jira key `JNG-M`. If the sync repo already has an issue `#M` that is not the placeholder for it (a hub-minted ticket took that number), the pull fails closed for that ticket with `key-conflict`. Avoiding it needs Jira to stop minting once GitHub minting starts (Open Questions 7).

### D10 — Comment deletion and tombstone-aware resolve (S5; G14)
- New command `tix note --delete KEY <comment-id> [--reason …]` appends a tombstone event (op name owned by the format; working name `uncomment`) and re-derives `comments.md`. The deleted id is never reused. Deleting a comment id that is unknown or already tombstoned is `not-found` / idempotent no-op.
- `tix resolve` unions comments by id and then drops tombstoned ids; a comment deleted on either side stays deleted. The "existing comments never change" rule stays for edits (S5: edits open, Open Questions 5).
- Sync: a remote comment that disappears from a GitHub listing (comment carries `src: github` id or hub marker) becomes a tombstone (`src: github`); hub-side deletion deletes the GitHub comment (via marker). Deleting the last use is irrelevant to the feature: the first tombstone enables `comment-tombstones` (class `ro`).
- Attachment rows referenced only by a deleted comment become unreferenced: `validate` warns (format rule), the Gitea file stays (immutable, S9).

### D11 — Jira pull connector until the freeze (S2; J1–J9)
- `tix pull --remote jira` is read-only towards Jira: JQL `updated >= <cursor>` works anonymously (J5, J7); no token needed, no webhook. Its snapshots live on `tix/jira`, merged like `tix/github`; there is no Jira push. It maps issues, changelog (paged, J3), comments and attachments metadata to hub events with `src: jira` and deterministic ids (Jira history/comment ids).
- ADF → Markdown only (J8, lossy direction is acceptable because Jira is never written). The mapping tables (status, relation, priority) are the importer's; whether the Node connector re-implements the Python importer or the importer is rerun until the freeze is open (Open Questions 8).
- Pulled Jira changes flow on to GitHub through the normal push (Jira → hub → GitHub); Jira never sees them.
- **Freeze (S2):** after JNG is frozen nobody runs `tix pull --remote jira`; the last pull is the final import, and a final `tix/jira` snapshot with the trailer `Tix-Sync: jira <url> frozen` makes later Jira pulls refuse with `usage`. No Jira write function exists in `tix`, so no code change is needed at the freeze. The CI `--allow-import` mechanism is superseded (S10).
- Cursor: Jira `updated` timestamp in the `tix/jira` snapshot trailer (`Tix-Sync-At: <ts>`); losing it means a full JQL scan.

### D12 — Remote losses are explicit, not silent (S9; G1, G2, G5, G11, G14)
- Fields without a GitHub equivalent stay in the hub and are never pushed (listed in Remote losses). The planner prints them once per run as `unmapped` info, not as warnings.
- Attachments: push writes a link row (Gitea URL, sha256, size) into the issue body; no upload (G11). Remote-added files (GitHub user-attachments, Jira attachments before freeze) are downloaded by the pulling user's `tix`, staged to Gitea LFS through `tix attach`, and referenced in the hub; size, host allowlist and content scan apply (original "Fetch input checks", "Attachments"). A file that cannot be downloaded without a user session stays an external-URL row (UNVERIFIED).
- Remote deletes: `issues deleted` or `transferred` (G16) never deletes a hub folder; the ticket is reported `remote-gone` and no longer pushed.

### D13 — CI workflow: validate and reindex only; no sync job (S7, S8, S10; G7)
`templates/github-workflow.yml` renders two jobs; CI never talks to GitHub Issues or Jira:
- **`validate`** (pull_request): installs exactly `requires.ticket-cycle` read from `config.yaml` by a generated step (so CI is never an outdated reader); runs `tix validate --base …`. The `tix-import` label and `--allow-import` are removed (S10).
- **`reindex`** (push to default, `paths: tickets/**`): unchanged. Pull merges are ordinary commits reaching develop by PR.
- `tix init --sync-repo <owner/name>` creates the root snapshot of `tix/github` (the current `tickets/` tree, trailer `Tix-Sync: github <repo-url>`) and pushes it; `--jira-project JNG` does the same for `tix/jira`. Nothing about sync goes into `config.yaml` or the workflow (S6). Re-running `init` never moves an existing snapshot ref.
- Recommended repository settings (documented, not generated): protect `tix/github` / `tix/jira` against deletion and force-push; restrict who may push them to the people who run `tix pull`/`tix push`.

### D14 — Version handling in the CLI (S7; round 5 D1–D6)
- **Check first:** every command calls the format core's `checkCompatibility(config)` before reading or writing, and applies the D4 matrix of round 5: normal; notice for unknown `compat`; read-only with refusal of writes under unknown `ro`; error under unknown `incompat`.
- **Error:** code `tools-outdated`, message "tools outdated, tickets cannot be shown correctly; update to ≥ X" (reads, unknown `incompat`) or "tools outdated, update to ≥ X before changing tickets" (writes under `ro`), naming `requires.ticket-cycle` and the update command. Exit code: the existing validation class (2) or a new documented code (Open Questions 9).
- **`tix feature list|enable <name>|disable <name>`:** `enable` writes the feature into `features:` and raises `requires` in the same commit as the first file that uses it (also implicit from the command that needs it, e.g. `tix note --delete`). `disable` checks that no file or history uses it. List shows class and whether the running tool knows it.
- **Writers emit the oldest version that fits** (lazy upgrade); unknown `compat` keys are preserved verbatim by the canonical emitter.
- **Wrapper:** `bin/tix.mjs` resolves `requires.ticket-cycle` first; when its own version is lower and wrapper mode is on, it re-executes the required version (npx-style); otherwise it reports. Run-time fetch from npm is open (Open Questions 10). CI validation pins exactly; the wrapper is for the laptops that pull and push.
- **Pull/push:** pull allowed for `compat` and `ro` unknown features; push refused for affected tickets and reported; never pushes a value it cannot interpret. Snapshot building also refuses under unknown `ro`/`incompat` features, so an outdated tool cannot write a wrong snapshot (D16).
- **`tix migrate`:** stays a checked no-op; a tree-wide `@N` bump remains only for changes no feature class can describe.
- **Timing:** the mechanism is baked into `@1` before first publication (no task of any original change is implemented), so no `@2` retrofit is needed.

### D15 — Lifecycle skill (S1, S3, S4)
Mapping changes: propose → `tix new` (A: needs network; B: provisional key until sync) + `link --change`; apply → `claim` (to `workflow.start`); PR → `link --pr` + `move in-review`; archive → relink + `move done` (resolution note only if the format keeps `resolution`); cancel → `move not-planned --reason`; duplicate → `move duplicate --of`. Closing keywords `Fixes <owner>/<sync-repo>#N` only close on PRs to the default branch (G10; submodules default to develop), so the skill uses mentions and relies on `move` instead. Skill teaches: edit the hub only, never create GitHub issues by hand, `tix pull` at the start of work (on a branch) and `tix status` to see drift, **the agent or person that merges a PR into develop runs `tix push` right after the merge**, conflicts from pull are resolved like merge conflicts (edit `ticket.md`, `tix resolve`, commit), `remote-conflict` from push means "pull, resolve, merge, push again", comments can be deleted (`note --delete`), run `tix feature list` on an "outdated tools" error. Merge procedure drops renumber follow-ups (A) or replaces them with post-push rename follow-ups (B).

### D16 — Mitigations for a non-git remote (S8)
GitHub Issues is not a git remote: no history, no atomic or conditional writes, writers outside `tix`. Each weakness and its mitigation:
- **Intermediate remote states are lost** (A→B→A between pulls looks unchanged): timeline events are pulled as events, so status, assignee, label and rename history survives; only the body keeps the last value. Reported as a remote loss, not hidden.
- **Push is not atomic:** per-issue writes in a fixed order (assignee, status, other fields, comments); the snapshot records only confirmed writes; an interrupted push converges on the next push or pull (D2). `result` lists `pushed`, `skipped`, `conflicted`, `deferred` per ticket.
- **Lost updates (no conditional writes on issues):** immediately before writing an issue, push re-reads it and compares `updated_at` and each mapped value with the plan; any change since the plan skips that issue with `remote-conflict`. The remaining window is one read→write round trip; after writing, push re-reads and, if a value differs from what it wrote, reports `remote-raced` and leaves the field out of the snapshot so the next pull treats it as a remote change.
- **Writers outside `tix`:** the snapshot builder maps every remote value or reports it (`unmapped-value`, `unmapped-author`) and never writes an invalid tree; `tix validate` runs over the merge result before the user commits. Unknown labels stay labels; unknown statuses keep the previous status and are reported.
- **Two remotes, no transaction** (GitHub and origin): the snapshot ref is updated only with `--force-with-lease`; on rejection the snapshot is rebuilt on the new tip (deterministic, so retries are safe); GitHub writes are idempotent (value comparison, comment markers, deterministic ids), so a lost ref update makes the next run see "both sides changed to the same value" and merge cleanly.
- **Lossy and normalising conversion:** hub-only fields (D12) are copied from the previous snapshot, never cleared by a pull; body and comment text are compared after normalisation (LF line ends, trailing whitespace, GitHub's own rewrites such as task-list syntax) so GitHub's reformatting is not a change; a round-trip test suite pins mapping → GitHub → mapping as identity for every mapped field.
- **Push bypasses PR review:** push only sends what is already on `origin/<default>` (preconditions D1), so every pushed value went through the normal PR review; push from any other branch is refused.
- **Mixed clocks:** pulled events carry GitHub server time; local events carry the writer's clock. `tix` warns when the local clock differs from the GitHub `Date` header by more than 2 minutes (`clock-skew`); fold order is unchanged, and the stale-move report on merge lets the user, not the clock, decide which status stands.
- **Freshness depends on users:** `tix status` and every `tix` command warn (`snapshot-stale`) when the `tix/github` tip is older than 24 h; the lifecycle skill pulls at the start of work and pushes after every merge (D15). Missed pushes are caught by the next push from anyone, because push compares all tickets changed since the base.
- **Pull listing gaps:** the `since` listing starts 5 minutes before the snapshot's `Tix-Sync-At` to cover clock and eventual-consistency gaps; duplicates are harmless (deterministic ids).
- **Credentials:** per-user fine-grained token, Issues read/write on the sync repo only (D8); never in arguments or logs.
- **Outdated tools:** pull and push run the D14 check first; snapshot building is refused under unknown `ro`/`incompat` features.
- **Hot issues:** a changing issue blocks push only when a mapped field of a ticket being pushed changed; comments and unmapped activity do not block.
- **Large conflicted merges:** one conflict must not hold back other tickets: `tix pull --skip K,…` (or `--keys`) merges the rest and leaves the skipped tickets at their current hub state. A partial merge writes the full snapshot (so the merge base stays a real ancestor) but restores the skipped tickets to ours; `tix pull` records the skipped keys in the merge commit trailer `Tix-Sync-Skipped: K,…`, and the next pull and push treat them as not merged (their base stays the previous snapshot), so the skipped remote change is offered again instead of being lost.
- **Snapshot ref damage:** a missing or rewritten `tix/github` (force-push, deletion) is detected (tip not descending from the last snapshot that `HEAD` merged) and refused with `usage`; `tix init --sync-repo --repair` rebuilds the root from the last merged snapshot.

## Requirement changes to `ticket-handler-cli`

Change kinds: Keep / Extend / Rewrite / Remove / New. Keep rows are listed in one line after the table.

| Spec | Requirement | Change kind | What changes |
|---|---|---|---|
| ticket-cli | Root mode limits | Extend | `pull` and `push` join the commands refused with `--root`. |
| ticket-cli | JSON output contract | Extend | Error codes `remote-auth`, `rate-limited`, `remote-unavailable`, `remote-conflict`, `key-conflict`, `tools-outdated`, `duplicate-target-required`; per-ticket partial-success reporting (D8, D14). |
| ticket-cli | Result shapes | Extend | Schemas for `pull` (`pulled`, `conflicts`, `skipped`, `snapshot`), `push` (`pushed`/`skipped`/`conflicted`/`raced`/`deferred`, `plan`), `status`, `feature list`, `note --delete`. |
| ticket-cli | Single write path | Extend | `pull` merges through the batch API; events carry `src`; deterministic ids; D14 compatibility check runs first; writes refused under unknown `ro`. |
| ticket-cli | Lock artefacts | Rewrite | Key reservation file `<git-common-dir>/tix/keys` removed (D9); lock and claims stay. |
| ticket-cli | Write lock | Extend | Lock is clone-local; remote calls never under it; remote changes applied in short locked batches (D2). |
| ticket-cli | Identity | Extend | Sync bot actor, remote author mapped via `people` aliases, unmapped fallback with warning (D6). |
| ticket-cli | Ticket creation | Rewrite | Variant A: issue created first, key from GitHub; B: provisional key. Initial state `backlog`; `src` on synced creates (D9). |
| ticket-cli | Key allocation | Rewrite | `max+1` over base, tree and reservations replaced by A (GitHub number) or B (provisional key, issue number at sync); `--base`/`TIX_BASE` no longer used for allocation (D9). |
| ticket-cli | Workflow enforcement | Rewrite | Enforce transitions for local actors only; pulled moves exempt; `--reason` rule re-based on a per-state marker; `duplicate` needs `--of`; `cancelled` → `not-planned` (D7). |
| ticket-cli | Corrections in imported folders | Extend | Applies to any folder carrying `src` events from the standing exemption, not only imported folders (D6). |
| ticket-cli | Changing the resolution in place | Rewrite | For GitHub-synced tickets the close reason is a state: change = move between `done`/`not-planned`/`duplicate`; `resolution` stays hub-only detail or derived (format decision). |
| ticket-cli | Import validation flag | Rewrite | One-off `--allow-import` replaced by the standing sync exemption; the flag and `tix-import` label are removed (D6, D13). |
| ticket-cli | Claim and release | Rewrite | Moves to explicit `workflow.start`; from `backlog` or `todo`; assign → Todo auto-move handled (D7). |
| ticket-cli | Release | Extend | Release moves back to `workflow.initial` or `todo`; unassign is pushed only for mapped logins. |
| ticket-cli | Next ticket | Rewrite | Picks from `workflow.ready` (`todo`), not initial (D7). |
| ticket-cli | Links and relations | Extend | `duplicates` required for `duplicate`; only parent/child, blocks/blocked-by, duplicates are pushed (G1, G2); others hub-only (D3). |
| ticket-cli | Missing local link target | Extend | Remote references to issues absent from the hub stay unresolved external refs; B rewrites links to provisional keys on rename (D9). |
| ticket-cli | One-sided link completion | Extend | A remote relation change arrives on one issue; sync emits both hub ends with deterministic ids (D5). |
| ticket-cli | Comments | Extend | Remote comments get deterministic ids, attribution; pushed comments carry the hub marker; themes recomputed on pull (D5). |
| ticket-cli | Comment deletion | New | `tix note --delete KEY <id>` writes a tombstone (D10). |
| ticket-cli | Editing static fields | Extend | Remote edits arrive through the snapshot with `edit` events and remote timestamps; concurrent edits are merge conflicts resolved by the user, no automatic policy (D4). |
| ticket-cli | Reparenting | Extend | Pushed as sub-issue parent; GitHub limits (1 parent, 8 levels, 100 children, G1) reported as `remote-conflict`, hub keeps the tree. |
| ticket-cli | State renames and retirements | Extend | Migration to GitHub statuses (`cancelled`→`not-planned`, retire `tested`/`blocked`, move initial) uses these commands; `retire-state` of the old initial refused until initial is changed (existing rule); rename keeps `workflow.labels` in step (D7). |
| ticket-cli | Workflow edits refused | Extend | Also refused: an edit leaving a state unmapped in `workflow.labels`, or deleting the one named by `workflow.start`/`workflow.ready`. |
| ticket-cli | Resolution renames and retirements | Extend | Resolutions become secondary to the three close states; config edits follow the format decision on `resolution`. |
| ticket-cli | Attachments | Extend | Remote-added files ingested into Gitea LFS via `attach`; push writes a link row only (D12). |
| ticket-cli | Fetch input checks | Extend | Inbound URLs and rows from GitHub/Jira are untrusted: host allowlist, size, path checks (D12). |
| ticket-cli | Merge resolution | Extend | Also merges `tix/github` / `tix/jira` snapshots into any branch (pull); tombstone-aware union (drops tombstoned comment ids); pulled events dedupe by deterministic id; partial merge with skipped keys; renumbering step removed (D1, D5, D9, D10, D16). |
| ticket-cli | Resolve reports stale branch events | Extend | Branch moves older than a pulled `src` move on the base are reported as stale (D7). |
| ticket-cli | Resolve event remedies | Extend | `--drop-event` on a `src` event is refused unless a tombstone/ack stops the next pull from re-adding it; `--reid` unchanged. |
| ticket-cli | Key collision renumbering | Remove | No renumbering: A cannot collide, B uses random provisional keys; reservation, `K′`, follow-ups for branch/PR/proposal at merge are gone (D9). B's post-push rename is the New row below. |
| ticket-cli | Validation entry point | Extend | Adds compatibility check (`tools-outdated`, feature class mismatch), sync-identity exemption, plain collision check as safety net (D9, D14). |
| ticket-cli | Safe subprocess and file handling | Extend | Remote text untrusted (YAML-safe, no path traversal); tokens only via env, never in args or logs (D1). |
| ticket-cli | Time limit under the lock | Extend | No remote call ever runs under the lock (D2). |
| ticket-cli | Write confinement | Extend | Local-write confinement unchanged; git writes limited to snapshot commits and the `tix/github`/`tix/jira` refs; remote boundary: only the configured sync repo, push only from the default branch, no Jira write function (D1, D11). |
| ticket-cli | Performance budgets | Extend | Network phases of `pull`/`push` are excluded from local budgets (rate limits, D8); the merge phase keeps the `resolve` budget. |
| ticket-cli | Validation of event dates and LFS configuration | Extend | Remote event timestamps may be old; the clamp exempts `src` events (D4). |
| ticket-cli | `tix pull` command | New | Fetch, deterministic snapshot on `tix/github`, lease update, merge into the current branch with `resolve` rules, user commits (D1, D2, D4). |
| ticket-cli | `tix push` command | New | Default branch only, up to date with origin, three-way per field against the merged snapshot, re-read before write, snapshot of confirmed writes (D1, D2, D16). |
| ticket-cli | `tix status` command | New | Ahead/behind GitHub, open conflicts, skipped keys, unpushed tickets, snapshot age, clock skew (D1, D16). |
| ticket-cli | Snapshot refs | New | `tix/github`/`tix/jira` layout, trailers (`Tix-Sync`, `Tix-Sync-At`, `Tix-Sync-Skipped`), determinism, lease and rebuild, damage detection (D1, D16). |
| ticket-cli | GitHub connector | New | Field mapping, id derivation, placeholders skipped, status via `gh api` (D3). |
| ticket-cli | Jira pull connector | New | Read-only JQL pull until the freeze; no Jira write function (D11). |
| ticket-cli | Sync echo suppression and deterministic ids | New | Value-based echo suppression via snapshots, comment markers; id derivation (D5). |
| ticket-cli | Sync conflict reporting | New | Pull: merge conflicts per ticket and field; push: `remote-conflict` / `remote-raced` per field; conflicts persist until resolved (D4, D16). |
| ticket-cli | Non-git remote mitigations | New | Normalisation, round-trip identity, clock-skew and stale-snapshot warnings, listing overlap, hot-issue rule (D16). |
| ticket-cli | Sync rate limiting | New | Paced queue, budget, no persisted queue, `deferred` (D8). |
| ticket-cli | Remote-originated attachments | New | Ingest into Gitea LFS (D12). |
| ticket-cli | Remote deletion handling | New | `remote-gone`, comment tombstones from remote deletes (D10, D12). |
| ticket-cli | Provisional key rename (variant B) | New | Folder rename after push, reference rewrite, follow-ups; only if B is chosen (D9). |
| ticket-cli | Pending-origin marker (variant A) | New | Pull skips marker issues until the folder is on the base (D9). |
| ticket-cli | Tool version check | New | `checkCompatibility` first in every command; D4 matrix; `tools-outdated` error (D14). |
| ticket-cli | Feature commands | New | `tix feature list/enable/disable`; implicit enable on first use (D14). |
| ticket-cli | Pinned version wrapper | New | `bin/tix.mjs` re-executes `requires.ticket-cycle` (D14). |
| ticket-lifecycle-skill | Lifecycle skill content | Extend | Hub-only editing, no hand-made issues, sync arrival, `note --delete`, outdated-tools remedy (D15). |
| ticket-lifecycle-skill | Openspec lifecycle mapping | Rewrite | New states (`in-review`, `not-planned`, `duplicate`), `workflow.start`, key via A/B, closing-keyword limits (D15; G10). |
| ticket-lifecycle-skill | Merge and follow-up procedure | Rewrite | Renumber follow-ups removed (A) or replaced by post-push rename follow-ups (B); whoever merges runs `tix push`; pull at start of work; conflict loop (D9, D15). |
| ticket-repo-setup | Scaffold tickets | Extend | Writes `requires` and empty `features`, GitHub-status workflow template; `--sync-repo`/`--jira-project` create and push the root snapshot ref, nothing in `config.yaml` (S6) (D13). |
| ticket-repo-setup | Generated CI workflow | Rewrite | Pinned version in `validate`; label gate removed; no sync job (D13). |
| ticket-repo-setup | Schema migration | Extend | Features and lazy upgrade replace tree-wide bumps; `tix migrate` stays a checked no-op (D14). |
| ticket-repo-setup | Sync credentials and snapshot ref protection | New | Per-user fine-grained token (Issues on the sync repo), no CI secret; documented protection of `tix/github`/`tix/jira` against deletion and force-push (D8, D13). |

**Keep (no change):** ticket-cli — Tickets root resolution, Interrupted multi-folder writes (remote retry is idempotent by D8), Lock waiting and breaking, Querying tickets, Damaged tickets on read, Damaged tickets in index and resolve, Leaving a state with a retired resolution, Cleanup after a retirement, Change links, Configured note themes, Rank range, Relation renames and retirements, Config edits keep the file's layout, Search weights on renames and retirements, Attachment staging in Git LFS, Staged attachment is an LFS pointer, Attachment fetch, LFS server authentication, Reindex, Config conflicts in resolve, Derived-file repair, Budget measurement, Stale derived files on show, Supported platforms, LFS push readiness; ticket-lifecycle-skill — Skill structure follows skill-creator; ticket-repo-setup — Tool files ignored, Git LFS tracking for attachments, Separate LFS server, Existing LFS configuration preserved, LFS URL is checked before it is written, Migration failure, Reindex push failure.

## Changes to the original design.md

| Original | Change |
|---|---|
| D1 Package shape | Adds `src/sync/` (connector interface, GitHub, Jira pull), `bin/tix.mjs` wrapper; runtime deps: an HTTP client / `gh` (open). |
| D2 Commands, exec, output | New commands `pull`, `push`, `status`, `feature`, `note --delete`; `exec.ts` gains git plumbing for snapshots (`commit-tree`, lease push); `exec.ts` gains a network boundary (token via env); new error codes (D8, D14). |
| D3 Write transaction | Pull merges through the batch API; remote I/O and snapshot building outside the lock (D2); compatibility check before step 1. |
| D4 Lock, heartbeat, reservation and claims | Reservation removed (D9). Claims stay clone-local and are never synced. |
| D5 Ids, time, comment rendering | Deterministic ids for remote events; hub marker in pushed comments; tombstone op (D5, D10). |
| D6 Identity | Sync bot actor, alias mapping for remote logins, unmapped fallback (D6). |
| D7 Key allocation | Replaced by A or B (D9). |
| D8 `tix resolve` | Renumbering, `K′`, `{mergeHead, createId}` reuse and its follow-ups removed; tombstone-aware union added; also used by `tix pull` to merge snapshots, with skipped keys (D16). |
| D9 Producer rendering | Unchanged. |
| D10 Workflow semantics | Start state explicit, `next` from ready state, terminal-reason marker, duplicate target, resolution-in-place rewrite, exemption for pulled moves (D7). |
| D11 `edit`, parents and links | Pushed field mapping; relation limits (D3). |
| D12 Attachments (Git LFS) | Remote ingest, link rows on GitHub (D12). |
| D13 Generated CI workflow | Pinned install, label gate removed; no sync job (D13). |
| D14 `tix init` re-runs | Re-run must preserve `requires`/`features` and never move an existing snapshot ref; `--repair` rebuilds a damaged one (D16). |
| D15 `tix migrate` | Stays no-op; feature enablement is `tix feature`, not `migrate` (D14). |
| D16 Lifecycle skill | Mapping and merge procedure (D15). |
| D17 Performance budgets and platform | Network phases excluded; Windows smoke covers `tix pull --dry-run` and `tix push --dry-run` against a mocked remote. |
| D18 `tix config` renames and retirements | Used for the status migration; guards extended for unmapped states and `workflow.start`/`ready`. |

## Remote losses

**Hub keeps, GitHub cannot round-trip:**
- Local author of hub-written events and comments: GitHub author = token holder, attribution line only (G15).
- Event history: pushed changes appear with push time; hub timestamps cannot be backdated (G14). Remote history is timeline-based, hub history is `events.jsonl`.
- Themes, claims, change links (`ticket:` ↔ openspec change), relation directions other than parent/child, blocks, duplicates (G1, G2).
- `rank` order: org number field or nothing (G4, G6); order may not round-trip.
- Resolutions beyond Done/Not planned/Duplicate; hub-only states `tested`/`blocked` if kept (G5).
- Transition rules and reason-required checks: GitHub cannot gate (G5); a human moving the issue on GitHub bypasses the hub workflow (accepted by the exemption).
- Attachment bytes: links only, Gitea images do not render inline (G9/G11).
- Comment edits: open (Open Questions 5); until then remote edits are reported, not applied.
- Hierarchy beyond GitHub limits (G1).
- Body above 65,536 characters (G9): pushed truncated with a link to the hub copy.

**Jira pulled, never written (until freeze):** ADF lossy to Markdown (tables, panels, mentions, media; J8); comment edits not in the changelog (detected by created≠updated, J3); 13 link types collapse to the mapped relations (J9); JNG-gated transitions (J2) irrelevant; hub changes never reach Jira.

## Risks / Trade-offs

- **Preview APIs (G4, G5):** status and issue-field writes are preview and may change; the connector isolates them behind one module and a contract test against recorded responses.
- **Key collision between Jira-minted and GitHub-minted numbers until the freeze** (J1, G13): fail-closed `key-conflict`; real fix is a process rule (Open Questions 7).
- **Conflict base = snapshot ref:** a squash merge of a pull PR drops the snapshot parent, so push finds an older base and reports conflicts that were already resolved; the skill requires merge commits (not squash) for pull PRs, and push detects the case (`base-not-merged`) and asks for a new pull. A deleted or rewritten `tix/github` is refused, never silently rebuilt (D16).
- **No runner:** freshness depends on people running pull and push; a forgotten push leaves GitHub stale until the next push by anyone; mitigated by the skill, `snapshot-stale` warnings and push comparing all tickets since the base (D16).
- **Many writers to GitHub:** every pushing user is a writer; lost updates are narrowed to one read→write window per issue and detected afterwards (`remote-raced`), not prevented (D16).
- **Per-user tokens:** every pushing user needs a GitHub token for the sync repo; a leaked token reaches only that repo's issues.
- **Variant A offline gap:** `tix new` fails offline; orphan issues if a branch is abandoned.
- **Variant B rename churn:** incompat feature, board shows remove+add, branch/PR/proposal references break.
- **GitHub auto-moves (G5)** produce moves not authored by humans; a pulled auto-move may fight a hub `claim` for one run.
- **Echo:** suppression is value-based through the snapshot (D5), so it does not depend on which login pushed; a push whose snapshot update was lost is seen once more as "both sides changed to the same value" and merges cleanly.
- **Hidden markers in bodies/comments** are visible to GitHub editors; deleting one makes the comment a new pulled comment.
- **Wrapper run-time npm fetch** adds a supply-chain surface; CI pins exact versions.
- **Cross-repo `repository_dispatch` forward** needs another token; schedule alone suffices at the cost of latency.

## Migration Plan

1. `add-ticket-common-format-two-way-sync` first: statuses, `requires`/`features`, tombstone op, `src` rules, key patterns, config keys `workflow.start`/`workflow.ready`.
2. This companion is applied to the `ticket-handler-cli` specs **before** its implementation starts (no task of the original is implemented: 0/144); the original's task list is reworked with it. Compatibility mechanism (D14) goes in first, then the sync-independent parts (workflow, claim/next, tombstones, `feature`), then snapshot refs with `tix pull`/`tix push`/`tix status` (GitHub), then the Jira pull connector.
3. `add-ticket-handling-tool-two-way-sync` and `add-ticket-boardui-two-way-sync` after the CLI exposes `checkCompatibility`.
4. judo-ng `sync-github-issues`: create the sync repo and issues `#1…#6470` with placeholders, run `tix init --prefix JNG --sync-repo <owner/name> --jira-project JNG`, then `tix push --dry-run` and `tix pull --dry-run` to check for zero differences; Jira pulls continue by hand until the freeze.
5. Rollback: stop running pull/push and delete the snapshot refs; hub files stay valid because features are classified (`ro`/`compat`) and nothing in `tickets/` depends on the refs.

## Open Questions

1. List fields (`labels`, `components`, `fix_versions`, …) conflict as whole values: should the format emit them one item per line so git merges concurrent additions, or stay inline? (D4.) Per-field automatic policies are rejected: conflicts go to the user.
2. Workflow transitions: fully connected template, or local-strict with exempted pulled moves? (D7; S4.)
3. How does the config mark states that require a reason now that nothing is terminal? (D7.)
4. Key variant A or B (D9, S3)? And how long may a hub-origin issue stay an orphan before it is reported or closed?
5. Remote comment edits: apply as an `edit`-style comment event, or ignore and report? Hub-side edits? (S5, D10.)
6. How does `validate` identify the sync identity for the exemption? (D6, format-owned.)
7. Process rule to stop Jira minting numbers that GitHub will also mint before the freeze (permission scheme, or numbers reserved by placeholders ahead of the pull)? (D9, J1.)
8. Jira pull connector: Node re-implementation in `tix` or repeated run of the Python importer until the freeze? (D11; shared with `sync-github-issues`.)
9. Exit code and `--json` code for `tools-outdated`: reuse the validation exit class or a new documented code?
10. May the wrapper fetch a tool version from npm at run time, or is it report-only? (D14, round 5 Q1.)
11. Does a status change to Duplicate expose its target via API, and can body edits be detected from the timeline? (D4, D7; UNVERIFIED.)
12. Should `tix pull` offer `--commit` to commit a clean merge itself (never a conflicted one), or always leave the commit to the user (current D1)?
13. Is the 24 h `snapshot-stale` threshold right, and should it be configurable (outside `config.yaml`, S6)?
14. Should `tix push` also be allowed from a release or hotfix branch that merges into the default branch later, or strictly from the default branch only (D1)?
