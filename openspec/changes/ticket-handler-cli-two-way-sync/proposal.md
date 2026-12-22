> Companion of [`ticket-handler-cli`](../ticket-handler-cli/proposal.md) — implemented after it and `add-ticket-api` are complete; adds the two-way sync layer only.
> **Split (2026-12-22, user):** the ticket operations moved to `@blackbelt-technology/tix-api` ([`add-ticket-api`](../add-ticket-api/proposal.md)). The logic of this layer (connector, pull, push, merge base, conflict handling, online keys, feature checks) therefore goes into that package, and `packages/tix` gets only the commands and their output. Requirements below are named with their current spec: `ticket-operations`, `ticket-api` and `ticket-repo-setup` belong to `add-ticket-api`, `ticket-cli` and `ticket-lifecycle-skill` to `ticket-handler-cli`.

## Why

`ticket-handler-cli` delivers the complete local ticket cycle: `tickets/` in git, the `tix` CLI, keys by `max+1` with renumbering on merge, a free workflow and no remote. The decision to connect `tickets/` two-way to GitHub Issues (with Jira JNG imported once and frozen) needs a sync layer on top of it: pull/push, online key allocation, comment deletion and version handling. This change adds that layer after `ticket-handler-cli` is complete and shipped; it does not stand on its own. The decisions are recorded in `design.md`, including the base requirements the layer builds on or overrides while sync is in use ("Base interaction points").

## What Changes

The base's `tix` CLI, write path, lock, workflow, identity, `tix init`, lifecycle skill, budgets and platform support apply as specified there. The sync layer adds:

