# Design — ticket-handler-cli-two-way-sync (two-way sync version of `ticket-handler-cli`)

## Context

This is a **design-only companion**: no proposal, no specs, no tasks. It records how `ticket-handler-cli` (specs `ticket-cli` 62 requirements, `ticket-lifecycle-skill` 4, `ticket-repo-setup` 10; `docs/local-ticket-cycle.md`) would have to change if tickets were synchronised with GitHub Issues. Nothing in the original change, in `docs/`, or in any other openspec change is edited. Sources: `/tmp/gh-issues-research/` round 1 `C-ticket-handler-cli.md` (GitHub as record), round 2 `C-ticket-handler-cli-sync.md` (KEEP/EXTEND/CONFLICT/REMOTE-LOSS), `CONTEXT-SYNC.md` (J1–J9, P1, rounds 3–5), `CONTEXT.md` (G1–G18).

Scenario in one paragraph. **S1** `tickets/` in git stays the hub and system of record (ticket-common format, `tix`, kb, board); a sync tool connects it hub-and-spoke to remotes, which never sync with each other. **S2** Hub changes are pushed only to GitHub Issues; Jira (JNG) is pulled until the freeze, which stays possible; after it the last pull is the final import. **S3** Hub key `JNG-<N>` ↔ issue `#N` of a private sync repo created in key order with placeholders for gaps; new keys by variant A (mint online) or B (provisional key, renamed after push). **S4** The hub workflow takes the GitHub statuses. **S5** Comment deletion via tombstone. **S6** No sync key in `config.yaml`. **S7** `requires` + `features` (compat/ro/incompat) version handling. **S8** One sync runner (CI, pinned version), mapped-value comparison, deterministic event ids, echo suppression, rate-limit queue. **S9** Attachments stay on Gitea (links only on GitHub). **S10** A standing sync exemption replaces `allowImport`.

This companion owns **the sync tool itself** (`tix sync`, GitHub connector, Jira pull connector), key allocation and the removal of renumbering, workflow enforcement/claim/next, comment deletion and tombstone-aware resolve, `tix feature` and the outdated-tool checks, the CI workflow and `tix init`, and the lifecycle skill mapping. Format-level rules (key pattern, event ops and ids, config keys, feature catalogue, diagnostics) belong to `add-ticket-common-format-two-way-sync`; the search tool to `add-ticket-handling-tool-two-way-sync`; the board to `add-ticket-boardui-two-way-sync`; the importer and cutover to judo-ng `sync-github-issues`.

## Goals / Non-Goals

**Goals**
- Specify `tix sync` so a hub change reaches GitHub and a GitHub (or, until the freeze, Jira) change reaches the hub, through the **same single write path** as every other command.
- Keep the file-based hub model: lock, journal, derived files, `tix resolve`, LFS attachments are unchanged except where a decision below says otherwise.
- Remove what GitHub numbering makes obsolete (renumbering, key reservation) and add what the new remote makes necessary (tombstones, workflow exemption, outdated-tool checks).
- Keep the Jira freeze possible: no code path in `tix` writes to Jira (S2).

**Non-Goals**
- No Jira writes, no Jira transition planner, no Markdown→ADF conversion, no leak guard towards JNG (S2; J2–J5, J8 drop out).
- No GitHub-as-record mode (round 1 is superseded: `gh`-wrapper CLI, no files).
- No format rules (owned by `add-ticket-common-format-two-way-sync`), no importer logic (`sync-github-issues`).
- No webhook receiver or hosted service: one CI runner (S8).
- Not changing git semantics: `tix` still never commits or pushes, except the `sync` command run by the CI runner (D1).

## Decisions

