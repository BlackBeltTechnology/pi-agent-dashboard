> Companion of [`add-ticket-boardui`](../add-ticket-boardui/proposal.md) — implemented after it is complete; adds the two-way sync layer only.

## Why

`add-ticket-boardui` owns the complete local board over a `tickets/` hub that only `tix` writes. The two-way sync scenario (shared decisions S1–S10) adds a second source of change: `tix pull` merges GitHub Issues (and Jira JNG until the freeze) into the hub, and `tix push` sends hub changes back. On top of the completed base, the board must keep showing the hub correctly while sync runs:
- pulled moves, renames and deleted comments;
- an outdated dashboard facing newer format features;
- how fresh the hub is compared with GitHub;
- a way to jump to the GitHub issue.

This change does not stand on its own: it is implemented after `add-ticket-boardui` is complete and shipped, as an additive sync layer. The base's workflow, columns, tones and offered commands are unchanged.

## What Changes

- **Still read-only, no sync from the board** (D1). No sync button and no auto-sync. The server never runs `tix pull`/`tix push` and makes no network call to GitHub or Jira. The Commands block may show `tix pull` / `tix push` as copyable text only.
- **Pulled moves and closures** (D2). Pulled moves (including backward ones and GitHub auto-moves) land in the base columns; pulled closures need `resolved` = GitHub event time, set by `tix pull`.
- **Remote issue links** (D3). The detail panel shows "GitHub #N", with N taken from the key (S3), and before the freeze an optional Jira link.
  - Link base, in order: the clone-local `git config tix.github.repo`, then a dashboard-side folder setting; with neither there is no link.
  - The base must be `https`. Links render under the base safe-link rule.
  - `/ticket` gains `links: {github?, jira?}`.
- **"Last synced" header datum** (D4). `/header` gains `lastSync?: {at, repo?, changedSince}`.
  - It is read from the tree only (no fetch, no history walk): the newest remote `ts` of pulled `src: github` events.
  - The header shows "Last synced <time> · N tickets changed since".
- **Live updates under sync bursts** (D5). Pulled commits use the base partial refetch (≤ 200 keys) or rebuild (`keys:"*"`) path. A rename is a removed key plus a new key. The open detail panel of a removed key says "removed or renamed; reload the board".
- **Deleted comments and sync-origin history** (D6). The `comments.md` count shrinks with no board change. History renders a tombstone event as "comment removed" (actor and time, never the content). Unknown event ops render as a generic escaped line. Events with a `src` get a "via GitHub"/"via Jira" tag.
- **Outdated-tool levels** (D7). Under the sync layer `/board` adds `outdated?: {required, level, unknownFeatures, leftOut}`. The base has no newer-format signal (it removed `formatTooNew` and its banner on 2026-12-17, base design "Decided 2026-12-17"), so this is a new field and banner, not a replacement.
  - The banner has three levels (notice, warn, error) with the S7 wording.
  - It names the required version and points to the dashboard's update path.
  - Supported tickets stay listed even at `error`. Only a `config.yaml` that fails the repo config schema (base "Config errors") still yields no cards; `requires`/`features` must therefore be declared by the repo config schema (template from `add-ticket-common-format-two-way-sync`), else the base reports `configError`.
  - The only base override is "Config errors" precedence; how it ships is Open Question 9.
- **Provisional keys, only if S3 variant B is chosen** (D8). Key validation and the index scan accept the provisional pattern. Cards are flagged `provisional` and show "not pushed yet" instead of a link. A rename on push is a removed key plus a new key.
- **Mockups** (D10). Mock the sync-layer UI with `frontend-mockup-loop-dashboard` on top of the base mocks: three-level banner (light and dark; 375, 768 and 1440 px), "last synced" header, detail link / "comment removed" line, provisional chip (B).
- **Out of scope:**
  - a "sync now" button or running sync from the UI;
  - any GitHub/Jira API access from the plugin;
  - GitHub repository boards / Projects v2 integration (D9);
  - loading a per-repo format core (S7 Q2: warn only);
  - any change to the base's local cycle (columns, tones, offered commands);
  - `tix` changes (owned by `ticket-handler-cli-two-way-sync`).

## Capabilities

### New Capabilities

None. The layer adds sync-only requirements to the capabilities introduced by `add-ticket-boardui` (`ticket-board-api`, `ticket-board-ui`) once that change is complete; specs are not written yet.

### Modified Capabilities

None as edits of the base. Sync-layer additions, by capability:
- `ticket-board-api`: "Remote issue links" (D3), "Last synced header datum" (D4), "Outdated-tool levels" (D7), "Provisional tickets" (variant B only, D8), and the sync-burst rules (D5).
- `ticket-board-ui`: remote link, "comment removed" line and `src` tag in the detail (D3, D6), three-level outdated banner (D7), "last synced" header indicator (D4).
- `session-card-section-visibility`: nothing added.