- **`tix pull` / `tix push` / `tix status` / `tix resolve --sync`**: users sync by hand, like a git remote. `tix pull` (any branch) reads the GitHub sync repo and writes `src: github` events through the single write path; the user commits and merges by PR. `tix push` (default branch only, clean, equal to `origin/<default>`) sends what changed on the hub. No sync job, no `tix sync`.
- **Merge base from pulled events**: per ticket and mapped field, the base is the newest pulled `src: github` event (by remote time). Pull also stores the echoes of pushes as no-op events, so the base always records the last agreed value. No snapshot ref, no sync file, no `sync` op; the base travels with the tickets through squash and rebase merges, and `validate` sees it. Three-way per field: one-sided changes apply or are pushed; two-sided different changes are conflicts the user settles with `tix resolve --sync KEY --take ours|theirs`. No automatic conflict policy.
- **GitHub connector**: `JNG-N` ↔ issue `#N` of a dedicated sync repo, no external-id field; field mapping (title, body, type, status via `workflow.labels`, assignee, labels, priority/rank/fix-version/component, parent, blocks/blocked-by, duplicates); placeholder issues ignored; deterministic event ids; hidden markers on pushed comments; paced writes (≤ 60/min, 400/h per user token) with `deferred`, no persisted queue; per-user fine-grained token via `TIX_GITHUB_TOKEN` or `gh auth token`; sync repo bound by `TIX_SYNC_REPO` or clone-local `git config tix.github.repo`, never `config.yaml`.
- **Sync rules on the base workflow**: pulled moves take `from` from the folded status and never warn; push orders assignee before status (GitHub's assign → Todo auto-move); unassign is pushed only for mapped logins; states must stay mapped in `workflow.labels`.
- **Non-git remote mitigations**: re-read before write and after (`remote-conflict`, `remote-raced`), normalised text comparison with a round-trip test suite, `clock-skew` and `pull-stale` warnings, listing overlap, remote-added attachments ingested into Gitea LFS (GitHub gets link rows only), `remote-gone` for deleted or transferred issues.
- **Comment deletion**: `tix note --delete KEY <id>` writes a tombstone; `resolve` unions comments and drops tombstoned ids; deletions sync both ways.
- **Version handling**: every operation checks `requires` / `features` first (`tools-outdated`); one table says what each mode allows for show, list, search and write (`design.md` D14), and the search tool and the board follow it; `tix feature list|enable|disable`; writers emit the oldest version that fits; `bin/tix.mjs` wrapper re-executes the required version (open, Open Questions 12); the base's npm outdated warning stays, except next to a `tools-outdated` error. Whether `requires` and the feature classes survive a base without versions in the tree is open (Open Questions 17, 18).
- **Online key allocation** (sync-layer rule over base "Key allocation"): `tix new` creates the GitHub issue first and takes its number (variant A; needs network, `remote-unavailable` offline). In a synced tree the base's key scan, reservation file `<git-common-dir>/tix/keys` and `tix resolve` renumbering are not used; `validate --base` keeps a plain collision check. Provisional keys (variant B) are dropped.
- **Sync exemption** (sync-layer rule over base "Import validation flag"): `src` events by the sync identity may be appended to base folders and create folders (feature `sync-exemption`); in a synced tree it takes the place of `--allow-import`.
- **Sync duties in the lifecycle skill**: pull before work, whoever merges into develop runs `tix push`, conflicts via `tix resolve --sync`, `note --delete`, outdated-tools remedy; no renumber follow-ups under sync.

How the override points ship on top of the published base (compatibility, breakage of base-only tools, repo-owned schemas the base never refreshes) is an open question (`design.md` Open Questions 17), not decided here. The base has no `tix migrate`, no `tix config` and never writes `config.yaml` after `tix init`'s first scaffold; the sync layer's writes of `features:` / `requires` there are open (Open Questions 18).

Non-goals (decided): no change to the base change; no Jira connector of any kind (one-time import in judo-ng, JNG frozen at it); no snapshot ref, `sync.yaml` or `sync` event op; no sync runner or webhook; no automatic conflict policy; no provisional keys; no GitHub-as-record mode.

## Capabilities

### New Capabilities

None. Artifacts are `proposal.md` and `design.md` only.

### Builds on (after the base ships)

- `ticket-operations` (from `add-ticket-api`): adds pull, push, status and `resolve --sync`, pulled-event merge base and echo ingestion, GitHub connector and rate limiting, non-git remote mitigations, sync identity, online key allocation, comment deletion, version check and feature operations, remote attachment ingest, error codes `remote-*` and `tools-outdated`.
- `ticket-api` (from `add-ticket-api`): the network exception for pull, push and online key allocation, and the compatibility check before the config check of a search.
- `ticket-repo-setup` (from `add-ticket-api`): `tix init --sync-repo` clone-local binding, `requires` / `features` in the scaffold, per-user sync credentials.
- `ticket-cli` (from `ticket-handler-cli`): the commands `tix pull` / `push` / `status` / `resolve --sync` / `note --delete` / `feature`, their results and errors, reading the token, required-version wrapper (Open Questions 12).
- `ticket-lifecycle-skill` (from `ticket-handler-cli`): pull/push duties, sync conflict procedure, online key minting in the openspec mapping. Authored with `skill-creator`.

Each point where a sync rule touches a base requirement is listed by name, with additive/override status, in `design.md` "Base interaction points". `ticket-common-format` is consumed as amended by `add-ticket-common-format-two-way-sync`.

## Discipline Skills

- `security-hardening`: remote text (GitHub bodies, comments, attachment URLs) is untrusted input written into tickets; per-user tokens must stay out of arguments, logs and files; push may only reach the configured sync repo from the default branch. The base's rules (no shell, write confinement, sanitized file names, `https:` only) apply.
- `performance-optimization`: the base's `show` / `list` / `validate` budgets apply; pull and push run under GitHub rate limits (80/min, 500/h) on ~6,500 issues.
- `observability-instrumentation`: new external calls to the GitHub API need per-run reporting (`pulled`, `pushed`, `skipped`, `conflicted`, `raced`, `deferred`, request and rate-limit counters).
- `doubt-driven-review`: writes to GitHub are live and notify people, and the pulled-event base becomes part of the published event format; both are reviewed before they stand. The shipping of the override points on a published base (Open Questions 17) is reviewed the same way.

## Impact

- Requires `add-ticket-api` and `ticket-handler-cli` complete and shipped; this change is a layer on it. Consumers of the sync layer (`add-ticket-boardui-two-way-sync`, `add-ticket-handling-tool-two-way-sync`, judo-ng `sync-github-issues`) depend on this change.
- Depends on `add-ticket-common-format-two-way-sync` (`src` rules incl. no-op `src` events, tombstone op, `requires` / `features`, schemas, templates).
- `packages/tix-api/`: adds `src/sync/` (GitHub connector) and one network module, the only exception to the API's "no network request" rule and used only by pull, push and online key allocation; the token is an argument, never read from the environment there.
- `packages/tix/`: adds the required-version mode of `bin/tix.mjs` (Open Questions 12), reading the token, sync commands under `src/cli/**`, tests, `AGENTS.md` / `README.md` rows; sync sections of `.pi/skills/ticket-cycle/`.
- External: GitHub API via an HTTP client or `gh` (pull, push, `tix new`), a private GitHub sync repo, per-user fine-grained tokens, Gitea LFS for remote-added attachments; `git` and `git-lfs` as in the base.
- Open questions are listed in `design.md` (pulled-event base details, GitHub timeline coverage, echo display, sync repo binding, list fields, comment edits, sync identity, exit codes, wrapper fetch, stale threshold, push branches, shipping on the published base, writes to `config.yaml`, skipped schema check).
- Docs: none - `tix` is a standalone CLI documented by `packages/tix/README.md` and the `ticket-cycle` skill; no dashboard UI, setting or docs-site page changes.