### D1 — `tix sync` is a command of the single write path, run by CI only (S1, S8)
- Surface: `tix sync [--remote github|jira] [--dry-run] [--direction pull|push|both] [--keys K,…] --json`. A local invocation is **dry-run only** (plan printed as `result.plan`); the mutating mode is enabled by the runner environment (`TIX_SYNC_APPLY=1`, set only by the generated workflow, D13). Credentials come from env (`TIX_GITHUB_TOKEN`), never arguments (S6; "Safe subprocess and file handling").
- `sync` is a client of the single write path: it appends events through the same batch API (both relation ends, derived re-derive, journal). It never writes files directly. Refused in `--root` mode (no remote) and on a non-default branch (`usage`).
- Unlike other commands, `sync` **commits and pushes** the hub (`chore(tickets): sync`) because it runs unattended on develop; this is the one exception to "`tix` never commits or pushes". Commit and push live in the CI step, not in the library: `tix sync` leaves a clean working tree change, the workflow commits (keeps the exception small and reviewable).
- Rationale: S8 (one runner). The lock is clone-local, so CI and laptops cannot serialise each other; correctness comes from deterministic ids and union merge (D5), not from the lock.

### D2 — Run phases keep the network outside the lock (S8; G7)
1. **Fetch** (no lock): list changed remote issues, timeline events and comments; read hub state.
2. **Plan** (no lock): per ticket compute pull events and push operations (D4, D5).
3. **Apply pull** (short lock batches): append remote-origin events through the write path (`src: github|jira`, D6), re-derive.
4. Workflow commits and pushes the hub (retry per D13).
5. **Push** (no lock): send planned GitHub writes in the rate-limit queue (D8).
Order matters: remote writes happen only after the hub commit is on the default branch, so a failed hub push loses no remote change and a failed remote push is recomputed next run. This replaces a persisted write queue (D8).

### D3 — GitHub connector: mapping, ids, no external-id field (S3, S4, S6; G1–G5, G13–G16)
- Ticket ↔ issue: issue number = the numeric part of the hub key in the dedicated sync repo (D9). No `external` field, no mapping file. `owner/name` of the sync repo is supplied by the runner (`TIX_SYNC_REPO`, workflow `env:`), not by `config.yaml`.
- Field mapping (hub → GitHub): `title`→title, body→body (+ footer line with the hub key and the repo path of the ticket), `type`→issue type (G3), `priority`/`rank`/`fix-version`/`component`→org issue fields where they exist else labels (G4, G17), status→issue status via `workflow.labels` display-name match (G5, D7), `assignee`→assignee (via `people` alias, G15), `labels`→labels, `parent`→sub-issue parent (G1), `blocks`/`blocked-by`→dependencies (G2), `duplicates`→status Duplicate with target.
- Everything else stays hub-only (D12): themes, `relates`/other relation directions, change links, claims, resolutions beyond the three close states.
- Status writes use `gh api` / GraphQL `setIssueStatus`; `gh` 2.104 has no flag (G5). Preview APIs are a risk (Risks).
- Issues labelled `placeholder` (created by `sync-github-issues` for key gaps, S3) are ignored both ways.
- Rationale: S3/S6 forbid per-ticket sync state in the tree; deriving the id from the key makes the mapping stateless.

### D4 — Pull derives events from remote history; push compares mapped values (S8; G14, G16, J3)
- **GitHub pull:** remote timeline events (`closed`, `reopened`, `assigned`, `labeled`, `renamed`, `typed`, status and field changes, `cross-referenced`; G14) and comments are turned into hub events (`move`, `edit`, `assign`, `link`, comment) with `src: github`, the remote timestamp (not the sync time) and a deterministic id (D5). Body edits are not in the timeline (UNVERIFIED), so the body is compared: remote body ≠ hub body with remote `updated_at` newer than the last sync commit → `edit` event.
- **Push:** for each mapped field compare hub folded value to the remote's current value; send only the differences. Schema versions, feature names and file diffs never reach GitHub, so lazy upgrades and `tix feature enable` cause no writes (S7, round 5 D6).
- **Base for conflicts:** the last sync commit (identified by a `Tix-Sync-Base: <sha>` trailer in the commit message, outside `tickets/`, S6) gives the hub state both sides agreed on after the previous run. A field changed on one side since the base propagates; changed on both with different values is a conflict. The trailer is an optimisation as well: without it the run is a full scan (listing has no cap; G8), not a correctness failure.
- **Conflict policy per field** is open (Open Questions 1). Until decided the planner reports `remote-conflict` per field, applies neither side, and continues with other fields.

