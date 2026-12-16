# Design — add-ticket-boardui-two-way-sync (two-way sync version of `add-ticket-boardui`)

## Context

This is a **design-only** companion: no `proposal.md`, no specs, no tasks. It records how [`add-ticket-boardui`](../add-ticket-boardui/design.md) (specs `session-card-section-visibility`, `ticket-board-api`, `ticket-board-ui`; source design [`docs/ticket-boardui.md`](../../../docs/ticket-boardui.md)) would have to change if tickets are kept in sync with GitHub Issues. The original change is not edited. At the time of writing 1 of its 119 tasks is done.

Scenario (shared decisions S1–S10, see the sibling companions): `tickets/` in git stays the system of record (S1); a sync tool connects it hub-and-spoke to GitHub Issues (push + pull) and to Jira JNG (pull only until the freeze, which stays possible, S2). Hub keys follow GitHub numbers (S3). The hub workflow gains the GitHub statuses (S4); comments can be deleted via tombstones (S5); sync settings live outside `tickets/` (S6); version handling uses `requires` + feature classes (S7); there is no sync runner: users run `tix pull` (GitHub → any branch, merged like a branch with user-resolved conflicts) and `tix push` (default branch → GitHub, run by whoever merges) against the shared snapshot ref `tix/github` (S8); attachments stay on Gitea (S9); the sync actor has a standing exemption (S10).

The board is a **reader of the hub**. Almost everything in the two-way design reaches it as different file content (more states, pulled events, shrunk comment lists) or as a new header datum. The board's own changes are small: the outdated-tool banner (S7), the offered commands (S4), remote links and a "last synced" indicator.

Siblings: `add-ticket-common-format-two-way-sync` (format: states, tombstone op, features, `requires`), `ticket-handler-cli-two-way-sync` (`tix pull`/`tix push`, `claim`, `move`, rename), `add-ticket-handling-tool-two-way-sync` (search), judo-ng `sync-github-issues`.

## Goals / Non-Goals

**Goals:**
- Board stays read-only and never starts, requests or simulates a sync.
- Columns, filters and tones follow the GitHub-status workflow with no code change beyond the commands block.
- The user can see how fresh the hub is relative to the remote ("last synced") and jump to the GitHub issue.
- An outdated dashboard says so (S7 wording) and still shows every ticket it can.
- Sync bursts (pulled commits, renames) keep the existing live-update behaviour.

**Non-Goals:**
- A "sync now" button, running `tix pull`/`tix push` from the UI, or any call to the GitHub/Jira API from the plugin.
- Reading GitHub repository boards or Projects v2 (G5, G6) through the API; embedding them.
- Per-repo format-core versions inside the dashboard (S7 open question 2: warn only).
- Writing anything on the user's behalf; changes to `tix` (owned by `ticket-handler-cli-two-way-sync`).

## Decisions

### D1 — Board never triggers or hosts sync
No sync button and no auto-sync. The server still spawns only `tix show` and `tix --version`, holds no `tickets/.lock`, and makes no network call to GitHub or Jira. The "Commands" block may show copyable `tix pull` / `tix push` lines (text only, like the other commands), never run them.
Rationale: pull and push are user actions that can end in a merge the user must resolve (S8); a UI trigger would make the dashboard a writer to the remote and to the working tree. Remote changes reach the board only as git commits (pull merges), never as writes by the plugin.
Applies: S1, S2, S8. Facts: G7 (rate limits are the sync's budget, not the board's).