Base requirements the layer builds on or overrides (by name, base text unchanged; full table in design "Base interaction points"):
- additive: "The server never changes tickets", "Board list from frontmatter", "Card fields", "Partial refetch by key", "Ticket detail through `tix show`", "Live updates", "Full rebuild on broad changes", "Git header state", "Git header without git", "Closed tickets window", "Read-only interaction", "Offered commands follow the workflow", "Detail panel", "Safe links", "Git header";
- new (additive): "Outdated format is announced" (`outdated` route field), "Outdated format banner" (three levels).
- override: "Config errors" (precedence with `requires`/`features`); under variant B also the key pattern in "Board list from frontmatter" and "Ticket detail through `tix show`".

Cross-change requests (sibling companions, all draft):
- `add-ticket-common-format-two-way-sync`:
  - `requires` and `features:` classes (`compat` / `ro` / `incompat`) in the unversioned config schema (template `tickets/.schema/config.json`; the base reads no schema version);
  - the tombstone event op;
  - a template `workflow.tones` for `in-review` and `not-planned`/`duplicate`.
- `ticket-handler-cli-two-way-sync`:
  - pulled `src: github` events carrying the remote `ts` (the `lastSync` contract), and `git config tix.github.repo` written by `tix init --sync-repo`;
  - GitHub event time as `at` for pulled closures;
  - `show@1` additions: the tombstone event, and optionally `src`;
  - S7 reader behaviour in the bundled `tix`, so the banner and `tix show` agree.

## Discipline Skills

- `security-hardening`:
  - The link base comes from clone-local git config or a user setting. It must be `https` with a validated host and path, and render only through the safe-link rule.
  - Variant B widens the key regex used for paths and argv.
  - Tombstone and unknown event ops render escaped and never show deleted content.
- `doubt-driven-review`: three choices other changes rely on should be reviewed before they stand:
  - the `incompat` partial-board choice, which departs from the strict S7 matrix (Open Question 2);
  - the pulled-event `lastSync` contract with `ticket-handler-cli-two-way-sync`;
  - `outdated`, a new optional field on the public `/board` route shape (Open Question 9).
- `performance-optimization`: catch-up pulls, including the initial 6.3k-ticket import, must stay within the base budget (one rebuild, ≤ 750 ms flushes). The `lastSync`/`changedSince` fold and the `git config` read need `GIT_TIMEOUT` where they touch git.
- `observability-instrumentation`:
  - log the `outdated` level changes and the `leftOut` count;
  - log the link-base lookup outcome (found, absent, timeout);
  - log rename bursts that trigger `keys:"*"`.

## Shipping

Group **Ticketing — two-way sync** (`ticketing-two-way-sync`), after **Ticketing**. Implemented after `add-ticket-boardui` is complete and shipped.

Order (design Migration Plan):
1. `add-ticket-boardui` complete and shipped.
2. `add-ticket-common-format-two-way-sync` and `ticket-handler-cli-two-way-sync` land.
3. This change lands as an additive layer on the shipped board.
4. judo-ng `sync-github-issues` migrates the data only after a dashboard release with the new banner is installed.

How it ships (compatibility of the override points, versioning) is undecided: Open Question 9.

## Impact

- `packages/ticket-boardui-plugin/` (from `add-ticket-boardui`):
  - server: `/board` (`outdated`), `/ticket` (`links`), `/header` (`lastSync`), and key validation under variant B;
  - client: banner levels, header indicator, detail link, history recognisers, provisional chip.
- `packages/shared/src/platform/git.ts`: read-only lookup of the clone-local `git config tix.github.repo`, with `GIT_TIMEOUT`.
- Dashboard folder settings: optional "issue URL template", stored outside `tickets/` (S6). Exists only if Open Question 1 keeps the setting.
- Mockups listed above, on top of the base mocks.
- No data migration. Rollback: base board behaviour with the base banner.

## Open Questions

From design "Open Questions" (Q3, transitions, was decided 2026-12-16 in `add-ticket-boardui`; Q5, trailer, is obsolete):

- Q1: GitHub (and pre-freeze Jira) link base: clone-local git config only, folder setting only, or both (D3/D4)?
- Q2: Unknown `incompat` feature: supported tickets under the error banner (this design) or no cards (strict S7 matrix) (D7)?
- Q4: S3 variant A or B: decides whether D8 and the `provisional` flag exist.
- Q6: Is "N tickets changed since the last sync" enough, or must "unsynced" mean "differs from the remote", which the board cannot know offline (D4)?
- Q7: Comment edits (S5): edited text only, or with an "edited" marker?
- Q8: S7 Q2: should the dashboard load the repo's required format core instead of only warning?
- Q9: Shipping: how the layer ships on the shipped base — compatibility/versioning of the override points (new `outdated` field and banner, config precedence, variant-B key regex)?
- Q10: Event reading for `lastSync`/`changedSince` — the base never reads `events.jsonl`; derived keys, capped tail read, or full fold with a new budget?