### D5 — Deterministic ids and echo suppression (S8; G14, G15)
- Hub event ids for remote events are a pure function of the remote id: the same remote change appended by two clones, a re-run or a laptop dry-run gets the same id, so `tix resolve`'s union by id dedupes (original "Merge resolution"). Remote events without an id (body/field comparison) derive it from `(issue id, field, new value, remote updated_at)`. The exact id patterns belong to `add-ticket-common-format-two-way-sync`.
- Hub comments pushed to GitHub carry a hidden marker `<!-- tix:<hub-comment-id> -->` and an attribution first line ("<person> via tix"); the marker maps hub comment ↔ GitHub comment id for later delete/edit and for suppressing the echo. G15: the author is the token holder.
- **Echo suppression:** remote events whose actor is the sync bot login are skipped on pull; marker comments are skipped even from another login. No Date-header heuristics (J3 is Jira-only and pull-only here).
- Rationale: S8. The marker is remote-side data, so S6 holds.

### D6 — Sync identity and exemption (S8, S10; G15)
- Actor of every synced event = the configured sync bot (a `people` bot entry, original D6 "configured bot"); `by` = the remote author mapped through `people` aliases (GitHub login, and the Jira account for Jira pulls). Unmapped login: `by` falls back to the bot, the comment body gets the line "GitHub user <login>:" and the result lists `warnings[unmapped-author]`; original D6 (`@`/unknown rejected) is unchanged for local writes.
- Outbound: the author is the token holder (G15). Local author is lost on GitHub (Remote losses).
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
- Push is a paced queue: ≤ 60 content writes/min and a budget of 400/h (below G7's 80/min, 500/h); `Retry-After` and secondary-limit responses pause the queue. When the budget is spent the run ends with `result.deferred` and exit 0; the next run recomputes the same remaining differences from mapped-value comparison (D4). No queue file, so no state to corrupt.
- A single `GITHUB_TOKEN` only reaches its own repo (G7); the sync repo is separate from judo-ng, so the runner uses a GitHub App token or PAT as a secret. Read calls use the 5,000/h user quota; a full scan of ~6,500 issues is a few dozen list calls.
- Bulk creation of issues in key order (initial 6,470 + placeholders) uses the same queue; the procedure is owned by `sync-github-issues`.
- Error codes: `remote-auth`, `rate-limited`, `remote-unavailable`, `remote-conflict` added to the `--json` error catalogue; partial success is reported per ticket and per remote (`pulled`, `pushed`, `skipped`, `conflicted`, `deferred`).

### D9 — Key allocation: variants A and B; renumbering removed (S3; G13, J1)
- **Both variants:** the key number equals the issue number in the sync repo. Because issue numbers are unique and never reused, key collisions cannot arise from two branches (A) or are made impossible by random provisional keys (B). Therefore **the base-ref/worktree scan, the key reservation file `<git-common-dir>/tix/keys`, and `tix resolve` renumbering (`K′`) are removed**. `validate --base` keeps a plain collision check as a safety net (it should never fire).
- **A — mint online:** `tix new` creates the issue first (title only, plus body marker `<!-- tix:origin=hub -->`), takes `N`, writes `JNG-N`. Needs network and `TIX_GITHUB_TOKEN`; offline → `remote-unavailable`, nothing written. Pull ignores issues with the origin marker until their folder exists on the base (otherwise a feature-branch ticket would be created a second time by pull); the next push replaces the body and drops the marker. An issue whose branch never merges stays an orphan, reported by `tix sync` after 14 days (Open Questions 4).
- **B — provisional key:** `tix new` writes `JNG-<provisional>` (pattern owned by the format; feature `provisional-keys`, class `incompat`, S7). The sync push creates the issue with a body marker `<!-- tix:key=<provisional> -->` (idempotency: a re-run adopts the existing issue), then **renames the folder** to `JNG-<N>` in a dedicated commit: rewrites the key in `relations.md` of every referencing folder, `events.jsonl` link targets, attachment paths; reports branch, PR and proposal `ticket:` follow-ups it cannot do (what `resolve` renumbering reported before). Allowed only for the sync identity on a provisional folder already on the base (format change).
- A vs B is open (Open Questions 4). Cost A: online `new`, issue before ticket. Cost B: incompat feature, rename step, broken references in branches and openspec proposals, board sees remove+add.
- **Jira-minted keys until the freeze (J1):** a pulled Jira ticket keeps its Jira key `JNG-M`. If the sync repo already has an issue `#M` that is not the placeholder for it (a hub-minted ticket took that number), the pull fails closed for that ticket with `key-conflict`. Avoiding it needs Jira to stop minting once GitHub minting starts (Open Questions 7).

### D10 — Comment deletion and tombstone-aware resolve (S5; G14)
- New command `tix note --delete KEY <comment-id> [--reason …]` appends a tombstone event (op name owned by the format; working name `uncomment`) and re-derives `comments.md`. The deleted id is never reused. Deleting a comment id that is unknown or already tombstoned is `not-found` / idempotent no-op.
- `tix resolve` unions comments by id and then drops tombstoned ids; a comment deleted on either side stays deleted. The "existing comments never change" rule stays for edits (S5: edits open, Open Questions 5).
- Sync: a remote comment that disappears from a GitHub listing (comment carries `src: github` id or hub marker) becomes a tombstone (`src: github`); hub-side deletion deletes the GitHub comment (via marker). Deleting the last use is irrelevant to the feature: the first tombstone enables `comment-tombstones` (class `ro`).
- Attachment rows referenced only by a deleted comment become unreferenced: `validate` warns (format rule), the Gitea file stays (immutable, S9).

### D11 — Jira pull connector until the freeze (S2; J1–J9)
- `tix sync --remote jira` is read-only: JQL `updated >= <cursor>` works anonymously (J5, J7); no token needed, no webhook. It maps issues, changelog (paged, J3), comments and attachments metadata to hub events with `src: jira` and deterministic ids (Jira history/comment ids).
- ADF → Markdown only (J8, lossy direction is acceptable because Jira is never written). The mapping tables (status, relation, priority) are the importer's; whether the Node connector re-implements the Python importer or the importer is rerun until the freeze is open (Open Questions 8).
- Pulled Jira changes flow on to GitHub through the normal push (Jira → hub → GitHub); Jira never sees them.
- **Freeze (S2):** the connector is removed from the workflow when JNG is frozen; the last pull is the final import. No Jira write function exists in `tix`, so no code change is needed at the freeze. The CI `--allow-import` mechanism is superseded (S10).
- Cursor: Jira `updated` timestamp stored in the `Tix-Sync-Base` commit trailer family (`Tix-Sync-Jira: <ts>`); losing it means a full JQL scan.

### D12 — Remote losses are explicit, not silent (S9; G1, G2, G5, G11, G14)
- Fields without a GitHub equivalent stay in the hub and are never pushed (listed in Remote losses). The planner prints them once per run as `unmapped` info, not as warnings.
- Attachments: push writes a link row (Gitea URL, sha256, size) into the issue body; no upload (G11). Remote-added files (GitHub user-attachments, Jira attachments before freeze) are downloaded by the runner, staged to Gitea LFS through `tix attach`, and referenced in the hub; size, host allowlist and content scan apply (original "Fetch input checks", "Attachments"). A file that cannot be downloaded without a user session stays an external-URL row (UNVERIFIED).
- Remote deletes: `issues deleted` or `transferred` (G16) never deletes a hub folder; the ticket is reported `remote-gone` and no longer pushed.

### D13 — CI workflow: validate, reindex, sync (S7, S8, S10; G7, G16)
`templates/github-workflow.yml` renders three jobs:
- **`validate`** (pull_request): installs exactly `requires.ticket-cycle` read from `config.yaml` by a generated step (so CI is never an outdated reader); runs `tix validate --base …`. The `tix-import` label and `--allow-import` are removed (S10).
- **`reindex`** (push to default, `paths: tickets/**`): unchanged, but skipped when the head commit message starts with `chore(tickets): sync` (the sync commit already contains the regenerated `index.md`).
- **`sync`** (new): triggers `schedule`, `workflow_dispatch`, `repository_dispatch` (forwarded from an Actions `issues` workflow in the sync repo; the `issues` event fires in the repo that owns the issue, UNVERIFIED for cross-repo, G16). `concurrency: group: tix-sync, cancel-in-progress: false`; `contents: write`; secrets `TIX_GITHUB_TOKEN` (App/PAT, G7). Steps: checkout (`fetch-depth: 0`), install pinned version, `tix sync` (apply mode) → commit `chore(tickets): sync` with trailer → push to default (up to three rebase-and-retry attempts as `reindex`) → remote push step. Cursor trailer is written only after the push succeeded.
- `tix init --sync-repo <owner/name>` writes `TIX_SYNC_REPO` into the sync job's `env:`; nothing about sync goes into `config.yaml` (S6). Without the flag no sync job is rendered. A separate `--jira-project JNG` renders the Jira pull step until the freeze.
- Branch protection must let the bot push to develop (same prerequisite as `reindex`).

### D14 — Version handling in the CLI (S7; round 5 D1–D6)
- **Check first:** every command calls the format core's `checkCompatibility(config)` before reading or writing, and applies the D4 matrix of round 5: normal; notice for unknown `compat`; read-only with refusal of writes under unknown `ro`; error under unknown `incompat`.
- **Error:** code `tools-outdated`, message "tools outdated, tickets cannot be shown correctly; update to ≥ X" (reads, unknown `incompat`) or "tools outdated, update to ≥ X before changing tickets" (writes under `ro`), naming `requires.ticket-cycle` and the update command. Exit code: the existing validation class (2) or a new documented code (Open Questions 9).
- **`tix feature list|enable <name>|disable <name>`:** `enable` writes the feature into `features:` and raises `requires` in the same commit as the first file that uses it (also implicit from the command that needs it, e.g. `tix note --delete`). `disable` checks that no file or history uses it. List shows class and whether the running tool knows it.
- **Writers emit the oldest version that fits** (lazy upgrade); unknown `compat` keys are preserved verbatim by the canonical emitter.
- **Wrapper:** `bin/tix.mjs` resolves `requires.ticket-cycle` first; when its own version is lower and wrapper mode is on, it re-executes the required version (npx-style); otherwise it reports. Run-time fetch from npm is open (Open Questions 10). CI pins exactly, so the wrapper is for laptops.
- **Sync:** pull allowed for `compat` and `ro` unknown features; push refused for affected tickets and reported; never pushes a value it cannot interpret.
- **`tix migrate`:** stays a checked no-op; a tree-wide `@N` bump remains only for changes no feature class can describe.
- **Timing:** the mechanism is baked into `@1` before first publication (no task of any original change is implemented), so no `@2` retrofit is needed.

### D15 — Lifecycle skill (S1, S3, S4)
Mapping changes: propose → `tix new` (A: needs network; B: provisional key until sync) + `link --change`; apply → `claim` (to `workflow.start`); PR → `link --pr` + `move in-review`; archive → relink + `move done` (resolution note only if the format keeps `resolution`); cancel → `move not-planned --reason`; duplicate → `move duplicate --of`. Closing keywords `Fixes <owner>/<sync-repo>#N` only close on PRs to the default branch (G10; submodules default to develop), so the skill uses mentions and relies on `move` instead. Skill teaches: edit the hub only, never create GitHub issues by hand, remote changes arrive by sync, comments can be deleted (`note --delete`), run `tix feature list` on an "outdated tools" error. Merge procedure drops renumber follow-ups (A) or replaces them with post-sync rename follow-ups (B).

## Requirement changes to `ticket-handler-cli`

Change kinds: Keep / Extend / Rewrite / Remove / New. Keep rows are listed in one line after the table.

| Spec | Requirement | Change kind | What changes |
|---|---|---|---|
| ticket-cli | Root mode limits | Extend | `sync` joins the commands refused with `--root`. |
| ticket-cli | JSON output contract | Extend | Error codes `remote-auth`, `rate-limited`, `remote-unavailable`, `remote-conflict`, `key-conflict`, `tools-outdated`, `duplicate-target-required`; per-ticket partial-success reporting (D8, D14). |
| ticket-cli | Result shapes | Extend | Schemas for `sync` (`pulled`/`pushed`/`skipped`/`conflicted`/`deferred`, `plan`), `feature list`, `note --delete`. |
| ticket-cli | Single write path | Extend | `sync` calls the batch API; events carry `src`; deterministic ids; D14 compatibility check runs first; writes refused under unknown `ro`. |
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
| ticket-cli | Editing static fields | Extend | Remote edits arrive as `edit` events with remote timestamps; per-field conflict policy (D4). |
| ticket-cli | Reparenting | Extend | Pushed as sub-issue parent; GitHub limits (1 parent, 8 levels, 100 children, G1) reported as `remote-conflict`, hub keeps the tree. |
| ticket-cli | State renames and retirements | Extend | Migration to GitHub statuses (`cancelled`→`not-planned`, retire `tested`/`blocked`, move initial) uses these commands; `retire-state` of the old initial refused until initial is changed (existing rule); rename keeps `workflow.labels` in step (D7). |
| ticket-cli | Workflow edits refused | Extend | Also refused: an edit leaving a state unmapped in `workflow.labels`, or deleting the one named by `workflow.start`/`workflow.ready`. |
| ticket-cli | Resolution renames and retirements | Extend | Resolutions become secondary to the three close states; config edits follow the format decision on `resolution`. |
| ticket-cli | Attachments | Extend | Remote-added files ingested into Gitea LFS via `attach`; push writes a link row only (D12). |
| ticket-cli | Fetch input checks | Extend | Inbound URLs and rows from GitHub/Jira are untrusted: host allowlist, size, path checks (D12). |
| ticket-cli | Merge resolution | Extend | Tombstone-aware union (drops tombstoned comment ids); sync events dedupe by deterministic id; renumbering step removed (D5, D9, D10). |
| ticket-cli | Resolve reports stale branch events | Extend | Branch moves older than a pulled `src` move on the base are reported as stale (D7). |
| ticket-cli | Resolve event remedies | Extend | `--drop-event` on a `src` event is refused unless a tombstone/ack stops the next pull from re-adding it; `--reid` unchanged. |
| ticket-cli | Key collision renumbering | Remove | No renumbering: A cannot collide, B uses random provisional keys; reservation, `K′`, follow-ups for branch/PR/proposal at merge are gone (D9). B's post-push rename is the New row below. |
| ticket-cli | Validation entry point | Extend | Adds compatibility check (`tools-outdated`, feature class mismatch), sync-identity exemption, plain collision check as safety net (D9, D14). |
| ticket-cli | Safe subprocess and file handling | Extend | Remote text untrusted (YAML-safe, no path traversal); tokens only via env, never in args or logs (D1). |
| ticket-cli | Time limit under the lock | Extend | No remote call ever runs under the lock (D2). |
| ticket-cli | Write confinement | Extend | Local-write confinement unchanged; add a remote boundary: only the configured sync repo, dry-run default, no Jira write function (D1, D11). |
| ticket-cli | Performance budgets | Extend | `sync` is excluded from local budgets; bounded by rate limits (D8). |
| ticket-cli | Validation of event dates and LFS configuration | Extend | Remote event timestamps may be old; the clamp exempts `src` events (D4). |
| ticket-cli | `tix sync` command | New | Surface, phases, dry-run-only locally, applied by the runner, commit trailer (D1, D2, D4). |
| ticket-cli | GitHub connector | New | Field mapping, id derivation, placeholders skipped, status via `gh api` (D3). |
| ticket-cli | Jira pull connector | New | Read-only JQL pull until the freeze; no Jira write function (D11). |
| ticket-cli | Sync echo suppression and deterministic ids | New | Bot-login and marker filters; id derivation (D5). |
| ticket-cli | Sync conflict reporting | New | Per-field three-way compare against the last sync commit; `remote-conflict` (D4). |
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
| ticket-lifecycle-skill | Merge and follow-up procedure | Rewrite | Renumber follow-ups removed (A) or replaced by post-sync rename follow-ups (B); adds "sync runs on develop" note (D9, D15). |
| ticket-repo-setup | Scaffold tickets | Extend | Writes `requires` and empty `features`, GitHub-status workflow template; `--sync-repo`/`--jira-project` render the workflow only (S6) (D13). |
| ticket-repo-setup | Generated CI workflow | Rewrite | Pinned version in `validate`; label gate removed; new `sync` job; reindex skip rule (D13). |
| ticket-repo-setup | Reindex push failure | Extend | Sync commit shares the retry policy; remote push only after the hub push; reindex skipped for sync commits (D13). |
| ticket-repo-setup | Schema migration | Extend | Features and lazy upgrade replace tree-wide bumps; `tix migrate` stays a checked no-op (D14). |
| ticket-repo-setup | Sync secrets and runner permissions | New | `TIX_GITHUB_TOKEN` as App/PAT secret, `contents: write`, concurrency group, CODEOWNERS recommendation covers the workflow (D13). |

**Keep (no change):** ticket-cli — Tickets root resolution, Interrupted multi-folder writes (remote retry is idempotent by D8), Lock waiting and breaking, Querying tickets, Damaged tickets on read, Damaged tickets in index and resolve, Leaving a state with a retired resolution, Cleanup after a retirement, Change links, Configured note themes, Rank range, Relation renames and retirements, Config edits keep the file's layout, Search weights on renames and retirements, Attachment staging in Git LFS, Staged attachment is an LFS pointer, Attachment fetch, LFS server authentication, Reindex, Config conflicts in resolve, Derived-file repair, Budget measurement, Stale derived files on show, Supported platforms, LFS push readiness; ticket-lifecycle-skill — Skill structure follows skill-creator; ticket-repo-setup — Tool files ignored, Git LFS tracking for attachments, Separate LFS server, Existing LFS configuration preserved, LFS URL is checked before it is written, Migration failure.

## Changes to the original design.md

| Original | Change |
|---|---|
| D1 Package shape | Adds `src/sync/` (connector interface, GitHub, Jira pull), `bin/tix.mjs` wrapper; runtime deps: an HTTP client / `gh` (open). |
| D2 Commands, exec, output | New commands `sync`, `feature`, `note --delete`; `exec.ts` gains a network boundary (token via env); new error codes (D8, D14). |
| D3 Write transaction | Batch API for sync; remote I/O outside the lock (D2); compatibility check before step 1. |
| D4 Lock, heartbeat, reservation and claims | Reservation removed (D9). Claims stay clone-local and are never synced. |
| D5 Ids, time, comment rendering | Deterministic ids for remote events; hub marker in pushed comments; tombstone op (D5, D10). |
| D6 Identity | Sync bot actor, alias mapping for remote logins, unmapped fallback (D6). |
| D7 Key allocation | Replaced by A or B (D9). |
| D8 `tix resolve` | Renumbering, `K′`, `{mergeHead, createId}` reuse and its follow-ups removed; tombstone-aware union added. |
| D9 Producer rendering | Unchanged. |
| D10 Workflow semantics | Start state explicit, `next` from ready state, terminal-reason marker, duplicate target, resolution-in-place rewrite, exemption for pulled moves (D7). |
| D11 `edit`, parents and links | Pushed field mapping; relation limits (D3). |
| D12 Attachments (Git LFS) | Remote ingest, link rows on GitHub (D12). |
| D13 Generated CI workflow | `sync` job, pinned install, label gate removed (D13). |
| D14 `tix init` re-runs | Re-run must preserve `requires`/`features` and re-render `TIX_SYNC_REPO` without clobbering a raised `requires`. |
| D15 `tix migrate` | Stays no-op; feature enablement is `tix feature`, not `migrate` (D14). |
| D16 Lifecycle skill | Mapping and merge procedure (D15). |
| D17 Performance budgets and platform | `sync` excluded; Windows smoke covers `tix sync --dry-run` against a mocked remote. |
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
- **Conflict base = last sync commit:** a force-push or squash that drops the trailer degrades to a full scan and `remote-conflict` reports; no silent overwrite.
- **Sync commits land directly on develop:** branch protection bypass for the bot; one more committer racing with human pushes (retry, rebase).
- **Variant A offline gap:** `tix new` fails offline; orphan issues if a branch is abandoned.
- **Variant B rename churn:** incompat feature, board shows remove+add, branch/PR/proposal references break.
- **GitHub auto-moves (G5)** produce moves not authored by humans; a pulled auto-move may fight a hub `claim` for one run.
- **Echo window:** if the bot login changes, old marker comments protect against echo only for comments, not field changes (field compare is value-based and converges).
- **Hidden markers in bodies/comments** are visible to GitHub editors; deleting one makes the comment a new pulled comment.
- **Wrapper run-time npm fetch** adds a supply-chain surface; CI pins exact versions.
- **Cross-repo `repository_dispatch` forward** needs another token; schedule alone suffices at the cost of latency.

## Migration Plan

1. `add-ticket-common-format-two-way-sync` first: statuses, `requires`/`features`, tombstone op, `src` rules, key patterns, config keys `workflow.start`/`workflow.ready`.
2. This companion is applied to the `ticket-handler-cli` specs **before** its implementation starts (no task of the original is implemented: 0/144); the original's task list is reworked with it. Compatibility mechanism (D14) goes in first, then the sync-independent parts (workflow, claim/next, tombstones, `feature`), then `tix sync` (GitHub), then the Jira pull connector.
3. `add-ticket-handling-tool-two-way-sync` and `add-ticket-boardui-two-way-sync` after the CLI exposes `checkCompatibility`.
4. judo-ng `sync-github-issues`: create the sync repo and issues `#1…#6470` with placeholders, run `tix init --prefix JNG --sync-repo <owner/name>`, enable the sync job with the dry-run first; Jira pull stays until the freeze, then the Jira step is removed from the workflow.
5. Rollback: remove the sync job and un-pin; hub files stay valid because features are classified (`ro`/`compat`) and nothing in `tickets/` depends on the runner.

## Open Questions

1. Per-field conflict policy (title, body, status, assignee, labels, priority): remote wins, hub wins, latest timestamp, or report only? (D4, S8.) A starting point: GitHub wins for status/assignee/labels (where the team works), report for title/body.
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
12. `tix sync` commit ownership: the workflow commits (D1) or `tix sync --commit`?