### D2 — Columns and tones come from the new workflow (S4)
`config.yaml` supplies `backlog`, `todo`, `in-progress`, `in-review`, `done`, `not-planned`, `duplicate` with `workflow.labels` set to GitHub display names ("In progress", "Not planned", …). Original D5 already renders columns from `workflow.states` in order with `workflow.labels` headers, so no code changes. Resulting behaviour, stated so the spec scenarios are updated:
- The first `done`-category state (`done`) is the done column; `not-planned` and `duplicate` (also `done` category) appear only with "Show closed" (`closed=1`), exactly like later done-category states today.
- Tones: category tones give `todo` neutral, `in-progress` and `in-review` info, three done states success. `workflow.tones` (requested from the format change) lets the template give `in-review` warning/info and `not-planned`/`duplicate` neutral; the sync change ships these in the template, not the board.
- A status in `workflow.states` never vanishes; a status that is not (a hub config edited behind history, a retired `tested`/`blocked` still present on a ticket) stays a diagnostic. Sync maps only to hub states (it matches GitHub names through `workflow.labels`), so a remote edit cannot create a card-less ticket.
- Closed window: `resolved` is the date of the move into a done state. Pulled closures must carry the GitHub event time as the event `at`, not sync time (G14: clients cannot backdate GitHub's timeline, but the hub event can carry it). That rule belongs to `ticket-handler-cli-two-way-sync`; the board only requires `resolved` to be populated for pulled done tickets, otherwise they count as older and hide behind `closed=1` (original D4).
Applies: S4. Facts: G5.

### D3 — Offered commands use format-core helpers, not board-side rules
Original D1 re-implements `tix`'s acceptance rules in the client (`move` along `workflow.transitions`, `--reason` for terminal states, `claim` only from `workflow.initial` with exactly one start state). The new workflow breaks each of those assumptions:
- GitHub allows every move (G5). Either the transition set is fully connected (every state offered) or local-strict with pulled moves exempt (open, format companion). No state is terminal when fully connected, so `--reason` is never appended (close reasons are states now).
- `claim` needs an explicit start state and `workflow.initial` is `backlog`, from which GitHub's assign auto-moves to Todo (G5).
Decision: the board stops duplicating these rules. `/board` returns what `tix` would accept, computed by two format-core helpers exported by `add-ticket-common-format-two-way-sync` / used by `tix`: `offeredMoves(config, status)` and `claimableFrom(config)` (names illustrative). `/board` replaces its `workflow.transitions`/`initial` fields with `commands: {moves: {<status>: [state…]}, claimFrom: [state…]}` (keeps the `^[a-z][a-z0-9_-]*$` filter on every state before it becomes part of a copied command).
UI: with more than 4 valid targets the Commands block shows one `tix move <KEY> <state>` line plus the valid states as copyable chips instead of one line per target; `tix edit` and `tix note` unchanged. Mock to be redone (D11).
Because a remote status change can arrive at any time and bypasses the hub workflow (G5), offered commands describe what a *local* `tix move` accepts; the board does not claim they match what the remote allows.
Applies: S4. Facts: G5.

### D4 — GitHub issue link in the detail panel
The detail shows "GitHub #N" linking to the issue and, only before the freeze and only when configured, the Jira key linking to JNG. N is derived from the key (S3: `JNG-<N>` ↔ `#N`); no per-ticket external-id field exists, and `config.yaml` has no sync section (S6), so the board needs the repository. Source, in order: (1) repository URL carried by the latest sync commit trailer (D5); (2) a dashboard-side folder setting "issue URL template" (not in `tickets/`); (3) neither → no link. The URL is built only from an `https://` base with a validated host/path, then rendered under the existing safe-link rule (`http:`/`https:` only). Jira link: template likewise, pre-freeze; after the freeze the link is a plain https text of the final JNG URL (JNG is publicly readable, J5; the freeze keeps it up).
A provisional key (D9) has no link. Gitea attachment paths stay copyable text; GitHub shows only links for them (S9, G11), so nothing changes in the board's attachment handling.
The API gains `links: {github?: string, jira?: string}` on `/ticket` (and optionally a boolean on cards for a chip, not needed in v1).
Applies: S3, S6, S9. Facts: G11, J5.

### D5 — "Last synced" header datum
`/header` returns `lastSync?: {at, remote: "github"|"jira", repo?, changedSince: N}` read from git only, local refs only, no fetch (like the rest of D8): `git --no-optional-locks log -1 --format=… --grep '^Tix-Sync:' HEAD -- tickets/`, where `tix pull` merge commits carry a trailer `Tix-Sync: github <repo-url>` (same for Jira pulls until the freeze), and the merged snapshot commit (second parent) carries `Tix-Sync-At`. `changedSince` = ticket keys touched on `HEAD` after that commit (`git log <sha>..HEAD --name-only -- tickets/`, mapped like the uncommitted keys): a proxy for "hub changes not yet pushed", reported as "N tickets changed since the last sync". No trailer found → field omitted (folder never synced, or sync identity differs). New read-only recipes with `GIT_TIMEOUT` are added next to the D8 ones.
The trailer is a contract with `ticket-handler-cli-two-way-sync`; without it the header silently omits the datum. Optionally the header also reads the local `tix/github` ref tip (no fetch) to say whether a newer snapshot exists than the one merged into `HEAD` ("GitHub changes not merged"). The sync identity lives outside the tree (S6), so the board cannot filter by author and must rely on the trailer.
Header per-branch caveat: hub state is per branch while GitHub's is global and instant (G14); pulls may be merged into any branch, pushes only go from develop (S8). The header shows last-sync of the checked-out `HEAD` and the existing "default branch has newer ticket commits" flag already covers a branch that lacks newer sync commits.
Applies: S6, S8. Facts: G14.

### D6 — Live updates with sync bursts
Pulled changes land in other clones as commits through `git pull`/merge; in the clone that ran `tix pull` they are `tix` writes under the lock, followed by the user's merge commit. The original rules already handle that: ≤ 200 dirty keys → partial refetch; more (first sync catch-up, a long-idle clone, the initial 6.3k import) → `keys:"*"` rebuild; flushes at most every 750 ms. Decisions:
- Keep the 200-key threshold and 750 ms flush; a burst gives several broadcasts, accepted.
- `tix pull` writes through the normal `tix` lock and atomic-write conventions, which the board already respects; a large pull in the local clone is a burst like any other.
- Variant B (D9): a rename is a removed key plus a new key within one burst; `removedKeys` already covers it. Open detail panel on the removed key shows a "renamed to JNG-N" hint when the broadcast contains both (best effort: the board cannot link old→new, so the hint is "this ticket was removed or renamed; reload the board").
- Latency between a GitHub edit and the card is "until someone runs `tix pull` and the merge reaches this clone", not 1 s. The 1 s budget is unchanged but starts at the file change. The "last synced" indicator (D5) is how the user sees the cadence.
- Echo: the board sees both a local `tix move` and its later sync push result as the same status; nothing flickers because the push changes GitHub, not the hub. G5's auto-moves (assign → Todo, linked PR → In progress/In review) do come back as pulled `src: github` moves and the card jumps column after the next pull merge: expected, documented in the risks.
Applies: S8. Facts: G5.

### D7 — Deleted comments and sync-origin history (S5)
`comments.md` is the derived rendering of non-tombstoned comments, so list and detail panel need no change: the `count` in the card shrinks, the comment section hides at 0, and the partial-detail fallback (reads `comments.md`) never sees deleted text. What does change is history, which comes from `tix show`: it will include the tombstone event (new op, `ticket-handler-cli-two-way-sync` / format companion). The panel's recogniser renders a deleted comment as one line "comment removed" with the actor and time, never the content, and any event op it does not recognise as a generic escaped line (op name + actor) so a new op cannot break rendering. Events with `src` show a small "via GitHub"/"via Jira" tag (optional if `show@1` returns `src`).
Comment edits remain an open question in S5: if edits are allowed, the panel would render the edited text only; no board change beyond that.
Applies: S5, S10. Facts: G14 (comments editable/deletable on GitHub).

### D8 — Outdated tools: levels, banner, supported tickets still shown (S7)
Replaces the single `formatTooNew` banner and the "unknown config version → no cards" rule with the D4 behaviour matrix of Round 5, using `requires.ticket-cycle` against the bundled format core version and `features:` classes in `config.yaml`. The board is a reader, so the "writer" columns never apply to it. `/board` returns `outdated?: {required: ">=X", level: "notice"|"warn"|"error", unknownFeatures: [name…], leftOut: N}` instead of `formatTooNew` (a boolean the new field supersedes; nothing is released yet).

| Situation (reader) | Level | Banner / behaviour |
|---|---|---|
| bundled ≥ `requires`, or no unknown features | none | normal |
| bundled < `requires`, unknown features all `compat` | notice | one-line "newer ticket-cycle required (X); update the dashboard"; all tickets shown |
| any unknown `ro` feature | warn | "tools outdated, some tickets may not show correctly; update to ≥ X"; all supported tickets shown |
| any unknown `incompat` feature | error | "tools outdated, tickets cannot be shown correctly; update to ≥ X"; supported tickets still listed (see below) |
| a ticket file at a schema version the core lacks | per D3 of S7: that ticket left out | banner names the count (`leftOut`) |
| `config.yaml` at a schema version the core lacks (tree-wide bump; last resort, S7) | error | no cards: the workflow cannot be trusted |

The deliberate choice for `incompat`: the Round 5 matrix says an old reader reports the Round 4 error. The board shows that error banner (red, top of the board) **and** still lists every ticket whose files validate at a known schema and does not use the unknown feature, instead of an empty board (task decision). Reason: `config@1` stays valid under `features:` (S7), the board only shows validated frontmatter, and an empty board hides tickets that are fine; a feature that changes how a *supported* ticket reads cannot be excluded by the board, so the banner says "cannot be shown correctly" and the UI marks the card list as possibly incomplete. This diverges from the matrix and is an open question.
The banner always names the required version and the update action ("update dashboard", the dashboard's existing update path; no per-repo core, S7 open question 2). `ticket_search` shows the matching message as a non-error result (owned by `add-ticket-handling-tool-two-way-sync`). `diagnostics` stay separate: they list unreadable tickets, not outdated-tool omissions.
Applies: S7. Facts: none from GitHub; this is hub-internal (schema versions never reach GitHub).

### D9 — Provisional keys (only if S3 variant B is chosen)
Under variant B, folders with a provisional key exist until the first push renames them to `JNG-<N>`. This is an `incompat` feature (`provisional-keys`, S7), so an outdated dashboard shows the D8 error; an up-to-date one:
- accepts the provisional pattern in the key regex of `/ticket` (original D11) and in the index scan;
- shows a "not pushed yet" chip instead of a GitHub link (D4);
- treats a rename as removed + new key (D6).
Under variant A nothing changes (the key exists once GitHub returns it). Task list impact exists only for B.
Applies: S3, S7.

### D10 — Relation to GitHub repository boards and Projects
GitHub's repository boards (G5, preview) and Projects v2 (G6) are views of the *remote* issue set. The hub board is a view of the *hub*: it works offline, shows tickets before they are pushed (and provisional ones), keeps hub-only fields (`rank`, `referenced_modules`, modules/labels chips) and states pulled from Jira before the freeze, and reads from local files in about 1 s. The two are alternative views, not integrated:
- With S4 the hub columns equal GitHub's status set 1:1 (G5), so a repository board and the hub board show comparable columns; their order and WIP are independent.
- `rank` ordering has no issue-level equivalent (only Projects item position, G6) and Projects has no Actions trigger for item changes (G6), so ordering is never synced; hub order stays hub-only.
- No Projects v2 integration in the plugin: it would need a token with `project` scope and a poll, i.e. the rejected "GitHub as record" design.
- The detail panel's GitHub link (D4) is the bridge for editing natively on GitHub.
Applies: S1. Facts: G5, G6.

### D11 — Mockup loop
Original D13 mocks stay valid except two: the Commands block with many valid targets (D3) and the outdated banner levels (D8), both to be redone with the `frontend-mockup-loop-dashboard` skill and a three-level banner in light/dark and 375/768/1440. The header gets "last synced / N changed since" (D5); the detail gets the GitHub link and a "comment removed" history line (D4, D7).

## Requirement changes to `add-ticket-boardui`

Change kinds: Keep / Extend / Rewrite / Remove / New. 15 Extend, 3 Rewrite, 0 Remove, 2 New, 36 Keep (of 54 original requirements).

| Spec | Requirement | Change kind | What changes |
|---|---|---|---|
| ticket-board-api | The server never changes tickets | Extend | Add: never spawns `tix pull`/`tix push`, no network call to GitHub/Jira (D1). |
| ticket-board-api | Board list from frontmatter | Extend | New workflow states (D2); statuses outside `workflow.states` stay diagnostics; sync maps only hub states; with variant B provisional keys are accepted (D9). |
| ticket-board-api | Card fields | Extend | Optional `provisional` flag (variant B); remote link stays detail-only (D4, D9). |
| ticket-board-api | Partial refetch by key | Extend | `removedKeys` also covers sync renames (variant B), not only renumbering (D6). |
| ticket-board-api | Config errors | Extend | `requires` and `features` are valid `config@1` keys; no sync key exists (S6); unknown config schema stays the only "no cards" case (D8). |
| ticket-board-api | Ticket detail through `tix show` | Extend | Key regex admits provisional keys (B); `links` on `/ticket` (D4); recogniser for tombstone event and `src` tag, generic line for unknown ops (D7). `show@1` additions owned by `ticket-handler-cli-two-way-sync`. |
| ticket-board-api | Live updates | Extend | Sync arrives as pulled commits; renames as removed+new keys; latency = until a `tix pull` merge reaches the clone (D6). |
| ticket-board-api | Full rebuild on broad changes | Extend | Sync catch-up pulls above 200 keys rebuild and broadcast `keys:"*"`; bursts give several broadcasts, accepted (D6). |
| ticket-board-api | Newer format is announced once | Rewrite | `formatTooNew` replaced by `outdated {required, level, unknownFeatures, leftOut}`, announced once per change of state, three levels, supported tickets still shown (D8). |
| ticket-board-api | Git header state | Extend | `lastSync` + `changedSince` from the `Tix-Sync` trailer (D5); new read-only git recipes. |
| ticket-board-api | Git header without git | Extend | `lastSync` omitted with the other git fields. |
| ticket-board-api | Remote issue links | New | `links.github`/`links.jira` derived from the key and an https base (trailer or dashboard setting); validation and omission rules (D4). |
| ticket-board-api | Provisional tickets (variant B only) | New | Index and key validation accept the provisional pattern; card flagged; rename handled as removed + new (D9). |
| ticket-board-ui | Columns from the workflow | Extend | Seven GitHub-status states; `workflow.labels` = GitHub names; `not-planned`/`duplicate` behind "Show closed" (D2). |
| ticket-board-ui | Closed tickets window | Extend | Applies to `not-planned`/`duplicate`; `resolved` for pulled closures = GitHub event time (D2). |
| ticket-board-ui | Read-only interaction | Extend | Explicit: no sync button; `tix pull`/`tix push` only as copyable text (D1). |
| ticket-board-ui | Offered commands follow the workflow | Rewrite | `/board` `commands` from format-core helpers; fully connected workflow, no terminal states, many-target presentation; `claim` per explicit start state (D3). |
| ticket-board-ui | Detail panel | Extend | GitHub (and pre-freeze Jira) link, "comment removed" history line, `src` tag, provisional note (D4, D7, D9). |
| ticket-board-ui | Newer format banner | Rewrite | Three levels with the S7 wording; names required version; update-dashboard action; supported tickets still listed (D8). |
| ticket-board-ui | Git header | Extend | "Last synced <time> · N tickets changed since" indicator (D5). |

Keep (36): session-card-section-visibility: Plugins read their own section visibility. ticket-board-api: Ticket folders are detected cheaply, Board payload is bounded, Broken input is reported, not fatal, No symlinks are followed, Ticket detail errors, `tix` is run safely, `tix` process options, Subprocesses are bounded, Detail degrades instead of failing, Too-large detail is partial, Partial detail is capped, Watch count is capped, Backstop, degraded mode and lifecycle, Index work stays off the request path, Index failures and stale results, Background work stays admitted, Read routes are observe-tier, Performance budget. ticket-board-ui: Folder entry and board route, Embedded app, Folder menu entry, Off per folder, Card content and order, Status tones, Priority tones, Filters in the URL, Status filter, Filter semantics, Safe links, Detail errors, Partial detail, Read errors, Live board, Live board drops and repairs cards, Responsive and accessible.

## Changes to the original design.md

- **D1 (read-only, Commands block):** claim/move/reason rules move from the client to format-core helpers (D3 here); statement that no sync is triggered (D1 here); `/board` returns `commands` instead of `workflow.transitions`/`initial`.
- **D2 (list vs detail):** the "newer format banner" sentence is replaced by D8 levels; detail adds recognisers for tombstones and `src`; `show@1` stays additive-only.
- **D3 (index, watcher):** unchanged; add a note on sync bursts and renames (D6 here).
- **D4 (payload):** done-category window now includes `not-planned`/`duplicate`; requires `resolved` for pulled closures.
- **D5 (columns, config failures):** precedence list rewritten: unparseable YAML → `configError`; known version failing its schema → `configError`; unknown config *schema* → error banner, no cards; unknown features → banner level by class, cards shown; unknown ticket schema → ticket left out.
- **D7 (detection):** no change (no `tickets/` marker change; no sync marker).
- **D8 (git header):** adds `lastSync`/`changedSince` and the recipes.
- **D10 (bundled `tix`):** the bundled `tix` must support the S7 reader behaviour so a banner and `tix show` agree.
- **D11 (security):** key regex admits provisional keys (B); the link base must be `https` and from the trailer/dashboard setting only.
- **D13 (mockups):** two mocks to redo (D11 here).
- **Risks:** add "Stale view" = until someone pulls; "Auto-moves flip columns"; "Trailer dependency".
- **Non-Goals:** unchanged; add "no GitHub/Jira API access from the plugin".

## Remote losses

What the hub board shows but GitHub cannot round-trip (nothing the board does is lost; this is what a GitHub user will not see):
- `rank` ordering within a column: no issue-level equivalent (G6 Projects position only). Hub-only.
- Hub states beyond GitHub's seven (a retained hub-only `tested`/`blocked`): pushed as Done/In progress plus label (S4); the hub board shows more granularity than GitHub boards.
- Six hub priorities vs GitHub's Priority field options (G4): granularity may degrade on the remote; the board uses hub priorities.
- `referenced_modules`, module and label chips: labels sync partly (G17); modules are hub conventions.
- Attachments: GitHub receives Gitea links only; login-protected images do not render inline (G11, S9).
- Pulled-only Jira data before the freeze: Jira ADF content is flattened to markdown on pull (J8); statuses `To Be Revised`/`TESTED`/`Blocked` fold to hub states plus labels (D2 map in `sync-github-issues`). The board displays the folded result; the original Jira status is not shown.
- Deleted comments: removed on GitHub → removed in hub (S5); the board shows a "comment removed" history line only if the hub keeps the tombstone event; GitHub keeps no trace of hub-side history.

## Risks / Trade-offs

- **[Stale view]** → The board shows the hub, which lags GitHub until someone runs `tix pull` and the merge reaches this clone. Mitigation: "last synced" (D5), the "GitHub changes not merged" hint, `tix`'s `snapshot-stale` warning, existing "default branch newer" flag.
- **[Trailer dependency]** → `lastSync` and the GitHub link base depend on a commit trailer written by `tix pull`. Without it the datum is silently absent; documented as a contract with `ticket-handler-cli-two-way-sync`.
- **[Auto-moves flip columns]** → GitHub moves issues itself (assign → Todo, linked PR → In progress / In review, G5); the card jumps after the next pull merge with no local action. Documented, not mitigated.
- **[Offered commands do not bind the remote]** → Transitions are enforced only for local `tix move` (G5); remote edits bypass the hub workflow.
- **[Fully connected workflow clutter]** → Six move targets per card; the many-target presentation (D3) is needed, mock to be redone.
- **[Incompat shows partial cards]** → D8 shows supported tickets under the red banner; a feature altering how supported tickets read could mislead. The banner says "cannot be shown correctly" and the list is marked incomplete.
- **[Sync burst cost]** → Catch-up pulls rebuild the index (≤ 750 ms flush per broadcast); initial 6.3k-ticket pull is one rebuild, within the existing budget.
- **[Link base from trailer]** → A malicious or mistaken trailer could point the link elsewhere; the base must be `https` and renders as an ordinary external link. Residual risk accepted; setting-only alternative is an open question.

## Migration Plan

Order: (1) `add-ticket-common-format-two-way-sync` and `ticket-handler-cli-two-way-sync` land first (workflow states, tombstone op, features/`requires`, format-core helpers, `Tix-Sync` trailer, `show@1` additions); (2) this change, implemented as part of `add-ticket-boardui` before its first release (no task of the original is done beyond 1/119, so the items are folded into its tasks rather than patched after); (3) judo-ng `sync-github-issues` migrates the data and creates the snapshot refs after a dashboard release that contains the new banner is installed; from then on users pull and push. No data migration in the board; rollback = original board behaviour with the old banner.

## Open Questions

1. Source of the GitHub link base: commit trailer only, dashboard folder setting only, or both (D4/D5)? Same question for the Jira link before the freeze.
2. `incompat` unknown feature: show supported tickets under the error banner (this design) or no cards (strict Round 5 matrix) (D8)?
3. Transitions: fully connected, or local-strict with pulled moves exempt (S4)? Decides whether D3's many-target presentation is needed.
4. S3 variant A vs B: decides whether D9 and the `provisional` card flag exist.
5. Trailer name and format (`Tix-Sync: <remote> <url>`) and whether Jira pulls also carry it.
6. Does "N tickets changed since the last sync" (D5) suffice, or must unsynced mean "differs from the remote", which the board cannot know offline?
7. Comment edits (S5 open): shown as the edited text only, or with an "edited" marker?
8. S7 Q2: should the dashboard load the repo's required format core instead of only warning?
